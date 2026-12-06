import { fetchApi } from "@/lib/api";

export type EffectiveFeatureAccess = {
  permitProcess: boolean;
  workforce: boolean;
  workforceUsersRoles: boolean;
  workforceCompetencies: boolean;
  workforceCertifications: boolean;
  workforceAgencies: boolean;
  workforceContractors: boolean;
  workforceDirectory: boolean;
  orgPermitTemplates: boolean;
  orgSafetyChecklists: boolean;
  orgApprovalWorkflows: boolean;
  orgNotificationPreferences: boolean;
  orgSites: boolean;
};

export function getEffectiveFeatureAccess() {
  return fetchApi<EffectiveFeatureAccess>("/feature-access/effective");
}
