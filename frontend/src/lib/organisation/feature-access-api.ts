import { fetchApi } from "@/lib/api";
import type {
  EffectiveFeatureAccess,
  OwnerAdminFeatureAccess,
  OwnerAdminFeatureKey,
  PlatformFeatureAccess,
} from "./feature-access";

export type OwnerAdminFeatureSettings = {
  platform: PlatformFeatureAccess;
  ownerAdmin: OwnerAdminFeatureAccess;
  editableKeys: OwnerAdminFeatureKey[];
};

export function getEffectiveFeatureAccess() {
  return fetchApi<EffectiveFeatureAccess>("/feature-access/effective");
}

export function getOwnerAdminFeatureSettings() {
  return fetchApi<OwnerAdminFeatureSettings>("/feature-access/owner-admin");
}

export function saveOwnerAdminFeatureSettings(patch: Partial<OwnerAdminFeatureAccess>) {
  return fetchApi<OwnerAdminFeatureSettings>("/feature-access/owner-admin", {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}

export function getPlatformTenantFeatureAccess(organisationId: string) {
  return fetchApi<PlatformFeatureAccess>(`/platform/tenants/${organisationId}/feature-access`);
}

export function savePlatformTenantFeatureAccess(
  organisationId: string,
  patch: Partial<PlatformFeatureAccess>,
) {
  return fetchApi<PlatformFeatureAccess>(`/platform/tenants/${organisationId}/feature-access`, {
    method: "PATCH",
    body: JSON.stringify(patch),
  });
}
