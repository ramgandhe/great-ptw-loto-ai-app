/** Platform-controlled feature flags for a tenant (everyone in the tenant). */
export const PLATFORM_FEATURE_KEYS = [
  'permitProcess',
  'workforce',
  'workforceCompetencies',
  'workforceCertifications',
  'workforceAgencies',
  'workforceContractors',
  'workforceDirectory',
  'orgPermitTemplates',
  'orgSafetyChecklists',
  'orgApprovalWorkflows',
  'orgNotificationPreferences',
] as const;

export type PlatformFeatureKey = (typeof PLATFORM_FEATURE_KEYS)[number];

/** Owner-only switches for Tenant Admin visibility on the Organisation hub (always on for Owner). */
export const OWNER_ONLY_FEATURE_KEYS = [
  'orgSites',
  'orgWorkLocations',
  'orgAssets',
  'orgPermitTypes',
  'orgHazards',
  'orgPpe',
  'orgLototoProcedures',
  'orgGasTesting',
] as const;

/** Owner → Tenant Admin flags. Includes owner-only hub items; platform keys only when platform left them on. */
export const OWNER_ADMIN_FEATURE_KEYS = [
  ...PLATFORM_FEATURE_KEYS,
  ...OWNER_ONLY_FEATURE_KEYS,
] as const;

export type OwnerAdminFeatureKey = (typeof OWNER_ADMIN_FEATURE_KEYS)[number];

export type PlatformFeatureAccess = Record<PlatformFeatureKey, boolean>;
export type OwnerAdminFeatureAccess = Record<OwnerAdminFeatureKey, boolean>;

/** Effective visibility for the current user (nav / hub filtering). */
export type EffectiveFeatureAccess = OwnerAdminFeatureAccess;

export const DEFAULT_PLATFORM_FEATURE_ACCESS: PlatformFeatureAccess = {
  permitProcess: false,
  workforce: true,
  workforceCompetencies: false,
  workforceCertifications: false,
  workforceAgencies: true,
  workforceContractors: true,
  workforceDirectory: true,
  orgPermitTemplates: false,
  orgSafetyChecklists: false,
  orgApprovalWorkflows: false,
  orgNotificationPreferences: false,
};

export const DEFAULT_OWNER_ADMIN_FEATURE_ACCESS: OwnerAdminFeatureAccess = {
  permitProcess: true,
  workforce: true,
  workforceCompetencies: true,
  workforceCertifications: true,
  workforceAgencies: true,
  workforceContractors: true,
  workforceDirectory: true,
  orgPermitTemplates: true,
  orgSafetyChecklists: true,
  orgApprovalWorkflows: true,
  orgNotificationPreferences: true,
  orgSites: true,
  orgWorkLocations: true,
  orgAssets: true,
  orgPermitTypes: true,
  orgHazards: true,
  orgPpe: true,
  orgLototoProcedures: true,
  orgGasTesting: true,
};

/** Unrestricted access (e.g. platform-admin with no tenant context). */
export const ALL_ENABLED_FEATURE_ACCESS: EffectiveFeatureAccess = {
  ...DEFAULT_OWNER_ADMIN_FEATURE_ACCESS,
};

const WORKFORCE_SECTION_KEYS: PlatformFeatureKey[] = [
  'workforceCompetencies',
  'workforceCertifications',
  'workforceAgencies',
  'workforceContractors',
  'workforceDirectory',
];

function asBool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

export function mergePlatformFeatureAccess(
  raw: Partial<PlatformFeatureAccess> | null | undefined,
): PlatformFeatureAccess {
  const source = raw ?? {};
  const next = { ...DEFAULT_PLATFORM_FEATURE_ACCESS };
  for (const key of PLATFORM_FEATURE_KEYS) {
    next[key] = asBool(source[key], DEFAULT_PLATFORM_FEATURE_ACCESS[key]);
  }
  return next;
}

export function mergeOwnerAdminFeatureAccess(
  raw: Partial<OwnerAdminFeatureAccess> | null | undefined,
): OwnerAdminFeatureAccess {
  const source = raw ?? {};
  const next = { ...DEFAULT_OWNER_ADMIN_FEATURE_ACCESS };
  for (const key of OWNER_ADMIN_FEATURE_KEYS) {
    next[key] = asBool(source[key], DEFAULT_OWNER_ADMIN_FEATURE_ACCESS[key]);
  }
  return next;
}

export function isWorkforceSectionKey(key: string): boolean {
  return WORKFORCE_SECTION_KEYS.includes(key as PlatformFeatureKey);
}

/**
 * Keys the Owner may configure for Tenant Admin: platform-enabled items + owner-only hub items.
 * When Workforce is off at platform, Workforce section keys are omitted.
 */
export function ownerEditableFeatureKeys(platform: PlatformFeatureAccess): OwnerAdminFeatureKey[] {
  const keys: OwnerAdminFeatureKey[] = [];
  for (const key of PLATFORM_FEATURE_KEYS) {
    if (!platform[key]) continue;
    if (isWorkforceSectionKey(key) && !platform.workforce) continue;
    keys.push(key);
  }
  keys.push(...OWNER_ONLY_FEATURE_KEYS);
  return keys;
}

/** Owner (or owner+admin) uses platform flags only; tenant-admin-only also applies owner overlay. */
export function resolveEffectiveFeatureAccess(
  platformRaw: Partial<PlatformFeatureAccess> | null | undefined,
  ownerAdminRaw: Partial<OwnerAdminFeatureAccess> | null | undefined,
  roles: readonly string[],
): EffectiveFeatureAccess {
  const platform = mergePlatformFeatureAccess(platformRaw);
  const ownerAdmin = mergeOwnerAdminFeatureAccess(ownerAdminRaw);
  const isOwner = roles.includes('tenant-owner');
  const isAdminOnly = roles.includes('tenant-admin') && !isOwner;

  const effective = { ...DEFAULT_OWNER_ADMIN_FEATURE_ACCESS };
  for (const key of PLATFORM_FEATURE_KEYS) {
    const platformOn = platform[key];
    effective[key] = isAdminOnly ? platformOn && ownerAdmin[key] : platformOn;
  }
  // Owner-only hub items apply to tenant-admin only; owners always see them.
  for (const key of OWNER_ONLY_FEATURE_KEYS) {
    effective[key] = isAdminOnly ? ownerAdmin[key] : true;
  }

  // Workforce sections are N/A when workforce sidebar is off (still keep org Users and roles).
  if (!effective.workforce) {
    for (const key of WORKFORCE_SECTION_KEYS) {
      effective[key] = false;
    }
  }

  return effective;
}

export function patchPlatformFeatureAccess(
  current: PlatformFeatureAccess,
  patch: Partial<PlatformFeatureAccess>,
): PlatformFeatureAccess {
  const next = { ...current };
  for (const key of PLATFORM_FEATURE_KEYS) {
    if (patch[key] !== undefined) next[key] = Boolean(patch[key]);
  }
  return next;
}

export function patchOwnerAdminFeatureAccess(
  current: OwnerAdminFeatureAccess,
  patch: Partial<OwnerAdminFeatureAccess>,
  editableKeys: readonly OwnerAdminFeatureKey[],
): OwnerAdminFeatureAccess {
  const allowed = new Set(editableKeys);
  const next = { ...current };
  for (const key of OWNER_ADMIN_FEATURE_KEYS) {
    if (patch[key] === undefined) continue;
    if (!allowed.has(key)) continue;
    next[key] = Boolean(patch[key]);
  }
  return next;
}
