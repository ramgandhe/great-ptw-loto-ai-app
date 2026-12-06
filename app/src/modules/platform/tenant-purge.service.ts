import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'bullmq';
import { and, eq, ne, sql } from 'drizzle-orm';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { organisations, tenantInvites, tenantUsers } from '../../database/schema';
import { KeycloakAdminService } from '../../infrastructure/keycloak/keycloak-admin.service';
import { QueueService } from '../../infrastructure/queue/queue.service';
import { StorageService } from '../../infrastructure/storage/storage.service';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { AuditService } from '../logging/audit.service';
import { DAILY_PROGRESS_EVIDENCE_PREFIX } from '../daily-progress/daily-progress.constants';
import { DASHBOARD_REPORT_PREFIX } from '../dashboards/dashboards.constants';
import { INCIDENT_EVIDENCE_PREFIX } from '../incidents/incidents.constants';
import {
  TENANT_PURGE_JOB,
  TENANT_PURGE_STEP_LABELS,
  TENANT_PURGE_STEPS,
  type TenantPurgeJobPayload,
  type TenantPurgeProgress,
  type TenantPurgeStep,
} from './tenant-purge.constants';

@Injectable()
export class TenantPurgeService implements OnModuleInit {
  private readonly logger = new Logger(TenantPurgeService.name);

  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly queueService: QueueService,
    private readonly keycloakAdmin: KeycloakAdminService,
    private readonly storageService: StorageService,
    private readonly auditService: AuditService,
    private readonly configService: ConfigService,
  ) {}

  onModuleInit(): void {
    this.queueService.registerHandler(TENANT_PURGE_JOB, async (job) => {
      await this.processPurge(job as Job<TenantPurgeJobPayload>);
    });
  }

  async enqueue(payload: TenantPurgeJobPayload): Promise<void> {
    const queue = this.queueService.getQueue();
    const jobId = `tenant-purge-${payload.organisationId}`;
    const existing = await queue.getJob(jobId);
    if (existing) {
      await existing.remove().catch(() => undefined);
    }
    await queue.add(TENANT_PURGE_JOB, payload, {
      jobId,
      attempts: 1,
      removeOnComplete: true,
      removeOnFail: true,
    });
  }

  queuedProgress(): TenantPurgeProgress {
    return this.buildProgress('queued');
  }

  private buildProgress(
    step: TenantPurgeStep | 'queued' | 'failed' | 'completed',
    error?: string,
  ): TenantPurgeProgress {
    const stepIndex =
      step === 'queued' || step === 'failed' || step === 'completed'
        ? step === 'queued'
          ? 0
          : TENANT_PURGE_STEPS.length
        : TENANT_PURGE_STEPS.indexOf(step) + 1;
    const label =
      step === 'failed'
        ? 'Failed'
        : step === 'completed'
          ? 'Completed'
          : TENANT_PURGE_STEP_LABELS[step === 'queued' ? 'queued' : step];
    const now = new Date().toISOString();
    return {
      step,
      stepIndex,
      stepCount: TENANT_PURGE_STEPS.length,
      label,
      error,
      updatedAt: now,
      startedAt: now,
    };
  }

  private async readProgress(organisationId: string): Promise<TenantPurgeProgress | null> {
    const [current] = await this.db
      .select({ purgeProgress: organisations.purgeProgress })
      .from(organisations)
      .where(eq(organisations.id, organisationId));
    return (current?.purgeProgress ?? null) as TenantPurgeProgress | null;
  }

  private async setProgress(
    organisationId: string,
    step: TenantPurgeStep | 'queued' | 'failed' | 'completed',
    options?: {
      error?: string;
      status?: 'deleting' | 'delete_failed';
      patch?: Partial<TenantPurgeProgress>;
    },
  ): Promise<TenantPurgeProgress> {
    const previous = await this.readProgress(organisationId);
    const progress: TenantPurgeProgress = {
      ...this.buildProgress(step, options?.error),
      keycloakUserIds: options?.patch?.keycloakUserIds ?? previous?.keycloakUserIds,
      emails: options?.patch?.emails ?? previous?.emails,
      logoStorageKey:
        options?.patch?.logoStorageKey !== undefined
          ? options.patch.logoStorageKey
          : previous?.logoStorageKey,
    };
    if (previous?.startedAt) {
      progress.startedAt = previous.startedAt;
    }
    await this.db
      .update(organisations)
      .set({
        ...(options?.status ? { status: options.status } : {}),
        purgeProgress: progress,
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, organisationId));
    return progress;
  }

  async processPurge(job: Job<TenantPurgeJobPayload>): Promise<void> {
    const { organisationId, tenantId, organisationName, actorUserId } = job.data;
    this.logger.log(`Purging tenant ${organisationName} (${tenantId})`);

    try {
      await this.setProgress(organisationId, 'blocking_access', { status: 'deleting' });

      const members = await this.db
        .select({
          keycloakUserId: tenantUsers.keycloakUserId,
          email: tenantUsers.email,
        })
        .from(tenantUsers)
        .where(eq(tenantUsers.tenantId, tenantId));
      const invites = await this.db
        .select({
          keycloakUserId: tenantInvites.keycloakUserId,
          ownerEmail: tenantInvites.ownerEmail,
        })
        .from(tenantInvites)
        .where(eq(tenantInvites.tenantId, tenantId));
      const [org] = await this.db
        .select({
          ownerEmail: organisations.ownerEmail,
          logoStorageKey: organisations.logoStorageKey,
          purgeProgress: organisations.purgeProgress,
        })
        .from(organisations)
        .where(eq(organisations.id, organisationId));

      for (const member of members) {
        if (member.keycloakUserId) {
          await this.keycloakAdmin.setUserEnabled(member.keycloakUserId, false).catch(() => undefined);
        }
      }

      await this.setProgress(organisationId, 'collecting_identity');
      const previous = (org?.purgeProgress ?? null) as TenantPurgeProgress | null;
      const keycloakIds = new Set<string>(previous?.keycloakUserIds ?? []);
      const emails = new Set<string>(previous?.emails ?? []);

      if (org?.ownerEmail) emails.add(org.ownerEmail.toLowerCase());
      for (const member of members) {
        if (member.keycloakUserId) keycloakIds.add(member.keycloakUserId);
        if (member.email) emails.add(member.email.toLowerCase());
      }
      for (const invite of invites) {
        if (invite.keycloakUserId) keycloakIds.add(invite.keycloakUserId);
        if (invite.ownerEmail) emails.add(invite.ownerEmail.toLowerCase());
      }
      for (const email of emails) {
        const existingId = await this.keycloakAdmin.findUserIdByEmail(email).catch(() => null);
        if (existingId) keycloakIds.add(existingId);
      }

      const logoStorageKey = previous?.logoStorageKey ?? org?.logoStorageKey ?? null;
      await this.setProgress(organisationId, 'collecting_identity', {
        patch: {
          keycloakUserIds: [...keycloakIds],
          emails: [...emails],
          logoStorageKey,
        },
      });

      await this.setProgress(organisationId, 'deleting_data');
      await this.deleteTenantScopedRows(tenantId);

      await this.setProgress(organisationId, 'deleting_auth');
      const authFailures: string[] = [];
      for (const userId of keycloakIds) {
        const [other] = await this.db
          .select({ id: tenantUsers.id })
          .from(tenantUsers)
          .where(and(eq(tenantUsers.keycloakUserId, userId), ne(tenantUsers.tenantId, tenantId)))
          .limit(1);
        if (other) continue;
        try {
          await this.keycloakAdmin.deleteUserById(userId);
        } catch (error) {
          authFailures.push(`${userId}: ${error instanceof Error ? error.message : String(error)}`);
          continue;
        }
        await this.storageService.deletePrefix(`profiles/${userId}`).catch(() => 0);
      }
      if (authFailures.length > 0) {
        throw new Error(`Keycloak cleanup failed (${authFailures.slice(0, 3).join(' | ')})`);
      }

      await this.setProgress(organisationId, 'deleting_files');
      await this.deleteTenantFiles(tenantId, logoStorageKey ? [logoStorageKey] : []);

      await this.setProgress(organisationId, 'finalising');
      await this.db.delete(organisations).where(eq(organisations.id, organisationId));

      await this.auditService.log({
        action: 'tenant.purged',
        entityType: 'organisation',
        entityId: organisationId,
        userId: optionalUuid(actorUserId),
        metadata: {
          purgedTenantId: tenantId,
          organisationName,
          organisationId,
        },
      });

      this.logger.log(`Purged tenant ${organisationName} (${tenantId})`);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Tenant purge failed';
      this.logger.error(`Tenant purge failed for ${organisationId}: ${message}`);
      await this.setProgress(organisationId, 'failed', {
        error: message,
        status: 'delete_failed',
      }).catch(() => undefined);
      throw error;
    }
  }

  private async deleteTenantScopedRows(tenantId: string): Promise<void> {
    const result = await this.db.execute(sql`
      SELECT c.table_name AS table_name
      FROM information_schema.columns c
      JOIN information_schema.tables t
        ON t.table_schema = c.table_schema
       AND t.table_name = c.table_name
      WHERE c.table_schema = 'public'
        AND c.column_name = 'tenant_id'
        AND t.table_type = 'BASE TABLE'
        AND c.table_name <> 'organisations'
      ORDER BY c.table_name
    `);
    const tables = (result.rows as Array<{ table_name: string }>).map((row) => row.table_name);

    // Same approach as demo seed wipe: skip FK trigger checks so ordered deletes are not required.
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`SET LOCAL session_replication_role = 'replica'`);
      for (const table of tables) {
        await tx.execute(sql`DELETE FROM ${sql.identifier(table)} WHERE tenant_id = ${tenantId}`);
      }
      await tx.execute(sql`SET LOCAL session_replication_role = 'origin'`);
    });

    const remaining: string[] = [];
    for (const table of tables) {
      const countResult = await this.db.execute(
        sql`SELECT COUNT(*)::int AS count FROM ${sql.identifier(table)} WHERE tenant_id = ${tenantId}`,
      );
      const count = Number((countResult.rows[0] as { count: number } | undefined)?.count ?? 0);
      if (count > 0) {
        remaining.push(`${table}=${count}`);
      }
    }
    if (remaining.length > 0) {
      throw new Error(`Unable to delete tenant data (remaining: ${remaining.join(', ')})`);
    }
  }

  private async deleteTenantFiles(tenantId: string, extraKeys: string[]): Promise<void> {
    const incidentPrefix =
      this.configService.get<string>('incident.evidencePrefix') ?? INCIDENT_EVIDENCE_PREFIX;
    const reportPrefix =
      this.configService.get<string>('dashboard.reportPrefix') ?? DASHBOARD_REPORT_PREFIX;
    const mdpPrefix =
      this.configService.get<string>('mdp.evidencePrefix') ?? DAILY_PROGRESS_EVIDENCE_PREFIX;

    const prefixes = [
      `${tenantId}/`,
      `organisations/${tenantId}/`,
      `${incidentPrefix}/${tenantId}/`,
      `${reportPrefix}/${tenantId}/`,
      `${mdpPrefix}/${tenantId}/`,
    ];

    const failures: string[] = [];
    for (const prefix of prefixes) {
      try {
        await this.storageService.deletePrefix(prefix);
      } catch (error) {
        failures.push(`${prefix}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // Logo/object keys are usually also under a tenant prefix; ignore if already gone on Retry.
    for (const key of extraKeys) {
      await this.storageService.deleteObject(key).catch(() => undefined);
    }
    if (failures.length > 0) {
      throw new Error(`MinIO cleanup failed (${failures.slice(0, 3).join(' | ')})`);
    }
  }
}
