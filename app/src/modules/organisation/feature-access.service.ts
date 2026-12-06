import { ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { requireTenant } from '../../common/helpers/tenant-context';
import { optionalUuid } from '../../common/helpers/optional-uuid';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';
import { DATABASE_CONNECTION, Database } from '../../database/database.module';
import { organisations } from '../../database/schema';
import {
  ALL_ENABLED_FEATURE_ACCESS,
  mergeOwnerAdminFeatureAccess,
  mergePlatformFeatureAccess,
  ownerEditableFeatureKeys,
  patchOwnerAdminFeatureAccess,
  patchPlatformFeatureAccess,
  resolveEffectiveFeatureAccess,
  type OwnerAdminFeatureAccess,
  type PlatformFeatureAccess,
} from './feature-access';

@Injectable()
export class FeatureAccessService {
  constructor(@Inject(DATABASE_CONNECTION) private readonly db: Database) {}

  async getEffective(user: AuthenticatedUser) {
    // Platform admins often have no tenant; do not gate their shell nav.
    if (!user.tenantId) {
      return { ...ALL_ENABLED_FEATURE_ACCESS };
    }
    const row = await this.loadOrg(user.tenantId);
    return resolveEffectiveFeatureAccess(
      row.platformFeatureAccess,
      row.ownerAdminFeatureAccess,
      user.roles ?? [],
    );
  }

  async getPlatformAccess(organisationId: string) {
    const row = await this.loadOrgById(organisationId);
    return mergePlatformFeatureAccess(row.platformFeatureAccess);
  }

  async savePlatformAccess(organisationId: string, patch: Partial<PlatformFeatureAccess>, actor: AuthenticatedUser) {
    const row = await this.loadOrgById(organisationId);
    const current = mergePlatformFeatureAccess(row.platformFeatureAccess);
    const next = patchPlatformFeatureAccess(current, patch);
    await this.db
      .update(organisations)
      .set({
        platformFeatureAccess: next,
        updatedBy: optionalUuid(actor.id),
        updatedAt: new Date(),
      })
      .where(eq(organisations.id, organisationId));
    return next;
  }

  /** Owner settings UI: platform flags (read) + owner-admin flags + which keys are editable. */
  async getOwnerAdminSettings(user: AuthenticatedUser) {
    this.requireOwner(user);
    const tenantId = requireTenant(user);
    const row = await this.loadOrg(tenantId);
    const platform = mergePlatformFeatureAccess(row.platformFeatureAccess);
    const ownerAdmin = mergeOwnerAdminFeatureAccess(row.ownerAdminFeatureAccess);
    return {
      platform,
      ownerAdmin,
      editableKeys: ownerEditableFeatureKeys(platform),
    };
  }

  async saveOwnerAdminSettings(user: AuthenticatedUser, patch: Partial<OwnerAdminFeatureAccess>) {
    this.requireOwner(user);
    const tenantId = requireTenant(user);
    const row = await this.loadOrg(tenantId);
    const platform = mergePlatformFeatureAccess(row.platformFeatureAccess);
    const editableKeys = ownerEditableFeatureKeys(platform);
    const current = mergeOwnerAdminFeatureAccess(row.ownerAdminFeatureAccess);
    const next = patchOwnerAdminFeatureAccess(current, patch, editableKeys);
    await this.db
      .update(organisations)
      .set({
        ownerAdminFeatureAccess: next,
        updatedBy: optionalUuid(user.id),
        updatedAt: new Date(),
      })
      .where(eq(organisations.tenantId, tenantId));
    return {
      platform,
      ownerAdmin: next,
      editableKeys,
    };
  }

  private requireOwner(user: AuthenticatedUser) {
    if (!(user.roles ?? []).includes('tenant-owner')) {
      throw new ForbiddenException('Only the tenant owner can manage Feature Access Settings');
    }
  }

  private async loadOrg(tenantId: string) {
    const [row] = await this.db
      .select({
        id: organisations.id,
        platformFeatureAccess: organisations.platformFeatureAccess,
        ownerAdminFeatureAccess: organisations.ownerAdminFeatureAccess,
      })
      .from(organisations)
      .where(eq(organisations.tenantId, tenantId));
    if (!row) throw new NotFoundException('Organisation not found');
    return row;
  }

  private async loadOrgById(organisationId: string) {
    const [row] = await this.db
      .select({
        id: organisations.id,
        platformFeatureAccess: organisations.platformFeatureAccess,
        ownerAdminFeatureAccess: organisations.ownerAdminFeatureAccess,
      })
      .from(organisations)
      .where(eq(organisations.id, organisationId));
    if (!row) throw new NotFoundException('Tenant not found');
    return row;
  }
}
