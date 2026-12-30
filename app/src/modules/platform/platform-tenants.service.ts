import { randomBytes, randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, sql } from 'drizzle-orm';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { throwInUse } from '../../common/http/in-use';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { industries, organisations, sites, tenantInvites, tenantUsers } from '../../database/schema';
import { KeycloakAdminService } from '../../infrastructure/keycloak/keycloak-admin.service';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { PasswordResetService } from '../auth/password-reset.service';
import { AuditService } from '../logging/audit.service';
import { CreateTenantDto, IndustryNameDto, UpdateTenantDto } from './dto/create-tenant.dto';
import { defaultSiteLabel, formatOrganisationAddress } from './tenant-site';
import { ensureDefaultApprovalWorkflow } from '../approval/ensure-default-workflow';
import { ensureDefaultHazards } from '../master-data/default-hazards';
import { copyPlatformDefaults } from './copy-platform-defaults';
import {
  flattenFeatureAccessPatch,
  type PatchFeatureAccessDto,
} from '../organisation/dto/feature-access.dto';
import { FeatureAccessService } from '../organisation/feature-access.service';
import {
  DEFAULT_OWNER_ADMIN_FEATURE_ACCESS,
  DEFAULT_PLATFORM_FEATURE_ACCESS,
  type PlatformFeatureAccess,
} from '../organisation/feature-access';
import { TenantPurgeService } from './tenant-purge.service';
import type { TenantPurgeProgress } from './tenant-purge.constants';

@Injectable()
export class PlatformTenantsService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
    private readonly passwordReset: PasswordResetService,
    private readonly featureAccessService: FeatureAccessService,
    private readonly tenantPurgeService: TenantPurgeService,
  ) {}

  getFeatureAccess(organisationId: string) {
    return this.featureAccessService.getPlatformAccess(organisationId);
  }

  async saveFeatureAccess(organisationId: string, dto: PatchFeatureAccessDto, actor: AuthenticatedUser) {
    const org = await this.getManagedOrganisation(organisationId);
    this.assertTenantMutable(org.status);
    return this.featureAccessService.savePlatformAccess(
      organisationId,
      flattenFeatureAccessPatch(dto) as Partial<PlatformFeatureAccess>,
      actor,
    );
  }

  async listTenants() {
    const orgs = await this.db
      .select({
        id: organisations.id,
        tenantId: organisations.tenantId,
        name: organisations.name,
        ownerEmail: organisations.ownerEmail,
        status: organisations.status,
        purgeProgress: organisations.purgeProgress,
        createdAt: organisations.createdAt,
        about: organisations.about,
        industryId: organisations.industryId,
        industryName: industries.name,
        addressLine1: organisations.addressLine1,
        addressLine2: organisations.addressLine2,
        addressState: organisations.addressState,
        addressCountry: organisations.addressCountry,
        addressPin: organisations.addressPin,
      })
      .from(organisations)
      .innerJoin(industries, eq(organisations.industryId, industries.id))
      .orderBy(desc(organisations.createdAt));
    const invites = await this.db.select().from(tenantInvites);
    const inviteByOrg = new Map<(typeof invites)[number]['organisationId'], (typeof invites)[number]>();
    for (const invite of invites) {
      const current = inviteByOrg.get(invite.organisationId);
      if (!current || invite.createdAt > current.createdAt) {
        inviteByOrg.set(invite.organisationId, invite);
      }
    }

    return orgs.map((org) => ({
      ...org,
      purgeProgress: (org.purgeProgress ?? null) as TenantPurgeProgress | null,
      inviteStatus: inviteByOrg.get(org.id)?.status ?? null,
    }));
  }

  async getInviteByToken(token: string) {
    const [invite] = await this.db
      .select({
        status: tenantInvites.status,
        ownerEmail: tenantInvites.ownerEmail,
        organisationName: organisations.name,
        organisationStatus: organisations.status,
      })
      .from(tenantInvites)
      .innerJoin(organisations, eq(tenantInvites.organisationId, organisations.id))
      .where(eq(tenantInvites.token, token));
    if (!invite || invite.status === 'cancelled') {
      throw new NotFoundException('Invite not found');
    }
    if (invite.organisationStatus === 'disabled') {
      throw new ForbiddenException('This organisation is disabled');
    }
    if (
      invite.organisationStatus === 'deleting' ||
      invite.organisationStatus === 'delete_failed'
    ) {
      throw new ForbiddenException('This organisation is being deleted');
    }
    const { organisationStatus: _organisationStatus, ...publicInvite } = invite;
    return publicInvite;
  }

  async acceptInvite(token: string, user: AuthenticatedUser) {
    const [invite] = await this.db
      .select()
      .from(tenantInvites)
      .where(eq(tenantInvites.token, token));
    if (!invite || invite.status === 'cancelled') {
      throw new NotFoundException('Invite not found');
    }
    const org = await this.getManagedOrganisation(invite.organisationId);
    if (org.status === 'disabled') {
      throw new ForbiddenException('This organisation is disabled');
    }
    if (org.status === 'deleting' || org.status === 'delete_failed') {
      throw new ForbiddenException('This organisation is being deleted');
    }

    const email = (user.email ?? user.username)?.trim().toLowerCase();
    const invitedEmail = invite.ownerEmail.toLowerCase();
    const isInvitedOwner =
      Boolean(invite.keycloakUserId && user.id === invite.keycloakUserId) ||
      Boolean(email && email === invitedEmail);
    if (!isInvitedOwner) {
      throw new ForbiddenException('Sign in with the invited owner email to accept this invite');
    }
    if (user.tenantId && user.tenantId !== invite.tenantId) {
      throw new ForbiddenException('This invite belongs to a different organisation');
    }

    if (invite.status === 'accepted') {
      return { status: invite.status as string, organisationId: invite.organisationId };
    }

    const [updated] = await this.db
      .update(tenantInvites)
      .set({
        status: 'accepted',
        acceptedAt: new Date(),
        updatedBy: optionalUuid(user.id),
        updatedAt: new Date(),
      })
      .where(eq(tenantInvites.id, invite.id))
      .returning();

    await this.auditService.log({
      action: 'tenant.invite.accepted',
      entityType: 'organisation',
      entityId: invite.organisationId,
      userId: optionalUuid(user.id),
      tenantId: invite.tenantId,
    });

    return { status: updated.status, organisationId: updated.organisationId };
  }

  async createTenant(dto: CreateTenantDto, actor: AuthenticatedUser) {
    const ownerEmail = dto.ownerEmail.trim().toLowerCase();
    const organisationName = dto.organisationName.trim();

    const [existingInvite] = await this.db
      .select({ id: tenantInvites.id })
      .from(tenantInvites)
      .where(
        sql`lower(${tenantInvites.ownerEmail}) = ${ownerEmail} AND ${tenantInvites.status} IN ('pending', 'accepted')`,
      );
    if (existingInvite) {
      throw new ConflictException('This email already has a tenant invite');
    }

    const [existingMember] = await this.db
      .select({ id: tenantUsers.id })
      .from(tenantUsers)
      .where(eq(tenantUsers.email, ownerEmail));
    if (existingMember) {
      throw new ConflictException('This email already belongs to an organisation');
    }

    await this.requireIndustry(dto.industryId);

    const leftoverLogin = await this.keycloakAdmin.inspectLoginByEmail(ownerEmail);
    if (leftoverLogin) {
      if (!leftoverLogin.tenantId) {
        throw new ConflictException('A login already exists for this email');
      }
      const [existingOrg] = await this.db
        .select({ id: organisations.id })
        .from(organisations)
        .where(eq(organisations.tenantId, leftoverLogin.tenantId));
      if (existingOrg) {
        throw new ConflictException('A login already exists for this email');
      }
      await this.keycloakAdmin.deleteUserById(leftoverLogin.id);
    }

    const tenantId = randomUUID();
    const token = randomBytes(24).toString('hex');
    const temporaryPassword = randomBytes(12).toString('base64url');

    const keycloakUser = await this.keycloakAdmin.createOrgAdmin({
      email: ownerEmail,
      tenantId,
      firstName: dto.ownerFirstName?.trim(),
      lastName: dto.ownerLastName?.trim(),
      temporaryPassword,
    });

    const actorId = optionalUuid(actor.id);

    let created: { organisation: typeof organisations.$inferSelect; invite: typeof tenantInvites.$inferSelect };
    try {
      created = await this.db.transaction(async (tx) => {
        const [organisation] = await tx
          .insert(organisations)
          .values({
            tenantId,
            name: organisationName,
            ownerEmail,
            about: dto.about?.trim() || null,
            industryId: dto.industryId,
            timezone: 'Asia/Kolkata',
            addressLine1: dto.addressLine1.trim(),
            addressLine2: dto.addressLine2?.trim() || null,
            addressState: dto.state.trim(),
            addressCountry: dto.country.trim(),
            addressPin: dto.pin.trim(),
            platformFeatureAccess: { ...DEFAULT_PLATFORM_FEATURE_ACCESS },
            ownerAdminFeatureAccess: { ...DEFAULT_OWNER_ADMIN_FEATURE_ACCESS },
            createdBy: actorId,
            updatedBy: actorId,
          })
          .returning();

        const site = defaultSiteLabel(organisationName, dto.addressLine1);
        await tx.insert(sites).values({
          tenantId,
          code: site.code,
          name: site.name,
          description: site.name,
          address: formatOrganisationAddress({
            addressLine1: dto.addressLine1,
            addressLine2: dto.addressLine2,
            state: dto.state,
            country: dto.country,
            pin: dto.pin,
          }),
          createdBy: actorId,
          updatedBy: actorId,
        });

        const [invite] = await tx
          .insert(tenantInvites)
          .values({
            tenantId,
            organisationId: organisation.id,
            ownerEmail,
            token,
            status: 'pending',
            keycloakUserId: keycloakUser.id,
            invitedBy: actorId,
            createdBy: actorId,
            updatedBy: actorId,
          })
          .returning();

        await tx.insert(tenantUsers).values({
          tenantId,
          keycloakUserId: keycloakUser.id,
          email: ownerEmail,
          firstName: dto.ownerFirstName?.trim(),
          lastName: dto.ownerLastName?.trim(),
          role: 'tenant-owner',
          roles: ['tenant-owner'],
          temporaryPassword,
          createdBy: actorId,
          updatedBy: actorId,
        });

        await ensureDefaultApprovalWorkflow(tx, tenantId, actorId);
        const catalogueActor = actorId ?? keycloakUser.id;
        await copyPlatformDefaults(tx, tenantId, catalogueActor);
        await ensureDefaultHazards(tx, tenantId, catalogueActor);

        return { organisation, invite };
      });
    } catch (error) {
      // Only roll back the Keycloak login when the DB create failed. Mail failures must not
      // delete the login after the organisation already exists.
      await this.keycloakAdmin.deleteUserById(keycloakUser.id).catch(() => undefined);
      throw error;
    }

    await this.auditService.log({
      action: 'tenant.invited',
      entityType: 'organisation',
      entityId: created.organisation.id,
      userId: actorId,
      tenantId,
      metadata: { ownerEmail },
    });

    const appPublicUrl = (
      this.configService.get<string>('appPublicUrl') ?? 'http://localhost:3000'
    ).replace(/\/$/, '');
    const joinUrl = `${appPublicUrl}/join?token=${created.invite.token}`;
    const ownerName = [dto.ownerFirstName?.trim(), dto.ownerLastName?.trim()].filter(Boolean).join(' ');
    const sendInvitation = dto.sendInvitation !== false;
    let emailSent = false;
    if (sendInvitation) {
      try {
        ({ sent: emailSent } = await this.passwordReset.sendSetPasswordLink({
          keycloakUserId: keycloakUser.id,
          email: ownerEmail,
          kind: 'welcome',
          inviteToken: created.invite.token,
          name: ownerName || undefined,
          organisationName,
        }));
      } catch {
        // Organisation already exists; surface create success with emailSent false.
        emailSent = false;
      }
    }

    return {
      organisation: created.organisation,
      ownerEmail,
      inviteStatus: created.invite.status,
      joinUrl,
      emailSent,
      temporaryPassword,
      signInHint: !sendInvitation
        ? 'Organisation created. Copy the temporary password until the owner sets their own.'
        : emailSent
          ? 'A set-password email was sent. Joining the organisation completes when they set their password. You can also copy the temporary password until they set their own.'
          : 'Organisation created, but the email could not be sent. Copy the temporary password, or use Email set-password link on the tenant page to retry.',
    };
  }

  async updateTenant(id: string, dto: UpdateTenantDto, actor: AuthenticatedUser) {
    const org = await this.getManagedOrganisation(id);
    this.assertTenantMutable(org.status);
    await this.requireIndustry(dto.industryId);
    const actorId = optionalUuid(actor.id);
    const [updated] = await this.db
      .update(organisations)
      .set({
        name: dto.organisationName.trim(),
        about: dto.about?.trim() || null,
        industryId: dto.industryId,
        addressLine1: dto.addressLine1.trim(),
        addressLine2: dto.addressLine2?.trim() || null,
        addressState: dto.state.trim(),
        addressCountry: dto.country.trim(),
        addressPin: dto.pin.trim(),
        updatedBy: actorId,
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, org.id))
      .returning({ id: organisations.id });

    await this.auditService.log({
      action: 'tenant.updated',
      entityType: 'organisation',
      entityId: org.id,
      userId: actorId,
      tenantId: org.tenantId,
    });

    const [row] = (await this.listTenants()).filter((tenant) => tenant.id === updated.id);
    return row;
  }

  async getTenant(id: string) {
    const [row] = (await this.listTenants()).filter((tenant) => tenant.id === id);
    if (!row) {
      throw new NotFoundException('Organisation not found');
    }
    const owner = await this.findOwner(row.tenantId, row.ownerEmail);
    return { ...row, temporaryPassword: owner?.temporaryPassword ?? null };
  }

  async resetOwnerPassword(id: string, actor: AuthenticatedUser) {
    const org = await this.getManagedOrganisation(id);
    this.assertTenantMutable(org.status);
    const owner = await this.findOwner(org.tenantId, org.ownerEmail);
    if (!owner) {
      throw new NotFoundException('Tenant owner was not found');
    }
    const actorId = optionalUuid(actor.id);
    await this.db
      .update(tenantUsers)
      .set({ temporaryPassword: null, updatedBy: actorId, updatedAt: new Date() })
      .where(eq(tenantUsers.id, owner.id));
    const [pendingInvite] = await this.db
      .select({ token: tenantInvites.token })
      .from(tenantInvites)
      .where(
        and(
          eq(tenantInvites.tenantId, org.tenantId),
          eq(tenantInvites.status, 'pending'),
        ),
      );
    const { sent: emailSent } = await this.passwordReset.sendSetPasswordLink({
      keycloakUserId: owner.keycloakUserId,
      email: owner.email,
      kind: pendingInvite ? 'welcome' : 'admin-reset',
      inviteToken: pendingInvite?.token,
      name: [owner.firstName, owner.lastName].filter(Boolean).join(' '),
      organisationName: org.name,
    });
    await this.auditService.log({
      action: 'tenant.owner.password.reset',
      entityType: 'user',
      entityId: owner.keycloakUserId,
      userId: actorId,
      tenantId: org.tenantId,
      metadata: { emailSent },
    });
    const detail = await this.getTenant(org.id);
    return { ...detail, emailSent };
  }

  private async findOwner(tenantId: string, ownerEmail: string | null) {
    if (!ownerEmail) {
      return null;
    }
    const [owner] = await this.db
      .select()
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), sql`lower(${tenantUsers.email}) = ${ownerEmail.toLowerCase()}`));
    return owner ?? null;
  }

  async listIndustries() {
    return this.db.select().from(industries).orderBy(industries.isFallback, industries.name);
  }

  async createIndustry(dto: IndustryNameDto, actor: AuthenticatedUser) {
    const name = dto.name.trim();
    await this.assertIndustryNameFree(name);
    const actorId = optionalUuid(actor.id);
    const [row] = await this.db
      .insert(industries)
      .values({ name, description: dto.description?.trim() || null, isFallback: false, createdBy: actorId, updatedBy: actorId })
      .returning();
    return row;
  }

  async updateIndustry(id: string, dto: IndustryNameDto, actor: AuthenticatedUser) {
    const industry = await this.getIndustry(id);
    const name = dto.name.trim();
    await this.assertIndustryNameFree(name, industry.id);
    const [row] = await this.db
      .update(industries)
      .set({
        name,
        ...(dto.description !== undefined ? { description: dto.description.trim() || null } : {}),
        updatedBy: optionalUuid(actor.id),
        updatedAt: new Date(),
      })
      .where(eq(industries.id, industry.id))
      .returning();
    return row;
  }

  async deleteIndustry(id: string, actor: AuthenticatedUser, force: boolean) {
    const industry = await this.getIndustry(id);
    if (industry.isFallback) {
      throw new BadRequestException('Others is the default industry and cannot be removed');
    }
    const assigned = await this.db
      .select({ name: organisations.name })
      .from(organisations)
      .where(eq(organisations.industryId, industry.id));
    if (assigned.length > 0 && !force) {
      throwInUse(assigned.slice(0, 8).map((row) => `${row.name} uses this industry`));
    }
    const fallback = await this.requireFallback();
    const actorId = optionalUuid(actor.id);
    await this.db.transaction(async (tx) => {
      if (assigned.length > 0) {
        await tx
          .update(organisations)
          .set({ industryId: fallback.id, updatedBy: actorId, updatedAt: new Date() })
          .where(eq(organisations.industryId, industry.id));
      }
      await tx.delete(industries).where(eq(industries.id, industry.id));
    });
    return { id: industry.id, deleted: true };
  }

  async disableTenant(id: string, actor: AuthenticatedUser) {
    return this.setTenantEnabled(id, actor, false);
  }

  async enableTenant(id: string, actor: AuthenticatedUser) {
    return this.setTenantEnabled(id, actor, true);
  }

  async requestTenantPurge(id: string, confirmationName: string, actor: AuthenticatedUser) {
    const org = await this.getManagedOrganisation(id);
    if (org.status === 'deleting') {
      throw new ConflictException('Tenant purge is already in progress');
    }
    if (org.status !== 'disabled' && org.status !== 'delete_failed') {
      throw new ConflictException('Deactivate the tenant before deleting it');
    }
    const expected = org.name.trim();
    const provided = confirmationName.trim();
    if (provided !== expected) {
      throw new BadRequestException('Organisation name does not match');
    }

    const progress = this.tenantPurgeService.queuedProgress();
    await this.db
      .update(organisations)
      .set({
        status: 'deleting',
        purgeProgress: progress,
        updatedBy: optionalUuid(actor.id),
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, org.id));

    await this.auditService.log({
      action: 'tenant.purge_requested',
      entityType: 'organisation',
      entityId: org.id,
      userId: optionalUuid(actor.id),
      metadata: {
        purgedTenantId: org.tenantId,
        organisationName: org.name,
        organisationId: org.id,
      },
    });

    try {
      await this.tenantPurgeService.enqueue({
        organisationId: org.id,
        tenantId: org.tenantId,
        organisationName: org.name,
        actorUserId: actor.id,
      });
    } catch (error) {
      await this.db
        .update(organisations)
        .set({
          status: 'delete_failed',
          purgeProgress: {
            ...progress,
            step: 'failed',
            label: 'Failed',
            error: error instanceof Error ? error.message : 'Failed to queue purge',
            updatedAt: new Date().toISOString(),
          },
          updatedAt: new Date(),
        })
        .where(eq(organisations.id, org.id));
      throw error;
    }

    return {
      id: org.id,
      status: 'deleting' as const,
      purgeProgress: progress,
    };
  }

  private assertTenantMutable(status: string) {
    if (status === 'deleting') {
      throw new ConflictException('Tenant purge is in progress');
    }
    if (status === 'delete_failed') {
      throw new ConflictException('Tenant purge failed; retry purge or contact support');
    }
  }

  private async setTenantEnabled(id: string, actor: AuthenticatedUser, enabled: boolean) {
    const org = await this.getManagedOrganisation(id);
    this.assertTenantMutable(org.status);
    const users = await this.db
      .select({ keycloakUserId: tenantUsers.keycloakUserId })
      .from(tenantUsers)
      .where(eq(tenantUsers.tenantId, org.tenantId));

    for (const user of users) {
      await this.keycloakAdmin.setUserEnabled(user.keycloakUserId, enabled);
    }

    const [updated] = await this.db
      .update(organisations)
      .set({
        status: enabled ? 'active' : 'disabled',
        updatedBy: optionalUuid(actor.id),
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, org.id))
      .returning();

    await this.auditService.log({
      action: enabled ? 'tenant.enabled' : 'tenant.disabled',
      entityType: 'organisation',
      entityId: org.id,
      userId: optionalUuid(actor.id),
      tenantId: org.tenantId,
    });

    return updated;
  }

  private async getManagedOrganisation(id: string) {
    const [org] = await this.db.select().from(organisations).where(eq(organisations.id, id));
    if (!org) {
      throw new NotFoundException('Organisation not found');
    }
    return org;
  }

  private async getIndustry(id: string) {
    const [row] = await this.db.select().from(industries).where(eq(industries.id, id));
    if (!row) {
      throw new NotFoundException('Industry not found');
    }
    return row;
  }

  private async requireIndustry(id: string) {
    const [row] = await this.db.select({ id: industries.id }).from(industries).where(eq(industries.id, id));
    if (!row) {
      throw new BadRequestException('Choose an industry from the list');
    }
    return row;
  }

  private async requireFallback() {
    const [row] = await this.db.select().from(industries).where(eq(industries.isFallback, true));
    if (!row) {
      throw new BadRequestException('Default industry is not configured');
    }
    return row;
  }

  private async assertIndustryNameFree(name: string, exceptId?: string) {
    const [existing] = await this.db
      .select({ id: industries.id })
      .from(industries)
      .where(sql`lower(${industries.name}) = ${name.toLowerCase()}`);
    if (existing && existing.id !== exceptId) {
      throw new ConflictException('An industry with this name already exists');
    }
  }
}
