import { randomUUID } from 'crypto';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AuthenticatedUser } from '../app/src/common/interfaces/authenticated-user.interface';
import * as schema from '../app/src/database/schema';
import { ApprovalHistoryService } from '../app/src/modules/approval/approval-history.service';
import { WorkflowEngineService } from '../app/src/modules/approval/workflow-engine.service';
import { AuditService } from '../app/src/modules/logging/audit.service';
import { PermitCacheService } from '../app/src/modules/permit/permit-cache.service';
import { PermitLogService } from '../app/src/modules/permit/permit-log.service';
import { PermitValidationService } from '../app/src/modules/permit/permit-validation.service';
import { assertStageAnswered, PermitService, REVISION_CONFLICT_CODE } from '../app/src/modules/permit/permit.service';
import { AttachmentService } from '../app/src/modules/permit/attachment.service';
import { StatusTransitionService } from '../app/src/modules/execution/status-transition.service';
import type { StorageService } from '../app/src/infrastructure/storage/storage.service';
import { migrationsFolder, testDatabaseUrl } from './helpers/db';

/** S0a: draft saves and submits carry the revision they loaded; stale or racing writes get 409. */
describe('Permit draft revision contract (S0a)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let canConnect = false;
  let service: PermitService;
  const initializeAtSubmit = jest.fn().mockResolvedValue(undefined);

  beforeAll(async () => {
    pool = new Pool({ connectionString: testDatabaseUrl });
    db = drizzle(pool, { schema });
    try {
      await pool.query('SELECT 1');
      canConnect = true;
    } catch {
      canConnect = false;
    }
    // A failed migration fails the suite; it must never look like "no database".
    if (canConnect) await migrate(db, { migrationsFolder });
    if (!canConnect) return;

    service = new PermitService(
      db,
      new PermitValidationService(),
      { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      {
        invalidatePermit: jest.fn().mockResolvedValue(undefined),
        invalidateTenant: jest.fn().mockResolvedValue(undefined),
        getPermitDetail: jest.fn().mockResolvedValue(null),
        setPermitDetail: jest.fn().mockResolvedValue(undefined),
        getPermitList: jest.fn().mockResolvedValue(null),
        setPermitList: jest.fn().mockResolvedValue(undefined),
      } as unknown as PermitCacheService,
      { logEvent: jest.fn() } as unknown as PermitLogService,
      { initializeAtSubmit } as unknown as WorkflowEngineService,
      new ApprovalHistoryService(db),
      { send: jest.fn().mockResolvedValue(undefined) } as never,
      { get: () => 'http://localhost:3000' } as never,
      { enqueueApprovalNotification: jest.fn().mockResolvedValue(undefined) } as never,
      { syncOnSubmit: jest.fn().mockResolvedValue(undefined) } as never,
    );
  });

  afterAll(async () => {
    if (canConnect) await pool.end();
  });

  const dbTest = (name: string, fn: () => Promise<void>) => {
    it(name, async () => {
      if (!canConnect) return;
      await fn();
    });
  };

  async function context(holder: 'receiver' | 'operator' | 'ready_for_review' = 'receiver') {
    const tenantId = randomUUID();
    const issuer: AuthenticatedUser = {
      id: randomUUID(),
      username: 'issuer',
      tenantId,
      roles: ['permit-receiver'],
      email: 'issuer@example.com',
    };
    const executor: AuthenticatedUser = {
      id: randomUUID(),
      username: 'executor',
      tenantId,
      roles: ['permit-operator'],
      email: 'executor@example.com',
    };
    const [site] = await db.insert(schema.sites).values({ tenantId, code: 'SITE', name: 'Site' }).returning();
    const [location] = await db
      .insert(schema.workLocations)
      .values({ tenantId, siteId: site.id, code: 'AREA', name: 'Area' })
      .returning();
    const [permit] = await db
      .insert(schema.permits)
      .values({
        tenantId,
        status: 'draft',
        permitTypeId: randomUUID(),
        title: 'Revision test permit',
        departmentId: randomUUID(),
        locationId: randomUUID(),
        workstationId: randomUUID(),
        siteId: site.id,
        workLocationId: location.id,
        plannedStartAt: new Date('2026-10-02T08:00:00Z'),
        plannedEndAt: new Date('2026-10-02T16:00:00Z'),
        createdBy: issuer.id,
        draftHolder: holder,
        draftHeldBy: holder === 'operator' ? executor.id : issuer.id,
      })
      .returning();
    await db.insert(schema.permitDrafts).values({ permitId: permit.id, createdBy: issuer.id });
    await db.insert(schema.permitExecutors).values({
      permitId: permit.id,
      workforceUserId: executor.id,
      isPrimary: true,
      createdBy: issuer.id,
    });
    await db.insert(schema.permitHazards).values({ permitId: permit.id, hazardCategoryId: randomUUID(), createdBy: issuer.id });
    await db.insert(schema.permitPpe).values({ permitId: permit.id, ppeCatalogueId: randomUUID(), createdBy: issuer.id });
    return { tenantId, issuer, executor, permitId: permit.id };
  }

  async function revisionOf(permitId: string) {
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    return row.draftRevision;
  }

  function conflictCode(error: unknown) {
    const response = (error as ConflictException).getResponse() as { error?: string };
    return response.error;
  }

  dbTest('a save bumps the revision once, including collection-only saves', async () => {
    const { issuer, permitId } = await context();
    const first = await service.update(permitId, { expectedRevision: 0, title: 'Renamed' }, issuer);
    expect(first.permit.draftRevision).toBe(1);
    const second = await service.update(permitId, { expectedRevision: 1, viewers: [] }, issuer);
    expect(second.permit.draftRevision).toBe(2);
  });

  dbTest('a stale save is refused with the machine-readable conflict code and changes nothing', async () => {
    const { issuer, permitId } = await context();
    await service.update(permitId, { expectedRevision: 0, title: 'First' }, issuer);
    const error = await service.update(permitId, { expectedRevision: 0, title: 'Stale' }, issuer).catch((e) => e);
    expect(error).toBeInstanceOf(ConflictException);
    expect(conflictCode(error)).toBe(REVISION_CONFLICT_CODE);
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(row.title).toBe('First');
    expect(row.draftRevision).toBe(1);
  });

  dbTest('two saves racing on one revision: one commits whole, the other conflicts, no mixed rows', async () => {
    const { issuer, permitId } = await context();
    const results = await Promise.allSettled([
      service.update(permitId, { expectedRevision: 0, title: 'Issuer edit', viewers: [] }, issuer),
      service.update(permitId, { expectedRevision: 0, workScope: 'Other save' }, issuer),
    ]);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(conflictCode(rejected[0].reason)).toBe(REVISION_CONFLICT_CODE);
    expect(await revisionOf(permitId)).toBe(1);

    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(row.title === 'Issuer edit' || row.workScope === 'Other save').toBe(true);
  });

  dbTest('RBAC and assignment are checked before the revision, so a stale revision never bypasses them', async () => {
    const { tenantId, permitId } = await context();
    const stranger: AuthenticatedUser = { id: randomUUID(), username: 's', tenantId, roles: ['permit-operator'], email: 's@example.com' };
    await expect(service.update(permitId, { expectedRevision: 99, hazards: [] }, stranger)).rejects.toBeInstanceOf(ForbiddenException);
  });

  dbTest('duplicate submits: one transitions, the other conflicts, approvals initialise once', async () => {
    const { issuer, permitId } = await context('ready_for_review');
    initializeAtSubmit.mockClear();
    const results = await Promise.allSettled([
      service.submit(permitId, { expectedRevision: 0 }, issuer),
      service.submit(permitId, { expectedRevision: 0 }, issuer),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')[0]).toMatchObject({ reason: expect.any(ConflictException) });
    expect(initializeAtSubmit).toHaveBeenCalledTimes(1);
    const history = await db.select().from(schema.approvalHistory).where(eq(schema.approvalHistory.permitId, permitId));
    expect(history).toHaveLength(1);
  });

  dbTest('submitted version starts at 1 and increments on each resubmit', async () => {
    const { issuer, permitId } = await context('ready_for_review');
    await service.submit(permitId, { expectedRevision: 0 }, issuer);
    const [first] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(first.permitVersion).toBe(1);
    expect(first.permitVersionAt).toBeTruthy();
    expect(first.reference).toBeTruthy();
    expect(first.approvedAt).toBeNull();
    expect(first.submittedSignedName).toBeTruthy();
    expect(first.approvedBy).toBeNull();
    expect(first.approvedSignedName).toBeNull();

    await db.update(schema.permits).set({ status: 'rejected' }).where(eq(schema.permits.id, permitId));
    await service.submit(permitId, { expectedRevision: first.draftRevision }, issuer);
    const [second] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(second.permitVersion).toBe(2);
    expect(second.permitVersionAt?.getTime()).toBeGreaterThanOrEqual(first.permitVersionAt!.getTime());
  });

  dbTest('a submit after a competing save conflicts, and a save after submit cannot revive old content', async () => {
    const { issuer, permitId } = await context();
    await service.update(permitId, { expectedRevision: 0, title: 'Saved elsewhere' }, issuer);
    await db.update(schema.permits).set({ draftHolder: 'ready_for_review' }).where(eq(schema.permits.id, permitId));
    await expect(service.submit(permitId, { expectedRevision: 0 }, issuer)).rejects.toBeInstanceOf(ConflictException);
    await service.submit(permitId, { expectedRevision: 1 }, issuer);
    await db.update(schema.permits).set({ status: 'rejected' }).where(eq(schema.permits.id, permitId));
    const error = await service.update(permitId, { expectedRevision: 1, title: 'Old tab' }, issuer).catch((e) => e);
    expect(conflictCode(error)).toBe(REVISION_CONFLICT_CODE);
  });

  dbTest('a save does not write or clear answers already stored on the permit', async () => {
    const { issuer, permitId } = await context();
    const stored = [{ templateId: randomUUID(), name: 'Old form', config: { sections: [] }, answers: { f1: 'yes' } }];
    await db.update(schema.permits).set({ formResponses: stored }).where(eq(schema.permits.id, permitId));
    await service.update(permitId, { expectedRevision: 0, title: 'Still the permit', formResponses: [{ templateId: randomUUID(), answers: { f1: 'no' } }] }, issuer);
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(row.formResponses).toEqual(stored);
    expect(row.title).toBe('Still the permit');
  });

  dbTest('deleting a permit that is no longer a draft is refused', async () => {
    const { issuer, permitId } = await context();
    await db.update(schema.permits).set({ status: 'pending_approval' }).where(eq(schema.permits.id, permitId));
    await expect(service.removeDraft(permitId, issuer)).rejects.toBeInstanceOf(ConflictException);
  });

  dbTest('checklist answers are not collected; a permit that moved on still conflicts', async () => {
    const { tenantId, permitId } = await context();
    const hod: AuthenticatedUser = { id: randomUUID(), username: 'permit-approver', tenantId, roles: ['permit-approver'], email: 'hod@example.com' };
    const stored = [{ templateId: randomUUID(), name: 'Old form', config: { sections: [] }, answers: { kept: 'yes' } }];
    await db.update(schema.permits).set({ status: 'pending_approval', formResponses: stored }).where(eq(schema.permits.id, permitId));
    const save = (status = 'pending_approval') =>
      db.transaction((tx) => service.saveStageAnswers(tx, { permitId, tenantId, user: hod, stage: 'approval', status }));

    expect(await save()).toEqual([]);
    expect(() => assertStageAnswered([], 'approving')).not.toThrow();
    await expect(save('pending_closure')).rejects.toBeInstanceOf(ConflictException);
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(row.formResponses).toEqual(stored);
  });

  dbTest('a new approval round clears approval signatures stored on the permit', async () => {
    const { issuer, permitId } = await context();
    const config = {
      kind: 'permit',
      sections: [
        {
          id: 'a',
          title: 'Authorisation',
          fields: [
            { id: 'issuer', label: 'Job issued by', type: 'signature', required: true },
            { id: 'hod', label: 'HOD of job issuer', type: 'signature', required: true, requiredAt: 'approval' },
          ],
        },
      ],
    };
    await db
      .update(schema.permits)
      .set({
        status: 'deferred',
        draftHolder: 'ready_for_review',
        formResponses: [{ templateId: randomUUID(), name: 'Safe work permit', config, answers: { issuer: { name: 'I' }, hod: { name: 'Hema Rao' } } }],
      })
      .where(eq(schema.permits.id, permitId));
    const [deferred] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    await service.submit(permitId, { expectedRevision: deferred.draftRevision }, issuer);
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect((row.formResponses as { answers: Record<string, { name: string }> }[])[0].answers).toEqual({ issuer: { name: 'I' } });
  });

  dbTest('closure does not collect or clear checklist signatures', async () => {
    const { tenantId, permitId } = await context();
    const issuer: AuthenticatedUser = { id: randomUUID(), username: 'issuer', firstName: 'Ishaan', lastName: 'Iyer', tenantId, roles: ['permit-receiver'], email: 'i@example.com' };
    const stored = [{ templateId: randomUUID(), name: 'Hot work', config: { sections: [] }, answers: { done: { name: 'Earlier' } } }];
    await db.update(schema.permits).set({ status: 'execution_completed', formResponses: stored }).where(eq(schema.permits.id, permitId));
    const missing = await db.transaction((tx) =>
      service.saveStageAnswers(tx, {
        permitId,
        tenantId,
        user: issuer,
        stage: 'closure',
        status: 'execution_completed',
        input: { expectedRevision: 0, formResponses: [{ templateId: stored[0].templateId, answers: { done: { name: 'x' } } }] },
      }),
    );
    expect(missing).toEqual([]);
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect(row.formResponses).toEqual(stored);
  });

  dbTest('a new closure round (work completed again) clears closure signatures from the earlier round', async () => {
    const { tenantId, issuer, permitId } = await context();
    const config = { sections: [{ id: 'c', title: 'Completion', fields: [{ id: 'done', label: 'Job completion accepted by', type: 'signature', required: true, requiredAt: 'closure' }] }] };
    await db
      .update(schema.permits)
      .set({ status: 'active', formResponses: [{ templateId: randomUUID(), name: 'Safe work permit', config, answers: { done: { name: 'Earlier closer' } } }] })
      .where(eq(schema.permits.id, permitId));
    await new StatusTransitionService(db).transition({ permitId, tenantId, action: 'execution_completed', fromStatus: 'active', toStatus: 'execution_completed', actorId: issuer.id });
    const [row] = await db.select().from(schema.permits).where(eq(schema.permits.id, permitId));
    expect((row.formResponses as { answers: Record<string, unknown> }[])[0].answers).toEqual({});
  });

  dbTest('attachments: stored file removed when the permit stopped being editable, and after metadata removal', async () => {
    const { issuer, permitId } = await context();
    const stored = new Set<string>();
    const storage = {
      getBucket: () => 'test',
      putObject: jest.fn(async (key: string) => void stored.add(key)),
      deleteObject: jest.fn(async (key: string) => void stored.delete(key)),
    } as unknown as StorageService;
    const attachments = new AttachmentService(
      db,
      storage,
      { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService,
      { invalidatePermit: jest.fn().mockResolvedValue(undefined) } as unknown as PermitCacheService,
      { logEvent: jest.fn() } as unknown as PermitLogService,
    );
    const file = { originalname: 'photo.png', mimetype: 'image/png', size: 3, buffer: Buffer.from('abc') } as never;

    const attachment = await attachments.upload(permitId, file, issuer);
    expect(stored.size).toBe(1);
    await attachments.remove(permitId, attachment.id, issuer);
    expect(stored.size).toBe(0);
    expect(await db.select().from(schema.permitAttachments).where(eq(schema.permitAttachments.permitId, permitId))).toHaveLength(0);

    // A submit wins between the file being stored and its metadata: nothing is attached, nothing is left stored.
    const putObject = storage.putObject as jest.Mock;
    putObject.mockImplementationOnce(async (key: string) => {
      stored.add(key);
      await db.update(schema.permits).set({ status: 'pending_approval' }).where(eq(schema.permits.id, permitId));
    });
    await expect(attachments.upload(permitId, file, issuer)).rejects.toBeInstanceOf(ConflictException);
    expect(stored.size).toBe(0);
    expect(await db.select().from(schema.permitAttachments).where(eq(schema.permitAttachments.permitId, permitId))).toHaveLength(0);
  });

  dbTest('deleting a draft removes its attachments\' stored files after the delete commits', async () => {
    const { issuer, permitId } = await context();
    const deleteObject = jest.fn().mockResolvedValue(undefined);
    const withStorage = Object.assign(Object.create(Object.getPrototypeOf(service)), service, { storageService: { deleteObject } });
    await db.insert(schema.permitAttachments).values({
      permitId,
      fileName: 'a.png',
      contentType: 'image/png',
      fileSize: 1,
      storageBucket: 'test',
      storageKey: 'k/a.png',
      uploadedBy: issuer.id,
      createdBy: issuer.id,
    } as typeof schema.permitAttachments.$inferInsert);
    const admin = { ...issuer, roles: ['tenant-admin'] };
    await (withStorage as PermitService).removeDraft(permitId, admin);
    expect(deleteObject).toHaveBeenCalledWith('k/a.png');
  });
});
