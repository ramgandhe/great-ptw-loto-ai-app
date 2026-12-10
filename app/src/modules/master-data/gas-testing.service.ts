import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { isTenantPrivileged } from '../../common/constants/tenant-roles';
import { throwInUse } from '../../common/http/in-use';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { assets, gasTestingCatalogue, permitGasTesting, placeGasTests, siteMembers, workLocations } from '../../database/schema';
import { AuditService } from '../logging/audit.service';
import { CreateGasTestingDto } from './dto/create-gas-testing.dto';
import { UpdateGasTestingDto } from './dto/update-gas-testing.dto';
import { GasLimitInput, gasParameterKey, mergeGasLimits } from './gas-test-defaults';
import { MasterDataCacheService } from './master-data-cache.service';
import { MasterDataLogService } from './master-data-log.service';
import { assetGasChain, gasInEffect, locationGasChain, placeGasState } from './place-gas';
import { ReferenceIntegrityService } from './reference-integrity.service';

@Injectable()
export class GasTestingService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly cacheService: MasterDataCacheService,
    private readonly auditService: AuditService,
    private readonly logService: MasterDataLogService,
    private readonly referenceIntegrity: ReferenceIntegrityService,
  ) {}

  async create(dto: CreateGasTestingDto, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    this.assertRange(dto.minimum, dto.maximum);
    const [row] = await this.db
      .insert(gasTestingCatalogue)
      .values({
        tenantId,
        name: dto.name.trim(),
        parameter: dto.parameter.trim(),
        unit: dto.unit.trim(),
        minimum: dto.minimum,
        maximum: dto.maximum,
        createdBy: user.id,
        updatedBy: user.id,
      })
      .returning();
    await this.afterMutation(tenantId, user, 'gas_testing.created', row.id);
    return row;
  }

  async findAll(user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const cached = await this.cacheService.get<(typeof gasTestingCatalogue.$inferSelect)[]>(tenantId, 'gas-testing');
    if (cached) return cached;
    const rows = await this.db.select().from(gasTestingCatalogue).where(eq(gasTestingCatalogue.tenantId, tenantId));
    await this.cacheService.set(tenantId, 'gas-testing', rows);
    return rows;
  }

  async update(id: string, dto: UpdateGasTestingDto, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const [existing] = await this.db
      .select()
      .from(gasTestingCatalogue)
      .where(and(eq(gasTestingCatalogue.id, id), eq(gasTestingCatalogue.tenantId, tenantId)));
    if (!existing) throw new ConflictException('Gas testing item not found');
    const minimum = dto.minimum ?? existing.minimum;
    const maximum = dto.maximum ?? existing.maximum;
    this.assertRange(minimum, maximum);
    const parameter = dto.parameter?.trim() ?? existing.parameter;
    const links = await this.db
      .select({
        parameter: placeGasTests.parameter,
        minimum: placeGasTests.minimum,
        maximum: placeGasTests.maximum,
        removed: placeGasTests.removed,
      })
      .from(placeGasTests)
      .where(and(eq(placeGasTests.tenantId, tenantId), eq(placeGasTests.catalogueId, id)));
    if (gasParameterKey(parameter) !== gasParameterKey(existing.parameter)) {
      const placeIds = await this.db
        .select({
          workLocationId: placeGasTests.workLocationId,
          assetId: placeGasTests.assetId,
        })
        .from(placeGasTests)
        .where(and(eq(placeGasTests.tenantId, tenantId), eq(placeGasTests.catalogueId, id)));
      for (const link of placeIds) {
        const column = link.workLocationId ? placeGasTests.workLocationId : placeGasTests.assetId;
        const placeId = link.workLocationId ?? link.assetId;
        if (!placeId) continue;
        const others = await this.db
          .select({ parameter: placeGasTests.parameter })
          .from(placeGasTests)
          .where(and(eq(placeGasTests.tenantId, tenantId), eq(column, placeId)));
        if (others.some((row) => gasParameterKey(row.parameter) === gasParameterKey(parameter) && gasParameterKey(row.parameter) !== gasParameterKey(existing.parameter))) {
          throw new ConflictException('A place already has this parameter');
        }
      }
    }
    for (const link of links) {
      if (link.removed || link.minimum == null || link.maximum == null) continue;
      if (link.minimum < minimum || link.maximum > maximum) {
        throw new UnprocessableEntityException('A place uses a range outside this limit');
      }
    }
    const [row] = await this.db
      .update(gasTestingCatalogue)
      .set({
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.parameter !== undefined ? { parameter } : {}),
        ...(dto.unit !== undefined ? { unit: dto.unit.trim() } : {}),
        ...(dto.minimum !== undefined ? { minimum: dto.minimum } : {}),
        ...(dto.maximum !== undefined ? { maximum: dto.maximum } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        updatedBy: user.id,
        updatedAt: new Date(),
      })
      .where(and(eq(gasTestingCatalogue.id, id), eq(gasTestingCatalogue.tenantId, tenantId)))
      .returning();
    if (dto.parameter !== undefined) {
      await this.db
        .update(placeGasTests)
        .set({ parameter, updatedAt: new Date() })
        .where(and(eq(placeGasTests.tenantId, tenantId), eq(placeGasTests.catalogueId, id)));
    }
    await this.afterMutation(tenantId, user, 'gas_testing.updated', id);
    return row;
  }

  async remove(id: string, user: AuthenticatedUser, force = false) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const [referenced] = await this.db
      .select({ id: permitGasTesting.id })
      .from(permitGasTesting)
      .where(eq(permitGasTesting.gasTestingCatalogueId, id));
    const [linked] = await this.db
      .select({ id: placeGasTests.id })
      .from(placeGasTests)
      .where(and(eq(placeGasTests.tenantId, tenantId), eq(placeGasTests.catalogueId, id)));
    if ((referenced || linked) && !force) {
      throwInUse(['This gas testing item is used on a permit or a place']);
    }
    if (force) {
      await this.db.delete(placeGasTests).where(and(eq(placeGasTests.tenantId, tenantId), eq(placeGasTests.catalogueId, id)));
    }
    const [row] = await this.db
      .delete(gasTestingCatalogue)
      .where(and(eq(gasTestingCatalogue.id, id), eq(gasTestingCatalogue.tenantId, tenantId)))
      .returning();
    if (!row) throw new ConflictException('Gas testing item not found');
    await this.afterMutation(tenantId, user, 'gas_testing.deleted', id);
    return row;
  }

  async defaults(user: AuthenticatedUser, workLocationId: string, assetIds: string[]) {
    return mergeGasLimits(await this.collect(user, workLocationId, assetIds));
  }

  async collect(user: AuthenticatedUser, workLocationId: string, assetIds: string[]): Promise<GasLimitInput[]> {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const locationChain = await locationGasChain(this.db, tenantId, workLocationId);
    if (locationChain.length === 0) throw new NotFoundException('Work location not found');
    const [location] = await this.db
      .select({ siteId: workLocations.siteId })
      .from(workLocations)
      .where(and(eq(workLocations.id, workLocationId), eq(workLocations.tenantId, tenantId)));
    if (!location) throw new NotFoundException('Work location not found');
    await this.assertSiteAccess(tenantId, location.siteId, user);
    const names = new Map(locationChain.map((row) => [row.id, row]));
    const limits: GasLimitInput[] = [];
    for (const row of await gasInEffect(this.db, tenantId, locationChain)) {
      const source = names.get(row.placeId);
      limits.push({
        parameter: row.parameter,
        unit: row.unit,
        minimum: row.minimum,
        maximum: row.maximum,
        source: { kind: 'work_location', id: row.placeId, name: source?.name ?? row.parameter },
        catalogueId: row.catalogueId,
      });
    }
    for (const assetId of assetIds) {
      const [stored] = await this.db
        .select({ workLocationId: assets.workLocationId, parentAssetId: assets.parentAssetId })
        .from(assets)
        .where(and(eq(assets.id, assetId), eq(assets.tenantId, tenantId)));
      if (!stored) continue;
      const chain = await assetGasChain(this.db, tenantId, stored.workLocationId, stored.parentAssetId, assetId);
      const asset = chain.find((row) => row.id === assetId);
      if (!asset) continue;
      const assetNames = new Map(chain.map((row) => [row.id, row]));
      for (const row of await gasInEffect(this.db, tenantId, chain)) {
        const source = assetNames.get(row.placeId);
        limits.push({
          parameter: row.parameter,
          unit: row.unit,
          minimum: row.minimum,
          maximum: row.maximum,
          source: {
            kind: source?.kind === 'asset' ? 'asset' : 'work_location',
            id: row.placeId,
            name: source?.name ?? row.parameter,
          },
          catalogueId: row.catalogueId,
        });
      }
    }
    return limits;
  }

  async place(
    user: AuthenticatedUser,
    query: {
      locationId?: string;
      parentId?: string | null;
      assetId?: string;
      workLocationId?: string;
      parentAssetId?: string | null;
    },
  ) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    if (query.assetId || query.workLocationId) {
      let workLocationId = query.workLocationId ?? null;
      let parentAssetId = query.parentAssetId;
      if (query.assetId && (workLocationId == null || parentAssetId === undefined)) {
        const [stored] = await this.db
          .select({ workLocationId: assets.workLocationId, parentAssetId: assets.parentAssetId })
          .from(assets)
          .where(and(eq(assets.id, query.assetId), eq(assets.tenantId, tenantId)));
        if (!stored) throw new NotFoundException('Asset not found');
        workLocationId = workLocationId ?? stored.workLocationId;
        if (parentAssetId === undefined) parentAssetId = stored.parentAssetId;
      }
      if (!workLocationId) throw new BadRequestException('workLocationId is required');
      const chain = await assetGasChain(this.db, tenantId, workLocationId, parentAssetId ?? null, query.assetId ?? null);
      if (chain.length === 0) throw new NotFoundException('Work location not found');
      return placeGasState(this.db, tenantId, chain, query.assetId ?? null);
    }
    if (!query.locationId && !query.parentId) return { inherited: [], links: [], inEffect: [] };
    const startId = query.locationId ?? query.parentId ?? null;
    const nextParent = query.locationId ? query.parentId : undefined;
    const chain = await locationGasChain(this.db, tenantId, startId ?? '', nextParent);
    return placeGasState(this.db, tenantId, chain, query.locationId ?? null);
  }

  private assertRange(minimum: number, maximum: number) {
    if (minimum >= maximum) throw new BadRequestException('Minimum must be less than maximum');
  }

  private async assertSiteAccess(tenantId: string, siteId: string, user: AuthenticatedUser) {
    if (isTenantPrivileged(user.roles) || user.roles.includes('platform-admin')) return;
    const [member] = await this.db
      .select({ id: siteMembers.id })
      .from(siteMembers)
      .where(and(eq(siteMembers.tenantId, tenantId), eq(siteMembers.siteId, siteId), eq(siteMembers.userId, user.id)));
    if (!member) throw new NotFoundException('Work location not found');
  }

  private async afterMutation(tenantId: string, user: AuthenticatedUser, action: string, entityId: string) {
    await this.cacheService.invalidate(tenantId);
    await this.auditService.log({
      action,
      entityType: 'gas_testing_catalogue',
      entityId,
      userId: user.id,
      tenantId,
    });
    this.logService.logEvent({
      action,
      entityType: 'gas_testing_catalogue',
      entityId,
      tenantId,
      userId: user.id,
    });
  }
}
