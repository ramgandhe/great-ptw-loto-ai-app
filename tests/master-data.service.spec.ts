import { randomUUID } from 'crypto';
import { ConflictException } from '@nestjs/common';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import { AuthenticatedUser } from '../app/src/common/interfaces/authenticated-user.interface';
import * as schema from '../app/src/database/schema';
import { AuditService } from '../app/src/modules/logging/audit.service';
import { HazardService } from '../app/src/modules/master-data/hazard.service';
import { MasterDataCacheService } from '../app/src/modules/master-data/master-data-cache.service';
import { MasterDataLogService } from '../app/src/modules/master-data/master-data-log.service';
import { PermitTypeService } from '../app/src/modules/master-data/permit-type.service';
import { ReferenceIntegrityService } from '../app/src/modules/master-data/reference-integrity.service';
import { migrationsFolder, testDatabaseUrl } from './helpers/db';

describe('Master data services (PUS-70)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let canConnect = false;
  let permitTypeService: PermitTypeService;
  let hazardService: HazardService;

  const adminId = randomUUID();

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

    if (!canConnect) {
      return;
    }

    const cacheService = {
      get: jest.fn().mockResolvedValue(null),
      set: jest.fn().mockResolvedValue(undefined),
      invalidate: jest.fn().mockResolvedValue(undefined),
    } as unknown as MasterDataCacheService;
    const auditService = { log: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
    const logService = { logEvent: jest.fn() } as unknown as MasterDataLogService;
    const referenceIntegrity = new ReferenceIntegrityService(db);

    permitTypeService = new PermitTypeService(
      db,
      cacheService,
      auditService,
      logService,
      referenceIntegrity,
    );
    hazardService = new HazardService(
      db,
      cacheService,
      auditService,
      logService,
      referenceIntegrity,
    );
  });

  afterAll(async () => {
    if (canConnect) {
      await pool.end();
    }
  });

  const dbTest = (name: string, fn: () => Promise<void>) => {
    it(name, async () => {
      if (!canConnect) {
        return;
      }
      await fn();
    });
  };

  function adminUser(tenantId: string): AuthenticatedUser {
    return {
      id: adminId,
      username: 'tenant-owner',
      tenantId,
      roles: ['tenant-owner'],
      email: 'admin@example.com',
    };
  }

  dbTest('imports the standard hazard catalogue and remaps legacy codes', async () => {
    const tenantId = randomUUID();
    const user = adminUser(tenantId);
    await hazardService.create({ code: 'FIRE', name: 'Flammable atmosphere', category: 'Fire and Explosion' }, user);

    const first = await hazardService.importDefaults(user);
    expect(first.updated).toBe(1);
    expect(first.created).toBe(29);

    const rows = await hazardService.findAll(user);
    expect(rows).toHaveLength(30);
    expect(rows.find((row) => row.code === 'HAZ-FIRE-002')?.name).toBe('Explosion / Flammable Atmosphere');
    expect(rows.find((row) => row.code === 'HAZ-FIRE-001')?.permitTypeCodes).toEqual(
      expect.arrayContaining(['HOT', 'ELEC']),
    );

    const second = await hazardService.importDefaults(user);
    expect(second.created).toBe(0);
    expect(second.updated).toBe(0);
  });

  dbTest('imports the six standard permit types and remaps legacy codes', async () => {
    const tenantId = randomUUID();
    const user = adminUser(tenantId);
    await permitTypeService.create({ code: 'HOT-WORK', name: 'Hot Work' }, user);

    const first = await permitTypeService.importDefaults(user);
    expect(first.updated).toBe(1);
    expect(first.created).toBe(5);

    const rows = await permitTypeService.findAll(user);
    const codes = rows.map((row) => row.code).sort();
    expect(codes).toEqual(['COLD', 'CSP', 'ELEC', 'EXC', 'HOT', 'WAH']);
    expect(rows.find((row) => row.code === 'HOT')?.name).toBe('Hot Work Permit');

    const second = await permitTypeService.importDefaults(user);
    expect(second.created).toBe(0);
    expect(second.updated).toBe(0);
  });

  dbTest('rejects duplicate permit type codes within tenant', async () => {
    const tenantId = randomUUID();
    const user = adminUser(tenantId);

    await permitTypeService.create({ code: 'CONFINED-SPACE', name: 'Confined Space' }, user);

    await expect(
      permitTypeService.create({ code: 'CONFINED-SPACE', name: 'Duplicate' }, user),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  dbTest('allows deleting unreferenced hazard category', async () => {
    const tenantId = randomUUID();
    const user = adminUser(tenantId);

    const hazard = await hazardService.create(
      {
        code: 'FIRE',
        name: 'Flammable atmosphere',
        category: 'Fire / Explosion',
        severity: 'high',
        consequences: ['Fire / Explosion'],
        controls: ['Gas testing', 'Fire watch'],
      },
      user,
    );
    expect(hazard.category).toBe('Fire / Explosion');
    expect(hazard.consequences).toEqual(['Fire / Explosion']);
    expect(hazard.controls).toEqual(['Gas testing', 'Fire watch']);

    const removed = await hazardService.remove(hazard.id, user);
    expect(removed.id).toBe(hazard.id);
  });

  dbTest('rejects duplicate hazard codes within tenant', async () => {
    const tenantId = randomUUID();
    const user = adminUser(tenantId);
    const payload = {
      code: 'FIRE',
      name: 'Flammable atmosphere',
      category: 'Fire / Explosion',
      severity: 'high' as const,
    };
    await hazardService.create(payload, user);
    await expect(hazardService.create({ ...payload, name: 'Other' }, user)).rejects.toBeInstanceOf(ConflictException);
  });

  dbTest('lists permit types with tenant isolation', async () => {
    const tenantA = randomUUID();
    const tenantB = randomUUID();

    await permitTypeService.create({ code: 'A-TYPE', name: 'Tenant A Type' }, adminUser(tenantA));
    await permitTypeService.create({ code: 'B-TYPE', name: 'Tenant B Type' }, adminUser(tenantB));

    const tenantAResults = await permitTypeService.findAll(adminUser(tenantA));
    expect(tenantAResults.every((row) => row.tenantId === tenantA)).toBe(true);
    expect(tenantAResults.some((row) => row.code === 'A-TYPE')).toBe(true);
    expect(tenantAResults.some((row) => row.code === 'B-TYPE')).toBe(false);
  });
});
