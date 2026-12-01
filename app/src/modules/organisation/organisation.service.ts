import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { isForeignKeyViolation, throwInUse } from '../../common/http/in-use';
import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { requireTenant } from '../../common/helpers/tenant-context';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import {
  approvalWorkflows,
  departments,
  locations,
  notificationPreferences,
  organisations,
  industries,
  permitTemplates,
  permitTypes,
  plants,
} from '../../database/schema';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditService } from '../logging/audit.service';
import { assertOrganisationLogo, organisationLogoKey, presentOrganisation } from './organisation-logo';
import { UploadedFilePayload } from '../permit/uploaded-file.interface';
import { isApprovalApproverRole } from '../approval/default-workflow';
import {
  applyCurrentWorkflowToLiveStep,
  ensureDefaultApprovalWorkflow,
} from '../approval/ensure-default-workflow';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { CreateOrgEntityDto, UpdateOrgEntityDto } from './dto/org-entity.dto';
import { CreateOrganisationDto, UpdateOrganisationDto } from './dto/organisation.dto';
import { CreatePermitTemplateDto, UpdatePermitTemplateDto } from './dto/permit-template.dto';
import { ensureReferenceTemplates } from './ensure-reference-templates';

type PermitTemplateRow = typeof permitTemplates.$inferSelect;

type OrgStatusTable =
  | typeof plants
  | typeof departments
  | typeof locations
  | typeof approvalWorkflows
  | typeof permitTemplates;

function normalizeCutoff(value: string): string {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(value.trim());
  if (!match) {
    return '16:30';
  }
  return `${match[1].padStart(2, '0')}:${match[2]}`;
}

@Injectable()
export class OrganisationService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly auditService: AuditService,
    private readonly storageService: StorageService,
  ) {}

  async listOrganisations(user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const rows = await this.db.select().from(organisations).where(eq(organisations.tenantId, tenantId));
    return rows.map((row) => presentOrganisation(row));
  }

  async getOrganisation(id: string, user: AuthenticatedUser) {
    return presentOrganisation(await this.requireOrganisation(id, requireTenant(user)));
  }

  async createOrganisation(dto: CreateOrganisationDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const existing = await this.listOrganisations(user);
    if (existing.length > 0) {
      throw new ConflictException('Organisation already registered for tenant');
    }

    const [fallback] = await this.db
      .select({ id: industries.id })
      .from(industries)
      .where(eq(industries.isFallback, true));
    if (!fallback) {
      throw new BadRequestException('Default industry is not configured');
    }

    const [row] = await this.db
      .insert(organisations)
      .values({
        tenantId,
        name: dto.name.trim(),
        legalName: dto.legalName?.trim(),
        registrationNumber: dto.registrationNumber?.trim(),
        industryId: fallback.id,
        timezone: 'Asia/Kolkata',
        createdBy: user.id,
        updatedBy: user.id,
      })
      .returning();

    await this.audit('organisation.created', 'organisation', row.id, user, tenantId);
    await ensureDefaultApprovalWorkflow(this.db, tenantId, optionalUuid(user.id));
    return presentOrganisation(row);
  }

  async updateOrganisation(id: string, dto: UpdateOrganisationDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const [row] = await this.db
      .update(organisations)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.legalName !== undefined ? { legalName: dto.legalName.trim() } : {}),
        ...(dto.registrationNumber !== undefined
          ? { registrationNumber: dto.registrationNumber.trim() }
          : {}),
        ...(dto.timezone !== undefined ? { timezone: dto.timezone.trim() || 'UTC' } : {}),
        ...(dto.maxMultiDayValidityDays !== undefined
          ? { maxMultiDayValidityDays: dto.maxMultiDayValidityDays }
          : {}),
        ...(dto.operationalDayCutoff !== undefined
          ? { operationalDayCutoff: normalizeCutoff(dto.operationalDayCutoff) }
          : {}),
        ...(dto.overtimeApproverRole !== undefined
          ? { overtimeApproverRole: dto.overtimeApproverRole }
          : {}),
        ...(dto.setupProgress !== undefined
          ? {
              setupProgress: {
                skipped: [...new Set(dto.setupProgress.skipped ?? [])],
                lastStep: dto.setupProgress.lastStep,
                ...(dto.setupProgress.completed !== undefined ? { completed: dto.setupProgress.completed } : {}),
                ...(dto.setupProgress.dismissed !== undefined ? { dismissed: dto.setupProgress.dismissed } : {}),
              },
            }
          : {}),
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(and(eq(organisations.id, id), eq(organisations.tenantId, tenantId)))
      .returning();

    if (!row) {
      throw new NotFoundException('Organisation not found');
    }
    await this.audit('organisation.updated', 'organisation', id, user, tenantId);
    return presentOrganisation(row);
  }

  async setLogo(id: string, file: UploadedFilePayload, user: AuthenticatedUser) {
    assertOrganisationLogo(file);
    const tenantId = requireTenant(user);
    const current = await this.requireOrganisation(id, tenantId);
    const contentType = file.mimetype.split(';')[0].trim().toLowerCase();
    const fileName = file.originalname.replace(/[/\\]/g, '').slice(0, 255) || 'logo';
    const key = organisationLogoKey(tenantId);
    await this.storageService.putObject(key, file.buffer, contentType, file.size);
    try {
      const [row] = await this.db
        .update(organisations)
        .set({
          logoStorageKey: key,
          logoContentType: contentType,
          logoFileName: fileName,
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(organisations.id, id), eq(organisations.tenantId, tenantId)))
        .returning();
      await this.audit('organisation.logo-updated', 'organisation', id, user, tenantId);
      return presentOrganisation(row);
    } catch (error) {
      if (!current.logoStorageKey) {
        await this.storageService.deleteObject(key).catch(() => undefined);
      }
      throw error;
    }
  }

  async removeLogo(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const current = await this.requireOrganisation(id, tenantId);
    if (current.logoStorageKey) {
      await this.storageService.deleteObject(current.logoStorageKey).catch(() => undefined);
    }
    const [row] = await this.db
      .update(organisations)
      .set({
        logoStorageKey: null,
        logoContentType: null,
        logoFileName: null,
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(and(eq(organisations.id, id), eq(organisations.tenantId, tenantId)))
      .returning();
    await this.audit('organisation.logo-removed', 'organisation', id, user, tenantId);
    return presentOrganisation(row);
  }

  async readLogo(id: string, user: AuthenticatedUser) {
    const current = await this.requireOrganisation(id, requireTenant(user));
    if (!current.logoStorageKey || !current.logoContentType) {
      throw new NotFoundException('Organisation logo not found');
    }
    return {
      bytes: await this.storageService.getObject(current.logoStorageKey),
      contentType: current.logoContentType,
      fileName: current.logoFileName ?? 'logo',
    };
  }

  async archiveOrganisation(id: string, user: AuthenticatedUser, force = false) {
    const tenantId = requireTenant(user);
    try {
      const [row] = await this.db
        .delete(organisations)
        .where(and(eq(organisations.id, id), eq(organisations.tenantId, tenantId)))
        .returning();
      if (!row) {
        throw new NotFoundException('Organisation not found');
      }
      await this.audit('organisation.deleted', 'organisation', id, user, tenantId);
      return presentOrganisation(row);
    } catch (error) {
      if (!isForeignKeyViolation(error)) {
        throw error;
      }
      if (!force) {
        throwInUse(['Organisation is used on other records']);
      }
      const [row] = await this.db
        .update(organisations)
        .set({ status: 'archived', updatedBy: user.id, updatedAt: new Date() })
        .where(and(eq(organisations.id, id), eq(organisations.tenantId, tenantId)))
        .returning();
      if (!row) {
        throw new NotFoundException('Organisation not found');
      }
      await this.audit('organisation.archived', 'organisation', id, user, tenantId);
      return presentOrganisation(row);
    }
  }

  listPlants(user: AuthenticatedUser, archived = false) {
    return this.listActive(plants, user, archived);
  }

  getPlant(id: string, user: AuthenticatedUser) {
    return this.getActive(plants, id, user);
  }

  createPlant(dto: CreateOrgEntityDto, user: AuthenticatedUser) {
    return this.createEntity(plants, 'plant', user, {
      name: dto.name.trim(),
      code: dto.code?.trim(),
      description: dto.description,
    });
  }

  updatePlant(id: string, dto: UpdateOrgEntityDto, user: AuthenticatedUser) {
    return this.updateEntity(plants, 'plant', id, user, dto);
  }

  archivePlant(id: string, user: AuthenticatedUser, force = false) {
    return this.archiveEntity(plants, 'plant', id, user, force);
  }

  listDepartments(user: AuthenticatedUser, archived = false) {
    return this.listActive(departments, user, archived);
  }

  getDepartment(id: string, user: AuthenticatedUser) {
    return this.getActive(departments, id, user);
  }

  createDepartment(dto: CreateOrgEntityDto, user: AuthenticatedUser) {
    return this.createEntity(departments, 'department', user, {
      name: dto.name.trim(),
      code: dto.code?.trim(),
      description: dto.description,
      plantId: dto.plantId ?? null,
    });
  }

  updateDepartment(id: string, dto: UpdateOrgEntityDto, user: AuthenticatedUser) {
    return this.updateEntity(departments, 'department', id, user, dto);
  }

  archiveDepartment(id: string, user: AuthenticatedUser, force = false) {
    return this.archiveEntity(departments, 'department', id, user, force);
  }

  listLocations(user: AuthenticatedUser, archived = false) {
    return this.listActive(locations, user, archived);
  }

  getLocation(id: string, user: AuthenticatedUser) {
    return this.getActive(locations, id, user);
  }

  createLocation(dto: CreateOrgEntityDto, user: AuthenticatedUser) {
    return this.createEntity(locations, 'location', user, {
      name: dto.name.trim(),
      code: dto.code?.trim(),
      description: dto.description,
      departmentId: dto.departmentId ?? null,
    });
  }

  updateLocation(id: string, dto: UpdateOrgEntityDto, user: AuthenticatedUser) {
    return this.updateEntity(locations, 'location', id, user, dto);
  }

  archiveLocation(id: string, user: AuthenticatedUser, force = false) {
    return this.archiveEntity(locations, 'location', id, user, force);
  }

  listWorkflows(user: AuthenticatedUser, archived = false) {
    return this.listActive(approvalWorkflows, user, archived);
  }

  getWorkflow(id: string, user: AuthenticatedUser) {
    return this.getActive(approvalWorkflows, id, user) as Promise<typeof approvalWorkflows.$inferSelect>;
  }

  createWorkflow(dto: CreateOrgEntityDto, user: AuthenticatedUser) {
    if (!dto.approverRole || !isApprovalApproverRole(dto.approverRole)) {
      throw new BadRequestException('Approver role is required');
    }

    return this.createEntity(approvalWorkflows, 'approval_workflow', user, {
      name: dto.name.trim(),
      code: dto.code?.trim(),
      description: dto.description,
      approverRole: dto.approverRole,
      isCurrent: false,
    });
  }

  async updateWorkflow(id: string, dto: UpdateOrgEntityDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    if (dto.approverRole !== undefined && !isApprovalApproverRole(dto.approverRole)) {
      throw new BadRequestException('Approver role is invalid');
    }

    const existing = await this.getWorkflow(id, user);
    const [row] = await this.db
      .update(approvalWorkflows)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.code !== undefined ? { code: dto.code?.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.approverRole !== undefined ? { approverRole: dto.approverRole } : {}),
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(
        and(eq(approvalWorkflows.id, id), eq(approvalWorkflows.tenantId, tenantId), ne(approvalWorkflows.status, 'archived')),
      )
      .returning();
    if (!row) {
      throw new NotFoundException('Record not found');
    }

    if (row.isCurrent) {
      const stepId = await applyCurrentWorkflowToLiveStep(this.db, tenantId, optionalUuid(user.id), {
        name: row.name,
        approverRole: row.approverRole ?? existing.approverRole ?? 'permit-approver',
        workflowStepId: row.workflowStepId,
      });
      if (stepId !== row.workflowStepId) {
        await this.db
          .update(approvalWorkflows)
          .set({ workflowStepId: stepId, updatedBy: user.id, updatedAt: new Date() })
          .where(eq(approvalWorkflows.id, row.id));
        row.workflowStepId = stepId;
      }
    }

    await this.audit('approval_workflow.updated', 'approval_workflow', id, user, tenantId);
    return row;
  }

  async activateWorkflow(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const workflow = await this.getWorkflow(id, user);
    const approverRole = workflow.approverRole;
    if (!approverRole || !isApprovalApproverRole(approverRole)) {
      throw new BadRequestException('Approver role is required before activating this workflow');
    }

    const stepId = await this.db.transaction(async (tx) => {
      await tx
        .update(approvalWorkflows)
        .set({ isCurrent: false, updatedBy: user.id, updatedAt: new Date() })
        .where(and(eq(approvalWorkflows.tenantId, tenantId), ne(approvalWorkflows.status, 'archived')));

      const liveStepId = await applyCurrentWorkflowToLiveStep(tx, tenantId, optionalUuid(user.id), {
        name: workflow.name,
        approverRole,
        workflowStepId: workflow.workflowStepId,
      });

      const [updated] = await tx
        .update(approvalWorkflows)
        .set({
          isCurrent: true,
          workflowStepId: liveStepId,
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(approvalWorkflows.id, id), eq(approvalWorkflows.tenantId, tenantId)))
        .returning();

      return { liveStepId, updated };
    });

    await this.audit('approval_workflow.activated', 'approval_workflow', id, user, tenantId);
    return stepId.updated;
  }

  async archiveWorkflow(id: string, user: AuthenticatedUser, force = false) {
    const workflow = await this.getWorkflow(id, user);
    if (workflow.isCurrent) {
      throw new ConflictException('Activate another workflow before archiving the current one');
    }
    return this.archiveEntity(approvalWorkflows, 'approval_workflow', id, user, force);
  }

  async listTemplates(user: AuthenticatedUser) {
    return (await this.listActive(permitTemplates, user)) as PermitTemplateRow[];
  }

  async getTemplate(id: string, user: AuthenticatedUser) {
    return (await this.getActive(permitTemplates, id, user)) as PermitTemplateRow;
  }

  async createTemplate(dto: CreatePermitTemplateDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    return this.createEntity(permitTemplates, 'permit_template', user, {
      name: dto.name.trim(),
      code: dto.code?.trim() || null,
      description: dto.description,
      status: 'draft',
      permitTypeIds: dto.appliesToAllTypes ? [] : ((await this.tenantPermitTypeIds(dto.permitTypeIds, tenantId)) ?? []),
      appliesToAllTypes: dto.appliesToAllTypes ?? false,
      config: dto.config ?? { kind: 'check-sheet', sections: [] },
    });
  }

  async updateTemplate(id: string, dto: UpdatePermitTemplateDto, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    // An "all types" template keeps no per-type links; they would be stale the moment a type is added.
    const permitTypeIds = dto.appliesToAllTypes ? [] : await this.tenantPermitTypeIds(dto.permitTypeIds, tenantId);
    let row: PermitTemplateRow | undefined;
    try {
      [row] = await this.db
        .update(permitTemplates)
        .set({
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.code !== undefined ? { code: dto.code.trim() || null } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(permitTypeIds !== undefined ? { permitTypeIds } : {}),
          ...(dto.appliesToAllTypes !== undefined ? { appliesToAllTypes: dto.appliesToAllTypes } : {}),
          ...(dto.config !== undefined ? { config: { ...dto.config } } : {}),
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(permitTemplates.id, id),
            eq(permitTemplates.tenantId, tenantId),
            ne(permitTemplates.status, 'archived'),
          ),
        )
        .returning();
    } catch (error) {
      if (error instanceof Error && error.message.includes('unique')) {
        throw new ConflictException('Duplicate code within tenant');
      }
      throw error;
    }
    if (!row) {
      throw new NotFoundException('Record not found');
    }
    await this.audit('permit_template.updated', 'permit_template', id, user, tenantId);
    return row;
  }

  /** Copies a template as a new draft, so a variant can be edited without touching the original. */
  async duplicateTemplate(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const source = await this.getTemplate(id, user);
    const taken = new Set(
      (
        await this.db
          .select({ code: permitTemplates.code })
          .from(permitTemplates)
          .where(eq(permitTemplates.tenantId, tenantId))
      ).map((row) => row.code),
    );
    let code: string | null = null;
    if (source.code) {
      for (let n = 1; code === null || taken.has(code); n++) {
        code = `${source.code}-COPY${n > 1 ? `-${n}` : ''}`.slice(0, 64);
      }
    }
    return this.createEntity(permitTemplates, 'permit_template', user, {
      name: `${source.name} (copy)`.slice(0, 255),
      code,
      description: source.description,
      status: 'draft',
      permitTypeIds: source.permitTypeIds,
      appliesToAllTypes: source.appliesToAllTypes,
      config: source.config,
    });
  }

  /**
   * Adds the reference permit and check sheet templates this tenant does not have yet (matched by code).
   * A deleted (archived) one is restored: the code stays taken, and the list no longer shows it.
   */
  async importReferenceTemplates(user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const result = await ensureReferenceTemplates(this.db, tenantId, user.id);
    if (result.created + result.relinked > 0) {
      await this.audit('permit_template.reference-imported', 'permit_template', tenantId, user, tenantId);
    }
    return result;
  }

  /** Validates that the permit types belong to this tenant; undefined means "leave unchanged". */
  private async tenantPermitTypeIds(ids: string[] | undefined, tenantId: string) {
    if (ids === undefined) return undefined;
    const unique = [...new Set(ids)];
    if (unique.length === 0) return [];
    const rows = await this.db
      .select({ id: permitTypes.id })
      .from(permitTypes)
      .where(and(eq(permitTypes.tenantId, tenantId), inArray(permitTypes.id, unique)));
    if (rows.length !== unique.length) {
      throw new BadRequestException('One or more permit types were not found');
    }
    return unique;
  }

  archiveTemplate(id: string, user: AuthenticatedUser, force = false) {
    return this.archiveEntity(permitTemplates, 'permit_template', id, user, force);
  }

  listNotificationPreferences(user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    return this.db
      .select()
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.tenantId, tenantId),
          ne(notificationPreferences.status, 'archived'),
        ),
      );
  }

  async getNotificationPreference(id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const [row] = await this.db
      .select()
      .from(notificationPreferences)
      .where(
        and(
          eq(notificationPreferences.id, id),
          eq(notificationPreferences.tenantId, tenantId),
          ne(notificationPreferences.status, 'archived'),
        ),
      );
    if (!row) {
      throw new NotFoundException('Notification preference not found');
    }
    return row;
  }

  async createNotificationPreference(
    dto: { name: string; channel?: string; eventType?: string; enabled?: boolean },
    user: AuthenticatedUser,
  ) {
    const tenantId = requireTenant(user);
    const [row] = await this.db
      .insert(notificationPreferences)
      .values({
        tenantId,
        name: dto.name.trim(),
        channel: dto.channel,
        eventType: dto.eventType,
        enabled: dto.enabled ?? true,
        createdBy: user.id,
        updatedBy: user.id,
      })
      .returning();
    await this.audit('notification_preference.created', 'notification_preference', row.id, user, tenantId);
    return row;
  }

  async updateNotificationPreference(
    id: string,
    dto: { name?: string; channel?: string; eventType?: string; enabled?: boolean },
    user: AuthenticatedUser,
  ) {
    const tenantId = requireTenant(user);
    const [row] = await this.db
      .update(notificationPreferences)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.channel !== undefined ? { channel: dto.channel } : {}),
        ...(dto.eventType !== undefined ? { eventType: dto.eventType } : {}),
        ...(dto.enabled !== undefined ? { enabled: dto.enabled } : {}),
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(and(eq(notificationPreferences.id, id), eq(notificationPreferences.tenantId, tenantId)))
      .returning();
    if (!row) {
      throw new NotFoundException('Notification preference not found');
    }
    await this.audit('notification_preference.updated', 'notification_preference', id, user, tenantId);
    return row;
  }

  async archiveNotificationPreference(id: string, user: AuthenticatedUser, force = false) {
    const tenantId = requireTenant(user);
    try {
      const [row] = await this.db
        .delete(notificationPreferences)
        .where(and(eq(notificationPreferences.id, id), eq(notificationPreferences.tenantId, tenantId)))
        .returning();
      if (!row) {
        throw new NotFoundException('Notification preference not found');
      }
      await this.audit('notification_preference.deleted', 'notification_preference', id, user, tenantId);
      return row;
    } catch (error) {
      if (!isForeignKeyViolation(error)) {
        throw error;
      }
      if (!force) {
        throwInUse(['Notification preference is used on other records']);
      }
      const [row] = await this.db
        .update(notificationPreferences)
        .set({ status: 'archived', updatedBy: user.id, updatedAt: new Date() })
        .where(and(eq(notificationPreferences.id, id), eq(notificationPreferences.tenantId, tenantId)))
        .returning();
      if (!row) {
        throw new NotFoundException('Notification preference not found');
      }
      await this.audit('notification_preference.archived', 'notification_preference', id, user, tenantId);
      return row;
    }
  }

  /** Live records, or with `archived` only the archived ones (newest first) so they can still be looked up. */
  private async listActive(table: OrgStatusTable, user: AuthenticatedUser, archived = false) {
    const tenantId = requireTenant(user);
    if (archived) {
      return this.db
        .select()
        .from(table)
        .where(and(eq(table.tenantId, tenantId), eq(table.status, 'archived')))
        .orderBy(desc(table.updatedAt));
    }
    return this.db
      .select()
      .from(table)
      .where(and(eq(table.tenantId, tenantId), ne(table.status, 'archived')));
  }

  private async getActive(table: OrgStatusTable, id: string, user: AuthenticatedUser) {
    const tenantId = requireTenant(user);
    const [row] = await this.db
      .select()
      .from(table)
      .where(and(eq(table.id, id), eq(table.tenantId, tenantId), ne(table.status, 'archived')));
    if (!row) {
      throw new NotFoundException('Record not found');
    }
    return row;
  }

  private async createEntity(
    table: OrgStatusTable,
    entityType: string,
    user: AuthenticatedUser,
    values: Record<string, unknown>,
  ) {
    const tenantId = requireTenant(user);
    try {
      const [row] = await this.db
        .insert(table)
        .values({ tenantId, ...values, createdBy: user.id, updatedBy: user.id } as never)
        .returning();
      await this.audit(`${entityType}.created`, entityType, String(row.id), user, tenantId);
      return row;
    } catch (error) {
      if (error instanceof Error && error.message.includes('unique')) {
        throw new ConflictException('Duplicate code within tenant');
      }
      throw error;
    }
  }

  private async updateEntity(
    table: OrgStatusTable,
    entityType: string,
    id: string,
    user: AuthenticatedUser,
    dto: UpdateOrgEntityDto,
  ) {
    const tenantId = requireTenant(user);
    const [row] = await this.db
      .update(table)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.code !== undefined ? { code: dto.code?.trim() } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.plantId !== undefined ? { plantId: dto.plantId ?? null } : {}),
        ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId ?? null } : {}),
        ...(dto.status !== undefined ? { status: dto.status } : {}),
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(and(eq(table.id, id), eq(table.tenantId, tenantId), ne(table.status, 'archived')))
      .returning();
    if (!row) {
      throw new NotFoundException('Record not found');
    }
    await this.audit(`${entityType}.updated`, entityType, id, user, tenantId);
    return row;
  }

  private async archiveEntity(
    table: OrgStatusTable,
    entityType: string,
    id: string,
    user: AuthenticatedUser,
    force = false,
  ) {
    const tenantId = requireTenant(user);
    try {
      const [row] = await this.db.delete(table).where(and(eq(table.id, id), eq(table.tenantId, tenantId))).returning();
      if (!row) {
        throw new NotFoundException('Record not found');
      }
      await this.audit(`${entityType}.deleted`, entityType, id, user, tenantId);
      return row;
    } catch (error) {
      if (!isForeignKeyViolation(error)) {
        throw error;
      }
      if (!force) {
        throwInUse([`${entityType.replace(/_/g, ' ')} is used on other records`]);
      }
      const [row] = await this.db
        .update(table)
        .set({ status: 'archived', updatedBy: user.id, updatedAt: new Date() })
        .where(and(eq(table.id, id), eq(table.tenantId, tenantId)))
        .returning();
      if (!row) {
        throw new NotFoundException('Record not found');
      }
      await this.audit(`${entityType}.archived`, entityType, id, user, tenantId);
      return row;
    }
  }

  private async requireOrganisation(id: string, tenantId: string) {
    const [row] = await this.db
      .select()
      .from(organisations)
      .where(and(eq(organisations.id, id), eq(organisations.tenantId, tenantId)));
    if (!row) {
      throw new NotFoundException('Organisation not found');
    }
    return row;
  }

  private async audit(
    action: string,
    entityType: string,
    entityId: string,
    user: AuthenticatedUser,
    tenantId: string,
  ) {
    await this.auditService.log({
      action,
      entityType,
      entityId,
      userId: user.id,
      tenantId,
    });
  }
}
