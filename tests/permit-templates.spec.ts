import 'reflect-metadata';
import { randomUUID } from 'crypto';
import { BadRequestException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AuthenticatedUser } from '../app/src/common/interfaces/authenticated-user.interface';
import * as schema from '../app/src/database/schema';
import { AuditService } from '../app/src/modules/logging/audit.service';
import { PermitTemplateService } from '../app/src/modules/organisation/permit-template.service';
import { migrationsFolder, testDatabaseUrl } from './helpers/db';
import { insertAssetTarget } from './helpers/place-fixture';

describe('Permit template setup', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let canConnect = false;
  let service: PermitTemplateService;

  beforeAll(async () => {
    pool = new Pool({ connectionString: testDatabaseUrl });
    db = drizzle(pool, { schema });
    try {
      await pool.query('SELECT 1');
      canConnect = true;
    } catch {
      canConnect = false;
    }
    if (canConnect) await migrate(db, { migrationsFolder });
    if (!canConnect) return;
    service = new PermitTemplateService(db as never, { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('requires a work location to save, and publishes with a permit type and a hazard', async () => {
    if (!canConnect) return;
    const tenantId = randomUUID();
    const user: AuthenticatedUser = { id: randomUUID(), username: 'owner', tenantId, roles: ['tenant-owner'] };
    const [permitType] = await db.insert(schema.permitTypes).values({ tenantId, code: 'HOT', name: 'Hot work' }).returning();
    const [hazard] = await db.insert(schema.hazardCategories).values({ tenantId, code: 'FIRE', name: 'Fire' }).returning();
    const [ppe] = await db.insert(schema.ppeCatalogue).values({ tenantId, code: 'GLOVES', name: 'Gloves', category: 'Hands' }).returning();
    const [procedure] = await db.insert(schema.lototoProcedures).values({ tenantId, code: 'ISO-1', title: 'Isolate pump' }).returning();
    const [gas] = await db
      .insert(schema.gasTestingCatalogue)
      .values({ tenantId, name: 'Oxygen', parameter: 'O2', unit: '%', minimum: 19.5, maximum: 23.5 })
      .returning();

    const place = await insertAssetTarget(db, { tenantId, createdBy: user.id, name: 'Pump bay' });

    try {
      await expect(service.create({ name: 'Pump hot work' }, user)).rejects.toBeInstanceOf(BadRequestException);
      const draft = await service.create({ name: 'Pump hot work', workLocationId: place.workLocationId }, user);
      expect(draft).toMatchObject({
        name: 'Pump hot work',
        code: 'PUMP-HOT-WORK',
        status: 'draft',
        permitTypeId: null,
        workLocationId: place.workLocationId,
        allowReceiverAsOperator: false,
        hazards: [],
      });
      await expect(service.publish(draft.id, user)).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.update(draft.id, { workLocationId: null }, user)).rejects.toBeInstanceOf(BadRequestException);

      const typed = await service.update(draft.id, { permitTypeId: permitType.id }, user);
      expect(typed.permitTypeId).toBe(permitType.id);
      await expect(service.publish(draft.id, user)).rejects.toBeInstanceOf(BadRequestException);

      const filled = await service.update(
        draft.id,
        {
          permitTypeId: permitType.id,
          hazards: [{ hazardId: hazard.id }],
          ppe: [{ ppeId: ppe.id, quantity: 1 }],
          lototo: [{ procedureId: procedure.id }],
          gasTests: [{ catalogueId: gas.id, parameter: 'O2', unit: '%', minimum: 19.5, maximum: 23.5 }],
        },
        user,
      );
      expect(filled.hazards).toEqual([
        expect.objectContaining({ hazardId: hazard.id, customName: null }),
      ]);
      expect(filled.ppe).toEqual([{ ppeId: ppe.id, quantity: 1 }]);
      expect(filled.lototo).toEqual([expect.objectContaining({ procedureId: procedure.id })]);
      expect(filled.lototo[0]).not.toHaveProperty('certificateId');
      expect(filled.lototo[0]).not.toHaveProperty('isolationTitle');
      expect(filled.gasTests).toEqual([
        expect.objectContaining({ catalogueId: gas.id, parameter: 'O2', removedReason: null }),
      ]);
      expect(filled.status).toBe('draft');
      expect(filled.code).toBe('PUMP-HOT-WORK');

      const bare = await service.update(draft.id, { ppe: [], lototo: [], gasTests: [] }, user);
      expect(bare.hazards).toEqual([expect.objectContaining({ hazardId: hazard.id })]);
      expect(bare.ppe).toEqual([]);
      expect(bare.lototo).toEqual([]);
      expect(bare.gasTests).toEqual([]);

      const published = await service.publish(draft.id, user);
      expect(published.status).toBe('published');

      const edited = await service.update(draft.id, { name: 'Pump hot work revised', allowReceiverAsOperator: true }, user);
      expect(edited).toMatchObject({
        status: 'draft',
        code: 'PUMP-HOT-WORK',
        name: 'Pump hot work revised',
        workLocationId: place.workLocationId,
        allowReceiverAsOperator: true,
      });

      await service.publish(draft.id, user);
      const inactive = await service.deactivate(draft.id, user);
      expect(inactive.status).toBe('inactive');
      await expect(service.deactivate(draft.id, user)).rejects.toBeInstanceOf(BadRequestException);

      await service.publish(draft.id, user);
      expect(await service.remove(draft.id, user)).toEqual({ id: draft.id, deleted: true });
      await expect(service.get(draft.id, user)).rejects.toThrow('Record not found');
    } finally {
      await db.delete(schema.permitTemplates).where(eq(schema.permitTemplates.tenantId, tenantId));
      await db.delete(schema.assets).where(eq(schema.assets.tenantId, tenantId));
      await db.delete(schema.workLocations).where(eq(schema.workLocations.tenantId, tenantId));
      await db.delete(schema.sites).where(eq(schema.sites.tenantId, tenantId));
      await db.delete(schema.lototoProcedures).where(eq(schema.lototoProcedures.tenantId, tenantId));
      await db.delete(schema.gasTestingCatalogue).where(eq(schema.gasTestingCatalogue.tenantId, tenantId));
      await db.delete(schema.ppeCatalogue).where(eq(schema.ppeCatalogue.tenantId, tenantId));
      await db.delete(schema.hazardCategories).where(eq(schema.hazardCategories.tenantId, tenantId));
      await db.delete(schema.permitTypes).where(eq(schema.permitTypes.tenantId, tenantId));
    }
  });

  it('stores several assets at the chosen location and rejects one from another place', async () => {
    if (!canConnect) return;
    const tenantId = randomUUID();
    const user: AuthenticatedUser = { id: randomUUID(), username: 'owner', tenantId, roles: ['tenant-owner'] };
    const here = await insertAssetTarget(db, { tenantId, createdBy: user.id, name: 'Pump bay' });
    const alsoId = randomUUID();
    await db.insert(schema.assets).values({
      id: alsoId,
      tenantId,
      siteId: here.siteId,
      workLocationId: here.workLocationId,
      code: `TAG-${alsoId.slice(0, 8)}`,
      name: 'Second pump',
      status: 'active',
      createdBy: user.id,
      updatedBy: user.id,
    });
    const elsewhere = await insertAssetTarget(db, { tenantId, createdBy: user.id, name: 'Other bay' });

    try {
      const saved = await service.create(
        { name: 'Bay work', workLocationId: here.workLocationId, assetIds: [here.assetId, alsoId] },
        user,
      );
      expect(saved.assetIds).toEqual([here.assetId, alsoId]);

      const kept = await service.update(saved.id, { name: 'Bay work' }, user);
      expect(kept.assetIds).toEqual([here.assetId, alsoId]);

      await expect(
        service.update(saved.id, { assetIds: [here.assetId, elsewhere.assetId] }, user),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(
        service.update(saved.id, { workLocationId: null, assetIds: [here.assetId] }, user),
      ).rejects.toBeInstanceOf(BadRequestException);

      const cleared = await service.update(saved.id, { assetIds: [] }, user);
      expect(cleared.assetIds).toEqual([]);
      expect(cleared.workLocationId).toBe(here.workLocationId);
    } finally {
      await db.delete(schema.permitTemplates).where(eq(schema.permitTemplates.tenantId, tenantId));
      await db.delete(schema.assets).where(eq(schema.assets.tenantId, tenantId));
      await db.delete(schema.workLocations).where(eq(schema.workLocations.tenantId, tenantId));
      await db.delete(schema.sites).where(eq(schema.sites.tenantId, tenantId));
    }
  });
});
