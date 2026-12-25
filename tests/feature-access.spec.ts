import {
  DEFAULT_OWNER_ADMIN_FEATURE_ACCESS,
  DEFAULT_PLATFORM_FEATURE_ACCESS,
  OWNER_ONLY_FEATURE_KEYS,
  mergePlatformFeatureAccess,
  ownerEditableFeatureKeys,
  patchOwnerAdminFeatureAccess,
  resolveEffectiveFeatureAccess,
} from '../app/src/modules/organisation/feature-access';
import { flattenFeatureAccessPatch } from '../app/src/modules/organisation/dto/feature-access.dto';

describe('feature access', () => {
  it('applies platform defaults for empty storage', () => {
    const effective = resolveEffectiveFeatureAccess({}, {}, ['permit-operator']);
    expect(effective.permitProcess).toBe(false);
    expect(effective.workforce).toBe(true);
    expect(effective.orgPermitTemplates).toBe(false);
    expect(effective.orgSites).toBe(true);
  });

  it('ignores non-boolean stored values when merging', () => {
    const merged = mergePlatformFeatureAccess({
      permitProcess: 'yes' as unknown as boolean,
      workforce: false,
    });
    expect(merged.permitProcess).toBe(false);
    expect(merged.workforce).toBe(false);
  });

  it('hides platform-off features from everyone including owner', () => {
    const platform = { ...DEFAULT_PLATFORM_FEATURE_ACCESS, workforce: false, permitProcess: true };
    const effective = resolveEffectiveFeatureAccess(platform, DEFAULT_OWNER_ADMIN_FEATURE_ACCESS, [
      'tenant-owner',
    ]);
    expect(effective.workforce).toBe(false);
    expect(effective.workforceDirectory).toBe(false);
    expect(effective.permitProcess).toBe(true);
  });

  it('applies owner overlay only for tenant-admin without owner', () => {
    const platform = { ...DEFAULT_PLATFORM_FEATURE_ACCESS, workforce: true, orgSites: undefined };
    const ownerAdmin = { ...DEFAULT_OWNER_ADMIN_FEATURE_ACCESS, workforce: false, orgSites: false };
    const admin = resolveEffectiveFeatureAccess(platform, ownerAdmin, ['tenant-admin']);
    expect(admin.workforce).toBe(false);
    expect(admin.orgSites).toBe(false);

    const owner = resolveEffectiveFeatureAccess(platform, ownerAdmin, ['tenant-owner', 'tenant-admin']);
    expect(owner.workforce).toBe(true);
    expect(owner.orgSites).toBe(true);
  });

  it('lists only platform-enabled keys for owner settings (hiding workforce sections when workforce off)', () => {
    const platform = {
      ...DEFAULT_PLATFORM_FEATURE_ACCESS,
      workforce: false,
      orgPermitTemplates: true,
    };
    const keys = ownerEditableFeatureKeys(platform);
    expect(keys).toContain('orgPermitTemplates');
    for (const key of OWNER_ONLY_FEATURE_KEYS) {
      expect(keys).toContain(key);
    }
    expect(keys).not.toContain('workforce');
    expect(keys).not.toContain('workforceDirectory');
    expect(keys).not.toContain('permitProcess');
  });

  it('applies owner-only catalogue and place switches to tenant-admin only', () => {
    const editable = ownerEditableFeatureKeys(DEFAULT_PLATFORM_FEATURE_ACCESS);
    const dtoPatch = flattenFeatureAccessPatch({
      orgWorkLocations: false,
      orgAssets: false,
      orgPermitTypes: false,
      orgHazards: false,
      orgPpe: false,
      orgLototoProcedures: false,
      orgGasTesting: false,
    });
    const saved = patchOwnerAdminFeatureAccess(
      DEFAULT_OWNER_ADMIN_FEATURE_ACCESS,
      dtoPatch,
      editable,
    );

    const admin = resolveEffectiveFeatureAccess(DEFAULT_PLATFORM_FEATURE_ACCESS, saved, ['tenant-admin']);
    expect(admin.orgSites).toBe(true);
    expect(admin.orgWorkLocations).toBe(false);
    expect(admin.orgAssets).toBe(false);
    expect(admin.orgPermitTypes).toBe(false);
    expect(admin.orgHazards).toBe(false);
    expect(admin.orgPpe).toBe(false);
    expect(admin.orgLototoProcedures).toBe(false);
    expect(admin.orgGasTesting).toBe(false);

    const owner = resolveEffectiveFeatureAccess(DEFAULT_PLATFORM_FEATURE_ACCESS, saved, ['tenant-owner']);
    for (const key of OWNER_ONLY_FEATURE_KEYS) {
      expect(owner[key]).toBe(true);
    }
  });
});
