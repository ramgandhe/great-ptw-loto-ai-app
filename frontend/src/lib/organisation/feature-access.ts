export const PLATFORM_FEATURE_KEYS = [
  "permitProcess",
  "workforce",
  "workforceUsersRoles",
  "workforceCompetencies",
  "workforceCertifications",
  "workforceAgencies",
  "workforceContractors",
  "workforceDirectory",
  "orgPermitTemplates",
  "orgSafetyChecklists",
  "orgApprovalWorkflows",
  "orgNotificationPreferences",
] as const;

export type PlatformFeatureKey = (typeof PLATFORM_FEATURE_KEYS)[number];
export type OwnerAdminFeatureKey = PlatformFeatureKey | "orgSites";

export type PlatformFeatureAccess = Record<PlatformFeatureKey, boolean>;
export type OwnerAdminFeatureAccess = Record<OwnerAdminFeatureKey, boolean>;
export type EffectiveFeatureAccess = OwnerAdminFeatureAccess;

export const FEATURE_LABELS: Record<OwnerAdminFeatureKey, string> = {
  permitProcess: "Permit process",
  workforce: "Workforce",
  workforceUsersRoles: "Users and roles",
  workforceCompetencies: "Competencies",
  workforceCertifications: "Certifications",
  workforceAgencies: "Agencies",
  workforceContractors: "Contractors",
  workforceDirectory: "Directory",
  orgPermitTemplates: "Permit templates",
  orgSafetyChecklists: "Safety checklists",
  orgApprovalWorkflows: "Approval workflows",
  orgNotificationPreferences: "Notification preferences",
  orgSites: "Sites",
};

export const WORKFORCE_SECTION_KEYS: PlatformFeatureKey[] = [
  "workforceUsersRoles",
  "workforceCompetencies",
  "workforceCertifications",
  "workforceAgencies",
  "workforceContractors",
  "workforceDirectory",
];

export const ORG_FEATURE_KEYS: OwnerAdminFeatureKey[] = [
  "orgSites",
  "orgPermitTemplates",
  "orgSafetyChecklists",
  "orgApprovalWorkflows",
  "orgNotificationPreferences",
];

export const DEFAULT_EFFECTIVE_FEATURE_ACCESS: EffectiveFeatureAccess = {
  permitProcess: false,
  workforce: true,
  workforceUsersRoles: false,
  workforceCompetencies: false,
  workforceCertifications: false,
  workforceAgencies: true,
  workforceContractors: true,
  workforceDirectory: true,
  orgPermitTemplates: false,
  orgSafetyChecklists: false,
  orgApprovalWorkflows: false,
  orgNotificationPreferences: false,
  orgSites: true,
};
