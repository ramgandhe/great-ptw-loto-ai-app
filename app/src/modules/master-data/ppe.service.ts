import { BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, ne } from 'drizzle-orm';
import { throwInUse } from '../../common/http/in-use';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { ppeCatalogue, ppeCategories } from '../../database/schema';
import { AuditService } from '../logging/audit.service';
import { codeForName } from '../place/place-rules';
import { CreatePpeDto } from './dto/create-ppe.dto';
import { MasterDataCacheService } from './master-data-cache.service';
import { MasterDataLogService } from './master-data-log.service';
import { ensurePpeCategoryNames, PPE_CATEGORY_OTHERS } from './ppe-category-names';
import { ReferenceIntegrityService } from './reference-integrity.service';

@Injectable()
export class PpeService {
  constructor(
    @Inject(DATABASE_CONNECTION) private readonly db: Database,
    private readonly cacheService: MasterDataCacheService,
    private readonly auditService: AuditService,
    private readonly logService: MasterDataLogService,
    private readonly referenceIntegrity: ReferenceIntegrityService,
  ) {}

  async listCategories(user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    await ensurePpeCategoryNames(this.db, tenantId, user.id);
    return this.db
      .select()
      .from(ppeCategories)
      .where(and(eq(ppeCategories.tenantId, tenantId), ne(ppeCategories.status, 'archived')))
      .orderBy(asc(ppeCategories.name));
  }

  async createCategory(name: string, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const trimmed = name.trim();
    if (!trimmed) throw new ConflictException('Category name is required');
    try {
      const [row] = await this.db
        .insert(ppeCategories)
        .values({ tenantId, name: trimmed, createdBy: user.id, updatedBy: user.id })
        .returning();
      return row;
    } catch (error) {
      if (error instanceof Error && error.message.includes('unique')) {
        throw new ConflictException('This category already exists');
      }
      throw error;
    }
  }

  async updateCategory(id: string, name: string, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const trimmed = name.trim();
    if (!trimmed) throw new ConflictException('Category name is required');
    const [current] = await this.db
      .select()
      .from(ppeCategories)
      .where(and(eq(ppeCategories.id, id), eq(ppeCategories.tenantId, tenantId)));
    if (!current) throw new NotFoundException('Category not found');
    if (current.name === PPE_CATEGORY_OTHERS && trimmed !== PPE_CATEGORY_OTHERS) {
      throw new ConflictException('Others stays on the list');
    }
    try {
      const [row] = await this.db
        .update(ppeCategories)
        .set({ name: trimmed, updatedBy: user.id, updatedAt: new Date() })
        .where(and(eq(ppeCategories.id, id), eq(ppeCategories.tenantId, tenantId)))
        .returning();
      if (current.name !== trimmed) {
        await this.db
          .update(ppeCatalogue)
          .set({ category: trimmed, updatedAt: new Date() })
          .where(and(eq(ppeCatalogue.tenantId, tenantId), eq(ppeCatalogue.category, current.name)));
      }
      await this.cacheService.invalidate(tenantId, 'ppe');
      return row;
    } catch (error) {
      if (error instanceof Error && error.message.includes('unique')) {
        throw new ConflictException('This category already exists');
      }
      throw error;
    }
  }

  async deleteCategory(id: string, user: AuthenticatedUser, force = false) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const [current] = await this.db
      .select()
      .from(ppeCategories)
      .where(and(eq(ppeCategories.id, id), eq(ppeCategories.tenantId, tenantId)));
    if (!current) throw new NotFoundException('Category not found');
    if (current.name === PPE_CATEGORY_OTHERS) {
      throw new ConflictException('Others stays on the list');
    }
    const used = await this.db
      .select({ name: ppeCatalogue.name })
      .from(ppeCatalogue)
      .where(and(eq(ppeCatalogue.tenantId, tenantId), eq(ppeCatalogue.category, current.name)))
      .limit(8);
    if (used.length > 0 && !force) {
      throwInUse(used.map((row) => `${row.name} uses this category`));
    }
    if (force) {
      await ensurePpeCategoryNames(this.db, tenantId, user.id);
      await this.db
        .update(ppeCatalogue)
        .set({ category: PPE_CATEGORY_OTHERS, updatedAt: new Date() })
        .where(and(eq(ppeCatalogue.tenantId, tenantId), eq(ppeCatalogue.category, current.name)));
    }
    await this.db.delete(ppeCategories).where(and(eq(ppeCategories.id, id), eq(ppeCategories.tenantId, tenantId)));
    await this.cacheService.invalidate(tenantId, 'ppe');
    return { deleted: true };
  }

  async create(dto: CreatePpeDto, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const category = await this.requireCategory(tenantId, dto.category, user.id);
    const code = await this.nextCode(tenantId, dto.name, dto.code);

    try {
      const [row] = await this.db
        .insert(ppeCatalogue)
        .values({
          tenantId,
          code,
          name: dto.name.trim(),
          category,
          description: dto.description,
          isActive: dto.isActive ?? true,
          createdBy: user.id,
          updatedBy: user.id,
        })
        .returning();

      await this.afterMutation(tenantId, user, 'ppe.created', row.id);
      return row;
    } catch (error) {
      if (error instanceof Error && error.message.includes('unique')) {
        throw new ConflictException(`PPE code '${code}' already exists`);
      }
      throw error;
    }
  }

  async findAll(user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const cached = await this.cacheService.get<(typeof ppeCatalogue.$inferSelect)[]>(
      tenantId,
      'ppe',
    );
    if (cached) {
      return cached;
    }

    const rows = await this.db
      .select()
      .from(ppeCatalogue)
      .where(eq(ppeCatalogue.tenantId, tenantId));

    await this.cacheService.set(tenantId, 'ppe', rows);
    return rows;
  }

  async update(id: string, dto: Partial<CreatePpeDto>, user: AuthenticatedUser) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    const category =
      dto.category !== undefined ? await this.requireCategory(tenantId, dto.category, user.id) : undefined;
    try {
      const [row] = await this.db
        .update(ppeCatalogue)
        .set({
          ...(dto.code !== undefined ? { code: dto.code.trim() } : {}),
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(category !== undefined ? { category } : {}),
          ...(dto.description !== undefined ? { description: dto.description } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          updatedBy: user.id,
          updatedAt: new Date(),
        })
        .where(and(eq(ppeCatalogue.id, id), eq(ppeCatalogue.tenantId, tenantId)))
        .returning();

      if (!row) {
        throw new ConflictException('PPE item not found');
      }

      await this.afterMutation(tenantId, user, 'ppe.updated', id);
      return row;
    } catch (error) {
      if (error instanceof ConflictException) throw error;
      if (error instanceof Error && error.message.includes('unique')) {
        throw new ConflictException(`PPE code '${dto.code}' already exists`);
      }
      throw error;
    }
  }

  async remove(id: string, user: AuthenticatedUser, force = false) {
    const tenantId = this.referenceIntegrity.requireTenant(user);
    await this.referenceIntegrity.assertPpeNotReferenced(id, force);

    const [row] = await this.db
      .delete(ppeCatalogue)
      .where(and(eq(ppeCatalogue.id, id), eq(ppeCatalogue.tenantId, tenantId)))
      .returning();

    if (!row) {
      throw new ConflictException('PPE item not found');
    }

    await this.afterMutation(tenantId, user, 'ppe.deleted', id);
    return row;
  }

  private async requireCategory(tenantId: string, category: string, actorId: string) {
    const name = category.trim();
    if (!name) throw new BadRequestException('Choose a category');
    await ensurePpeCategoryNames(this.db, tenantId, actorId);
    const [row] = await this.db
      .select({ name: ppeCategories.name })
      .from(ppeCategories)
      .where(and(eq(ppeCategories.tenantId, tenantId), eq(ppeCategories.name, name)));
    if (!row) throw new BadRequestException('Choose a category from the list');
    return row.name;
  }

  private async nextCode(tenantId: string, name: string, requested?: string) {
    const rows = await this.db
      .select({ code: ppeCatalogue.code })
      .from(ppeCatalogue)
      .where(eq(ppeCatalogue.tenantId, tenantId));
    const result = codeForName(name, requested, new Set(rows.map((row) => row.code)));
    if ('clash' in result) throw new ConflictException(`PPE code '${result.clash}' already exists`);
    return result.code;
  }

  private async afterMutation(
    tenantId: string,
    user: AuthenticatedUser,
    action: string,
    entityId: string,
  ) {
    await this.cacheService.invalidate(tenantId, 'ppe');
    await this.auditService.log({
      action,
      entityType: 'ppe_catalogue',
      entityId,
      userId: user.id,
      tenantId,
    });
    this.logService.logEvent({
      action,
      tenantId,
      userId: user.id,
      entityType: 'ppe_catalogue',
      entityId,
    });
  }
}
