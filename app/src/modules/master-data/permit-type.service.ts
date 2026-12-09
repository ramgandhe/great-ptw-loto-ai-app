import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { permitTypes } from '../../database/schema';
import { AuditService } from '../logging/audit.service';
import { CreatePermitTypeDto } from './dto/create-permit-type.dto';
import { UpdatePermitTypeDto } from './dto/update-permit-type.dto';
import { MasterDataCacheService } from './master-data-cache.service';
import { MasterDataLogService } from './master-data-log.service';
import { ensureDefaultPermitTypes } from './default-permit-types';
import { locationCodeFromName, nextUniqueCode } from '../place/place-rules';
import { ReferenceIntegrityService } from './reference-integrity.service';

@Injectable()
export class PermitTypeService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly cacheService: MasterDataCacheService,
    private readonly auditService: AuditService,
    private readonly logService: MasterDataLogService,
    private readonly referenceIntegrity: ReferenceIntegrityService,
  ) {}

  async create(dto: CreatePermitTypeDto, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const code = await this.nextCode(tenantId, dto.name, dto.code);

    try {
      const [row] = await this.db
        .insert(permitTypes)
        .values({
          tenantId,
          code,
          name: dto.name.trim(),
          description: dto.description,
          color: dto.color ? dto.color.toUpperCase() : null,
          defaultAttributes: dto.defaultAttributes ?? null,
          isActive: dto.isActive ?? true,
          forceDailyRevalidation: dto.forceDailyRevalidation ?? false,
          createdBy: user.id,
          updatedBy: user.id,
        })
        .returning();

      await this.afterMutation(tenantId, user, 'permit-type.created', row.id);
      return row;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(`Permit type code '${code}' already exists`);
      }
      throw error;
    }
  }

  async importDefaults(user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const result = await ensureDefaultPermitTypes(this.db, tenantId, user.id);
    await this.cacheService.invalidate(tenantId, 'permit-types');
    if (result.created + result.updated > 0) {
      await this.auditService.log({
        action: 'permit-type.defaults-imported',
        entityType: 'permit_type',
        entityId: tenantId,
        userId: user.id,
        tenantId,
        metadata: result,
      });
    }
    return result;
  }

  async findAll(user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const cached = await this.cacheService.get<(typeof permitTypes.$inferSelect)[]>(
      tenantId,
      'permit-types',
    );
    if (cached) {
      return cached;
    }

    const rows = await this.db
      .select()
      .from(permitTypes)
      .where(eq(permitTypes.tenantId, tenantId));

    await this.cacheService.set(tenantId, 'permit-types', rows);
    return rows;
  }

  async update(id: string, dto: UpdatePermitTypeDto, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    try {
      const [row] = await this.db
        .update(permitTypes)
        .set({
          ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.color !== undefined ? { color: dto.color ? dto.color.toUpperCase() : null } : {}),
          ...(dto.defaultAttributes !== undefined ? { defaultAttributes: dto.defaultAttributes } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          ...(dto.forceDailyRevalidation !== undefined
            ? { forceDailyRevalidation: dto.forceDailyRevalidation }
            : {}),
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(permitTypes.id, id), eq(permitTypes.tenantId, tenantId)))
        .returning();
      if (!row) {
        throw new NotFoundException('Permit type not found');
      }
      await this.afterMutation(tenantId, user, 'permit-type.updated', id);
      return row;
    } catch (error) {
      if (this.isUniqueViolation(error)) {
        throw new ConflictException(`Permit type code '${dto.code}' already exists`);
      }
      throw error;
    }
  }

  async remove(id: string, user: AuthenticatedUser, force = false) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    await this.referenceIntegrity.assertPermitTypeNotReferenced(tenantId, id, force);

    const [row] = await this.db
      .delete(permitTypes)
      .where(and(eq(permitTypes.id, id), eq(permitTypes.tenantId, tenantId)))
      .returning();

    if (!row) {
      throw new ConflictException('Permit type not found');
    }

    await this.afterMutation(tenantId, user, 'permit-type.deleted', id);
    return row;
  }

  private async afterMutation(
    tenantId: string,
    user: AuthenticatedUser,
    action: string,
    entityId: string,
  ) {
    await this.cacheService.invalidate(tenantId, 'permit-types');
    await this.auditService.log({
      action,
      entityType: 'permit_type',
      entityId,
      userId: user.id,
      tenantId,
    });
    this.logService.logEvent({
      action,
      tenantId,
      userId: user.id,
      entityType: 'permit_type',
      entityId,
    });
  }

  private async nextCode(tenantId: string, name: string, requested?: string) {
    const trimmed = requested?.trim() ?? '';
    const fromName = locationCodeFromName(name);
    const generating = !trimmed || trimmed.toUpperCase() === fromName;
    const rows = await this.db
      .select({ code: permitTypes.code })
      .from(permitTypes)
      .where(eq(permitTypes.tenantId, tenantId));
    const taken = new Set(rows.map((row) => row.code));
    if (!generating) {
      const clash = [...taken].some((code) => code.toLowerCase() === trimmed.toLowerCase());
      if (clash) throw new ConflictException(`Permit type code '${trimmed}' already exists`);
      return trimmed;
    }
    return nextUniqueCode(name, taken);
  }

  private isUniqueViolation(error: unknown): boolean {
    return error instanceof Error && error.message.includes('unique');
  }
}
