export const PLATFORM_FEATURE_KEYS = [
  "permitProcess",
  "workforce",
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
export type OwnerAdminFeatureKey =
  | PlatformFeatureKey
  | "orgSites"
  | "orgWorkLocations"
  | "orgAssets"
  | "orgPermitTypes"
  | "orgHazards"
  | "orgPpe"
  | "orgLototoProcedures"
  | "orgGasTesting";

export type PlatformFeatureAccess = Record<PlatformFeatureKey, boolean>;
export type OwnerAdminFeatureAccess = Record<OwnerAdminFeatureKey, boolean>;
export type EffectiveFeatureAccess = OwnerAdminFeatureAccess;

export const FEATURE_LABELS: Record<OwnerAdminFeatureKey, string> = {
  permitProcess: "Permit process",
  workforce: "Workforce",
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
  orgWorkLocations: "Work locations",
  orgAssets: "Assets",
  orgPermitTypes: "Permit types",
  orgHazards: "Hazards",
  orgPpe: "PPE",
  orgLototoProcedures: "LOTOTO procedures",
  orgGasTesting: "Gas testing",
};

export const WORKFORCE_SECTION_KEYS: PlatformFeatureKey[] = [
  "workforceCompetencies",
  "workforceCertifications",
  "workforceAgencies",
  "workforceContractors",
  "workforceDirectory",
];

export const ORG_FEATURE_KEYS: OwnerAdminFeatureKey[] = [
  "orgSites",
  "orgWorkLocations",
  "orgAssets",
  "orgPermitTypes",
  "orgHazards",
  "orgPpe",
  "orgLototoProcedures",
  "orgGasTesting",
  "orgSafetyChecklists",
  "orgPermitTemplates",
  "orgApprovalWorkflows",
  "orgNotificationPreferences",
];

export const DEFAULT_EFFECTIVE_FEATURE_ACCESS: EffectiveFeatureAccess = {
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
  orgSites: true,
  orgWorkLocations: true,
  orgAssets: true,
  orgPermitTypes: true,
  orgHazards: true,
  orgPpe: true,
  orgLototoProcedures: true,
  orgGasTesting: true,
};
