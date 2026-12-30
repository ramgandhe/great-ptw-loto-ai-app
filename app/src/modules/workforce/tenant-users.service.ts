import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { and, arrayContains, eq, inArray, isNotNull, ne, or, sql } from 'drizzle-orm';
import {
  canActorAssignRole,
  canActorManageTargetUser,
  isTenantPrivileged,
  normalizeAssignedRoles,
  PERMIT_APPROVER_ROLE,
  storedUserRoles,
  TENANT_OWNER_ROLE,
  userHasStoredRole,
} from '../../common/constants/tenant-roles';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { requireTenant } from '../../common/helpers/tenant-context';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { throwInUse } from '../../common/http/in-use';
import {
  agencies,
  contractors,
  organisations,
  permitExecutors,
  permitSafetyOfficers,
  permitViewers,
  permits,
  tenantUsers,
  workLocationApprovers,
  workLocationMembers,
  workLocationSafetyOfficers,
  workLocations,
  workflowAssignments,
} from '../../database/schema';
import { KeycloakAdminService } from '../../infrastructure/keycloak/keycloak-admin.service';
import { PasswordResetService } from '../auth/password-reset.service';
import { AuditService } from '../logging/audit.service';
import { addUserToActiveSites } from '../place/site-membership';
import { AssignRoleDto, CreateTenantUserDto, UpdateTenantUserDto } from './dto/workforce.dto';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class TenantUsersService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TenantUsersService.name);

  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    private readonly notificationsService: NotificationsService,
    private readonly passwordReset: PasswordResetService,
  ) {}

  /** Repairs logins created before tenant_id was kept by Keycloak (see KeycloakAdminService.allowTenantAttribute). */
  async onApplicationBootstrap(): Promise<void> {
    const rows = await this.db
      .select({ id: tenantUsers.keycloakUserId, tenantId: tenantUsers.tenantId })
      .from(tenantUsers)
      .where(ne(tenantUsers.status, 'archived'))
      .catch(() => []);
    for (const row of rows) {
      await this.keycloakAdmin.ensureTenantAttribute(row.id, row.tenantId).catch((error: unknown) => {
        this.logger.warn(`Could not repair organisation on login ${row.id}: ${String(error)}`);
      });
    }
  }

  async list(actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    const rows = await this.db
      .select()
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), ne(tenantUsers.status, 'archived')));

    const membersByUser = await this.membershipsByUser(tenantId);
    // Temp passwords are shown until the user sets their own (create/invite Copy fallback).
    return rows.map((row) => this.toListItem(row, true, membersByUser.get(row.keycloakUserId) ?? []));
  }

  async listNames(actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    const rows = await this.db
      .select()
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), ne(tenantUsers.status, 'archived')));

    const membersByUser = await this.membershipsByUser(tenantId);
    return rows
      .map((row) => this.toListItem(row, false, membersByUser.get(row.keycloakUserId) ?? []))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async ensureWorkforceLogin(
    params: { name: string; email: string; sendInvitation?: boolean },
    actor: AuthenticatedUser,
  ): Promise<{
    keycloakUserId: string;
    created: boolean;
    emailSent: boolean;
    temporaryPassword: string | null;
  }> {
    const tenantId = requireTenant(actor);
    const email = params.email.trim().toLowerCase();
    const actorId = optionalUuid(actor.id);
    const { firstName, lastName } = splitPersonName(params.name);

    const [existing] = await this.db
      .select()
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.email, email)));
    if (existing && existing.status !== 'archived') {
      return {
        keycloakUserId: existing.keycloakUserId,
        created: false,
        emailSent: false,
        temporaryPassword: null,
      };
    }

    const inspected = await this.keycloakAdmin.inspectLoginByEmail(email);
    if (inspected) {
      if (inspected.tenantId && inspected.tenantId !== tenantId) {
        throw new ConflictException('This email already belongs to another organisation');
      }
      const [byKeycloak] = await this.db
        .select()
        .from(tenantUsers)
        .where(eq(tenantUsers.keycloakUserId, inspected.id));
      if (byKeycloak && byKeycloak.tenantId !== tenantId) {
        throw new ConflictException('This email already belongs to another organisation');
      }
      if (!byKeycloak) {
        await this.db.insert(tenantUsers).values({
          tenantId,
          keycloakUserId: inspected.id,
          email,
          firstName,
          lastName,
          role: 'permit-operator',
          roles: ['permit-operator'],
          createdBy: actorId,
          updatedBy: actorId,
        });
        await addUserToActiveSites(this.db, tenantId, inspected.id, ['permit-operator'], actorId ?? null);
      }
      return {
        keycloakUserId: inspected.id,
        created: false,
        emailSent: false,
        temporaryPassword: null,
      };
    }

    const created = await this.create(
      { name: params.name, email, role: 'permit-operator', sendInvitation: params.sendInvitation },
      actor,
    );
    return {
      keycloakUserId: created.id,
      created: true,
      emailSent: created.emailSent,
      temporaryPassword: created.temporaryPassword,
    };
  }

  async listExecutors(actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    const rows = await this.db
      .select()
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          or(
            arrayContains(tenantUsers.roles, ['permit-operator']),
            eq(tenantUsers.role, 'permit-operator'),
          ),
          eq(tenantUsers.status, 'active'),
        ),
      );

    const contractorRows = await this.db
      .select({ keycloakUserId: contractors.keycloakUserId })
      .from(contractors)
      .where(
        and(
          eq(contractors.tenantId, tenantId),
          ne(contractors.status, 'archived'),
          isNotNull(contractors.keycloakUserId),
        ),
      );

    const agencyRows = await this.db
      .select({ keycloakUserId: agencies.keycloakUserId })
      .from(agencies)
      .where(
        and(
          eq(agencies.tenantId, tenantId),
          ne(agencies.status, 'archived'),
          isNotNull(agencies.keycloakUserId),
        ),
      );

    const contractorIds = new Set(
      contractorRows.map((row) => row.keycloakUserId).filter((id): id is string => Boolean(id)),
    );
    const agencyIds = new Set(
      agencyRows.map((row) => row.keycloakUserId).filter((id): id is string => Boolean(id)),
    );
    const membersByUser = await this.membershipsByUser(tenantId);

    return rows
      .map((row) => ({
        ...this.toListItem(row, false, membersByUser.get(row.keycloakUserId) ?? []),
        executorKind: executorKindFor(row.keycloakUserId, contractorIds, agencyIds),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Anyone active in the organisation can follow a permit, not only the read-only Viewer role. */
  listViewers(actor: AuthenticatedUser) {
    return this.listByRole(actor);
  }

  listSafetyOfficers(actor: AuthenticatedUser) {
    return this.listByRole(actor, 'safety-officer');
  }

  private async listByRole(actor: AuthenticatedUser, role?: string) {
    const tenantId = requireTenant(actor);
    const rows = await this.db
      .select()
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          role
            ? or(arrayContains(tenantUsers.roles, [role]), eq(tenantUsers.role, role))
            : undefined,
          eq(tenantUsers.status, 'active'),
        ),
      );
    const membersByUser = await this.membershipsByUser(tenantId);
    return rows
      .map((row) => this.toListItem(row, false, membersByUser.get(row.keycloakUserId) ?? []))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** People with a phone, except the owner and admin. The caller is included when they have a phone. */
  async listEmergencyContacts(actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    const rows = await this.db
      .select()
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.status, 'active')));
    return rows
      .filter((row) => {
        if (!row.phone?.trim()) return false;
        if (isTenantPrivileged(storedUserRoles(row)) && row.keycloakUserId !== actor.id) return false;
        return true;
      })
      .map((row) => ({
        id: row.keycloakUserId,
        name: [row.firstName, row.lastName].filter(Boolean).join(' ') || row.email,
        phone: row.phone!.trim(),
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async create(dto: CreateTenantUserDto, actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    const roles = this.requireAssignableRoles(dto, actor);
    const role = roles[0];
    const email = dto.email.trim().toLowerCase();
    const { firstName, lastName } = splitPersonName(dto.name);
    const actorId = optionalUuid(actor.id);
    const temporaryPassword = randomBytes(12).toString('base64url');

    const [existing] = await this.db
      .select({ id: tenantUsers.id, status: tenantUsers.status })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.email, email)));
    if (existing?.status === 'archived') {
      await this.db.delete(tenantUsers).where(eq(tenantUsers.id, existing.id));
    } else if (existing) {
      throw new ConflictException('A user with this email already exists in the organisation');
    }

    const created = await this.keycloakAdmin.createTenantUser({
      email,
      tenantId,
      role,
      roles,
      firstName,
      lastName,
      temporaryPassword,
    });

    const locationIds = isTenantPrivileged(roles)
      ? []
      : dto.workLocationIds !== undefined || dto.workLocationId !== undefined
        ? this.assignedLocationIds(dto)
        : await this.activeLocationIds(tenantId);

    let stored = false;
    try {
      await this.db.insert(tenantUsers).values({
        tenantId,
        keycloakUserId: created.id,
        email,
        firstName,
        lastName,
        role,
        roles,
        departmentId: optionalUuid(dto.departmentId) ?? null,
        workLocationId: locationIds[0] ?? optionalUuid(dto.departmentId) ?? null,
        phone: dto.phone?.trim() || null,
        createdBy: actorId,
        updatedBy: actorId,
        temporaryPassword,
      });
      stored = true;
      await addUserToActiveSites(this.db, tenantId, created.id, roles, actorId ?? null);
      await this.replaceUserMemberships(tenantId, created.id, locationIds, actorId ?? created.id, roles);
    } catch (error) {
      if (!stored) {
        await this.keycloakAdmin.deleteUserById(created.id).catch(() => undefined);
      }
      throw error;
    }

    await this.auditService.log({
      action: 'tenant.user.created',
      entityType: 'user',
      entityId: created.id,
      userId: actorId,
      tenantId,
      metadata: { email, role, roles },
    });

    const name = [firstName, lastName].filter(Boolean).join(' ');
    const [org] = await this.db
      .select({ name: organisations.name })
      .from(organisations)
      .where(eq(organisations.tenantId, tenantId));
    const invitedBy =
      [actor.firstName, actor.lastName].filter(Boolean).join(' ').trim() ||
      actor.email?.trim() ||
      actor.username ||
      'an administrator';
    const sendInvitation = dto.sendInvitation !== false;
    const { sent: emailSent } = sendInvitation
      ? await this.passwordReset.sendSetPasswordLink({
          keycloakUserId: created.id,
          email,
          kind: 'welcome',
          name,
          organisationName: org?.name,
          invitedBy,
        })
      : { sent: false };

    const appPublicUrl = (
      this.configService.get<string>('appPublicUrl') ?? 'http://localhost:3000'
    ).replace(/\/$/, '');

    return {
      id: created.id,
      name,
      email,
      role,
      roles,
      temporaryPassword,
      emailSent,
      signInUrl: `${appPublicUrl}/login`,
      signInHint: !sendInvitation
        ? 'User created. Copy the temporary password until they set their own.'
        : emailSent
          ? 'A set-password email was sent. You can also copy the temporary password until they set their own.'
          : 'User created, but the email could not be sent. Copy the temporary password, or use Email set-password link to retry.',
    };
  }

  async resetPassword(userId: string, actor: AuthenticatedUser) {
    const row = await this.loadManageableUser(userId, actor);
    const actorId = optionalUuid(actor.id);
    await this.db
      .update(tenantUsers)
      .set({ temporaryPassword: null, updatedBy: actorId, updatedAt: new Date() })
      .where(eq(tenantUsers.id, row.id));
    const { sent: emailSent } = await this.passwordReset.sendSetPasswordLink({
      keycloakUserId: userId,
      email: row.email,
      kind: 'admin-reset',
      name: [row.firstName, row.lastName].filter(Boolean).join(' '),
    });
    await this.auditService.log({
      action: 'tenant.user.password.reset',
      entityType: 'user',
      entityId: userId,
      userId: actorId,
      tenantId: row.tenantId,
      metadata: { emailSent },
    });
    return {
      ...this.toListItem(row, false, await this.locationIdsFor(row.tenantId, userId)),
      temporaryPassword: null,
      emailSent,
    };
  }

  async updateRole(userId: string, dto: AssignRoleDto, actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    const roles = this.requireAssignableRoles(dto, actor);
    const role = roles[0];
    const actorId = optionalUuid(actor.id);

    const [row] = await this.db
      .select()
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.keycloakUserId, userId),
          eq(tenantUsers.tenantId, tenantId),
          ne(tenantUsers.status, 'archived'),
        ),
      );
    if (!row) {
      throw new NotFoundException('User not found in this organisation');
    }

    if (userHasStoredRole(row, TENANT_OWNER_ROLE) && !roles.includes(TENANT_OWNER_ROLE)) {
      await this.assertNotLastOwner(tenantId, row.id);
    }

    await this.keycloakAdmin.ensureTenantAttribute(userId, tenantId);
    await this.keycloakAdmin.setUserRolesInTenant(userId, tenantId, roles);
    await this.db
      .update(tenantUsers)
      .set({ role, roles, updatedBy: actorId, updatedAt: new Date() })
      .where(eq(tenantUsers.id, row.id));
    const previousRoles = storedUserRoles(row);
    if (isTenantPrivileged(roles)) {
      await this.replaceUserMemberships(tenantId, userId, [], actorId ?? userId, roles);
    } else if (!isTenantPrivileged(previousRoles)) {
      const assigned = (await this.membershipsByUser(tenantId)).get(userId) ?? [];
      await this.syncLocationRoleFlags(
        tenantId,
        userId,
        assigned,
        previousRoles,
        roles,
        actorId ?? userId,
      );
    }

    await this.auditService.log({
      action: 'tenant.user.role.updated',
      entityType: 'user',
      entityId: userId,
      userId: actorId,
      tenantId,
      metadata: { role, roles },
    });
    const label = roles.map((entry) => entry.replace(/-/g, ' ')).join(', ');
    await this.notificationsService
      .generateSystem(tenantId, actor.id, {
        eventType: 'role_changed',
        category: 'system',
        priority: 'medium',
        title: `Your role is now ${label}`,
        body: 'Your access has changed. Sign out and back in if the menu does not update.',
        recipientUserIds: [userId],
        entityType: 'user',
        entityId: userId,
        sourceModule: 'workforce',
      })
      .catch(() => undefined);
    return { id: userId, role, roles };
  }

  async updateProfile(userId: string, dto: UpdateTenantUserDto, actor: AuthenticatedUser) {
    const row = await this.loadManageableUser(userId, actor);
    const actorId = optionalUuid(actor.id);
    const named = dto.name !== undefined ? splitPersonName(dto.name) : null;
    if (named) {
      await this.keycloakAdmin.updateUserName(userId, named.firstName, named.lastName ?? '');
    }
    const firstName = named ? named.firstName : row.firstName;
    const lastName = named ? named.lastName ?? null : row.lastName;
    const departmentId = dto.departmentId === undefined ? row.departmentId : optionalUuid(dto.departmentId) ?? null;
    const locationIds =
      dto.workLocationIds !== undefined || dto.workLocationId !== undefined
        ? this.assignedLocationIds(dto)
        : undefined;
    const privileged = isTenantPrivileged(storedUserRoles(row));
    const workLocationId = privileged
      ? null
      : locationIds !== undefined
        ? (locationIds[0] ?? null)
        : dto.departmentId !== undefined
          ? optionalUuid(dto.departmentId) ?? null
          : row.workLocationId;
    const phone = dto.phone === undefined ? row.phone : dto.phone?.trim() || null;
    await this.db
      .update(tenantUsers)
      .set({
        firstName,
        lastName,
        departmentId,
        workLocationId,
        ...(dto.phone !== undefined ? { phone } : {}),
        updatedBy: actorId,
        updatedAt: new Date(),
      })
      .where(eq(tenantUsers.id, row.id));
    if (privileged) {
      await this.replaceUserMemberships(row.tenantId, userId, [], actorId ?? userId, storedUserRoles(row));
    } else if (locationIds !== undefined) {
      await this.replaceUserMemberships(
        row.tenantId,
        userId,
        locationIds,
        actorId ?? userId,
        storedUserRoles(row),
      );
    }
    await this.auditService.log({
      action: 'tenant.user.updated',
      entityType: 'user',
      entityId: userId,
      userId: actorId,
      tenantId: row.tenantId,
    });
    const members = privileged ? [] : (locationIds ?? (await this.locationIdsFor(row.tenantId, userId)));
    return this.toListItem(
      {
        ...row,
        firstName,
        lastName,
        departmentId,
        workLocationId,
        phone,
      },
      false,
      members,
    );
  }

  async deactivate(userId: string, actor: AuthenticatedUser) {
    const row = await this.loadManageableUser(userId, actor);
    if (row.status === 'disabled') {
      return this.toListItem({ ...row, status: 'disabled' }, false, await this.locationIdsFor(row.tenantId, userId));
    }
    if (userHasStoredRole(row, TENANT_OWNER_ROLE)) {
      await this.assertNotLastOwner(row.tenantId, row.id);
    }

    const actorId = optionalUuid(actor.id);
    await this.keycloakAdmin.setUserEnabled(userId, false);
    await this.db
      .update(tenantUsers)
      .set({ status: 'disabled', updatedBy: actorId, updatedAt: new Date() })
      .where(eq(tenantUsers.id, row.id));

    await this.auditService.log({
      action: 'tenant.user.deactivated',
      entityType: 'user',
      entityId: userId,
      userId: actorId,
      tenantId: row.tenantId,
    });

    return this.toListItem({ ...row, status: 'disabled' }, false, await this.locationIdsFor(row.tenantId, userId));
  }

  async reactivate(userId: string, actor: AuthenticatedUser) {
    const row = await this.loadManageableUser(userId, actor);
    if (row.status === 'active') {
      return this.toListItem(row, false, await this.locationIdsFor(row.tenantId, userId));
    }

    const actorId = optionalUuid(actor.id);
    await this.keycloakAdmin.setUserEnabled(userId, true);
    await this.db
      .update(tenantUsers)
      .set({ status: 'active', updatedBy: actorId, updatedAt: new Date() })
      .where(eq(tenantUsers.id, row.id));

    await this.auditService.log({
      action: 'tenant.user.reactivated',
      entityType: 'user',
      entityId: userId,
      userId: actorId,
      tenantId: row.tenantId,
    });

    return this.toListItem({ ...row, status: 'active' }, false, await this.locationIdsFor(row.tenantId, userId));
  }

  async remove(userId: string, actor: AuthenticatedUser, force = false) {
    const row = await this.loadManageableUser(userId, actor);
    if (userHasStoredRole(row, TENANT_OWNER_ROLE)) {
      await this.assertNotLastOwner(row.tenantId, row.id);
    }

    const assignments = await this.listAssignments(userId);
    if (assignments.length > 0 && !force) {
      throwInUse(assignments);
    }

    const actorId = optionalUuid(actor.id);
    await this.keycloakAdmin.deleteUserById(userId);
    await this.db.delete(workLocationMembers).where(eq(workLocationMembers.userId, userId));
    await this.db.delete(workLocationApprovers).where(eq(workLocationApprovers.userId, userId));
    await this.db.delete(workLocationSafetyOfficers).where(eq(workLocationSafetyOfficers.userId, userId));
    await this.db.delete(tenantUsers).where(eq(tenantUsers.id, row.id));

    await this.auditService.log({
      action: 'tenant.user.deleted',
      entityType: 'user',
      entityId: userId,
      userId: actorId,
      tenantId: row.tenantId,
      metadata: { email: row.email, role: row.role, roles: storedUserRoles(row), force },
    });

    return { id: userId, deleted: true };
  }

  private async listAssignments(userId: string): Promise<string[]> {
    const lines: string[] = [];
    const add = async (
      query: Promise<{ n: number }[]>,
      singular: string,
      plural: string,
    ) => {
      const [row] = await query;
      const n = Number(row?.n ?? 0);
      if (n === 1) {
        lines.push(singular);
      } else if (n > 1) {
        lines.push(`${n} ${plural}`);
      }
    };

    await add(
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(permits)
        .where(or(eq(permits.createdBy, userId), eq(permits.submittedBy, userId))),
      'Created or submitted 1 permit',
      'permits created or submitted',
    );
    await add(
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(permitExecutors)
        .where(eq(permitExecutors.workforceUserId, userId)),
      'Permit operator on 1 permit',
      'permits as operator',
    );
    await add(
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(workflowAssignments)
        .where(eq(workflowAssignments.assigneeId, userId)),
      'Assigned as approver on 1 permit',
      'permits as approver',
    );
    await add(
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(permitViewers)
        .where(eq(permitViewers.workforceUserId, userId)),
      'Viewer on 1 permit',
      'permits as viewer',
    );
    await add(
      this.db
        .select({ n: sql<number>`count(*)::int` })
        .from(permitSafetyOfficers)
        .where(eq(permitSafetyOfficers.workforceUserId, userId)),
      'Safety officer on 1 permit',
      'permits as safety officer',
    );
    return lines;
  }

  private async loadManageableUser(userId: string, actor: AuthenticatedUser) {
    const tenantId = requireTenant(actor);
    if (userId === actor.id) {
      throw new BadRequestException('You cannot deactivate or delete your own account');
    }

    const [row] = await this.db
      .select()
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.keycloakUserId, userId),
          eq(tenantUsers.tenantId, tenantId),
          ne(tenantUsers.status, 'archived'),
        ),
      );
    if (!row) {
      throw new NotFoundException('User not found in this organisation');
    }
    if (!canActorManageTargetUser(actor.roles, storedUserRoles(row))) {
      throw new BadRequestException('You cannot manage this user');
    }
    return row;
  }

  private async assertNotLastOwner(tenantId: string, excludeRowId: string) {
    const owners = await this.db
      .select({ id: tenantUsers.id })
      .from(tenantUsers)
      .where(
        and(
          eq(tenantUsers.tenantId, tenantId),
          or(arrayContains(tenantUsers.roles, [TENANT_OWNER_ROLE]), eq(tenantUsers.role, TENANT_OWNER_ROLE)),
          eq(tenantUsers.status, 'active'),
        ),
      );
    const remaining = owners.filter((owner) => owner.id !== excludeRowId);
    if (remaining.length === 0) {
      throw new ConflictException('The organisation must keep at least one active tenant owner');
    }
  }

  private assignedLocationIds(dto: { workLocationId?: string; workLocationIds?: string[]; departmentId?: string }): string[] {
    if (dto.workLocationIds !== undefined) {
      return [...new Set(dto.workLocationIds.map((id) => optionalUuid(id)).filter((id): id is string => Boolean(id)))];
    }
    const one = optionalUuid(dto.workLocationId) ?? optionalUuid(dto.departmentId);
    return one ? [one] : [];
  }

  private async activeLocationIds(tenantId: string): Promise<string[]> {
    const rows = await this.db
      .select({ id: workLocations.id })
      .from(workLocations)
      .where(and(eq(workLocations.tenantId, tenantId), eq(workLocations.status, 'active')));
    return rows.map((row) => row.id);
  }

  private async locationIdsFor(tenantId: string, userId: string): Promise<string[]> {
    const rows = await this.db
      .select({ workLocationId: workLocationMembers.workLocationId })
      .from(workLocationMembers)
      .where(and(eq(workLocationMembers.tenantId, tenantId), eq(workLocationMembers.userId, userId)));
    return rows.map((row) => row.workLocationId);
  }

  private async membershipsByUser(tenantId: string): Promise<Map<string, string[]>> {
    const rows = await this.db
      .select({
        userId: workLocationMembers.userId,
        workLocationId: workLocationMembers.workLocationId,
      })
      .from(workLocationMembers)
      .where(eq(workLocationMembers.tenantId, tenantId));
    const map = new Map<string, string[]>();
    for (const row of rows) {
      const list = map.get(row.userId) ?? [];
      list.push(row.workLocationId);
      map.set(row.userId, list);
    }
    return map;
  }

  private async replaceUserMemberships(
    tenantId: string,
    userId: string,
    locationIds: string[],
    actorId: string,
    roles: readonly string[],
  ) {
    const unique = [...new Set(locationIds)];
    if (unique.length > 0) {
      const rows = await this.db
        .select({ id: workLocations.id, status: workLocations.status })
        .from(workLocations)
        .where(and(eq(workLocations.tenantId, tenantId), inArray(workLocations.id, unique)));
      if (rows.length !== unique.length) {
        throw new BadRequestException('One or more work locations are not in this organisation');
      }
      if (rows.some((row) => row.status === 'archived')) {
        throw new BadRequestException('Archived work locations cannot be assigned');
      }
    }
    const previous = (
      await this.db
        .select({ workLocationId: workLocationMembers.workLocationId })
        .from(workLocationMembers)
        .where(and(eq(workLocationMembers.tenantId, tenantId), eq(workLocationMembers.userId, userId)))
    ).map((row) => row.workLocationId);
    const nextSet = new Set(unique);
    await this.db
      .delete(workLocationMembers)
      .where(and(eq(workLocationMembers.tenantId, tenantId), eq(workLocationMembers.userId, userId)));
    if (unique.length > 0) {
      await this.db.insert(workLocationMembers).values(
        unique.map((workLocationId) => ({
          tenantId,
          workLocationId,
          userId,
          createdBy: actorId,
          updatedBy: actorId,
        })),
      );
    }
    const removed = previous.filter((id) => !nextSet.has(id));
    if (removed.length > 0) {
      await this.db
        .delete(workLocationApprovers)
        .where(
          and(
            eq(workLocationApprovers.tenantId, tenantId),
            eq(workLocationApprovers.userId, userId),
            inArray(workLocationApprovers.workLocationId, removed),
          ),
        );
      await this.db
        .delete(workLocationSafetyOfficers)
        .where(
          and(
            eq(workLocationSafetyOfficers.tenantId, tenantId),
            eq(workLocationSafetyOfficers.userId, userId),
            inArray(workLocationSafetyOfficers.workLocationId, removed),
          ),
        );
    }
    const added = unique.filter((id) => !previous.includes(id));
    await this.grantLocationRoleFlags(tenantId, userId, added, roles, actorId);
  }

  private roleHolder(roles: readonly string[]) {
    return { role: roles[0] ?? '', roles: [...roles] };
  }

  private async grantLocationRoleFlags(
    tenantId: string,
    userId: string,
    locationIds: string[],
    roles: readonly string[],
    actorId: string,
    options: { approver?: boolean; safetyOfficer?: boolean } = {},
  ) {
    if (locationIds.length === 0) return;
    const person = this.roleHolder(roles);
    const addApprover = options.approver ?? userHasStoredRole(person, PERMIT_APPROVER_ROLE);
    const addSafety = options.safetyOfficer ?? userHasStoredRole(person, 'safety-officer');
    if (addApprover && userHasStoredRole(person, PERMIT_APPROVER_ROLE)) {
      await this.db
        .insert(workLocationApprovers)
        .values(
          locationIds.map((workLocationId) => ({
            tenantId,
            workLocationId,
            userId,
            createdBy: actorId,
            updatedBy: actorId,
          })),
        )
        .onConflictDoNothing();
    }
    if (addSafety && userHasStoredRole(person, 'safety-officer')) {
      await this.db
        .insert(workLocationSafetyOfficers)
        .values(
          locationIds.map((workLocationId) => ({
            tenantId,
            workLocationId,
            userId,
            createdBy: actorId,
            updatedBy: actorId,
          })),
        )
        .onConflictDoNothing();
    }
  }

  private async syncLocationRoleFlags(
    tenantId: string,
    userId: string,
    locationIds: string[],
    previousRoles: readonly string[],
    nextRoles: readonly string[],
    actorId: string,
  ) {
    const previous = this.roleHolder(previousRoles);
    const next = this.roleHolder(nextRoles);
    const wasApprover = userHasStoredRole(previous, PERMIT_APPROVER_ROLE);
    const nowApprover = userHasStoredRole(next, PERMIT_APPROVER_ROLE);
    const wasSafety = userHasStoredRole(previous, 'safety-officer');
    const nowSafety = userHasStoredRole(next, 'safety-officer');
    if (wasApprover && !nowApprover) {
      await this.db
        .delete(workLocationApprovers)
        .where(and(eq(workLocationApprovers.tenantId, tenantId), eq(workLocationApprovers.userId, userId)));
    }
    if (wasSafety && !nowSafety) {
      await this.db
        .delete(workLocationSafetyOfficers)
        .where(and(eq(workLocationSafetyOfficers.tenantId, tenantId), eq(workLocationSafetyOfficers.userId, userId)));
    }
    if (!wasApprover && nowApprover) {
      await this.grantLocationRoleFlags(tenantId, userId, locationIds, nextRoles, actorId, {
        approver: true,
        safetyOfficer: false,
      });
    }
    if (!wasSafety && nowSafety) {
      await this.grantLocationRoleFlags(tenantId, userId, locationIds, nextRoles, actorId, {
        approver: false,
        safetyOfficer: true,
      });
    }
  }

  private toListItem(row: typeof tenantUsers.$inferSelect, revealPassword = false, workLocationIds?: string[]) {
    const explicit = workLocationIds !== undefined;
    const ids = workLocationIds ?? (row.workLocationId ? [row.workLocationId] : []);
    return {
      id: row.keycloakUserId,
      email: row.email,
      username: row.email,
      name: [row.firstName, row.lastName].filter(Boolean).join(' ') || row.email,
      firstName: row.firstName,
      lastName: row.lastName,
      enabled: row.status === 'active',
      roles: storedUserRoles(row),
      departmentId: row.departmentId,
      workLocationId: explicit ? (ids[0] ?? null) : (ids[0] ?? row.workLocationId ?? row.departmentId),
      workLocationIds: ids,
      phone: row.phone ?? null,
      temporaryPassword: revealPassword ? row.temporaryPassword ?? null : undefined,
    };
  }

  private requireAssignableRoles(
    dto: { role?: string; roles?: string[] },
    actor: AuthenticatedUser,
  ): string[] {
    const roles = normalizeAssignedRoles(dto);
    if (roles.length === 0) {
      throw new BadRequestException('At least one role is required');
    }
    for (const role of roles) {
      if (!canActorAssignRole(actor.roles, role)) {
        throw new BadRequestException('This role cannot be assigned by the current user');
      }
    }
    return roles;
  }
}

function splitPersonName(name: string): { firstName: string; lastName?: string } {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { firstName: parts[0] ?? name.trim() };
  }
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

export function executorKindFor(
  keycloakUserId: string,
  contractorIds: Set<string>,
  agencyIds: Set<string>,
): 'internal' | 'contractor' | 'agency' {
  if (agencyIds.has(keycloakUserId)) {
    return 'agency';
  }
  if (contractorIds.has(keycloakUserId)) {
    return 'contractor';
  }
  return 'internal';
}
