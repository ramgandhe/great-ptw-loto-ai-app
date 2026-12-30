import {
  BadRequestException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ConflictException,
  forwardRef,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, inArray, isNotNull, isNull, ne, sql } from 'drizzle-orm';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { generatePermitReference } from '../../database/permit-reference';
import {
  approvalHistory,
  permitAttachments,
  permitDrafts,
  permitExecutors,
  permitRecordedCrew,
  permitHazards,
  hazardCatalogueRequests,
  permitPpe,
  permitLototo,
  permitLototoCrew,
  permitLototoExtraPoints,
  permitLototoInstances,
  permitLototoStepNa,
  permitLototoVerifiers,
  permitLototoVerificationRuns,
  permitAssets,
  permitGasTesting,
  permitViewers,
  permitSafetyOfficers,
  permits,
  permitTemplates,
  permitTemplateAssets,
  permitTemplateSafetyOfficers,
  organisations,
  lototoProcedureLockoutPoints,
  lototoProcedures,
  isolationCertificates,
  isolationCertificatePermits,
  lockboxCrewLocks,
  gasTestingCatalogue,
  assets,
  siteMembers,
  sites,
  workLocations,
  workLocationHazards,
  workLocationLototoProcedures,
  assetHazards,
  assetLototoProcedures,
  hazardCategories,
  hazardPpe,
  incidentArchive,
  incidentClosures,
  incidentEvidence,
  incidentPermits,
  incidentVerifications,
  incidents,
  investigationHistory,
  investigations,
  permitTypes,
  revalidationHistory,
  tenantUsers,
} from '../../database/schema';
import { allowedEnergyCodes } from '../lototo/energy-source-codes';
import { cancelDraftCertificatesForPermit } from '../lototo/issue-permit-certificates';
import { hazardFitsPermitType } from '../master-data/default-hazards';
import { limitIsLooser, mergeGasLimits } from '../master-data/gas-test-defaults';
import { GasTestingService } from '../master-data/gas-testing.service';
import { descendantIds } from '../place/place-rules';
import { linkedPpeIds, placeHazardPlan } from '../place/place-hazard-plan';
import { placeLototoPlan } from '../place/place-lototo-plan';
import { loadLototoOptions } from '../lototo/lototo-options';
import {
  assertSiteSafetyEditAllowed,
  assertTemplateCopyUnchanged,
  assertTemplateSafetyOfficersKept,
  TEMPLATE_COPY_LOCK,
  isSiteSafetyEditExempt,
  type SiteSafetyBaseline,
  type SiteSafetyState,
} from './site-safety-edit';
import { MailService } from '../../infrastructure/mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { KeycloakAdminService } from '../../infrastructure/keycloak/keycloak-admin.service';
import {
  holderNextWork,
  holderStageLabel,
  nextDistinctHandoff,
  parseDraftHolder,
  returnDistinctHandoff,
  type DraftHolder,
} from './permit-draft-handoff';
import {
  collectHandoffLeavingErrors,
  handoffLeavingStages,
} from './permit-handoff-ready';
import { isAssignedSafetyOfficer } from './permit-access';
import { isTenantPrivileged } from '../../common/constants/tenant-roles';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditService } from '../logging/audit.service';
import { ApprovalHistoryService } from '../approval/approval-history.service';
import { SimopsService } from '../simops/simops.service';
import { NotificationService } from '../approval/notification.service';
import { WorkflowEngineService } from '../approval/workflow-engine.service';
import { CreatePermitDto } from './dto/create-permit.dto';
import { RenewPermitDto } from './dto/renew-permit.dto';
import { SaveDraftDto, StageAnswersDto, SubmitPermitDto } from './dto/save-draft.dto';
import { UpdatePermitDto } from './dto/update-permit.dto';
import { isEditablePermitStatus, isSubmittablePermitStatus } from './permit.constants';
import {
  assertDraftUpdateAllowed,
  assertPeopleReassignAllowed,
  assertPermitSegregationOfDuties,
  assertPermitCreateAllowed,
  assertPermitSubmitAllowed,
  sanitizeCreatePermitDto,
  sanitizeDraftUpdateDto,
  draftPeople,
  isAssignedExecutor,
} from './permit-collaboration';
import type { PermitLototoDto } from './dto/permit-relations.dto';
import { ReassignPermitPeopleDto } from './dto/reassign-permit-people.dto';
import { assertLototoWritable, isLototoFrozen } from './permit-lototo-freeze';
import { assertPermitVisible, visiblePermitFilter } from './permit-access';
import {
  PERMIT_CREATE_ROLES,
  PERMIT_EXECUTOR_DRAFT_ROLES,
} from './permit.constants';
import { CacheService } from '../../infrastructure/redis/cache.service';
import { PermitCacheService } from './permit-cache.service';
import { PermitLogService } from './permit-log.service';
import { PermitValidationService } from './permit-validation.service';
import { resetStageAnswers } from './stage-reset';
import {
  buildMultiDaySummary,
  type MultiDaySummary,
} from '../revalidation/multi-day-summary';
import { multiDayScheduleErrors } from '../revalidation/multi-day-schedule-rules';
import { resolveMultiDayTenantSettings } from '../revalidation/multi-day-settings';

export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export const REVISION_CONFLICT_CODE = 'PERMIT_REVISION_CONFLICT';

/** Refuses a save or submit made against an older copy of the permit (HTTP 409). */
function assertExpectedRevision(detail: PermitDetail, expectedRevision: number): void {
  if (detail.permit.draftRevision !== expectedRevision) {
    // `error` and `details` are what GlobalExceptionFilter passes to the client as code and details.
    throw new ConflictException({
      error: REVISION_CONFLICT_CODE,
      message: 'This permit changed since you opened it. Your changes are still here.',
      details: { currentRevision: detail.permit.draftRevision },
    });
  }
}

/** Refuses a final approval or closure while that stage's required form answers are empty. */
export function assertStageAnswered(missing: string[], action: 'approving' | 'closing'): void {
  if (missing.length) {
    throw new BadRequestException({
      error: 'STAGE_ANSWERS_MISSING',
      message: `Complete these before ${action}: ${missing.join('; ')}`,
      details: { missing },
    });
  }
}

export type PermitLototoDetail = {
  id: string;
  procedureId: string;
  procedureVersionId: string;
  frozenAt: Date | null;
  extraPoints: (typeof permitLototoExtraPoints.$inferSelect)[];
  stepNa: Array<{
    basePointId: string | null;
    extraPointId: string | null;
    extraPointCode: string | null;
    reason: string;
  }>;
  crew: Array<{ workforceUserId: string }>;
  verifiers: Array<{ workforceUserId: string }>;
  certificateId: string | null;
  isolationTitle: string | null;
  verification: Array<{
    phase: string;
    result: string | null;
    signedName: string | null;
    verifiedAt: Date | null;
  }>;
};

export interface PermitDetail {
  permit: typeof permits.$inferSelect;
  draft: typeof permitDrafts.$inferSelect | null;
  hazards: (typeof permitHazards.$inferSelect)[];
  ppe: (typeof permitPpe.$inferSelect)[];
  lototo: PermitLototoDetail[];
  isolationCertificates: Array<{
    id: string;
    certificateNumber: string;
    title: string;
    status: string;
  }>;
  gasTesting: (typeof permitGasTesting.$inferSelect)[];
  assets: (typeof permitAssets.$inferSelect)[];
  executors: (typeof permitExecutors.$inferSelect)[];
  recordedCrew: (typeof permitRecordedCrew.$inferSelect)[];
  viewers: (typeof permitViewers.$inferSelect)[];
  safetyOfficers: (typeof permitSafetyOfficers.$inferSelect)[];
  attachments: (typeof permitAttachments.$inferSelect)[];
  /** Derived multi-day classification + policy (Slice A8). */
  multiDay: MultiDaySummary;
  /** True when this permit has been approved, even if a later resubmit cleared approvedAt. */
  previouslyApproved?: boolean;
}

@Injectable()
export class PermitService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly validationService: PermitValidationService,
    private readonly auditService: AuditService,
    private readonly permitCacheService: PermitCacheService,
    private readonly permitLogService: PermitLogService,
    @Inject(forwardRef(() => WorkflowEngineService))
    private readonly workflowEngine: WorkflowEngineService,
    @Inject(forwardRef(() => ApprovalHistoryService))
    private readonly approvalHistoryService: ApprovalHistoryService,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    @Inject(forwardRef(() => NotificationService))
    private readonly approvalNotifications: NotificationService,
    @Inject(forwardRef(() => SimopsService))
    private readonly simopsService: SimopsService,
    // Optional so specs that build the service by hand need not provide storage.
    @Optional() private readonly storageService?: StorageService,
    @Optional() private readonly notificationsService?: NotificationsService,
    @Optional() private readonly gasTestingService?: GasTestingService,
    @Optional() private readonly cacheService?: CacheService,
    @Optional() private readonly keycloakAdmin?: KeycloakAdminService,
  ) {}

  async create(rawDto: CreatePermitDto, user: AuthenticatedUser): Promise<PermitDetail> {
    assertPermitCreateAllowed(user);
    const dto = sanitizeCreatePermitDto(user, rawDto);
    const tenantId = this.requireTenant(user);
    await this.assertMultiDayScheduleOrThrow(
      tenantId,
      dto.plannedStartAt,
      dto.plannedEndAt,
      dto.isMultiDay,
    );
    const created = await this.db.transaction(async (tx) => {
      const place =
        dto.siteId || dto.workLocationId
          ? await this.resolvePermitPlace(tx, tenantId, user, dto.siteId ?? null, dto.workLocationId ?? null)
          : { siteId: null, workLocationId: null, placePath: null };
      const [permit] = await tx
        .insert(permits)
        .values({
          tenantId,
          formResponses: [],
          status: 'draft',
          permitTypeId: dto.permitTypeId,
          title: dto.title,
          workScope: dto.workScope,
          siteNotes: dto.siteNotes?.trim() || null,
          emergencyPhone: dto.emergencyPhone?.trim() || null,
          emergencyContactName: dto.emergencyContactName?.trim() || null,
          plantId: dto.plantId,
          departmentId: dto.departmentId,
          locationId: dto.locationId,
          workstationId: dto.workstationId,
          machineryId: dto.machineryId,
          siteId: place.siteId,
          workLocationId: place.workLocationId,
          exactSpot: dto.exactSpot?.trim() || null,
          placePath: place.placePath,
          lototoRequired: dto.lototoRequired ?? false,
          gasTestingRequired: dto.gasTestingRequired ?? false,
          plannedStartAt: dto.plannedStartAt,
          plannedEndAt: dto.plannedEndAt,
          createdBy: user.id,
          updatedBy: user.id,
          draftHolder: 'receiver',
          draftHeldBy: user.id,
          receiverSiteVisited: dto.receiverSiteVisited ?? false,
          executorSiteVisited: dto.executorSiteVisited ?? false,
          safetyOfficerSiteVisited: dto.safetyOfficerSiteVisited ?? false,
        })
        .returning();

      const [draft] = await tx
        .insert(permitDrafts)
        .values({
          permitId: permit.id,
          currentStep: dto.currentStep ?? 0,
          formSnapshot: dto.formSnapshot,
          createdBy: user.id,
          updatedBy: user.id,
        })
        .returning();

      if (dto.assetIds?.length) {
        await this.replacePermitAssets(tx, permit.id, user.id, tenantId, place.siteId, dto.assetIds);
      }

      // Site Safety Partial/Full is enforced at handoff/submit, not on create/draft save.

      if (dto.permitTemplateId) {
        const bound = await this.loadDetail(tx, permit.id, tenantId);
        const templateBind = await this.lockSourceTemplate(tx, tenantId, dto.permitTemplateId, dto, bound);
        await tx
          .update(permits)
          .set({
            sourcePermitTemplateId: templateBind.templateId,
            templateSafetyOfficerIds: templateBind.officerIds,
          })
          .where(eq(permits.id, permit.id));
      }

      await this.insertRelations(
        tx,
        permit.id,
        user.id,
        tenantId,
        dto.machineryId,
        {
          workstationId: dto.workstationId,
          workLocationId: place.workLocationId,
          assetIds: dto.assetIds,
        },
        dto,
        user,
      );

      await this.auditService.log({
        action: 'permit.created',
        entityType: 'permit',
        entityId: permit.id,
        userId: user.id,
        tenantId,
        metadata: { status: 'draft' },
      });

      this.permitLogService.logEvent({
        action: 'permit.created',
        permitId: permit.id,
        tenantId,
        userId: user.id,
        metadata: { status: 'draft' },
      });

      await this.permitCacheService.invalidateTenant(tenantId);

      const newHazardRequestIds = dto.hazards
        ? await this.syncHazardCatalogueRequests(tx, permit.id, user)
        : [];
      const detail = await this.loadDetail(tx, permit.id, tenantId);
      return { detail: { ...detail, draft }, newHazardRequestIds };
    });
    await this.notifyHazardCatalogueRequests(created.detail.permit, user, created.newHazardRequestIds);
    return created.detail;
  }

  async findAll(
    user: AuthenticatedUser,
    status?: string,
    siteId?: string,
    workLocationId?: string,
  ): Promise<Array<(typeof permits.$inferSelect) & { executorIds: string[] }>> {
    const tenantId = this.requireTenant(user);

    const listKey = `${tenantId}:${user.id}:${siteId ?? ''}:${workLocationId ?? ''}`;
    const cached = await this.permitCacheService.getPermitList<(typeof permits.$inferSelect)[]>(
      listKey,
      status,
    );
    if (cached) {
      return this.withExecutorIds(cached);
    }

    const conditions = [eq(permits.tenantId, tenantId)];
    if (status) {
      conditions.push(eq(permits.status, status));
    }
    if (siteId) {
      conditions.push(eq(permits.siteId, siteId));
    }
    if (workLocationId) {
      const locations = await this.db
        .select({ id: workLocations.id, parentId: workLocations.parentId })
        .from(workLocations)
        .where(eq(workLocations.tenantId, tenantId));
      const parentOf = new Map(locations.map((row) => [row.id, row.parentId]));
      const ids = [workLocationId, ...descendantIds(workLocationId, parentOf)];
      conditions.push(inArray(permits.workLocationId, ids));
    }

    const visibility = await visiblePermitFilter(this.db, user, tenantId);
    if (visibility) {
      conditions.push(visibility);
    }

    const isExecutorOnly =
      PERMIT_EXECUTOR_DRAFT_ROLES.some((role) => user.roles.includes(role)) &&
      !PERMIT_CREATE_ROLES.some((role) => user.roles.includes(role));

    let results: (typeof permits.$inferSelect)[];

    if (isExecutorOnly && status === 'draft') {
      const rows = await this.db
        .select({ permit: permits })
        .from(permits)
        .innerJoin(permitExecutors, eq(permitExecutors.permitId, permits.id))
        .where(
          and(
            eq(permits.tenantId, tenantId),
            eq(permits.status, 'draft'),
            eq(permitExecutors.workforceUserId, user.id),
          ),
        )
        .orderBy(desc(permits.updatedAt));
      results = rows.map((row) => row.permit);
    } else {
      results = await this.db
        .select()
        .from(permits)
        .where(and(...conditions))
        .orderBy(desc(permits.createdAt));
    }

    await this.permitCacheService.setPermitList(listKey, status, results);
    return this.withExecutorIds(results);
  }

  private async withExecutorIds(rows: (typeof permits.$inferSelect)[]) {
    if (rows.length === 0) {
      return this.attachLototoRestored(rows.map((permit) => ({ ...permit, executorIds: [] as string[] })));
    }
    const links = await this.db
      .select({
        permitId: permitExecutors.permitId,
        workforceUserId: permitExecutors.workforceUserId,
      })
      .from(permitExecutors)
      .where(inArray(permitExecutors.permitId, rows.map((row) => row.id)));
    const byPermit = new Map<string, string[]>();
    for (const link of links) {
      const list = byPermit.get(link.permitId) ?? [];
      list.push(link.workforceUserId);
      byPermit.set(link.permitId, list);
    }
    const withExecutors = rows.map((permit) => ({ ...permit, executorIds: byPermit.get(permit.id) ?? [] }));
    return this.attachLototoRestored(withExecutors);
  }

  /** True when LOTOTO is not required, or this permit has no personal lock still on. */
  private async attachLototoRestored<T extends { id: string; lototoRequired: boolean }>(
    rows: T[],
  ): Promise<Array<T & { lototoRestored: boolean }>> {
    const needed = rows.filter((row) => row.lototoRequired).map((row) => row.id);
    const locked = new Set<string>();
    if (needed.length > 0) {
      const locks = await this.db
        .select({ permitId: lockboxCrewLocks.permitId })
        .from(lockboxCrewLocks)
        .where(and(inArray(lockboxCrewLocks.permitId, needed), isNull(lockboxCrewLocks.removedAt)));
      for (const lock of locks) {
        if (lock.permitId) locked.add(lock.permitId);
      }
    }
    return rows.map((row) => ({
      ...row,
      lototoRestored: !row.lototoRequired || !locked.has(row.id),
    }));
  }

  async findOne(id: string, user: AuthenticatedUser): Promise<PermitDetail> {
    const tenantId = this.requireTenant(user);

    const cached = await this.permitCacheService.getPermitDetail(tenantId, id);
    if (cached) {
      await assertPermitVisible(this.db, user, cached);
      // Certificate status changes do not rewrite this cache. Closure must see Restored or Closed now.
      const current = await this.withFreshIsolationStatus(cached);
      return this.withReportEligibility(await this.withFreshRestoration(current));
    }

    const detail = await this.loadDetail(this.db, id, tenantId);
    await assertPermitVisible(this.db, user, detail);
    await this.permitCacheService.setPermitDetail(tenantId, id, detail);
    return this.withReportEligibility(await this.withFreshRestoration(detail));
  }

  /** Prior approval survives a resubmit that clears approvedAt. Read it after the cache, so the cached permit stays unchanged. */
  private async withReportEligibility(detail: PermitDetail): Promise<PermitDetail> {
    if (detail.permit.approvedAt) return { ...detail, previouslyApproved: true };
    if (!['pending_approval', 'rejected', 'deferred'].includes(detail.permit.status)) {
      return { ...detail, previouslyApproved: false };
    }
    const [approved] = await this.db
      .select({ id: approvalHistory.id })
      .from(approvalHistory)
      .where(and(eq(approvalHistory.permitId, detail.permit.id), eq(approvalHistory.action, 'approved')))
      .limit(1);
    return { ...detail, previouslyApproved: Boolean(approved) };
  }

  /** Isolation status is read live so a restored certificate is not still treated as open. */
  private async withFreshIsolationStatus(detail: PermitDetail): Promise<PermitDetail> {
    const certificates = await this.db
      .select({
        id: isolationCertificates.id,
        certificateNumber: isolationCertificates.certificateNumber,
        title: isolationCertificates.title,
        status: isolationCertificates.status,
      })
      .from(isolationCertificatePermits)
      .innerJoin(
        isolationCertificates,
        eq(isolationCertificatePermits.certificateId, isolationCertificates.id),
      )
      .where(
        and(
          eq(isolationCertificatePermits.permitId, detail.permit.id),
          ne(isolationCertificatePermits.attachmentStatus, 'detached'),
        ),
      );
    return { ...detail, isolationCertificates: certificates };
  }

  /** Restoration changes without rewriting the cached permit, so read it on the way out. */
  private async withFreshRestoration(detail: PermitDetail): Promise<PermitDetail> {
    const [permit] = await this.attachLototoRestored([detail.permit]);
    return { ...detail, permit };
  }

  async removeDraft(id: string, user: AuthenticatedUser): Promise<{ id: string; deleted: boolean }> {
    const tenantId = this.requireTenant(user);
    // Under the row lock, so a submit or an attachment upload cannot slip in between check and delete.
    const detail = await this.db.transaction(async (tx) => {
      const locked = await this.loadLockedDetail(tx, id, tenantId);
      if (locked.permit.status !== 'draft') {
        throw new ConflictException('Only draft permits can be deleted');
      }
      await cancelDraftCertificatesForPermit(tx, id, user.id);
      await tx.delete(permits).where(and(eq(permits.id, id), eq(permits.tenantId, tenantId)));
      return locked;
    });

    // Attachment rows went with the permit; their stored files are removed once that committed.
    await Promise.all(
      detail.attachments.map((attachment) => this.storageService?.deleteObject(attachment.storageKey).catch(() => undefined)),
    );

    await this.auditService.log({
      action: 'permit.deleted',
      entityType: 'permit',
      entityId: id,
      userId: user.id,
      tenantId,
      metadata: { status: 'draft', title: detail.permit.title },
    });

    await this.permitCacheService.invalidatePermit(tenantId, id);
    this.permitLogService.logEvent({
      action: 'permit.deleted',
      permitId: id,
      tenantId,
      userId: user.id,
    });

    return { id, deleted: true };
  }

  /** Temporary owner cleanup. Does not replace draft delete. */
  async purge(id: string, user: AuthenticatedUser): Promise<{ id: string; deleted: boolean }> {
    if (!user.roles?.includes('tenant-owner')) {
      throw new ForbiddenException('Only the organisation owner can delete this permit');
    }
    const tenantId = this.requireTenant(user);
    const { detail, incidentIds, evidenceKeys } = await this.db.transaction(async (tx) => {
      await setPermitPurgeTriggers(tx, false);
      const locked = await this.loadLockedDetail(tx, id, tenantId);
      const links = await tx
        .select({ incidentId: incidentPermits.incidentId })
        .from(incidentPermits)
        .where(and(eq(incidentPermits.permitId, id), eq(incidentPermits.tenantId, tenantId)));
      const incidentIds = [...new Set(links.map((row) => row.incidentId))];
      const evidence =
        incidentIds.length > 0
          ? await tx
              .select({ storageKey: incidentEvidence.storageKey })
              .from(incidentEvidence)
              .where(inArray(incidentEvidence.incidentId, incidentIds))
          : [];
      if (incidentIds.length > 0) {
        await tx.delete(incidentClosures).where(inArray(incidentClosures.incidentId, incidentIds));
        await tx.delete(incidentVerifications).where(inArray(incidentVerifications.incidentId, incidentIds));
        await tx.delete(incidentArchive).where(inArray(incidentArchive.incidentId, incidentIds));
        await tx.delete(incidentEvidence).where(inArray(incidentEvidence.incidentId, incidentIds));
        await tx.delete(investigationHistory).where(inArray(investigationHistory.incidentId, incidentIds));
        await tx.delete(investigations).where(inArray(investigations.incidentId, incidentIds));
        await tx.delete(incidents).where(and(eq(incidents.tenantId, tenantId), inArray(incidents.id, incidentIds)));
      }
      await cancelDraftCertificatesForPermit(tx, id, user.id);
      await tx.delete(permits).where(and(eq(permits.id, id), eq(permits.tenantId, tenantId)));
      await setPermitPurgeTriggers(tx, true);
      return { detail: locked, incidentIds, evidenceKeys: evidence.map((row) => row.storageKey) };
    });

    await Promise.all([
      ...detail.attachments.map((attachment) => this.storageService?.deleteObject(attachment.storageKey).catch(() => undefined)),
      ...evidenceKeys.map((storageKey) => this.storageService?.deleteObject(storageKey).catch(() => undefined)),
    ]);
    await this.auditService.log({
      action: 'permit.purged',
      entityType: 'permit',
      entityId: id,
      userId: user.id,
      tenantId,
      metadata: { status: detail.permit.status, title: detail.permit.title },
    });
    await this.permitCacheService.invalidatePermit(tenantId, id);
    this.permitLogService.logEvent({
      action: 'permit.purged',
      permitId: id,
      tenantId,
      userId: user.id,
    });
    for (const incidentId of incidentIds) {
      await this.cacheService?.del(`incident:detail:${tenantId}:${incidentId}`);
    }
    if (incidentIds.length > 0) {
      await this.cacheService?.del(`incident:list:${tenantId}`);
    }

    return { id, deleted: true };
  }

  async update(
    id: string,
    input: SaveDraftDto,
    user: AuthenticatedUser,
  ): Promise<PermitDetail & { gasChanges?: string[] }> {
    const tenantId = this.requireTenant(user);
    const { expectedRevision, ...rawDto } = input;
    const updated = await this.db.transaction(async (tx) => {
      const existing = await this.loadLockedDetail(tx, id, tenantId);
      if (!isEditablePermitStatus(existing.permit.status)) {
        throw new ConflictException('Only draft, deferred or rejected permits can be updated');
      }
      const dto = sanitizeDraftUpdateDto(user, rawDto, existing);
      assertDraftUpdateAllowed(user, existing, dto);
      const nextTitle = dto.title !== undefined ? dto.title : existing.permit.title;
      const nextPermitTypeId =
        dto.permitTypeId !== undefined ? dto.permitTypeId : existing.permit.permitTypeId;
      if (!String(nextTitle ?? '').trim()) {
        throw new BadRequestException('title is required');
      }
      if (!nextPermitTypeId) {
        throw new BadRequestException('permit type is required');
      }
      // Site Safety Partial/Full place locks are checked at handoff/submit. A template copy is locked on save.
      const templateBind = !existing.permit.sourcePermitTemplateId && dto.permitTemplateId
        ? await this.lockSourceTemplate(tx, tenantId, dto.permitTemplateId, dto, existing)
        : null;
      if (existing.permit.sourcePermitTemplateId) {
        await this.assertTemplateLockedFields(tx, user, tenantId, existing, dto);
      }
      assertExpectedRevision(existing, expectedRevision);
      const nextStart =
        dto.plannedStartAt !== undefined ? dto.plannedStartAt : existing.permit.plannedStartAt;
      const nextEnd = dto.plannedEndAt !== undefined ? dto.plannedEndAt : existing.permit.plannedEndAt;
      await this.assertMultiDayScheduleOrThrow(tenantId, nextStart, nextEnd, dto.isMultiDay);
      if (
        isLototoFrozen(existing.lototo) &&
        (dto.lototo !== undefined ||
          dto.lototoRequired !== undefined ||
          (dto.machineryId !== undefined && dto.machineryId !== existing.permit.machineryId))
      ) {
        assertLototoWritable(existing.lototo);
      }
      const revision = existing.permit.draftRevision + 1;

      const permitUpdates: Partial<typeof permits.$inferInsert> = {
        updatedBy: user.id,
        updatedAt: new Date(),
        draftRevision: revision,
        ...(templateBind
          ? { sourcePermitTemplateId: templateBind.templateId, templateSafetyOfficerIds: templateBind.officerIds }
          : {}),
      };
      if (dto.permitTypeId !== undefined) permitUpdates.permitTypeId = dto.permitTypeId;
      if (dto.title !== undefined) permitUpdates.title = dto.title;
      if (dto.workScope !== undefined) permitUpdates.workScope = dto.workScope;
      if (dto.siteNotes !== undefined) permitUpdates.siteNotes = dto.siteNotes.trim() || null;
      if (dto.emergencyPhone !== undefined) permitUpdates.emergencyPhone = dto.emergencyPhone.trim() || null;
      if (dto.emergencyContactName !== undefined) {
        permitUpdates.emergencyContactName = dto.emergencyContactName.trim() || null;
      }
      if (dto.plantId !== undefined) permitUpdates.plantId = dto.plantId;
      if (dto.departmentId !== undefined) permitUpdates.departmentId = dto.departmentId;
      if (dto.locationId !== undefined) permitUpdates.locationId = dto.locationId;
      if (dto.workstationId !== undefined) permitUpdates.workstationId = dto.workstationId;
      if (dto.machineryId !== undefined) permitUpdates.machineryId = dto.machineryId;
      if (dto.siteId !== undefined || dto.workLocationId !== undefined) {
        const siteId = dto.siteId !== undefined ? dto.siteId : existing.permit.siteId;
        const workLocationId = dto.workLocationId !== undefined ? dto.workLocationId : existing.permit.workLocationId;
        const place = await this.resolvePermitPlace(tx, tenantId, user, siteId, workLocationId);
        permitUpdates.siteId = place.siteId;
        permitUpdates.workLocationId = place.workLocationId;
        if (dto.workLocationId !== undefined) permitUpdates.placePath = place.placePath;
      }
      if (dto.exactSpot !== undefined) permitUpdates.exactSpot = dto.exactSpot.trim() || null;
      if (dto.lototoRequired !== undefined) permitUpdates.lototoRequired = dto.lototoRequired;
      if (dto.gasTestingRequired !== undefined) permitUpdates.gasTestingRequired = dto.gasTestingRequired;
      if (dto.plannedStartAt !== undefined) permitUpdates.plannedStartAt = dto.plannedStartAt;
      if (dto.plannedEndAt !== undefined) permitUpdates.plannedEndAt = dto.plannedEndAt;
      if (dto.receiverSiteVisited !== undefined) permitUpdates.receiverSiteVisited = dto.receiverSiteVisited;
      if (dto.executorSiteVisited !== undefined) permitUpdates.executorSiteVisited = dto.executorSiteVisited;
      if (dto.safetyOfficerSiteVisited !== undefined) {
        permitUpdates.safetyOfficerSiteVisited = dto.safetyOfficerSiteVisited;
      }
      if (dto.safetyApprovalComment !== undefined || dto.safetyApprovalSignedName !== undefined) {
        const comment = (dto.safetyApprovalComment ?? existing.permit.safetyApprovalComment ?? '').trim();
        const signedName = (dto.safetyApprovalSignedName ?? existing.permit.safetyApprovalSignedName ?? '').trim();
        permitUpdates.safetyApprovalComment = comment || null;
        permitUpdates.safetyApprovalSignedName = signedName || null;
        permitUpdates.safetyApprovedBy = comment && signedName ? user.id : null;
        permitUpdates.safetyApprovedAt = comment && signedName ? new Date() : null;
      }
      if (dto.safetyOfficers !== undefined) {
        const officerIds = dto.safetyOfficers
          .map((row) => row.workforceUserId)
          .filter((id): id is string => Boolean(id));
        const signer = permitUpdates.safetyApprovedBy ?? existing.permit.safetyApprovedBy;
        if (officerIds.length === 0 || (signer && !officerIds.includes(signer))) {
          permitUpdates.safetyApprovalComment = null;
          permitUpdates.safetyApprovalSignedName = null;
          permitUpdates.safetyApprovedBy = null;
          permitUpdates.safetyApprovedAt = null;
        }
      }

      await tx
        .update(permits)
        .set(permitUpdates)
        .where(and(eq(permits.id, id), eq(permits.tenantId, tenantId)));

      if (dto.currentStep !== undefined || dto.formSnapshot !== undefined) {
        await tx
          .update(permitDrafts)
          .set({
            ...(dto.currentStep !== undefined ? { currentStep: dto.currentStep } : {}),
            ...(dto.formSnapshot !== undefined ? { formSnapshot: dto.formSnapshot } : {}),
            lastAutosavedAt: new Date(),
            updatedBy: user.id,
          })
          .where(eq(permitDrafts.permitId, id));
      }

      if (dto.hazards !== undefined) {
        await tx.delete(permitHazards).where(eq(permitHazards.permitId, id));
        if (dto.hazards.length > 0) {
          const permitTypeId = dto.permitTypeId ?? existing.permit.permitTypeId;
          await this.insertHazards(
            tx,
            id,
            user.id,
            tenantId,
            permitTypeId,
            dto.hazards,
            dto.workLocationId ?? existing.permit.workLocationId,
            dto.assetIds ?? (existing.assets ?? []).map((row) => row.assetId),
          );
        }
      }

      if (dto.ppe !== undefined) {
        await tx.delete(permitPpe).where(eq(permitPpe.permitId, id));
        if (dto.ppe.length > 0) {
          await this.insertPpe(tx, id, user.id, dto.ppe);
        }
      }

      if (dto.executors !== undefined) {
        await tx.delete(permitExecutors).where(eq(permitExecutors.permitId, id));
        if (dto.executors.length > 0) {
          await this.insertExecutors(tx, id, user.id, dto.executors, [
            existing.permit.createdBy,
            existing.permit.submittedBy,
          ]);
        }
      }

      if (dto.recordedCrew !== undefined) {
        await this.replaceRecordedCrew(tx, id, user.id, dto.recordedCrew);
      }

      if (dto.lototo !== undefined) {
        const lototoAssets =
          dto.assetIds ?? (existing.assets ?? []).map((row) => row.assetId);
        await this.replaceLototo(
          tx,
          id,
          user.id,
          tenantId,
          dto.machineryId !== undefined ? dto.machineryId : existing.permit.machineryId,
          dto.lototo,
          lototoAssets,
          dto.workLocationId !== undefined ? dto.workLocationId : existing.permit.workLocationId,
        );
      } else if (
        dto.machineryId !== undefined &&
        dto.machineryId !== existing.permit.machineryId
      ) {
        await this.replaceLototo(tx, id, user.id, tenantId, dto.machineryId, []);
      }

      if (dto.assetIds !== undefined) {
        const siteId = permitUpdates.siteId !== undefined ? permitUpdates.siteId : existing.permit.siteId;
        await this.replacePermitAssets(tx, id, user.id, tenantId, siteId, dto.assetIds);
      }

      const fromTemplate = Boolean(existing.permit.sourcePermitTemplateId ?? templateBind);
      const savedAssetIds = [...(existing.assets ?? []).map((row) => row.assetId)].sort().join(',');
      const placeChanged =
        (permitUpdates.workLocationId !== undefined &&
          permitUpdates.workLocationId !== existing.permit.workLocationId) ||
        (dto.assetIds !== undefined && [...new Set(dto.assetIds)].sort().join(',') !== savedAssetIds);

      let gasChanges: string[] = [];
      if (dto.gasTesting !== undefined) {
        await tx.delete(permitGasTesting).where(eq(permitGasTesting.permitId, id));
        if (dto.gasTesting.length > 0) {
          await this.insertGasTesting(
            tx,
            id,
            user.id,
            tenantId,
            {
              workstationId: dto.workstationId !== undefined ? dto.workstationId : existing.permit.workstationId,
              workLocationId:
                permitUpdates.workLocationId !== undefined
                  ? permitUpdates.workLocationId
                  : existing.permit.workLocationId,
              assetIds: dto.assetIds ?? (existing.assets ?? []).map((row) => row.assetId),
            },
            dto.gasTesting,
            user,
          );
        }
      } else if (!fromTemplate && placeChanged) {
        // The receiver changed the place. Site Safety the save did not carry follows the new place.
        const workLocationId =
          permitUpdates.workLocationId !== undefined ? permitUpdates.workLocationId : existing.permit.workLocationId;
        const assetIds = dto.assetIds ?? (existing.assets ?? []).map((row) => row.assetId);
        if (dto.hazards === undefined && dto.ppe === undefined && dto.lototo === undefined) {
          await this.applyPlaceSiteSafety(
            tx,
            id,
            user,
            tenantId,
            dto.permitTypeId ?? existing.permit.permitTypeId,
            workLocationId,
            assetIds,
            dto.machineryId !== undefined ? dto.machineryId : existing.permit.machineryId,
          );
        }
        if (this.gasTestingService && workLocationId) {
          gasChanges = await this.syncGasDefaults(tx, id, user, tenantId, workLocationId, assetIds);
        }
      } else if (
        dto.workstationId !== undefined &&
        dto.workstationId !== existing.permit.workstationId
      ) {
        await tx.delete(permitGasTesting).where(eq(permitGasTesting.permitId, id));
      }

      if (dto.gasTesting === undefined) {
        const workLocationId =
          permitUpdates.workLocationId !== undefined ? permitUpdates.workLocationId : existing.permit.workLocationId;
        const assetIds = dto.assetIds ?? (existing.assets ?? []).map((row) => row.assetId);
        if (this.gasTestingService && workLocationId) {
          await this.linkConfiguredGasRows(tx, id, user, workLocationId, assetIds);
        }
      }

      if (dto.viewers !== undefined) {
        await tx.delete(permitViewers).where(eq(permitViewers.permitId, id));
        if (dto.viewers.length > 0) {
          await this.insertAssignees(tx, permitViewers, id, user.id, dto.viewers);
        }
      }

      if (dto.safetyOfficers !== undefined) {
        await tx.delete(permitSafetyOfficers).where(eq(permitSafetyOfficers.permitId, id));
        if (dto.safetyOfficers.length > 0) {
          await this.insertAssignees(tx, permitSafetyOfficers, id, user.id, dto.safetyOfficers);
        }
      }

      await this.auditService.log({
        action: 'permit.updated',
        entityType: 'permit',
        entityId: id,
        userId: user.id,
        tenantId,
        metadata: { status: 'draft' },
      });

      this.permitLogService.logEvent({
        action: 'permit.updated',
        permitId: id,
        tenantId,
        userId: user.id,
        metadata: { status: 'draft' },
      });

      await this.permitCacheService.invalidatePermit(tenantId, id);

      const newHazardRequestIds =
        dto.hazards !== undefined ? await this.syncHazardCatalogueRequests(tx, id, user) : [];
      const detail = await this.loadDetail(tx, id, tenantId);
      return {
        detail: gasChanges.length > 0 ? { ...detail, gasChanges } : detail,
        newHazardRequestIds,
      };
    });
    await this.notifyHazardCatalogueRequests(updated.detail.permit, user, updated.newHazardRequestIds);
    return updated.detail;
  }

  async reassignPeople(id: string, dto: ReassignPermitPeopleDto, user: AuthenticatedUser): Promise<PermitDetail> {
    const tenantId = this.requireTenant(user);
    const existing = await this.loadDetail(this.db, id, tenantId);
    assertPeopleReassignAllowed(user, existing, dto.executors !== undefined);

    if (!dto.executors && !dto.lototo) {
      throw new BadRequestException('Nothing to reassign');
    }

    const previousExecutorIds = new Set(existing.executors.map((row) => row.workforceUserId));
    const updated = await this.db.transaction(async (tx) => {
      if (dto.executors) {
        await tx.delete(permitExecutors).where(eq(permitExecutors.permitId, id));
        await this.insertExecutors(tx, id, user.id, dto.executors, [
          existing.permit.createdBy,
          existing.permit.submittedBy,
        ]);
      }
      if (dto.lototo) {
        for (const item of dto.lototo) {
          const instance = existing.lototo.find((row) => row.procedureId === item.procedureId);
          if (!instance) {
            throw new BadRequestException('LOTOTO procedure is not attached to this permit');
          }
          await tx.delete(permitLototoCrew).where(eq(permitLototoCrew.instanceId, instance.id));
          await tx.delete(permitLototoVerifiers).where(eq(permitLototoVerifiers.instanceId, instance.id));
          await tx.insert(permitLototoCrew).values(
            item.crew.map((row) => ({
              instanceId: instance.id,
              workforceUserId: row.workforceUserId,
              createdBy: user.id,
              updatedBy: user.id,
            })),
          );
          await tx.insert(permitLototoVerifiers).values(
            item.verifiers.map((row) => ({
              instanceId: instance.id,
              workforceUserId: row.workforceUserId,
              createdBy: user.id,
              updatedBy: user.id,
            })),
          );
        }
      }
      await this.auditService.log({
        action: 'permit.people.reassigned',
        entityType: 'permit',
        entityId: id,
        userId: user.id,
        tenantId,
        metadata: { status: existing.permit.status },
      });
      await this.permitCacheService.invalidatePermit(tenantId, id);
      return this.loadDetail(tx, id, tenantId);
    });
    if (dto.executors) {
      await this.notifyAssignedExecutors(updated, tenantId, previousExecutorIds);
    }
    return updated;
  }

  async handoffDraft(
    id: string,
    dto: { to: DraftHolder; expectedRevision: number },
    user: AuthenticatedUser,
  ): Promise<PermitDetail> {
    const tenantId = this.requireTenant(user);
    const updated = await this.db.transaction(async (tx) => {
      const detail = await this.loadLockedDetail(tx, id, tenantId);
      if (!isEditablePermitStatus(detail.permit.status)) {
        throw new ConflictException('Only an editable permit can be handed over');
      }
      assertExpectedRevision(detail, dto.expectedRevision);
      const holder = parseDraftHolder(detail.permit.draftHolder);
      const people = draftPeople(detail);
      const expected = nextDistinctHandoff(holder, people);
      if (!expected || dto.to !== expected) {
        throw new BadRequestException('That handoff is not allowed from the current holder');
      }
      this.assertCanMoveDraft(user, detail, 'handoff');
      this.assertHandoffReady(detail, holder, expected);
      const leaving = handoffLeavingStages(holder, expected, people);
      if (leaving.includes('operator')) {
        await this.assertSiteSafetyRestriction(tx, user, tenantId, detail, {});
      }

      const heldBy = this.heldByFor(expected, detail);
      const revision = detail.permit.draftRevision + 1;
      await tx
        .update(permits)
        .set({
          draftHolder: expected,
          draftHeldBy: heldBy,
          draftReturnReason: null,
          draftRevision: revision,
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(eq(permits.id, id));
      await this.permitCacheService.invalidatePermit(tenantId, id);
      return this.loadDetail(tx, id, tenantId);
    });
    await this.notifyDraftHolder(updated, tenantId, user.id, 'handoff');
    return updated;
  }

  async returnDraft(
    id: string,
    dto: { expectedRevision: number; reason: string },
    user: AuthenticatedUser,
  ): Promise<PermitDetail> {
    const tenantId = this.requireTenant(user);
    const updated = await this.db.transaction(async (tx) => {
      const detail = await this.loadLockedDetail(tx, id, tenantId);
      if (!isEditablePermitStatus(detail.permit.status)) {
        throw new ConflictException('Only an editable permit can be returned');
      }
      assertExpectedRevision(detail, dto.expectedRevision);
      const holder = parseDraftHolder(detail.permit.draftHolder);
      const expected = returnDistinctHandoff(holder, draftPeople(detail));
      if (!expected) {
        throw new BadRequestException('This draft cannot be returned further');
      }
      this.assertCanMoveDraft(user, detail, 'return');
      const reason = dto.reason.trim();
      if (!reason) {
        throw new BadRequestException('Why return is required');
      }

      const heldBy = this.heldByFor(expected, detail);
      const revision = detail.permit.draftRevision + 1;
      await tx
        .update(permits)
        .set({
          draftHolder: expected,
          draftHeldBy: heldBy,
          draftReturnReason: reason,
          draftRevision: revision,
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(eq(permits.id, id));
      await this.permitCacheService.invalidatePermit(tenantId, id);
      return this.loadDetail(tx, id, tenantId);
    });
    await this.notifyDraftHolder(updated, tenantId, user.id, 'return');
    return updated;
  }

  async submit(id: string, dto: SubmitPermitDto, user: AuthenticatedUser): Promise<PermitDetail> {
    assertPermitSubmitAllowed(user);
    if (dto.signedName !== undefined && !dto.signedName.trim()) {
      throw new BadRequestException('A typed name is required');
    }
    const tenantId = this.requireTenant(user);

    // One transaction on the locked row: a competing save or a second submit waits, then sees
    // the new revision or status and is refused, so approvals are never initialised twice.
    const { reference, fromStatus, isResubmit } = await this.db.transaction(async (tx) => {
      const detail = await this.loadLockedDetail(tx, id, tenantId);
      if (!isSubmittablePermitStatus(detail.permit.status)) {
        throw new ConflictException('Permit cannot be submitted in its current status');
      }
      const holder = parseDraftHolder(detail.permit.draftHolder);
      const handedOn = holder === 'ready_for_review' || nextDistinctHandoff(holder, draftPeople(detail)) === null;
      if (!handedOn) {
        throw new BadRequestException('Submit after the draft is handed over for review');
      }
      if (holder !== 'ready_for_review') {
        this.assertHandoffReady(detail, holder, 'ready_for_review', 'Complete every section before submitting');
      }
      await this.assertSiteSafetyRestriction(tx, user, tenantId, detail, {});
      assertExpectedRevision(detail, dto.expectedRevision);

      const placed = await this.backfillPlaceFromLegacy(tx, detail.permit);
      const assetRows = await tx
        .select({ assetId: permitAssets.assetId })
        .from(permitAssets)
        .where(eq(permitAssets.permitId, id));
      if (assetRows.length === 0 && placed.machineryId) {
        const [asset] = await tx
          .select({ id: assets.id })
          .from(assets)
          .where(and(eq(assets.id, placed.machineryId), eq(assets.tenantId, tenantId)));
        if (asset) {
          await tx.insert(permitAssets).values({
            permitId: id,
            assetId: asset.id,
            createdBy: user.id,
            updatedBy: user.id,
          });
          assetRows.push({ assetId: asset.id });
        }
      }
      const scheduleOptions = await this.loadScheduleValidationOptions(tenantId);
      const lototoOptions = await loadLototoOptions(tx, tenantId);
      this.validationService.validateForSubmit(
        {
          ...detail,
          permit: placed,
          assetIds: assetRows.map((row) => row.assetId),
        },
        [],
        scheduleOptions,
        lototoOptions.safetyOfficerRequired,
      );
      assertPermitSegregationOfDuties({
        receiverIds: [detail.permit.createdBy, user.id],
        executorIds: detail.executors.map((row) => row.workforceUserId),
      });

      const fromStatus = detail.permit.status;
      const isResubmit = fromStatus === 'deferred' || fromStatus === 'rejected';
      const reference = detail.permit.reference ?? (await generatePermitReference(tx, tenantId));
      const submittedAt = new Date();

      // Bumping the revision here means a tab opened before submit cannot save over the permit
      // after it is rejected or deferred back to an editable status.
      await tx
        .update(permits)
        .set({
          status: 'pending_approval',
          reference,
          submittedAt,
          submittedBy: user.id,
          submittedSignedName: dto.signedName?.trim() || [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.username,
          permitVersion: isResubmit ? detail.permit.permitVersion + 1 : 1,
          permitVersionAt: submittedAt,
          approvedAt: null,
          approvedBy: null,
          approvedSignedName: null,
          executionReleasedAt: null,
          executionReleasedBy: null,
          executionReleaseSiteReady: false,
          executionReleaseDetailsCorrect: false,
          updatedBy: user.id,
          updatedAt: new Date(),
          draftRevision: detail.permit.draftRevision + 1,
        })
        .where(and(eq(permits.id, id), eq(permits.tenantId, tenantId)));
      // Signatures from an earlier approval or closure round do not carry into this one.
      await resetStageAnswers(tx, { permitId: id, tenantId, toStatus: 'pending_approval', actorId: user.id });

      await this.approvalHistoryService.record(
        {
          permitId: id,
          action: isResubmit ? 'resubmitted' : 'submitted',
          fromStatus,
          toStatus: 'pending_approval',
          actorId: user.id,
          createdBy: user.id,
        },
        tx,
      );

      await this.workflowEngine.initializeAtSubmit(
        id,
        tenantId,
        detail.permit.permitTypeId,
        user.id,
        tx,
      );
      return { reference, fromStatus, isResubmit };
    });

    await this.auditService.log({
      action: isResubmit ? 'permit.resubmitted' : 'permit.submitted',
      entityType: 'permit',
      entityId: id,
      userId: user.id,
      tenantId,
      metadata: { reference, status: 'pending_approval', fromStatus },
    });

    this.permitLogService.logEvent({
      action: isResubmit ? 'permit.resubmitted' : 'permit.submitted',
      permitId: id,
      tenantId,
      userId: user.id,
      metadata: { reference, status: 'pending_approval', fromStatus },
    });

    await this.permitCacheService.invalidatePermit(tenantId, id);

    // Tells the first approvers (usually the department HOD) the permit is waiting for them.
    await this.approvalNotifications.enqueueApprovalNotification({
      permitId: id,
      tenantId,
      action: isResubmit ? 'resubmitted' : 'submitted',
      actorId: user.id,
      metadata: { submittedAt: new Date().toISOString() },
    });

    await this.simopsService.syncOnSubmit(id, user);

    return this.loadDetail(this.db, id, tenantId);
  }

  /**
   * FR-MDP-009 / Slice H6: copy a permit into a new draft for issuer-led renewal.
   * Triggers: expired (default), max_validity, or material_change.
   */
  async renewFromExpired(
    sourceId: string,
    dto: RenewPermitDto,
    user: AuthenticatedUser,
  ): Promise<PermitDetail> {
    const tenantId = this.requireTenant(user);
    const source = await this.loadDetail(this.db, sourceId, tenantId);
    const reason =
      dto.reason ??
      (dto.materialChange ? 'material_change' : 'expired');

    if (reason === 'expired' && source.permit.status !== 'expired') {
      throw new ConflictException('Only expired permits can be renewed with reason=expired');
    }
    if (
      reason === 'max_validity' &&
      !['expired', 'active', 'suspended', 'closed'].includes(source.permit.status)
    ) {
      throw new ConflictException(
        'Max-validity renewal requires an active, suspended, closed, or expired permit',
      );
    }
    if (
      reason === 'material_change' &&
      !['expired', 'active', 'suspended', 'closed', 'execution_completed'].includes(
        source.permit.status,
      )
    ) {
      throw new ConflictException('Material-change renewal is not available for this permit status');
    }

    if (!user.roles.includes('permit-receiver') && source.permit.submittedBy !== user.id) {
      throw new ForbiddenException('Only the original issuer can renew this permit');
    }

    return this.db.transaction(async (tx) => {
      const [renewal] = await tx
        .insert(permits)
        .values({
          tenantId,
          status: 'draft',
          permitTypeId: source.permit.permitTypeId,
          title: source.permit.title,
          workScope: source.permit.workScope,
          siteNotes: source.permit.siteNotes,
          emergencyPhone: source.permit.emergencyPhone,
          emergencyContactName: source.permit.emergencyContactName,
          plantId: source.permit.plantId,
          departmentId: source.permit.departmentId,
          locationId: source.permit.locationId,
          workstationId: source.permit.workstationId,
          machineryId: source.permit.machineryId,
          siteId: source.permit.siteId,
          workLocationId: source.permit.workLocationId,
          exactSpot: source.permit.exactSpot,
          placePath: source.permit.placePath,
          lototoRequired: source.permit.lototoRequired,
          gasTestingRequired: source.permit.gasTestingRequired,
          plannedStartAt: dto.plannedStartAt
            ? new Date(dto.plannedStartAt)
            : source.permit.plannedStartAt,
          plannedEndAt: dto.plannedEndAt
            ? new Date(dto.plannedEndAt)
            : source.permit.plannedEndAt,
          renewedFromPermitId: source.permit.id,
          createdBy: user.id,
          updatedBy: user.id,
        })
        .returning();

      if (source.draft) {
        await tx.insert(permitDrafts).values({
          permitId: renewal.id,
          currentStep: source.draft.currentStep,
          formSnapshot: source.draft.formSnapshot,
          createdBy: user.id,
          updatedBy: user.id,
        });
      }

      if (source.hazards.length > 0) {
        await tx.insert(permitHazards).values(
          source.hazards.map((hazard) => ({
            permitId: renewal.id,
            hazardCategoryId: hazard.hazardCategoryId,
            customKey: hazard.customKey,
            customName: hazard.customName,
            customDescription: hazard.customDescription,
            catalogueRequest: hazard.catalogueRequest === 'pending' ? 'none' : hazard.catalogueRequest,
            extraConsequences: hazard.extraConsequences ?? [],
            extraRisks: hazard.extraRisks ?? [],
            extraControls: hazard.extraControls ?? [],
            omittedConsequences: hazard.omittedConsequences ?? [],
            omittedRisks: hazard.omittedRisks ?? [],
            omittedControls: hazard.omittedControls ?? [],
            createdBy: user.id,
            updatedBy: user.id,
          })),
        );
      }

      if (source.ppe.length > 0) {
        await tx.insert(permitPpe).values(
          source.ppe.map((item) => ({
            permitId: renewal.id,
            ppeCatalogueId: item.ppeCatalogueId,
            quantity: item.quantity,
            createdBy: user.id,
            updatedBy: user.id,
          })),
        );
      }

      if (source.lototo.length > 0) {
        await this.replaceLototo(
          tx,
          renewal.id,
          user.id,
          tenantId,
          source.permit.machineryId,
          source.lototo.map((item) => ({
            procedureId: item.procedureId,
            extraPoints: item.extraPoints.map((point) => ({
              pointCode: point.pointCode,
              energyType: point.energyType,
              magnitude: point.magnitude ?? undefined,
              locationText: point.locationText ?? undefined,
              action: point.action ?? undefined,
              device: point.device ?? undefined,
              verificationMethod: point.verificationMethod ?? undefined,
            })),
            stepNa: item.stepNa.map((row) => ({
              basePointId: row.basePointId ?? undefined,
              extraPointCode: row.extraPointCode ?? undefined,
              reason: row.reason,
            })),
            crew: item.crew,
            verifiers: item.verifiers,
          })),
          source.assets.map((row) => row.assetId),
          source.permit.workLocationId,
        );
      }

      if (source.assets.length > 0) {
        await tx.insert(permitAssets).values(
          source.assets.map((row) => ({
            permitId: renewal.id,
            assetId: row.assetId,
            createdBy: user.id,
            updatedBy: user.id,
          })),
        );
      }

      if (source.gasTesting.length > 0) {
        await tx.insert(permitGasTesting).values(
          source.gasTesting.map((item) => ({
            permitId: renewal.id,
            gasTestingCatalogueId: item.gasTestingCatalogueId,
            workstationId: item.workstationId,
            parameter: item.parameter,
            unit: item.unit,
            minimum: item.minimum,
            maximum: item.maximum,
            sourceKind: item.sourceKind,
            sourceId: item.sourceId,
            removedReason: item.removedReason,
            handAdded: item.handAdded,
            createdBy: user.id,
            updatedBy: user.id,
          })),
        );
      }

      if (source.recordedCrew.length > 0) {
        await tx.insert(permitRecordedCrew).values(
          source.recordedCrew.map((row) => ({
            permitId: renewal.id,
            name: row.name,
            phone: row.phone,
            createdBy: user.id,
            updatedBy: user.id,
          })),
        );
      }

      const renewalExecutors = source.executors.filter((executor) => executor.workforceUserId !== user.id);
      if (renewalExecutors.length > 0) {
        await tx.insert(permitExecutors).values(
          renewalExecutors.map((executor) => ({
            permitId: renewal.id,
            workforceUserId: executor.workforceUserId,
            isPrimary: executor.isPrimary,
            createdBy: user.id,
            updatedBy: user.id,
          })),
        );
      }

      await tx.insert(revalidationHistory).values({
        tenantId,
        permitId: source.permit.id,
        eventType: 'renewal_initiated',
        actorId: user.id,
        payload: {
          renewalPermitId: renewal.id,
          reference: source.permit.reference,
          reason,
        },
        createdBy: user.id,
      });

      await this.auditService.log({
        action: 'permit.renewal_initiated',
        entityType: 'permit',
        entityId: renewal.id,
        userId: user.id,
        tenantId,
        metadata: { sourcePermitId: source.permit.id },
      });

      this.permitLogService.logEvent({
        action: 'permit.renewal_initiated',
        permitId: renewal.id,
        tenantId,
        userId: user.id,
        metadata: { sourcePermitId: source.permit.id },
      });

      await this.permitCacheService.invalidateTenant(tenantId);

      return this.loadDetail(tx, renewal.id, tenantId);
    });
  }

  /**
   * Kept so approval and closure still refuse a decision against a permit that has moved on.
   * Checklist answers are no longer collected or required. Answers already stored on the permit stay.
   */
  async saveStageAnswers(
    tx: Transaction,
    params: {
      permitId: string;
      tenantId: string;
      user: AuthenticatedUser;
      stage: 'approval' | 'closure';
      status: string;
      input?: StageAnswersDto;
    },
  ): Promise<string[]> {
    const { permitId, tenantId, status } = params;
    const detail = await this.loadLockedDetail(tx, permitId, tenantId);
    if (detail.permit.status !== status) {
      throw new ConflictException('This permit moved on since you opened it. Reload to see where it is now.');
    }
    return [];
  }

  /**
   * Partial/Full Site Safety lock: non–Owner/Admin must keep the current place baseline.
   * Enforced on forward handoff when leaving the operator stage, and on submit — not on draft save.
   * Does not rewrite the draft; rejects when the merged state is below baseline (or has Full extras).
   */
  /** Remember a published template and the safety officers it named at that moment. */
  private async lockSourceTemplate(
    db: Pick<Database, 'select'>,
    tenantId: string,
    templateId: string,
    dto: UpdatePermitDto,
    existing: PermitDetail,
  ): Promise<{ templateId: string; officerIds: string[] }> {
    const [template] = await db
      .select({
        id: permitTemplates.id,
        status: permitTemplates.status,
        permitTypeId: permitTemplates.permitTypeId,
        workLocationId: permitTemplates.workLocationId,
      })
      .from(permitTemplates)
      .where(and(eq(permitTemplates.id, templateId), eq(permitTemplates.tenantId, tenantId)));
    if (!template || template.status !== 'published') {
      throw new BadRequestException('Permit template was not found');
    }
    const permitTypeId = dto.permitTypeId ?? existing.permit.permitTypeId;
    const workLocationId = dto.workLocationId !== undefined ? dto.workLocationId : existing.permit.workLocationId;
    if (permitTypeId !== template.permitTypeId || (workLocationId ?? null) !== (template.workLocationId ?? null)) {
      throw new ForbiddenException(TEMPLATE_COPY_LOCK);
    }
    const templateAssets = await db
      .select({ assetId: permitTemplateAssets.assetId })
      .from(permitTemplateAssets)
      .where(eq(permitTemplateAssets.templateId, templateId));
    const nextAssets = [...(dto.assetIds ?? existing.assets.map((row) => row.assetId))].sort();
    const savedAssets = templateAssets.map((row) => row.assetId).sort();
    if (nextAssets.join(',') !== savedAssets.join(',')) {
      throw new ForbiddenException(TEMPLATE_COPY_LOCK);
    }
    const officers = await db
      .select({ userId: permitTemplateSafetyOfficers.userId })
      .from(permitTemplateSafetyOfficers)
      .where(eq(permitTemplateSafetyOfficers.templateId, templateId));
    return { templateId: template.id, officerIds: officers.map((row) => row.userId) };
  }

  /** With restriction on, the copied template fields cannot change. Isolation choice, isolation name, PPE quantity and isolation crew can. */
  private async assertTemplateLockedFields(
    db: Pick<Database, 'select'>,
    user: AuthenticatedUser,
    tenantId: string,
    existing: PermitDetail,
    dto: UpdatePermitDto,
  ): Promise<void> {
    if (isSiteSafetyEditExempt(user)) return;
    const options = await loadLototoOptions(db, tenantId);
    if (options.siteSafetyEditMode === 'none') return;
    const saved = this.templateCopyOf(existing, {});
    const next = this.templateCopyOf(existing, dto);
    assertTemplateCopyUnchanged(saved, next);
    if (dto.safetyOfficers !== undefined) {
      assertTemplateSafetyOfficersKept(
        existing.permit.templateSafetyOfficerIds ?? [],
        dto.safetyOfficers.map((row) => row.workforceUserId),
      );
    }
  }

  private templateCopyOf(existing: PermitDetail, dto: UpdatePermitDto) {
    return {
      permitTypeId: dto.permitTypeId !== undefined ? dto.permitTypeId : existing.permit.permitTypeId,
      workLocationId: dto.workLocationId !== undefined ? dto.workLocationId ?? null : existing.permit.workLocationId ?? null,
      assetIds: dto.assetIds !== undefined ? dto.assetIds : existing.assets.map((row) => row.assetId),
      lototoRequired: dto.lototoRequired !== undefined ? dto.lototoRequired : existing.permit.lototoRequired,
      gasTestingRequired: dto.gasTestingRequired !== undefined ? dto.gasTestingRequired : existing.permit.gasTestingRequired,
      hazards: (dto.hazards !== undefined ? dto.hazards : existing.hazards).map((row) => ({
        hazardCategoryId: row.hazardCategoryId,
        customKey: row.customKey,
        customName: row.customName,
        customDescription: row.customDescription,
        omittedRisks: row.omittedRisks,
        omittedConsequences: row.omittedConsequences,
        omittedControls: row.omittedControls,
        extraRisks: row.extraRisks,
        extraConsequences: row.extraConsequences,
        extraControls: row.extraControls,
      })),
      ppe: (dto.ppe !== undefined ? dto.ppe : existing.ppe).map((row) => ({
        ppeCatalogueId: row.ppeCatalogueId,
        quantity: row.quantity,
      })),
      gasTesting: (dto.gasTesting !== undefined ? dto.gasTesting : existing.gasTesting).map((row) => ({
        gasTestingCatalogueId: row.gasTestingCatalogueId,
        parameter: row.parameter,
        unit: row.unit,
        minimum: row.minimum,
        maximum: row.maximum,
        removedReason: row.removedReason,
      })),
      lototo: (dto.lototo !== undefined ? dto.lototo : existing.lototo).map((row) => ({
        procedureId: row.procedureId,
        extraPoints: (row.extraPoints ?? []).map((point) => ({
          pointCode: point.pointCode ?? '',
          energyType: point.energyType ?? '',
          magnitude: point.magnitude ?? '',
          locationText: point.locationText ?? '',
          action: point.action ?? '',
          device: point.device ?? '',
          verificationMethod: point.verificationMethod ?? '',
        })),
        stepNa: (row.stepNa ?? []).map((step) => ({
          basePointId: step.basePointId ?? '',
          extraPointCode: step.extraPointCode ?? '',
          reason: step.reason ?? '',
        })),
        crew: row.crew,
        // A save without verifiers keeps the saved ones (see replaceLototo).
        verifiers: row.verifiers?.length
          ? row.verifiers
          : existing.lototo.find((saved) => saved.procedureId === row.procedureId)?.verifiers,
      })),
    };
  }

  private async assertSiteSafetyRestriction(
    db: Pick<Database, 'select'>,
    user: AuthenticatedUser,
    tenantId: string,
    existing: PermitDetail,
    dto: UpdatePermitDto,
  ): Promise<void> {
    if (isSiteSafetyEditExempt(user)) return;
    if (existing.permit.sourcePermitTemplateId) return;
    const options = await loadLototoOptions(db, tenantId);
    if (options.siteSafetyEditMode === 'none') return;

    const workLocationId =
      dto.workLocationId !== undefined ? dto.workLocationId : existing.permit.workLocationId;
    if (!workLocationId) return;

    const assetIds =
      dto.assetIds !== undefined
        ? dto.assetIds
        : (existing.assets ?? []).map((row) => row.assetId);
    const permitTypeId =
      dto.permitTypeId !== undefined ? dto.permitTypeId : existing.permit.permitTypeId;

    const baseline = await this.loadSiteSafetyBaseline(
      db,
      user,
      tenantId,
      workLocationId,
      assetIds,
      permitTypeId,
    );
    const state = this.mergeSiteSafetyState(existing, dto);
    assertSiteSafetyEditAllowed(options.siteSafetyEditMode, state, baseline);
  }

  private mergeSiteSafetyState(existing: PermitDetail, dto: UpdatePermitDto): SiteSafetyState {
    const hazards =
      dto.hazards !== undefined
        ? dto.hazards
        : existing.hazards.map((row) => ({
            hazardCategoryId: row.hazardCategoryId,
            customKey: row.customKey,
            omittedRisks: row.omittedRisks,
            omittedConsequences: row.omittedConsequences,
            omittedControls: row.omittedControls,
            extraRisks: row.extraRisks,
            extraConsequences: row.extraConsequences,
            extraControls: row.extraControls,
          }));
    const ppe =
      dto.ppe !== undefined
        ? dto.ppe
        : existing.ppe.map((row) => ({ ppeCatalogueId: row.ppeCatalogueId }));
    const gasTesting =
      dto.gasTesting !== undefined
        ? dto.gasTesting
        : existing.gasTesting.map((row) => ({
            gasTestingCatalogueId: row.gasTestingCatalogueId,
            minimum: row.minimum,
            maximum: row.maximum,
            removedReason: row.removedReason,
            parameter: row.parameter,
          }));
    const lototo =
      dto.lototo !== undefined
        ? dto.lototo.map((row) => ({
            procedureId: row.procedureId,
            certificateId: row.certificateId,
            extraPoints: row.extraPoints,
          }))
        : existing.lototo.map((row) => ({
            procedureId: row.procedureId,
            certificateId: row.certificateId,
            extraPoints: row.extraPoints,
          }));
    return {
      hazards,
      ppe,
      gasTestingRequired:
        dto.gasTestingRequired !== undefined
          ? dto.gasTestingRequired
          : existing.permit.gasTestingRequired,
      gasTesting,
      lototoRequired:
        dto.lototoRequired !== undefined ? dto.lototoRequired : existing.permit.lototoRequired,
      lototo,
    };
  }

  private async loadSiteSafetyBaseline(
    db: Pick<Database, 'select'>,
    user: AuthenticatedUser,
    tenantId: string,
    workLocationId: string,
    assetIds: string[],
    permitTypeId: string | null | undefined,
  ): Promise<SiteSafetyBaseline> {
    let permitTypeCode: string | null = null;
    if (permitTypeId) {
      const [permitType] = await db
        .select({ code: permitTypes.code })
        .from(permitTypes)
        .where(and(eq(permitTypes.id, permitTypeId), eq(permitTypes.tenantId, tenantId)));
      permitTypeCode = permitType?.code ?? null;
    }

    const hazardRows = await db
      .select({
        id: hazardCategories.id,
        permitTypeCodes: hazardCategories.permitTypeCodes,
      })
      .from(hazardCategories)
      .where(and(eq(hazardCategories.tenantId, tenantId), eq(hazardCategories.isActive, true)));
    const hazardIds = hazardRows.map((row) => row.id);
    const ppeLinks =
      hazardIds.length > 0
        ? await db
            .select({
              hazardCategoryId: hazardPpe.hazardCategoryId,
              ppeCatalogueId: hazardPpe.ppeCatalogueId,
            })
            .from(hazardPpe)
            .where(and(eq(hazardPpe.tenantId, tenantId), inArray(hazardPpe.hazardCategoryId, hazardIds)))
        : [];
    const ppeByHazard = new Map<string, string[]>();
    for (const link of ppeLinks) {
      const list = ppeByHazard.get(link.hazardCategoryId) ?? [];
      list.push(link.ppeCatalogueId);
      ppeByHazard.set(link.hazardCategoryId, list);
    }
    const hazards = hazardRows.map((row) => ({
      id: row.id,
      permitTypeCodes: row.permitTypeCodes,
      ppeIds: ppeByHazard.get(row.id) ?? [],
    }));

    const locations = await db
      .select({
        id: workLocations.id,
        parentId: workLocations.parentId,
        lototoRequired: workLocations.lototoRequired,
      })
      .from(workLocations)
      .where(eq(workLocations.tenantId, tenantId));
    const locationHazardRows =
      locations.length > 0
        ? await db
            .select({
              workLocationId: workLocationHazards.workLocationId,
              hazardCategoryId: workLocationHazards.hazardCategoryId,
            })
            .from(workLocationHazards)
            .where(
              and(
                eq(workLocationHazards.tenantId, tenantId),
                inArray(
                  workLocationHazards.workLocationId,
                  locations.map((row) => row.id),
                ),
              ),
            )
        : [];
    const hazardsByLocation = new Map<string, string[]>();
    for (const row of locationHazardRows) {
      const list = hazardsByLocation.get(row.workLocationId) ?? [];
      list.push(row.hazardCategoryId);
      hazardsByLocation.set(row.workLocationId, list);
    }

    const locationLototoRows =
      locations.length > 0
        ? await db
            .select({
              workLocationId: workLocationLototoProcedures.workLocationId,
              lototoProcedureId: workLocationLototoProcedures.lototoProcedureId,
            })
            .from(workLocationLototoProcedures)
            .where(
              inArray(
                workLocationLototoProcedures.workLocationId,
                locations.map((row) => row.id),
              ),
            )
        : [];
    const lototoByLocation = new Map<string, string[]>();
    for (const row of locationLototoRows) {
      const list = lototoByLocation.get(row.workLocationId) ?? [];
      list.push(row.lototoProcedureId);
      lototoByLocation.set(row.workLocationId, list);
    }

    const locationRefs = locations.map((row) => ({
      id: row.id,
      parentId: row.parentId,
      hazardIds: hazardsByLocation.get(row.id) ?? [],
      lototoRequired: row.lototoRequired,
      lototoProcedureIds: lototoByLocation.get(row.id) ?? [],
    }));

    const assetRows =
      assetIds.length > 0
        ? await db
            .select({
              id: assets.id,
              lototoRequired: assets.lototoRequired,
            })
            .from(assets)
            .where(and(eq(assets.tenantId, tenantId), inArray(assets.id, assetIds)))
        : [];
    const assetHazardRows =
      assetIds.length > 0
        ? await db
            .select({
              assetId: assetHazards.assetId,
              hazardCategoryId: assetHazards.hazardCategoryId,
            })
            .from(assetHazards)
            .where(and(eq(assetHazards.tenantId, tenantId), inArray(assetHazards.assetId, assetIds)))
        : [];
    const hazardsByAsset = new Map<string, string[]>();
    for (const row of assetHazardRows) {
      const list = hazardsByAsset.get(row.assetId) ?? [];
      list.push(row.hazardCategoryId);
      hazardsByAsset.set(row.assetId, list);
    }
    const assetLototoRows =
      assetIds.length > 0
        ? await db
            .select({
              assetId: assetLototoProcedures.assetId,
              lototoProcedureId: assetLototoProcedures.lototoProcedureId,
            })
            .from(assetLototoProcedures)
            .where(inArray(assetLototoProcedures.assetId, assetIds))
        : [];
    const lototoByAsset = new Map<string, string[]>();
    for (const row of assetLototoRows) {
      const list = lototoByAsset.get(row.assetId) ?? [];
      list.push(row.lototoProcedureId);
      lototoByAsset.set(row.assetId, list);
    }
    const assetRefs = assetRows.map((row) => ({
      id: row.id,
      hazardIds: hazardsByAsset.get(row.id) ?? [],
      lototoRequired: row.lototoRequired,
      lototoProcedureIds: lototoByAsset.get(row.id) ?? [],
    }));

    const hazardPlan = placeHazardPlan({
      hazards,
      locations: locationRefs,
      assets: assetRefs,
      workLocationId,
      assetIds,
      permitTypeCode,
    });
    const ppeIds = [...linkedPpeIds(hazardPlan.defaultOn, hazards)];
    const lototoPlan = placeLototoPlan({
      location: locationRefs.find((row) => row.id === workLocationId) ?? null,
      assets: assetRefs,
      assetIds,
    });

    const gasLimits: SiteSafetyBaseline['gasLimits'] = {};
    const gasCatalogueIds: string[] = [];
    if (this.gasTestingService) {
      const gasDefaults = await this.gasTestingService.defaults(user, workLocationId, assetIds);
      for (const row of gasDefaults) {
        if (!row.catalogueId) continue;
        gasCatalogueIds.push(row.catalogueId);
        gasLimits[row.catalogueId] = { minimum: row.minimum, maximum: row.maximum };
      }
    }

    return {
      hazardIds: [...hazardPlan.defaultOn],
      ppeIds,
      gasCatalogueIds,
      gasLimits,
      lototoRequired: lototoPlan.required,
      lototoProcedureIds: lototoPlan.procedureIds,
    };
  }

  /**
   * The receiver changed the work location or assets: configured hazards, their PPE and the configured
   * LOTOTO procedures of the new place replace the saved ones, as the permit editor shows them.
   * Permit-only hazards stay. PPE that remains keeps its saved quantity.
   */
  private async applyPlaceSiteSafety(
    db: Pick<Database, 'insert' | 'select' | 'delete' | 'update'>,
    permitId: string,
    user: AuthenticatedUser,
    tenantId: string,
    permitTypeId: string | null,
    workLocationId: string | null,
    assetIds: string[],
    machineryId: string | null,
  ): Promise<void> {
    const baseline = workLocationId
      ? await this.loadSiteSafetyBaseline(db, user, tenantId, workLocationId, assetIds, permitTypeId)
      : null;
    const savedHazards = await db.select().from(permitHazards).where(eq(permitHazards.permitId, permitId));
    const keptHazards = new Map(
      savedHazards
        .filter((row) => row.hazardCategoryId)
        .map((row) => [row.hazardCategoryId as string, row]),
    );
    await db
      .delete(permitHazards)
      .where(and(eq(permitHazards.permitId, permitId), isNotNull(permitHazards.hazardCategoryId)));
    if (baseline && baseline.hazardIds.length > 0) {
      await this.insertHazards(
        db,
        permitId,
        user.id,
        tenantId,
        permitTypeId,
        baseline.hazardIds.map((hazardCategoryId) => {
          const kept = keptHazards.get(hazardCategoryId);
          return kept
            ? {
                hazardCategoryId,
                extraConsequences: kept.extraConsequences,
                extraRisks: kept.extraRisks,
                extraControls: kept.extraControls,
                omittedConsequences: kept.omittedConsequences,
                omittedRisks: kept.omittedRisks,
                omittedControls: kept.omittedControls,
              }
            : { hazardCategoryId };
        }),
        workLocationId,
        assetIds,
      );
    }
    const savedPpe = await db
      .select({ ppeCatalogueId: permitPpe.ppeCatalogueId, quantity: permitPpe.quantity })
      .from(permitPpe)
      .where(eq(permitPpe.permitId, permitId));
    const quantities = new Map(savedPpe.map((row) => [row.ppeCatalogueId, row.quantity]));
    await db.delete(permitPpe).where(eq(permitPpe.permitId, permitId));
    if (baseline && baseline.ppeIds.length > 0) {
      await this.insertPpe(
        db,
        permitId,
        user.id,
        baseline.ppeIds.map((ppeCatalogueId) => ({
          ppeCatalogueId,
          quantity: quantities.get(ppeCatalogueId) ?? 1,
        })),
      );
    }
    const lototoRequired = baseline?.lototoRequired ?? false;
    await this.replaceLototo(
      db,
      permitId,
      user.id,
      tenantId,
      machineryId,
      lototoRequired ? baseline!.lototoProcedureIds.map((procedureId) => ({ procedureId })) : [],
      assetIds,
      workLocationId,
    );
    await db
      .update(permits)
      .set({ lototoRequired, updatedAt: new Date() })
      .where(and(eq(permits.id, permitId), eq(permits.tenantId, tenantId)));
  }

  /** Locks the tenant's permit row for the rest of the transaction, then loads it. */
  private async loadLockedDetail(tx: Transaction, id: string, tenantId: string): Promise<PermitDetail> {
    await tx
      .select({ id: permits.id })
      .from(permits)
      .where(and(eq(permits.id, id), eq(permits.tenantId, tenantId)))
      .for('update');
    return this.loadDetail(tx, id, tenantId);
  }

  private async loadDetail(
    db: Pick<Database, 'select' | 'query'>,
    id: string,
    tenantId: string,
  ): Promise<PermitDetail> {
    const [permit] = await db
      .select()
      .from(permits)
      .where(and(eq(permits.id, id), eq(permits.tenantId, tenantId)));

    if (!permit) {
      throw new NotFoundException('Permit not found');
    }

    const [draft] = await db
      .select()
      .from(permitDrafts)
      .where(eq(permitDrafts.permitId, id));

    const hazards = await db
      .select()
      .from(permitHazards)
      .where(eq(permitHazards.permitId, id));

    const ppe = await db.select().from(permitPpe).where(eq(permitPpe.permitId, id));
    const lototo = await this.loadLototoAttachments(db, id);
    const isolationCertificatesOnPermit = await db
      .select({
        id: isolationCertificates.id,
        certificateNumber: isolationCertificates.certificateNumber,
        title: isolationCertificates.title,
        status: isolationCertificates.status,
      })
      .from(isolationCertificatePermits)
      .innerJoin(
        isolationCertificates,
        eq(isolationCertificatePermits.certificateId, isolationCertificates.id),
      )
      .where(
        and(
          eq(isolationCertificatePermits.permitId, id),
          ne(isolationCertificatePermits.attachmentStatus, 'detached'),
        ),
      );
    const gasTesting = await db
      .select()
      .from(permitGasTesting)
      .where(eq(permitGasTesting.permitId, id));

    const assetsOnPermit = await db.select().from(permitAssets).where(eq(permitAssets.permitId, id));

    const executors = await db
      .select()
      .from(permitExecutors)
      .where(eq(permitExecutors.permitId, id));

    const recordedCrew = await db
      .select()
      .from(permitRecordedCrew)
      .where(eq(permitRecordedCrew.permitId, id));

    const viewers = await db.select().from(permitViewers).where(eq(permitViewers.permitId, id));
    const safetyOfficers = await db
      .select()
      .from(permitSafetyOfficers)
      .where(eq(permitSafetyOfficers.permitId, id));

    const attachments = await db
      .select()
      .from(permitAttachments)
      .where(eq(permitAttachments.permitId, id));

    const [org] = await db
      .select({
        timezone: organisations.timezone,
        maxMultiDayValidityDays: organisations.maxMultiDayValidityDays,
        operationalDayCutoff: organisations.operationalDayCutoff,
        overtimeApproverRole: organisations.overtimeApproverRole,
      })
      .from(organisations)
      .where(eq(organisations.tenantId, tenantId))
      .limit(1);

    return {
      permit,
      draft: draft ?? null,
      hazards,
      ppe,
      lototo,
      isolationCertificates: isolationCertificatesOnPermit,
      gasTesting,
      assets: assetsOnPermit,
      executors,
      recordedCrew,
      viewers,
      safetyOfficers,
      attachments,
      multiDay: buildMultiDaySummary(permit, org ?? null),
    };
  }

  private async insertRelations(
    db: Pick<Database, 'insert' | 'select' | 'delete'>,
    permitId: string,
    userId: string,
    tenantId: string,
    machineryId: string | null | undefined,
    place: { workstationId?: string | null; workLocationId?: string | null; assetIds?: string[] },
    dto: CreatePermitDto | UpdatePermitDto,
    user?: AuthenticatedUser,
  ): Promise<void> {
    if (dto.hazards?.length) {
      await this.insertHazards(
        db,
        permitId,
        userId,
        tenantId,
        dto.permitTypeId,
        dto.hazards,
        dto.workLocationId ?? place.workLocationId,
        dto.assetIds ?? place.assetIds,
      );
    }
    if (dto.ppe?.length) {
      await this.insertPpe(db, permitId, userId, dto.ppe);
    }
    if (dto.executors?.length) {
      await this.insertExecutors(db, permitId, userId, dto.executors, [userId]);
    }
    if (dto.recordedCrew?.length) {
      await this.replaceRecordedCrew(db, permitId, userId, dto.recordedCrew);
    }
    if (dto.lototo?.length) {
      await this.replaceLototo(
        db,
        permitId,
        userId,
        tenantId,
        machineryId,
        dto.lototo,
        place.assetIds ?? [],
        dto.workLocationId ?? place.workLocationId,
      );
    }
    if (dto.gasTesting?.length) {
      await this.insertGasTesting(db, permitId, userId, tenantId, place, dto.gasTesting, user);
    }
    if (dto.viewers?.length) {
      await this.insertAssignees(db, permitViewers, permitId, userId, dto.viewers);
    }
    if (dto.safetyOfficers?.length) {
      await this.insertAssignees(db, permitSafetyOfficers, permitId, userId, dto.safetyOfficers);
    }
  }

  private async insertHazards(
    db: Pick<Database, 'insert' | 'select'>,
    permitId: string,
    userId: string,
    tenantId: string,
    permitTypeId: string | null | undefined,
    hazards: NonNullable<CreatePermitDto['hazards']>,
    workLocationId?: string | null,
    assetIds?: string[],
  ): Promise<void> {
    if (hazards.length === 0) {
      return;
    }

    const lines = (values?: string[]) => (values ?? []).map((value) => value.trim()).filter(Boolean);
    for (const hazard of hazards) {
      if (hazard.hazardCategoryId) {
        continue;
      }
      if (!hazard.customKey || !hazard.customName?.trim()) {
        throw new BadRequestException('A custom hazard needs a name');
      }
      if (lines(hazard.extraRisks).length === 0) {
        throw new BadRequestException('A custom hazard needs at least one risk');
      }
      if (lines(hazard.extraControls).length === 0) {
        throw new BadRequestException('A custom hazard needs at least one control');
      }
    }

    const catalogueHazards = hazards.filter((hazard) => hazard.hazardCategoryId);
    if (catalogueHazards.length > 0) {
      await this.assertHazardsFitPermitType(
        db,
        tenantId,
        permitTypeId,
        catalogueHazards,
        workLocationId,
        assetIds,
      );
    }

    await db.insert(permitHazards).values(
      hazards.map((hazard) => ({
        permitId,
        hazardCategoryId: hazard.hazardCategoryId ?? null,
        customKey: hazard.hazardCategoryId ? null : hazard.customKey ?? null,
        customName: hazard.hazardCategoryId ? null : hazard.customName?.trim() || null,
        customDescription: hazard.hazardCategoryId ? null : hazard.customDescription?.trim() || null,
        catalogueRequest: hazard.hazardCategoryId ? 'none' : hazard.catalogueRequest ?? 'none',
        extraConsequences: lines(hazard.extraConsequences),
        extraRisks: lines(hazard.extraRisks),
        extraControls: lines(hazard.extraControls),
        omittedConsequences: lines(hazard.omittedConsequences),
        omittedRisks: lines(hazard.omittedRisks),
        omittedControls: lines(hazard.omittedControls),
        createdBy: userId,
        updatedBy: userId,
      })),
    );
  }

  /**
   * Match permit-only hazards to organisation-list requests.
   * The permit row is replaced on every save, so the request follows customKey, not the row id.
   * Returns ids of requests created on this save.
   */
  private async syncHazardCatalogueRequests(
    db: Pick<Database, 'insert' | 'select' | 'update'>,
    permitId: string,
    user: AuthenticatedUser,
  ): Promise<string[]> {
    const tenantId = this.requireTenant(user);
    const [permit] = await db
      .select({
        id: permits.id,
        title: permits.title,
        permitTypeId: permits.permitTypeId,
        siteId: permits.siteId,
        workLocationId: permits.workLocationId,
      })
      .from(permits)
      .where(and(eq(permits.id, permitId), eq(permits.tenantId, tenantId)));
    if (!permit) {
      return [];
    }

    const customRows = await db
      .select()
      .from(permitHazards)
      .where(eq(permitHazards.permitId, permitId));
    const requests = await db
      .select()
      .from(hazardCatalogueRequests)
      .where(and(eq(hazardCatalogueRequests.permitId, permitId), eq(hazardCatalogueRequests.tenantId, tenantId)));

    let permitTypeCode: string | null = null;
    if (permit.permitTypeId) {
      const [permitType] = await db
        .select({ code: permitTypes.code })
        .from(permitTypes)
        .where(and(eq(permitTypes.id, permit.permitTypeId), eq(permitTypes.tenantId, tenantId)));
      permitTypeCode = permitType?.code ?? null;
    }
    const assetRows = await db
      .select({ assetId: permitAssets.assetId })
      .from(permitAssets)
      .where(eq(permitAssets.permitId, permitId));
    const assetIds = assetRows.map((row) => row.assetId);

    const decided = new Map(
      requests
        .filter((request) => request.status === 'approved' || request.status === 'rejected')
        .map((request) => [request.customKey, request.status]),
    );
    const pendingByKey = new Map(
      requests.filter((request) => request.status === 'pending').map((request) => [request.customKey, request]),
    );
    const pendingKeys = new Set<string>();
    const createdIds: string[] = [];

    for (const row of customRows) {
      if (!row.customKey) {
        continue;
      }
      const settled = decided.get(row.customKey);
      if (settled) {
        if (row.catalogueRequest !== settled) {
          await db
            .update(permitHazards)
            .set({ catalogueRequest: settled, updatedAt: new Date(), updatedBy: user.id })
            .where(eq(permitHazards.id, row.id));
        }
        continue;
      }
      if (row.catalogueRequest !== 'pending') {
        continue;
      }
      pendingKeys.add(row.customKey);
      const snapshot = {
        name: row.customName?.trim() || 'Hazard',
        description: row.customDescription?.trim() || null,
        risks: row.extraRisks ?? [],
        consequences: row.extraConsequences ?? [],
        controls: row.extraControls ?? [],
        permitTypeCode,
        siteId: permit.siteId,
        workLocationId: permit.workLocationId,
        assetIds,
        updatedAt: new Date(),
        updatedBy: user.id,
      };
      const existing = pendingByKey.get(row.customKey);
      if (existing) {
        await db.update(hazardCatalogueRequests).set(snapshot).where(eq(hazardCatalogueRequests.id, existing.id));
        continue;
      }
      const [created] = await db
        .insert(hazardCatalogueRequests)
        .values({
          ...snapshot,
          tenantId,
          permitId,
          customKey: row.customKey,
          status: 'pending',
          requestedBy: user.id,
          createdBy: user.id,
        })
        .returning({ id: hazardCatalogueRequests.id });
      if (created) {
        createdIds.push(created.id);
      }
    }

    for (const request of pendingByKey.values()) {
      if (pendingKeys.has(request.customKey)) {
        continue;
      }
      await db
        .update(hazardCatalogueRequests)
        .set({ status: 'withdrawn', updatedAt: new Date(), updatedBy: user.id })
        .where(eq(hazardCatalogueRequests.id, request.id));
    }

    return createdIds;
  }

  private async notifyHazardCatalogueRequests(
    permit: { id: string; title: string },
    user: AuthenticatedUser,
    requestIds: string[],
  ) {
    if (requestIds.length === 0 || !this.notificationsService || !this.keycloakAdmin || !user.tenantId) {
      return;
    }
    try {
      const people = await this.keycloakAdmin.listUsersForTenant(user.tenantId);
      const recipients = people
        .filter(
          (person) =>
            person.enabled &&
            person.id !== user.id &&
            person.roles.some((role) => role === 'tenant-owner' || role === 'tenant-admin'),
        )
        .map((person) => person.id);
      if (recipients.length === 0) {
        return;
      }
      const requests = await this.db
        .select({ id: hazardCatalogueRequests.id, name: hazardCatalogueRequests.name })
        .from(hazardCatalogueRequests)
        .where(inArray(hazardCatalogueRequests.id, requestIds));
      for (const request of requests) {
        await this.notificationsService.generateSystem(user.tenantId, user.id, {
          eventType: 'task_reminder',
          category: 'workflow',
          title: `Hazard to approve: ${request.name}`,
          body: `A permit asked to add "${request.name}" to the organisation hazard list.`,
          recipientUserIds: recipients,
          entityType: 'permit',
          entityId: permit.id,
          dedupeKey: `${user.tenantId}:hazard-request:${request.id}`,
          sourceModule: 'permit',
        });
      }
    } catch {
      // The hazard is already on the permit. A missed notice must not undo the save.
    }
  }

  private async assertHazardsFitPermitType(
    db: Pick<Database, 'select'>,
    tenantId: string,
    permitTypeId: string | null | undefined,
    hazards: NonNullable<CreatePermitDto['hazards']>,
    workLocationId?: string | null,
    assetIds?: string[],
  ): Promise<void> {
    if (!permitTypeId) {
      return;
    }
    const [permitType] = await db
      .select({ code: permitTypes.code })
      .from(permitTypes)
      .where(and(eq(permitTypes.id, permitTypeId), eq(permitTypes.tenantId, tenantId)));
    if (!permitType?.code) {
      return;
    }
    const ids = [...new Set(hazards.map((hazard) => hazard.hazardCategoryId).filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) {
      return;
    }
    const rows = await db
      .select({
        id: hazardCategories.id,
        name: hazardCategories.name,
        permitTypeCodes: hazardCategories.permitTypeCodes,
      })
      .from(hazardCategories)
      .where(and(eq(hazardCategories.tenantId, tenantId), inArray(hazardCategories.id, ids)));
    const linked = await this.placeLinkedHazardIds(db, tenantId, workLocationId, assetIds);
    const unfit = rows.filter(
      (row) => !linked.has(row.id) && !hazardFitsPermitType(row.permitTypeCodes, permitType.code),
    );
    if (unfit.length > 0) {
      throw new BadRequestException(
        `${unfit.map((row) => row.name).join(', ')} ${unfit.length === 1 ? 'is' : 'are'} not used on this permit type`,
      );
    }
  }

  /** Hazards linked to the selected location, its ancestors and descendants, or a selected asset. */
  private async placeLinkedHazardIds(
    db: Pick<Database, 'select'>,
    tenantId: string,
    workLocationId?: string | null,
    assetIds?: string[],
  ): Promise<Set<string>> {
    const ids = new Set<string>();
    if (workLocationId) {
      const locations = await db
        .select({ id: workLocations.id, parentId: workLocations.parentId })
        .from(workLocations)
        .where(eq(workLocations.tenantId, tenantId));
      const parentOf = new Map(locations.map((row) => [row.id, row.parentId]));
      if (parentOf.has(workLocationId)) {
        const locationIds = [workLocationId, ...descendantIds(workLocationId, parentOf)];
        let parent = parentOf.get(workLocationId) ?? null;
        while (parent) {
          locationIds.push(parent);
          parent = parentOf.get(parent) ?? null;
        }
        const links = await db
          .select({ hazardCategoryId: workLocationHazards.hazardCategoryId })
          .from(workLocationHazards)
          .where(inArray(workLocationHazards.workLocationId, locationIds));
        for (const link of links) ids.add(link.hazardCategoryId);
      }
    }
    if (assetIds && assetIds.length > 0) {
      const links = await db
        .select({ hazardCategoryId: assetHazards.hazardCategoryId })
        .from(assetHazards)
        .where(and(eq(assetHazards.tenantId, tenantId), inArray(assetHazards.assetId, assetIds)));
      for (const link of links) ids.add(link.hazardCategoryId);
    }
    return ids;
  }

  private async insertPpe(
    db: Pick<Database, 'insert'>,
    permitId: string,
    userId: string,
    ppeItems: NonNullable<CreatePermitDto['ppe']>,
  ): Promise<void> {
    if (ppeItems.length === 0) {
      return;
    }

    await db.insert(permitPpe).values(
      ppeItems.map((item) => ({
        permitId,
        ppeCatalogueId: item.ppeCatalogueId,
        quantity: item.quantity ?? 1,
        createdBy: userId,
        updatedBy: userId,
      })),
    );
  }

  private async loadLototoAttachments(
    db: Pick<Database, 'select'>,
    permitId: string,
  ): Promise<PermitLototoDetail[]> {
    const instances = await db
      .select()
      .from(permitLototoInstances)
      .where(eq(permitLototoInstances.permitId, permitId));
    if (instances.length === 0) {
      return [];
    }

    const instanceIds = instances.map((row) => row.id);
    const extras = await db
      .select()
      .from(permitLototoExtraPoints)
      .where(inArray(permitLototoExtraPoints.instanceId, instanceIds));
    const stepNa = await db
      .select()
      .from(permitLototoStepNa)
      .where(inArray(permitLototoStepNa.instanceId, instanceIds));
    const crew = await db
      .select()
      .from(permitLototoCrew)
      .where(inArray(permitLototoCrew.instanceId, instanceIds));
    const verifiers = await db
      .select()
      .from(permitLototoVerifiers)
      .where(inArray(permitLototoVerifiers.instanceId, instanceIds));
    const verificationRuns = await db
      .select()
      .from(permitLototoVerificationRuns)
      .where(inArray(permitLototoVerificationRuns.instanceId, instanceIds));

    const extrasByInstance = new Map<string, typeof extras>();
    for (const extra of extras) {
      const list = extrasByInstance.get(extra.instanceId) ?? [];
      list.push(extra);
      extrasByInstance.set(extra.instanceId, list);
    }
    const extraById = new Map(extras.map((row) => [row.id, row]));

    return instances.map((instance) => ({
      id: instance.id,
      procedureId: instance.procedureId,
      procedureVersionId: instance.procedureVersionId,
      frozenAt: instance.frozenAt,
      extraPoints: extrasByInstance.get(instance.id) ?? [],
      stepNa: stepNa
        .filter((row) => row.instanceId === instance.id)
        .map((row) => ({
          basePointId: row.basePointId,
          extraPointId: row.extraPointId,
          extraPointCode: row.extraPointId ? extraById.get(row.extraPointId)?.pointCode ?? null : null,
          reason: row.reason,
        })),
      crew: crew
        .filter((row) => row.instanceId === instance.id)
        .map((row) => ({ workforceUserId: row.workforceUserId })),
      verifiers: verifiers
        .filter((row) => row.instanceId === instance.id)
        .map((row) => ({ workforceUserId: row.workforceUserId })),
      certificateId: instance.certificateId,
      isolationTitle: instance.isolationTitle,
      verification: verificationRuns
        .filter((row) => row.instanceId === instance.id && row.signedName)
        .map((row) => ({
          phase: row.phase,
          result: row.result,
          signedName: row.signedName,
          verifiedAt: row.verifiedAt,
        })),
    }));
  }

  private async replaceLototo(
    db: Pick<Database, 'insert' | 'select' | 'delete'>,
    permitId: string,
    userId: string,
    tenantId: string,
    machineryId: string | null | undefined,
    lototoItems: PermitLototoDto[],
    assetIds: string[] = [],
    workLocationId: string | null | undefined = null,
  ): Promise<void> {
    const existing = await db
      .select({ frozenAt: permitLototoInstances.frozenAt })
      .from(permitLototoInstances)
      .where(eq(permitLototoInstances.permitId, permitId));
    assertLototoWritable(existing);

    // Clients that do not edit verifiers send none; the saved verifiers of the same procedure stay.
    const savedVerifiers = new Map<string, string[]>();
    const savedInstances = await db
      .select({ id: permitLototoInstances.id, procedureId: permitLototoInstances.procedureId })
      .from(permitLototoInstances)
      .where(eq(permitLototoInstances.permitId, permitId));
    if (savedInstances.length > 0) {
      const rows = await db
        .select({ instanceId: permitLototoVerifiers.instanceId, workforceUserId: permitLototoVerifiers.workforceUserId })
        .from(permitLototoVerifiers)
        .where(inArray(permitLototoVerifiers.instanceId, savedInstances.map((row) => row.id)));
      for (const instance of savedInstances) {
        savedVerifiers.set(
          instance.procedureId,
          rows.filter((row) => row.instanceId === instance.id).map((row) => row.workforceUserId),
        );
      }
    }

    await db.delete(permitLototo).where(eq(permitLototo.permitId, permitId));
    await db.delete(permitLototoInstances).where(eq(permitLototoInstances.permitId, permitId));
    if (lototoItems.length === 0) {
      return;
    }
    const selected = new Set([...assetIds, machineryId].filter((id): id is string => Boolean(id)));
    if (selected.size === 0 && !workLocationId) {
      throw new BadRequestException('A work location is required when attaching LOTOTO procedures');
    }

    const ids = [...new Set(lototoItems.map((item) => item.procedureId))];
    if (ids.length !== lototoItems.length) {
      throw new BadRequestException('Each LOTOTO procedure can only be attached once');
    }

    const rows = await db
      .select({
        id: lototoProcedures.id,
        machineryId: lototoProcedures.machineryId,
        assetId: lototoProcedures.assetId,
        workLocationId: lototoProcedures.workLocationId,
        publishedVersionId: lototoProcedures.publishedVersionId,
        status: lototoProcedures.status,
      })
      .from(lototoProcedures)
      .where(and(eq(lototoProcedures.tenantId, tenantId), inArray(lototoProcedures.id, ids)));

    if (rows.length !== ids.length) {
      throw new BadRequestException('One or more LOTOTO procedures were not found');
    }
    if (
      rows.some(
        (row) =>
          !selected.has(row.assetId ?? '') &&
          !selected.has(row.machineryId ?? '') &&
          !(row.workLocationId && !row.assetId && row.workLocationId === workLocationId),
      )
    ) {
      throw new BadRequestException('LOTOTO procedures must belong to the selected location or a selected asset');
    }
    if (rows.some((row) => row.status !== 'published' || !row.publishedVersionId)) {
      throw new BadRequestException('Only published LOTOTO procedures can be attached');
    }

    const byId = new Map(rows.map((row) => [row.id, row]));
    const versionIds = rows.map((row) => row.publishedVersionId!);
    const basePoints = await db
      .select({
        id: lototoProcedureLockoutPoints.id,
        versionId: lototoProcedureLockoutPoints.versionId,
      })
      .from(lototoProcedureLockoutPoints)
      .where(inArray(lototoProcedureLockoutPoints.versionId, versionIds));
    const basePointIds = new Set(basePoints.map((point) => point.id));
    const chosenIds = [...new Set(lototoItems.flatMap((item) => (item.certificateId ? [item.certificateId] : [])))];
    const chosenCertificates =
      chosenIds.length === 0
        ? []
        : await db
            .select({
              id: isolationCertificates.id,
              certificateNumber: isolationCertificates.certificateNumber,
              procedureId: isolationCertificates.procedureId,
              status: isolationCertificates.status,
            })
            .from(isolationCertificates)
            .where(
              and(eq(isolationCertificates.tenantId, tenantId), inArray(isolationCertificates.id, chosenIds)),
            );
    const certificateById = new Map(chosenCertificates.map((row) => [row.id, row]));
    for (const item of lototoItems) {
      if (!item.certificateId) continue;
      const certificate = certificateById.get(item.certificateId);
      if (!certificate) {
        throw new BadRequestException('Selected isolation was not found');
      }
      if (certificate.status === 'closed') {
        throw new BadRequestException(`${certificate.certificateNumber} is closed`);
      }
      if (certificate.procedureId !== item.procedureId) {
        throw new BadRequestException(`${certificate.certificateNumber} belongs to a different procedure`);
      }
    }
    // Isolation names may be empty on draft save; handoff/submit require them when LOTOTO is required.
    for (const item of lototoItems) {
      if (item.certificateId) continue;
      const title = item.isolationTitle?.trim() ?? '';
      if (title.length > 255) {
        throw new BadRequestException('Isolation name must be 255 characters or fewer');
      }
    }

    for (const item of lototoItems) {
      const procedure = byId.get(item.procedureId)!;
      const [instance] = await db
        .insert(permitLototoInstances)
        .values({
          permitId,
          procedureId: procedure.id,
          procedureVersionId: procedure.publishedVersionId!,
          certificateId: item.certificateId ?? null,
          isolationTitle: item.certificateId ? null : (item.isolationTitle?.trim() || null),
          createdBy: userId,
          updatedBy: userId,
        })
        .returning();

      const extraPoints = (item.extraPoints ?? []).filter((point) => point.pointCode.trim());
      const extraByCode = new Map<string, string>();
      const allowedEnergy = await allowedEnergyCodes(db, tenantId);
      for (const [index, point] of extraPoints.entries()) {
        if (!point.energyType.trim()) {
          throw new BadRequestException('Extra isolation points need an energy type');
        }
        if (!allowedEnergy.has(point.energyType.trim())) {
          throw new BadRequestException('Choose an energy source from the list');
        }
        const [extra] = await db
          .insert(permitLototoExtraPoints)
          .values({
            instanceId: instance.id,
            sortOrder: index,
            pointCode: point.pointCode.trim(),
            energyType: point.energyType.trim(),
            energyOtherText: point.energyOtherText?.trim() || null,
            magnitude: point.magnitude,
            locationText: point.locationText,
            action: point.action,
            device: point.device,
            verificationMethod: point.verificationMethod,
            createdBy: userId,
            updatedBy: userId,
          })
          .returning();
        extraByCode.set(extra.pointCode, extra.id);
      }

      for (const na of item.stepNa ?? []) {
        if (!na.reason.trim()) {
          throw new BadRequestException('N/A isolation steps require a reason');
        }
        const hasBase = Boolean(na.basePointId);
        const extraCode = na.extraPointCode?.trim();
        if (hasBase === Boolean(extraCode)) {
          throw new BadRequestException('Each N/A step must target either a base point or an extra point');
        }
        if (na.basePointId && !basePointIds.has(na.basePointId)) {
          throw new BadRequestException('N/A base points must belong to the selected procedure');
        }
        const extraPointId = extraCode ? extraByCode.get(extraCode) : undefined;
        if (extraCode && !extraPointId) {
          throw new BadRequestException('N/A extra points must match an extra isolation point on this permit');
        }
        await db.insert(permitLototoStepNa).values({
          instanceId: instance.id,
          basePointId: na.basePointId,
          extraPointId,
          reason: na.reason.trim(),
          createdBy: userId,
          updatedBy: userId,
        });
      }

      const [primaryOperator] = await db
        .select({ workforceUserId: permitExecutors.workforceUserId })
        .from(permitExecutors)
        .where(and(eq(permitExecutors.permitId, permitId), eq(permitExecutors.isPrimary, true)));
      const crewIds = item.crew
        ? [...new Set(item.crew.map((row) => row.workforceUserId).filter((id): id is string => Boolean(id)))]
        : primaryOperator
          ? [primaryOperator.workforceUserId]
          : [];
      const keptVerifiers = savedVerifiers.get(item.procedureId);
      const verifierIds = [
        ...new Set(
          item.verifiers?.length
            ? item.verifiers.map((row) => row.workforceUserId)
            : keptVerifiers?.length
              ? keptVerifiers
              : [primaryOperator?.workforceUserId],
        ),
      ].filter((id): id is string => Boolean(id));
      if (crewIds.length > 0) {
        await db.insert(permitLototoCrew).values(
          crewIds.map((workforceUserId) => ({
            instanceId: instance.id,
            workforceUserId,
            createdBy: userId,
            updatedBy: userId,
          })),
        );
      }
      if (verifierIds.length > 0) {
        await db.insert(permitLototoVerifiers).values(
          verifierIds.map((workforceUserId) => ({
            instanceId: instance.id,
            workforceUserId,
            createdBy: userId,
            updatedBy: userId,
          })),
        );
      }
    }
  }

  /** Old drafts store plant, location and workstation. Submit copies those onto the new place fields. */
  private async backfillPlaceFromLegacy(
    db: Pick<Database, 'select' | 'update'>,
    permit: typeof permits.$inferSelect,
  ) {
    let workLocationId = permit.workLocationId;
    let siteId = permit.siteId;
    if (!workLocationId) {
      for (const candidate of [permit.workstationId, permit.locationId, permit.departmentId]) {
        if (!candidate) continue;
        const [found] = await db
          .select({ id: workLocations.id, siteId: workLocations.siteId })
          .from(workLocations)
          .where(and(eq(workLocations.id, candidate), eq(workLocations.tenantId, permit.tenantId)));
        if (found) {
          workLocationId = found.id;
          siteId = siteId ?? found.siteId;
          break;
        }
      }
    }
    if (!siteId && permit.plantId) {
      const [site] = await db
        .select({ id: sites.id })
        .from(sites)
        .where(and(eq(sites.id, permit.plantId), eq(sites.tenantId, permit.tenantId)));
      siteId = site?.id ?? null;
    }
    if (!siteId && workLocationId) {
      const [location] = await db
        .select({ siteId: workLocations.siteId })
        .from(workLocations)
        .where(eq(workLocations.id, workLocationId));
      siteId = location?.siteId ?? null;
    }
    if (siteId === permit.siteId && workLocationId === permit.workLocationId) {
      return permit;
    }
    const [updated] = await db
      .update(permits)
      .set({ siteId, workLocationId, updatedAt: new Date() })
      .where(eq(permits.id, permit.id))
      .returning();
    return updated ?? permit;
  }

  /** Keep hand-added and removed rows. Add, tighten, or drop catalogue defaults. */
  private async syncGasDefaults(
    db: Pick<Database, 'insert' | 'select' | 'delete' | 'update'>,
    permitId: string,
    user: AuthenticatedUser,
    tenantId: string,
    workLocationId: string,
    assetIds: string[],
  ): Promise<string[]> {
    const defaults = await this.gasTestingService!.defaults(user, workLocationId, assetIds);
    const current = await db.select().from(permitGasTesting).where(eq(permitGasTesting.permitId, permitId));
    const byKey = new Map(current.map((row) => [row.parameter.trim().toLowerCase(), row]));
    const seen = new Set<string>();
    const changes: string[] = [];
    for (const item of defaults) {
      const key = item.parameter.trim().toLowerCase();
      seen.add(key);
      const existing = byKey.get(key);
      if (!existing) {
        await db.insert(permitGasTesting).values({
          permitId,
          gasTestingCatalogueId: item.catalogueId ?? null,
          workstationId: item.minimumSource.id,
          parameter: item.parameter,
          unit: item.unit,
          minimum: item.minimum,
          maximum: item.maximum,
          sourceKind: item.minimumSource.kind,
          sourceId: item.minimumSource.id,
          handAdded: false,
          createdBy: user.id,
          updatedBy: user.id,
        });
        changes.push(`Added ${item.parameter} from ${item.minimumSource.name}`);
        continue;
      }
      if (existing.removedReason?.trim() || existing.handAdded) continue;
      const minimum = Math.max(existing.minimum, item.minimum);
      const maximum = Math.min(existing.maximum, item.maximum);
      if (minimum > maximum) continue;
      const catalogueId = existing.gasTestingCatalogueId ?? item.catalogueId ?? null;
      if (
        minimum !== existing.minimum ||
        maximum !== existing.maximum ||
        catalogueId !== existing.gasTestingCatalogueId
      ) {
        await db
          .update(permitGasTesting)
          .set({
            gasTestingCatalogueId: catalogueId,
            minimum,
            maximum,
            unit: item.unit,
            sourceKind: item.minimumSource.kind,
            sourceId: item.minimumSource.id,
            updatedBy: user.id,
            updatedAt: new Date(),
          })
          .where(eq(permitGasTesting.id, existing.id));
        if (minimum !== existing.minimum || maximum !== existing.maximum) {
          changes.push(`Tightened ${item.parameter} to ${minimum}–${maximum} ${item.unit}`);
        }
      }
    }
    for (const row of current) {
      const key = row.parameter.trim().toLowerCase();
      if (seen.has(key) || row.handAdded || row.removedReason?.trim()) continue;
      await db.delete(permitGasTesting).where(eq(permitGasTesting.id, row.id));
      changes.push(`Removed ${row.parameter}; it is no longer a default for this place`);
    }
    const remaining = await db
      .select({ removedReason: permitGasTesting.removedReason })
      .from(permitGasTesting)
      .where(eq(permitGasTesting.permitId, permitId));
    const required = remaining.some((row) => !row.removedReason?.trim());
    await db
      .update(permits)
      .set({ gasTestingRequired: required, updatedAt: new Date() })
      .where(and(eq(permits.id, permitId), eq(permits.tenantId, tenantId)));
    return changes;
  }

  /** Configured gas tests of this place, keyed by parameter. */
  private async configuredGasByParameter(
    user: AuthenticatedUser,
    workLocationId: string,
    assetIds: string[],
  ): Promise<Map<string, ReturnType<typeof mergeGasLimits>[number]>> {
    const defaults = mergeGasLimits(await this.gasTestingService!.collect(user, workLocationId, assetIds));
    return new Map(defaults.map((row) => [row.parameter.trim().toLowerCase(), row]));
  }

  /** A configured test saved without its catalogue id is linked back by parameter. */
  private async linkConfiguredGasRows(
    db: Pick<Database, 'select' | 'update'>,
    permitId: string,
    user: AuthenticatedUser,
    workLocationId: string,
    assetIds: string[],
  ): Promise<void> {
    const current = await db.select().from(permitGasTesting).where(eq(permitGasTesting.permitId, permitId));
    const pending = current.filter((row) => !row.gasTestingCatalogueId && !row.handAdded);
    if (pending.length === 0) {
      return;
    }
    const configured = await this.configuredGasByParameter(user, workLocationId, assetIds);
    for (const row of pending) {
      const match = configured.get(row.parameter.trim().toLowerCase());
      if (!match?.catalogueId) continue;
      await db
        .update(permitGasTesting)
        .set({
          gasTestingCatalogueId: match.catalogueId,
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(eq(permitGasTesting.id, row.id));
    }
  }

  private async insertGasTesting(
    db: Pick<Database, 'insert' | 'select'>,
    permitId: string,
    userId: string,
    tenantId: string,
    place: { workstationId?: string | null; workLocationId?: string | null; assetIds?: string[] },
    items: NonNullable<CreatePermitDto['gasTesting']>,
    user?: AuthenticatedUser,
  ): Promise<void> {
    if (items.length === 0) return;
    // A test sent without its catalogue id but named like a configured test of this place is that configured test.
    const configuredByParameter =
      this.gasTestingService && user && place.workLocationId && items.some((item) => !item.gasTestingCatalogueId)
        ? await this.configuredGasByParameter(user, place.workLocationId, place.assetIds ?? [])
        : new Map<string, ReturnType<typeof mergeGasLimits>[number]>();
    const catalogueIdOf = (item: (typeof items)[number]) =>
      item.gasTestingCatalogueId ??
      (item.parameter ? configuredByParameter.get(item.parameter.trim().toLowerCase())?.catalogueId : undefined);
    const catalogueItems = items
      .map((item) => ({ ...item, gasTestingCatalogueId: catalogueIdOf(item) }))
      .filter((item) => item.gasTestingCatalogueId);
    const handItems = items.filter((item) => !catalogueIdOf(item));
    const seen = new Set<string>();
    const take = (parameter: string) => {
      const key = parameter.trim().toLowerCase();
      if (seen.has(key)) {
        throw new BadRequestException(`Gas test ${parameter.trim()} is listed more than once`);
      }
      seen.add(key);
    };
    const values: Array<typeof permitGasTesting.$inferInsert> = [];

    if (catalogueItems.length > 0) {
      const ids = [...new Set(catalogueItems.map((item) => item.gasTestingCatalogueId!))];
      const rows = await db
        .select()
        .from(gasTestingCatalogue)
        .where(and(eq(gasTestingCatalogue.tenantId, tenantId), inArray(gasTestingCatalogue.id, ids)));
      if (rows.length !== ids.length) {
        throw new BadRequestException('One or more gas testing items were not found');
      }
      const byId = new Map(rows.map((row) => [row.id, row]));
      const checkPlace = Boolean(this.gasTestingService && user && place.workLocationId);
      const offered = checkPlace
        ? await this.gasTestingService!.collect(user!, place.workLocationId!, place.assetIds ?? [])
        : [];
      const mergedByParameter = new Map(
        mergeGasLimits(offered).map((row) => [row.parameter.trim().toLowerCase(), row]),
      );
      for (const item of catalogueItems) {
        const source = byId.get(item.gasTestingCatalogueId!)!;
        if (!source.isActive) {
          throw new BadRequestException('This gas test is not offered');
        }
        const matches = offered.filter((row) => row.catalogueId === source.id);
        const placeLimit = mergedByParameter.get(source.parameter.trim().toLowerCase());
        if (placeLimit && matches.length === 0) {
          throw new ConflictException(
            `Restore ${placeLimit.parameter}. A second ${placeLimit.parameter} test is not allowed.`,
          );
        }
        const floor = placeLimit ?? source;
        // A configured test linked back by its name keeps limits inside the configured range.
        const linked = !items.some((sent) => sent.gasTestingCatalogueId === source.id);
        const minimum = linked ? Math.max(item.minimum ?? floor.minimum, floor.minimum) : item.minimum ?? source.minimum;
        const maximum = linked ? Math.min(item.maximum ?? floor.maximum, floor.maximum) : item.maximum ?? source.maximum;
        if (minimum >= maximum) {
          throw new BadRequestException(`Gas test ${source.parameter}: minimum must be less than maximum`);
        }
        if (limitIsLooser({ minimum, maximum }, floor)) {
          throw new UnprocessableEntityException(
            `Gas test ${source.parameter} cannot be given a wider limit than the configured range`,
          );
        }
        const chosen = matches.find((row) => row.source.kind === 'asset') ?? matches[0];
        const placeId = chosen?.source.id ?? place.workLocationId ?? place.workstationId;
        if (!placeId) {
          throw new BadRequestException('A work location is required when adding a gas test');
        }
        take(source.parameter);
        values.push({
          permitId,
          gasTestingCatalogueId: source.id,
          workstationId: placeId,
          parameter: source.parameter,
          unit: source.unit,
          minimum,
          maximum,
          removedReason: item.removedReason?.trim() || null,
          sourceKind: chosen?.source.kind === 'asset' ? 'asset' : 'work_location',
          sourceId: chosen?.source.id ?? placeId,
          handAdded: false,
          createdBy: userId,
          updatedBy: userId,
        });
      }
    }

    if (handItems.length > 0) {
      const placeId = place.workLocationId ?? place.workstationId;
      if (!placeId) {
        throw new BadRequestException('A work location is required when adding a gas test');
      }
      for (const item of handItems) {
        if (item.removedReason) {
          throw new BadRequestException('A hand-added gas test cannot be removed; leave it out of the list');
        }
        const parameter = item.parameter?.trim();
        const unit = item.unit?.trim();
        if (!parameter || !unit || item.minimum == null || item.maximum == null) {
          throw new BadRequestException('A hand-added gas test needs a parameter, unit, minimum and maximum');
        }
        if (item.minimum >= item.maximum) {
          throw new BadRequestException('Minimum must be less than maximum');
        }
        take(parameter);
        values.push({
          permitId,
          gasTestingCatalogueId: null,
          workstationId: placeId,
          parameter,
          unit,
          minimum: item.minimum,
          maximum: item.maximum,
          handAdded: true,
          createdBy: userId,
          updatedBy: userId,
        });
      }
    }

    if (values.length > 0) {
      await db.insert(permitGasTesting).values(values);
    }
  }

  private async resolvePermitPlace(
    db: Pick<Database, 'select'>,
    tenantId: string,
    user: AuthenticatedUser,
    siteId: string | null,
    workLocationId: string | null,
  ) {
    let site = siteId;
    let placePath: string | null = null;
    if (workLocationId) {
      const [location] = await db
        .select({
          siteId: workLocations.siteId,
          pathText: workLocations.pathText,
          status: workLocations.status,
        })
        .from(workLocations)
        .where(and(eq(workLocations.id, workLocationId), eq(workLocations.tenantId, tenantId)));
      if (!location || location.status === 'archived') {
        throw new BadRequestException('Work location not found');
      }
      if (site && site !== location.siteId) {
        throw new BadRequestException('Work location is not on the selected site');
      }
      site = location.siteId;
      placePath = location.pathText;
    }
    if (site) {
      const [found] = await db
        .select({ id: sites.id, status: sites.status })
        .from(sites)
        .where(and(eq(sites.id, site), eq(sites.tenantId, tenantId)));
      if (!found || found.status === 'archived') {
        throw new BadRequestException('Site not found');
      }
      if (!isTenantPrivileged(user.roles) && !user.roles.includes('platform-admin')) {
        const [member] = await db
          .select({ id: siteMembers.id })
          .from(siteMembers)
          .where(
            and(eq(siteMembers.tenantId, tenantId), eq(siteMembers.siteId, site), eq(siteMembers.userId, user.id)),
          );
        if (!member) throw new NotFoundException('Site not found');
      }
    }
    return { siteId: site, workLocationId, placePath };
  }

  private async replacePermitAssets(
    db: Pick<Database, 'insert' | 'select' | 'delete'>,
    permitId: string,
    userId: string,
    tenantId: string,
    siteId: string | null,
    assetIds: string[],
  ) {
    const unique = [...new Set(assetIds)];
    if (unique.length > 0) {
      if (!siteId) throw new BadRequestException('A site is required when selecting assets');
      const rows = await db
        .select({ id: assets.id, siteId: assets.siteId, status: assets.status })
        .from(assets)
        .where(and(eq(assets.tenantId, tenantId), inArray(assets.id, unique)));
      if (rows.length !== unique.length || rows.some((row) => row.siteId !== siteId || row.status === 'archived')) {
        throw new BadRequestException('Assets must be active records on the permit site');
      }
    }
    await db.delete(permitAssets).where(eq(permitAssets.permitId, permitId));
    if (unique.length > 0) {
      await db.insert(permitAssets).values(
        unique.map((assetId) => ({
          permitId,
          assetId,
          createdBy: userId,
          updatedBy: userId,
        })),
      );
    }
  }

  private async replaceRecordedCrew(
    db: Pick<Database, 'insert' | 'delete'>,
    permitId: string,
    userId: string,
    rows: Array<{ name: string; phone: string }>,
  ) {
    await db.delete(permitRecordedCrew).where(eq(permitRecordedCrew.permitId, permitId));
    const seen = new Set<string>();
    const unique = rows.filter((row) => {
      const name = row.name.trim();
      const phone = row.phone.trim();
      if (!name || !phone) return false;
      const key = `${name.toLowerCase()}|${phone}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (unique.length === 0) return;
    await db.insert(permitRecordedCrew).values(
      unique.map((row) => ({
        permitId,
        name: row.name.trim(),
        phone: row.phone.trim(),
        createdBy: userId,
        updatedBy: userId,
      })),
    );
  }

  private async insertExecutors(
    db: Pick<Database, 'insert'>,
    permitId: string,
    userId: string,
    executors: NonNullable<CreatePermitDto['executors']>,
    receiverIds: Array<string | null | undefined>,
  ): Promise<void> {
    if (executors.length === 0) {
      return;
    }

    assertPermitSegregationOfDuties({
      receiverIds,
      executorIds: executors.map((executor) => executor.workforceUserId),
    });

    await db.insert(permitExecutors).values(
      executors.map((executor) => ({
        permitId,
        workforceUserId: executor.workforceUserId,
        isPrimary: executor.isPrimary ?? false,
        createdBy: userId,
        updatedBy: userId,
      })),
    );
  }

  private async insertAssignees(
    db: Pick<Database, 'insert'>,
    table: typeof permitViewers | typeof permitSafetyOfficers,
    permitId: string,
    userId: string,
    rows: Array<{ workforceUserId: string }>,
  ): Promise<void> {
    if (rows.length === 0) {
      return;
    }

    await db.insert(table).values(
      rows.map((row) => ({
        permitId,
        workforceUserId: row.workforceUserId,
        createdBy: userId,
        updatedBy: userId,
      })),
    );
  }

  private assertCanMoveDraft(
    user: AuthenticatedUser,
    detail: PermitDetail,
    action: 'handoff' | 'return',
  ): void {
    if (isTenantPrivileged(user.roles) || user.roles.includes('platform-admin')) {
      return;
    }
    if (action === 'handoff') {
      const holder = parseDraftHolder(detail.permit.draftHolder);
      if (holder === 'receiver' && detail.permit.createdBy === user.id) {
        return;
      }
      if (holder === 'operator' && isAssignedExecutor(detail, user.id)) {
        return;
      }
      if (holder === 'safety_officer' && isAssignedSafetyOfficer(detail, user.id)) {
        return;
      }
      throw new ForbiddenException('Only the current holder can hand this draft over');
    }
    const heldBy = detail.permit.draftHeldBy;
    if (heldBy && heldBy === user.id) {
      return;
    }
    const holder = parseDraftHolder(detail.permit.draftHolder);
    if (holder === 'operator' && isAssignedExecutor(detail, user.id)) {
      return;
    }
    if (holder === 'safety_officer' && isAssignedSafetyOfficer(detail, user.id)) {
      return;
    }
    if (holder === 'ready_for_review' && detail.permit.createdBy === user.id) {
      return;
    }
    throw new ForbiddenException('Only the current holder can return this draft');
  }

  private assertHandoffReady(
    detail: PermitDetail,
    from: DraftHolder,
    to: DraftHolder,
    message = 'Complete your sections before handing over',
  ): void {
    const errors = collectHandoffLeavingErrors(detail, from, to, draftPeople(detail));
    if (errors.length > 0) {
      throw new BadRequestException({
        message,
        error: 'VALIDATION_ERROR',
        details: errors,
      });
    }
  }

  private heldByFor(holder: DraftHolder, detail: PermitDetail): string | null {
    if (holder === 'receiver' || holder === 'ready_for_review') {
      return detail.permit.createdBy;
    }
    if (holder === 'operator') {
      const primary = detail.executors.find((row) => row.isPrimary) ?? detail.executors[0];
      return primary?.workforceUserId ?? null;
    }
    return detail.safetyOfficers[0]?.workforceUserId ?? null;
  }

  private async notifyDraftHolder(
    detail: PermitDetail,
    tenantId: string,
    actorId: string,
    action: 'handoff' | 'return',
  ): Promise<void> {
    const heldBy = detail.permit.draftHeldBy;
    if (!heldBy || heldBy === actorId) {
      return;
    }
    const holder = parseDraftHolder(detail.permit.draftHolder);
    const work = holderNextWork(holder);
    const role = holderStageLabel(holder);
    const appUrl = (this.configService.get<string>('appPublicUrl') ?? 'http://localhost:3000').replace(/\/$/, '');
    const permitUrl = `${appUrl}/permits/${detail.permit.id}/edit`;
    const title = detail.permit.title;
    const verb = action === 'handoff' ? 'handed over to you' : 'returned to you';
    const reason = action === 'return' ? detail.permit.draftReturnReason?.trim() : '';
    const body = [
      `Permit "${title}" was ${verb}. You hold the draft as ${role}. Complete: ${work}.`,
      reason ? `Why return: ${reason}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      await this.notificationsService?.generateSystem(tenantId, actorId, {
        eventType: 'task_reminder',
        category: 'workflow',
        title: action === 'handoff' ? `Draft handed to you: ${title}` : `Draft returned to you: ${title}`,
        body,
        entityType: 'permit',
        entityId: detail.permit.id,
        recipientUserIds: [heldBy],
        sourceModule: 'permit',
      });
    } catch {
      // In-app notify is best-effort; email still goes out.
    }

    const [recipient] = await this.db
      .select({ email: tenantUsers.email, firstName: tenantUsers.firstName })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.keycloakUserId, heldBy)))
      .limit(1);
    if (recipient?.email) {
      await this.mailService.send({
        to: recipient.email,
        subject: action === 'handoff' ? `Draft handed to you: ${title}` : `Draft returned to you: ${title}`,
        text: `Hello${recipient.firstName ? ` ${recipient.firstName}` : ''},\n\n${body}\n\nOpen the permit: ${permitUrl}\n`,
      });
    }
  }

  private async notifyAssignedExecutors(
    detail: PermitDetail,
    tenantId: string,
    previousIds: Set<string>,
  ): Promise<void> {
    const added = detail.executors
      .map((row) => row.workforceUserId)
      .filter((id) => !previousIds.has(id));
    if (added.length === 0) {
      return;
    }

    const recipients = await this.db
      .select({ email: tenantUsers.email, firstName: tenantUsers.firstName })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.tenantId, tenantId), inArray(tenantUsers.keycloakUserId, added)));

    const appUrl = (
      this.configService.get<string>('appPublicUrl') ?? 'http://localhost:3000'
    ).replace(/\/$/, '');
    const permitUrl = `${appUrl}/permits/${detail.permit.id}`;
    const title = detail.permit.title;

    await Promise.all(
      recipients
        .filter((row) => row.email)
        .map((row) =>
          this.mailService.send({
            to: row.email,
            subject: `Assigned as executor: ${title}`,
            text: `Hello${row.firstName ? ` ${row.firstName}` : ''},\n\nYou have been assigned as an executor on permit "${title}".\n\nOpen the permit: ${permitUrl}\n\nComplete the on-site details. The job issuer will submit the permit.`,
          }),
        ),
    );
  }

  private async loadScheduleValidationOptions(tenantId: string) {
    const [org] = await this.db
      .select({
        timezone: organisations.timezone,
        maxMultiDayValidityDays: organisations.maxMultiDayValidityDays,
        operationalDayCutoff: organisations.operationalDayCutoff,
        overtimeApproverRole: organisations.overtimeApproverRole,
      })
      .from(organisations)
      .where(eq(organisations.tenantId, tenantId))
      .limit(1);

    const settings = resolveMultiDayTenantSettings(org ?? null);
    return {
      timezone: org?.timezone?.trim() || 'UTC',
      operationalDayCutoff: settings.operationalDayCutoff,
      maxMultiDayValidityDays: settings.maxMultiDayValidityDays,
    };
  }

  /** Multi-day is derived from dates; reject false claims and over-max spans. */
  private async assertMultiDayScheduleOrThrow(
    tenantId: string,
    plannedStartAt: Date | null | undefined,
    plannedEndAt: Date | null | undefined,
    claimedIsMultiDay?: boolean,
  ): Promise<void> {
    if (!plannedStartAt || !plannedEndAt) {
      return;
    }
    const options = await this.loadScheduleValidationOptions(tenantId);
    const errors = multiDayScheduleErrors(plannedStartAt, plannedEndAt, {
      ...options,
      claimedIsMultiDay,
    });
    if (errors.length > 0) {
      throw new BadRequestException({
        message: 'Permit validation failed',
        error: 'VALIDATION_ERROR',
        details: errors,
      });
    }
  }

  private requireTenant(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new ForbiddenException('Tenant context is required');
    }
    return user.tenantId;
  }
}

/** Owner cleanup of a test permit. Turns delete-locks off for this transaction, then back on before commit. */
async function setPermitPurgeTriggers(
  tx: { execute: (query: ReturnType<typeof sql.raw>) => Promise<unknown> },
  enabled: boolean,
): Promise<void> {
  const verb = enabled ? 'ENABLE' : 'DISABLE';
  await tx.execute(sql.raw(`
DO $purge$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT DISTINCT c.relname AS table_name
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND NOT t.tgisinternal
      AND (t.tgtype & 8) <> 0
  LOOP
    EXECUTE format('ALTER TABLE public.%I ${verb} TRIGGER USER', r.table_name);
  END LOOP;
END
$purge$
`));
}
