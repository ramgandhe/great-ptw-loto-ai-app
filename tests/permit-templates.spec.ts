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

  it('saves a draft with only a name, and publishes only when the required set is filled', async () => {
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

    try {
      const draft = await service.create({ name: 'Pump hot work' }, user);
      expect(draft).toMatchObject({ name: 'Pump hot work', code: 'PUMP-HOT-WORK', status: 'draft', permitTypeId: null, hazards: [] });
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
      expect(filled.lototo).toEqual([expect.objectContaining({ procedureId: procedure.id, certificateId: null })]);
      expect(filled.gasTests).toEqual([
        expect.objectContaining({ catalogueId: gas.id, parameter: 'O2', removedReason: null }),
      ]);
      expect(filled.status).toBe('draft');
      expect(filled.code).toBe('PUMP-HOT-WORK');

      const published = await service.publish(draft.id, user);
      expect(published.status).toBe('published');

      const edited = await service.update(draft.id, { name: 'Pump hot work revised' }, user);
      expect(edited).toMatchObject({ status: 'draft', code: 'PUMP-HOT-WORK', name: 'Pump hot work revised' });

      await service.publish(draft.id, user);
      const inactive = await service.deactivate(draft.id, user);
      expect(inactive.status).toBe('inactive');
      await expect(service.deactivate(draft.id, user)).rejects.toBeInstanceOf(BadRequestException);

      await service.publish(draft.id, user);
      expect(await service.remove(draft.id, user)).toEqual({ id: draft.id, deleted: true });
      await expect(service.get(draft.id, user)).rejects.toThrow('Record not found');
    } finally {
      await db.delete(schema.permitTemplates).where(eq(schema.permitTemplates.tenantId, tenantId));
      await db.delete(schema.lototoProcedures).where(eq(schema.lototoProcedures.tenantId, tenantId));
      await db.delete(schema.gasTestingCatalogue).where(eq(schema.gasTestingCatalogue.tenantId, tenantId));
      await db.delete(schema.ppeCatalogue).where(eq(schema.ppeCatalogue.tenantId, tenantId));
      await db.delete(schema.hazardCategories).where(eq(schema.hazardCategories.tenantId, tenantId));
      await db.delete(schema.permitTypes).where(eq(schema.permitTypes.tenantId, tenantId));
    }
  });
});
