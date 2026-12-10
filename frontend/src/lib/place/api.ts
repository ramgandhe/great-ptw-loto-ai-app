import { fetchApi } from "@/lib/api";

export type PlaceSite = {
  id: string;
  code: string;
  name: string;
  status: string;
  pathText?: string | null;
};

export type WorkLocationRecord = {
  id: string;
  siteId: string;
  code: string;
  name: string;
  parentId: string | null;
  locationTypeId: string | null;
  description: string | null;
  address: string | null;
  status: string;
  pathText: string | null;
  hazardIds?: string[];
  lototoRequired?: boolean;
  lototoProcedureIds?: string[];
};

export type WorkLocationDetail = WorkLocationRecord & {
  approvers: { userIds: string[]; inheritedFrom: string | null; warning: boolean };
  ownApproverIds: string[];
  memberIds?: string[];
  ownSafetyOfficerIds?: string[];
};

export type NamedType = { id: string; name: string; status: string; description?: string | null };

export type AssetRecord = {
  id: string;
  siteId: string;
  workLocationId: string;
  code: string;
  serialNumber: string | null;
  name: string;
  assetTypeId: string | null;
  parentAssetId: string | null;
  description: string | null;
  status: string;
  hazardIds?: string[];
  lototoRequired?: boolean;
  lototoProcedureIds?: string[];
};

export type SiteMember = { id: string; siteId: string; userId: string };

export const placeApi = {
  listWorkLocations: (siteId: string, options?: { archived?: boolean; includeInactive?: boolean }) => {
    const params = new URLSearchParams({ siteId });
    if (options?.archived) params.set("archived", "true");
    if (options?.includeInactive) params.set("includeInactive", "true");
    return fetchApi<WorkLocationRecord[]>(`/work-locations?${params.toString()}`);
  },
  getWorkLocation: (id: string) => fetchApi<WorkLocationDetail>(`/work-locations/${id}`),
  createWorkLocation: (payload: {
    siteId: string;
    code?: string;
    name: string;
    parentId?: string;
    locationTypeId?: string;
    description?: string;
    hazardIds?: string[];
    lototoRequired?: boolean;
    lototoProcedureIds?: string[];
    memberUserIds?: string[];
    approverUserIds?: string[];
    safetyOfficerUserIds?: string[];
    gasTests?: Array<{
      catalogueId: string;
      removed?: boolean;
      minimum?: number | null;
      maximum?: number | null;
    }>;
  }) => fetchApi<WorkLocationRecord>("/work-locations", { method: "POST", body: JSON.stringify(payload) }),
  updateWorkLocation: (
    id: string,
    payload: {
      code?: string;
      name?: string;
      parentId?: string | null;
      locationTypeId?: string | null;
      description?: string;
      hazardIds?: string[];
      lototoRequired?: boolean;
      lototoProcedureIds?: string[];
      memberUserIds?: string[];
      approverUserIds?: string[];
      safetyOfficerUserIds?: string[];
      gasTests?: Array<{
        catalogueId: string;
        removed?: boolean;
        minimum?: number | null;
        maximum?: number | null;
      }>;
    },
  ) => fetchApi<WorkLocationRecord>(`/work-locations/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deactivateWorkLocation: (id: string) =>
    fetchApi<WorkLocationRecord>(`/work-locations/${id}/deactivate`, { method: "POST" }),
  reactivateWorkLocation: (id: string) =>
    fetchApi<WorkLocationRecord>(`/work-locations/${id}/reactivate`, { method: "POST" }),
  deleteWorkLocation: (id: string, confirm = false) =>
    fetchApi<{ deleted: boolean }>(
      `/work-locations/${id}/delete${confirm ? "?confirm=true" : ""}`,
      { method: "POST" },
    ),
  putApprovers: (id: string, userIds: string[]) =>
    fetchApi<WorkLocationDetail["approvers"]>(`/work-locations/${id}/approvers`, {
      method: "PUT",
      body: JSON.stringify({ userIds }),
    }),
  listLocationTypes: () => fetchApi<NamedType[]>("/location-types"),
  createLocationType: (payload: { name: string; description?: string }) =>
    fetchApi<NamedType>("/location-types", { method: "POST", body: JSON.stringify(payload) }),
  updateLocationType: (id: string, payload: { name?: string; description?: string | null }) =>
    fetchApi<NamedType>(`/location-types/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteLocationType: (id: string, force = false) =>
    fetchApi<{ deleted: boolean }>(`/location-types/${id}${force ? "?force=true" : ""}`, { method: "DELETE" }),
  getAsset: (id: string) => fetchApi<AssetRecord>(`/assets/${id}`),
  listAssets: (siteId: string, workLocationId?: string, exact?: boolean, includeInactive = false) => {
    const params = new URLSearchParams({ siteId });
    if (workLocationId) params.set("workLocationId", workLocationId);
    if (exact) params.set("exact", "true");
    if (includeInactive) params.set("includeInactive", "true");
    return fetchApi<AssetRecord[]>(`/assets?${params.toString()}`);
  },
  /** Active assets, plus an inactive ancestor still linked from startParentId. */
  listAssetsKeepingParent: async (siteId: string, startParentId: string | null) => {
    const rows = await placeApi.listAssets(siteId);
    const byId = new Map(rows.map((row) => [row.id, row]));
    const extra: AssetRecord[] = [];
    let current = startParentId;
    const seen = new Set<string>();
    while (current && !seen.has(current)) {
      seen.add(current);
      let row = byId.get(current);
      if (!row) {
        row = await placeApi.getAsset(current);
        extra.push(row);
        byId.set(row.id, row);
      }
      current = row.parentAssetId;
    }
    return extra.length === 0 ? rows : [...rows, ...extra];
  },
  createAsset: (payload: {
    code?: string;
    name: string;
    workLocationId: string;
    serialNumber?: string;
    assetTypeId?: string;
    parentAssetId?: string;
    description?: string;
    hazardIds?: string[];
    lototoRequired?: boolean;
    lototoProcedureIds?: string[];
    gasTests?: Array<{
      catalogueId: string;
      removed?: boolean;
      minimum?: number | null;
      maximum?: number | null;
    }>;
  }) => fetchApi<AssetRecord>("/assets", { method: "POST", body: JSON.stringify(payload) }),
  updateAsset: (
    id: string,
    payload: {
      code?: string;
      name?: string;
      workLocationId?: string;
      serialNumber?: string | null;
      assetTypeId?: string | null;
      parentAssetId?: string | null;
      description?: string;
      hazardIds?: string[];
      lototoRequired?: boolean;
      lototoProcedureIds?: string[];
      gasTests?: Array<{
        catalogueId: string;
        removed?: boolean;
        minimum?: number | null;
        maximum?: number | null;
      }>;
    },
  ) => fetchApi<AssetRecord>(`/assets/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deactivateAsset: (id: string) => fetchApi<AssetRecord>(`/assets/${id}/deactivate`, { method: "POST" }),
  reactivateAsset: (id: string) => fetchApi<AssetRecord>(`/assets/${id}/reactivate`, { method: "POST" }),
  deleteAsset: (id: string, options?: { confirm?: boolean; deleteLototo?: boolean }) => {
    const params = new URLSearchParams();
    if (options?.confirm) params.set("confirm", "true");
    if (options?.deleteLototo) params.set("deleteLototo", "true");
    const query = params.toString();
    return fetchApi<{ deleted: boolean }>(`/assets/${id}/delete${query ? `?${query}` : ""}`, { method: "POST" });
  },
  listAssetTypes: () => fetchApi<NamedType[]>("/asset-types"),
  createAssetType: (payload: { name: string; description?: string }) =>
    fetchApi<NamedType>("/asset-types", { method: "POST", body: JSON.stringify(payload) }),
  updateAssetType: (id: string, payload: { name?: string; description?: string | null }) =>
    fetchApi<NamedType>(`/asset-types/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteAssetType: (id: string, force = false) =>
    fetchApi<{ deleted: boolean }>(`/asset-types/${id}${force ? "?force=true" : ""}`, { method: "DELETE" }),
  listMembers: (siteId: string) => fetchApi<SiteMember[]>(`/sites/${siteId}/members`),
  addMember: (siteId: string, userId: string) =>
    fetchApi<SiteMember>(`/sites/${siteId}/members`, { method: "POST", body: JSON.stringify({ userId }) }),
  removeMember: (siteId: string, userId: string, confirm = false) =>
    fetchApi<{ removed: boolean }>(
      `/sites/${siteId}/members/${encodeURIComponent(userId)}${confirm ? "?confirm=true" : ""}`,
      { method: "DELETE" },
    ),
};
