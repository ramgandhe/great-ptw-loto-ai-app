import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { requireActorId } from '../../common/helpers/require-actor-id';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import {
  assets,
  incidentEquipment,
  incidentEvidence,
  incidentPermits,
  incidents,
  machineryCatalogue,
  permits,
  sites,
  workLocations,
} from '../../database/schema';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { AuditService } from '../logging/audit.service';
import { CanonicalNotificationService } from '../notifications/canonical-notification.service';
import { UploadedFilePayload } from '../permit/uploaded-file.interface';
import { IncidentCacheService } from './incident-cache.service';
import { IncidentLogService } from './incident-log.service';
import {
  ALLOWED_INCIDENT_EVIDENCE_CONTENT_TYPES,
  MAX_INCIDENT_EVIDENCE_SIZE_BYTES,
} from './incidents.constants';
import { IncidentSeverityLifecycleService } from './incident-severity-lifecycle.service';
import {
  CreateIncidentDto,
  HodDecisionDto,
  UpdateIncidentDto,
  UploadIncidentEvidenceDto,
} from './dto/incident.dto';

@Injectable()
export class IncidentsService {
  private readonly logger = new Logger(IncidentsService.name);

  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly auditService: AuditService,
    private readonly cacheService: IncidentCacheService,
    private readonly logService: IncidentLogService,
    private readonly storageService: StorageService,
    private readonly configService: ConfigService,
    private readonly severityLifecycle: IncidentSeverityLifecycleService,
    private readonly canonicalNotificationService: CanonicalNotificationService,
  ) {}

  async create(dto: CreateIncidentDto, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    const actorId = requireActorId(user);
    const submit = dto.submit === true;
    const severityPath =
      dto.severityPath ??
      (dto.incidentType === 'incident' ? 'accident' : 'near_miss');

    if (dto.permitIds?.length) {
      await this.assertPermitsBelongToTenant(dto.permitIds, tenantId);
    }
    if (dto.machineryIds?.length) {
      await this.assertMachineryBelongToTenant(dto.machineryIds, tenantId);
    }
    if (dto.assetIds?.length) {
      await this.assertAssetsBelongToTenant(dto.assetIds, tenantId);
    }
    const place = await this.resolveIncidentPlace(tenantId, dto);
    if (submit && (!place.siteId || !place.workLocationId)) {
      throw new BadRequestException('A site and a work location are required');
    }

    const reference = this.generateReference();
    const now = new Date();
    const status = submit
      ? severityPath === 'accident'
        ? 'open'
        : 'pending_hod_decision'
      : 'draft';

    const [row] = await this.db
      .insert(incidents)
      .values({
        tenantId,
        reference,
        incidentType: dto.incidentType,
        severityPath,
        status,
        title: dto.title,
        description: dto.description,
        locationDescription: dto.locationDescription ?? '',
        occurredAt: new Date(dto.occurredAt),
        priority: dto.priority ?? 'medium',
        reportedBy: actorId,
        submittedBy: submit ? actorId : null,
        submittedAt: submit ? now : null,
        plantId: dto.plantId ?? null,
        locationId: dto.locationId ?? null,
        workstationId: dto.workstationId ?? null,
        siteId: place.siteId,
        workLocationId: place.workLocationId,
        createdBy: actorId,
        updatedBy: actorId,
      })
      .returning();

    await this.linkAssociations(row.id, tenantId, actorId, dto.permitIds, dto.machineryIds, dto.assetIds);

    if (submit) {
      await this.severityLifecycle.applyOnSubmit(row.id, tenantId, actorId, severityPath);
    }

    await this.auditService.log({
      action: submit ? 'incident.submitted' : 'incident.created',
      entityType: 'incident',
      entityId: row.id,
      userId: actorId,
      tenantId,
      metadata: { reference, incidentType: dto.incidentType, severityPath },
    });

    this.logService.logEvent({
      action: submit ? 'incident.submitted' : 'incident.created',
      incidentId: row.id,
      tenantId,
      userId: actorId,
      metadata: { reference, incidentType: dto.incidentType },
    });

    if (submit) {
      try {
        await this.canonicalNotificationService.fromIncidentReported({
          tenantId,
          incidentId: row.id,
          actorId,
          reference: row.reference,
          severityPath,
        });
      } catch (err) {
        this.logger.error(
          `Failed to dispatch incident notification for ${row.id}: ${err instanceof Error ? err.message : String(err)}`,
        );
        await this.auditService.log({
          action: 'incident.notification_failed',
          entityType: 'incident',
          entityId: row.id,
          userId: actorId,
          tenantId,
          metadata: { error: err instanceof Error ? err.message : String(err) },
        });
        this.logService.logEvent({
          action: 'incident.notification_failed',
          incidentId: row.id,
          tenantId,
          userId: actorId,
          metadata: { error: err instanceof Error ? err.message : String(err) },
        });
      }
    }

    await this.cacheService.invalidateIncident(tenantId, row.id);
    return this.loadDetail(row.id, tenantId);
  }

  async list(user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    const cached = await this.cacheService.getList<
      Awaited<ReturnType<IncidentsService['loadList']>>
    >(tenantId);
    if (cached) {
      return cached;
    }
    const rows = await this.loadList(tenantId);
    await this.cacheService.setList(tenantId, rows);
    return rows;
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    const cached = await this.cacheService.getDetail<
      Awaited<ReturnType<IncidentsService['loadDetail']>>
    >(tenantId, id);
    if (cached) {
      return cached;
    }
    const detail = await this.loadDetail(id, tenantId);
    await this.cacheService.setDetail(tenantId, id, detail);
    return detail;
  }

  async update(id: string, dto: UpdateIncidentDto, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    const actorId = requireActorId(user);
    const incident = await this.requireIncident(id, tenantId);

    if (incident.status !== 'draft') {
      throw new ConflictException('Only draft incidents can be updated');
    }

    const [row] = await this.db
      .update(incidents)
      .set({
        title: dto.title ?? incident.title,
        description: dto.description ?? incident.description,
        locationDescription: dto.locationDescription ?? incident.locationDescription,
        priority: dto.priority ?? incident.priority,
        plantId: dto.plantId === undefined ? incident.plantId : dto.plantId,
        locationId: dto.locationId === undefined ? incident.locationId : dto.locationId,
        workstationId:
          dto.workstationId === undefined ? incident.workstationId : dto.workstationId,
        siteId: dto.siteId === undefined ? incident.siteId : dto.siteId,
        workLocationId: dto.workLocationId === undefined ? incident.workLocationId : dto.workLocationId,
        updatedBy: actorId,
        updatedAt: new Date(),
      })
      .where(and(eq(incidents.id, id), eq(incidents.tenantId, tenantId)))
      .returning();

    await this.auditService.log({
      action: 'incident.updated',
      entityType: 'incident',
      entityId: id,
      userId: actorId,
      tenantId,
    });

    await this.cacheService.invalidateIncident(tenantId, id);
    return row;
  }

  async submit(id: string, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    const actorId = requireActorId(user);
    const incident = await this.requireIncident(id, tenantId);

    if (incident.status !== 'draft') {
      throw new ConflictException('Only draft incidents can be submitted');
    }

    if (!incident.title?.trim() || !incident.description?.trim()) {
      throw new BadRequestException('Incident title and description are required to submit');
    }
    const placed = await this.resolveIncidentPlace(tenantId, {
      siteId: incident.siteId ?? undefined,
      workLocationId: incident.workLocationId ?? undefined,
      plantId: incident.plantId ?? undefined,
      locationId: incident.locationId ?? undefined,
      workstationId: incident.workstationId ?? undefined,
    });
    if (!placed.siteId || !placed.workLocationId) {
      throw new BadRequestException('A site and a work location are required');
    }
    if (placed.siteId !== incident.siteId || placed.workLocationId !== incident.workLocationId) {
      await this.db
        .update(incidents)
        .set({ siteId: placed.siteId, workLocationId: placed.workLocationId, updatedAt: new Date() })
        .where(eq(incidents.id, id));
    }

    const now = new Date();
    const submittedStatus = await this.severityLifecycle.applyOnSubmit(
      id,
      tenantId,
      actorId,
      incident.severityPath,
    );

    const [row] = await this.db
      .update(incidents)
      .set({
        status: submittedStatus,
        submittedBy: actorId,
        submittedAt: now,
        updatedBy: actorId,
        updatedAt: now,
      })
      .where(and(eq(incidents.id, id), eq(incidents.tenantId, tenantId)))
      .returning();

    await this.auditService.log({
      action: 'incident.submitted',
      entityType: 'incident',
      entityId: id,
      userId: actorId,
      tenantId,
      metadata: { reference: row.reference },
    });

    this.logService.logEvent({
      action: 'incident.submitted',
      incidentId: id,
      tenantId,
      userId: actorId,
      metadata: { reference: row.reference },
    });

    try {
      await this.canonicalNotificationService.fromIncidentReported({
        tenantId,
        incidentId: id,
        actorId,
        reference: row.reference,
        severityPath: incident.severityPath,
      });
    } catch (err) {
      this.logger.error(
        `Failed to dispatch incident notification for ${id}: ${err instanceof Error ? err.message : String(err)}`,
      );
      await this.auditService.log({
        action: 'incident.notification_failed',
        entityType: 'incident',
        entityId: id,
        userId: actorId,
        tenantId,
        metadata: { error: err instanceof Error ? err.message : String(err) },
      });
      this.logService.logEvent({
        action: 'incident.notification_failed',
        incidentId: id,
        tenantId,
        userId: actorId,
        metadata: { error: err instanceof Error ? err.message : String(err) },
      });
    }

    await this.cacheService.invalidateIncident(tenantId, id);
    return this.loadDetail(id, tenantId);
  }

  async recordHodDecision(id: string, dto: HodDecisionDto, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    const actorId = requireActorId(user);
    const incident = await this.requireIncident(id, tenantId);

    if (incident.severityPath !== 'near_miss') {
      throw new ConflictException('HOD decisions apply only to near-miss severity paths');
    }
    if (incident.status !== 'pending_hod_decision') {
      throw new ConflictException('Incident is not awaiting HOD decision');
    }

    await this.severityLifecycle.recordHodDecision(
      id,
      tenantId,
      actorId,
      dto.decision,
      dto.comment,
    );

    const [row] = await this.db
      .update(incidents)
      .set({
        status: 'open',
        updatedBy: actorId,
        updatedAt: new Date(),
      })
      .where(and(eq(incidents.id, id), eq(incidents.tenantId, tenantId)))
      .returning();

    await this.cacheService.invalidateIncident(tenantId, id);
    return this.loadDetail(row.id, tenantId);
  }

  async uploadEvidence(
    id: string,
    file: UploadedFilePayload | undefined,
    dto: UploadIncidentEvidenceDto,
    user: AuthenticatedUser,
  ) {
    const tenantId = this.requireTenant(user);
    const actorId = requireActorId(user);
    const incident = await this.requireIncident(id, tenantId);

    if (incident.status === 'closed') {
      throw new ConflictException('Evidence cannot be uploaded to a closed incident');
    }

    this.validateFile(file);
    const prefix =
      this.configService.get<string>('incident.evidencePrefix') ?? 'incidents/evidence';
    const bucket = this.storageService.getBucket();
    const storageKey = `${prefix}/${tenantId}/${id}/${randomUUID()}-${file!.originalname}`;

    try {
      await this.storageService.putObject(storageKey, file!.buffer, file!.mimetype, file!.size);
    } catch {
      throw new BadGatewayException('Evidence storage is temporarily unavailable');
    }

    const [evidence] = await this.db
      .insert(incidentEvidence)
      .values({
        tenantId,
        incidentId: id,
        fileName: file!.originalname,
        contentType: file!.mimetype,
        fileSize: file!.size,
        storageBucket: bucket,
        storageKey,
        comment: dto.comment ?? null,
        uploadedBy: actorId,
        createdBy: actorId,
        updatedBy: actorId,
      })
      .returning();

    await this.auditService.log({
      action: 'incident.evidence.uploaded',
      entityType: 'incident_evidence',
      entityId: evidence.id,
      userId: actorId,
      tenantId,
      metadata: { incidentId: id, storageKey },
    });

    this.logService.logEvent({
      action: 'incident.evidence.uploaded',
      incidentId: id,
      tenantId,
      userId: actorId,
      metadata: { evidenceId: evidence.id },
    });

    await this.cacheService.invalidateIncident(tenantId, id);
    return evidence;
  }

  async listEvidence(id: string, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    await this.requireIncident(id, tenantId);
    return this.db
      .select()
      .from(incidentEvidence)
      .where(and(eq(incidentEvidence.tenantId, tenantId), eq(incidentEvidence.incidentId, id)))
      .orderBy(desc(incidentEvidence.createdAt));
  }

  /** Short-lived link so the browser can open or download one evidence file. */
  async getEvidenceDownloadUrl(id: string, evidenceId: string, user: AuthenticatedUser) {
    const tenantId = this.requireTenant(user);
    await this.requireIncident(id, tenantId);
    const [evidence] = await this.db
      .select()
      .from(incidentEvidence)
      .where(
        and(
          eq(incidentEvidence.tenantId, tenantId),
          eq(incidentEvidence.incidentId, id),
          eq(incidentEvidence.id, evidenceId),
        ),
      );
    if (!evidence) {
      throw new NotFoundException('Evidence not found');
    }
    const expiresInSeconds = 900;
    const url = await this.storageService.presignedGetObject(evidence.storageKey, expiresInSeconds);
    return { url, expiresInSeconds };
  }

  private async loadList(tenantId: string) {
    return this.db
      .select()
      .from(incidents)
      .where(eq(incidents.tenantId, tenantId))
      .orderBy(desc(incidents.occurredAt));
  }

  private async loadDetail(id: string, tenantId: string) {
    const incident = await this.requireIncident(id, tenantId);
    const [evidence, equipment, linkedPermits] = await Promise.all([
      this.db
        .select()
        .from(incidentEvidence)
        .where(
          and(eq(incidentEvidence.tenantId, tenantId), eq(incidentEvidence.incidentId, id)),
        ),
      this.db
        .select()
        .from(incidentEquipment)
        .where(
          and(eq(incidentEquipment.tenantId, tenantId), eq(incidentEquipment.incidentId, id)),
        ),
      this.db
        .select()
        .from(incidentPermits)
        .where(and(eq(incidentPermits.tenantId, tenantId), eq(incidentPermits.incidentId, id))),
    ]);

    const permitRows = Array.isArray(linkedPermits) ? linkedPermits : [];
    const equipmentRows = Array.isArray(equipment) ? equipment : [];
    const permitIds = [...new Set(permitRows.map((row) => row.permitId))];
    const machineryIds = [
      ...new Set(equipmentRows.map((row) => row.machineryId).filter((id): id is string => Boolean(id))),
    ];
    const assetIds = [
      ...new Set(equipmentRows.map((row) => row.assetId).filter((id): id is string => Boolean(id))),
    ];
    const [permitList, machineryList, assetList] = await Promise.all([
      permitIds.length
        ? this.db
            .select({
              id: permits.id,
              title: permits.title,
              reference: permits.reference,
              status: permits.status,
            })
            .from(permits)
            .where(and(eq(permits.tenantId, tenantId), inArray(permits.id, permitIds)))
        : [],
      machineryIds.length
        ? this.db
            .select({
              id: machineryCatalogue.id,
              name: machineryCatalogue.name,
              code: machineryCatalogue.code,
            })
            .from(machineryCatalogue)
            .where(and(eq(machineryCatalogue.tenantId, tenantId), inArray(machineryCatalogue.id, machineryIds)))
        : [],
      assetIds.length
        ? this.db
            .select({ id: assets.id, name: assets.name, code: assets.code })
            .from(assets)
            .where(and(eq(assets.tenantId, tenantId), inArray(assets.id, assetIds)))
        : [],
    ]);
    const permitById = new Map(permitList.map((row) => [row.id, row]));
    const machineryById = new Map(machineryList.map((row) => [row.id, row]));
    const assetById = new Map(assetList.map((row) => [row.id, row]));

    return {
      incident,
      evidence: Array.isArray(evidence) ? evidence : [],
      equipment: equipmentRows.map((row) => ({
        ...row,
        machinery: row.machineryId ? (machineryById.get(row.machineryId) ?? null) : null,
        asset: row.assetId ? (assetById.get(row.assetId) ?? null) : null,
      })),
      permits: permitRows.map((row) => ({
        ...row,
        permit: permitById.get(row.permitId) ?? null,
      })),
    };
  }

  private async linkAssociations(
    incidentId: string,
    tenantId: string,
    actorId: string,
    permitIds?: string[],
    machineryIds?: string[],
    assetIds?: string[],
  ) {
    if (permitIds?.length) {
      await this.db.insert(incidentPermits).values(
        permitIds.map((permitId) => ({
          tenantId,
          incidentId,
          permitId,
          createdBy: actorId,
          updatedBy: actorId,
        })),
      );
    }
    if (machineryIds?.length) {
      await this.db.insert(incidentEquipment).values(
        machineryIds.map((machineryId) => ({
          tenantId,
          incidentId,
          machineryId,
          createdBy: actorId,
          updatedBy: actorId,
        })),
      );
    }
    if (assetIds?.length) {
      const machinery = await this.db
        .select({ id: machineryCatalogue.id })
        .from(machineryCatalogue)
        .where(and(eq(machineryCatalogue.tenantId, tenantId), inArray(machineryCatalogue.id, assetIds)));
      const machineryIdsPresent = new Set(machinery.map((row) => row.id));
      await this.db.insert(incidentEquipment).values(
        assetIds.map((assetId) => ({
          tenantId,
          incidentId,
          assetId,
          machineryId: machineryIdsPresent.has(assetId) ? assetId : null,
          createdBy: actorId,
          updatedBy: actorId,
        })),
      );
    }
  }

  private async resolveIncidentPlace(
    tenantId: string,
    input: {
      siteId?: string;
      workLocationId?: string;
      plantId?: string;
      locationId?: string;
      workstationId?: string;
    },
  ) {
    let workLocationId = input.workLocationId ?? null;
    let siteId = input.siteId ?? null;
    if (!workLocationId) {
      for (const candidate of [input.workstationId, input.locationId]) {
        if (!candidate) continue;
        const [found] = await this.db
          .select({ id: workLocations.id, siteId: workLocations.siteId })
          .from(workLocations)
          .where(and(eq(workLocations.id, candidate), eq(workLocations.tenantId, tenantId)));
        if (found) {
          workLocationId = found.id;
          siteId = siteId ?? found.siteId;
          break;
        }
      }
    }
    if (workLocationId) {
      const [location] = await this.db
        .select({ siteId: workLocations.siteId, status: workLocations.status })
        .from(workLocations)
        .where(and(eq(workLocations.id, workLocationId), eq(workLocations.tenantId, tenantId)));
      if (!location || location.status === 'archived') {
        throw new BadRequestException('Work location not found');
      }
      if (siteId && siteId !== location.siteId) {
        throw new BadRequestException('Work location is not on the selected site');
      }
      siteId = location.siteId;
    }
    if (!siteId && input.plantId) {
      const [site] = await this.db
        .select({ id: sites.id })
        .from(sites)
        .where(and(eq(sites.id, input.plantId), eq(sites.tenantId, tenantId)));
      siteId = site?.id ?? null;
    }
    if (siteId) {
      const [site] = await this.db
        .select({ id: sites.id, status: sites.status })
        .from(sites)
        .where(and(eq(sites.id, siteId), eq(sites.tenantId, tenantId)));
      if (!site || site.status === 'archived') throw new BadRequestException('Site not found');
    }
    return { siteId, workLocationId };
  }

  private async assertAssetsBelongToTenant(assetIds: string[], tenantId: string) {
    const rows = await this.db
      .select({ id: assets.id })
      .from(assets)
      .where(and(eq(assets.tenantId, tenantId), inArray(assets.id, assetIds)));
    if (rows.length !== assetIds.length) {
      throw new BadRequestException('One or more assets are invalid for this tenant');
    }
  }

  private async assertPermitsBelongToTenant(permitIds: string[], tenantId: string) {
    const rows = await this.db
      .select({ id: permits.id })
      .from(permits)
      .where(and(eq(permits.tenantId, tenantId), inArray(permits.id, permitIds)));
    if (rows.length !== permitIds.length) {
      throw new BadRequestException('One or more permit references are invalid for this tenant');
    }
  }

  private async assertMachineryBelongToTenant(machineryIds: string[], tenantId: string) {
    const rows = await this.db
      .select({ id: machineryCatalogue.id })
      .from(machineryCatalogue)
      .where(
        and(eq(machineryCatalogue.tenantId, tenantId), inArray(machineryCatalogue.id, machineryIds)),
      );
    if (rows.length !== machineryIds.length) {
      throw new BadRequestException(
        'One or more equipment references are invalid for this tenant',
      );
    }
  }

  private async requireIncident(id: string, tenantId: string) {
    const [incident] = await this.db
      .select()
      .from(incidents)
      .where(and(eq(incidents.id, id), eq(incidents.tenantId, tenantId)))
      .limit(1);
    if (!incident) {
      throw new NotFoundException('Incident not found');
    }
    return incident;
  }

  private validateFile(file: UploadedFilePayload | undefined): asserts file is UploadedFilePayload {
    if (!file) {
      throw new BadRequestException('Evidence file is required');
    }
    if (file.size <= 0 || file.size > MAX_INCIDENT_EVIDENCE_SIZE_BYTES) {
      throw new BadRequestException('Evidence file size is invalid');
    }
    if (
      !ALLOWED_INCIDENT_EVIDENCE_CONTENT_TYPES.includes(
        file.mimetype as (typeof ALLOWED_INCIDENT_EVIDENCE_CONTENT_TYPES)[number],
      )
    ) {
      throw new BadRequestException('Evidence content type is not allowed');
    }
  }

  private generateReference(): string {
    const year = new Date().getUTCFullYear();
    return `INC-${year}-${randomUUID().slice(0, 8).toUpperCase()}`;
  }

  private requireTenant(user: AuthenticatedUser): string {
    if (!user.tenantId) {
      throw new ForbiddenException('Tenant context is required');
    }
    return user.tenantId;
  }
}
