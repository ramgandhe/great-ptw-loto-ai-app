import { fetchApi } from "@/lib/api";
import { forceQuery } from "@/lib/confirm-delete";

export type MasterDataRecord = {
  id: string;
  code?: string | null;
  name: string;
  description?: string | null;
  color?: string | null;
  isActive?: boolean;
  forceDailyRevalidation?: boolean;
};

export type HazardRecord = MasterDataRecord & {
  category?: string | null;
  severity?: string;
  consequences?: string[];
  risks?: string[];
  controls?: string[];
  permitTypeCodes?: string[];
  ppeIds?: string[];
};

export const masterDataApi = {
  permitTypes: () => fetchApi<MasterDataRecord[]>("/permit-types"),
  createPermitType: (payload: {
    code?: string;
    name: string;
    description?: string;
    color?: string;
    isActive?: boolean;
    forceDailyRevalidation?: boolean;
  }) =>
    fetchApi<MasterDataRecord>("/permit-types", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  updatePermitType: (
    id: string,
    payload: {
      code?: string;
      name?: string;
      description?: string;
      color?: string;
      isActive?: boolean;
      forceDailyRevalidation?: boolean;
    },
  ) =>
    fetchApi<MasterDataRecord>(`/permit-types/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  deletePermitType: (id: string, force = false) =>
    fetchApi<MasterDataRecord>(`/permit-types/${id}${forceQuery(force)}`, { method: "DELETE" }),
  importDefaults: () =>
    fetchApi<{ created: number; updated: number }>("/permit-types/import-defaults", { method: "POST" }),
  hazards: () => fetchApi<HazardRecord[]>("/hazards"),
  ppe: () => fetchApi<MasterDataRecord[]>("/ppe"),
  importHazardDefaults: () =>
    fetchApi<{ created: number; updated: number }>("/hazards/import-defaults", { method: "POST" }),
};

export type GasDefault = {
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  catalogueId?: string;
  minimumSource: { kind: string; id: string; name: string };
  maximumSource: { kind: string; id: string; name: string };
};

export type GasTestingRecord = {
  id: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  isActive?: boolean;
};

export type PlaceGasInherited = {
  catalogueId: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  placeId: string;
  sourceName: string;
};

export type PlaceGasLink = {
  catalogueId: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number | null;
  maximum: number | null;
  catalogueMinimum: number;
  catalogueMaximum: number;
  removed: boolean;
  inactive: boolean;
};

export type PlaceGasState = {
  inherited: PlaceGasInherited[];
  links: PlaceGasLink[];
  inEffect: PlaceGasInherited[];
};

export type PlaceGasQuery = {
  locationId?: string;
  parentId?: string | null;
  assetId?: string;
  workLocationId?: string;
  parentAssetId?: string | null;
};

export const gasTestingApi = {
  list: () => fetchApi<GasTestingRecord[]>("/gas-testing"),
  create: (payload: { name: string; parameter: string; unit: string; minimum: number; maximum: number }) =>
    fetchApi<GasTestingRecord>("/gas-testing", {
      method: "POST",
      body: JSON.stringify(payload),
    }),
  update: (
    id: string,
    payload: {
      name?: string;
      parameter?: string;
      unit?: string;
      minimum?: number;
      maximum?: number;
      isActive?: boolean;
    },
  ) =>
    fetchApi<GasTestingRecord>(`/gas-testing/${id}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    }),
  defaults: (workLocationId: string, assetIds: string[] = []) => {
    const params = new URLSearchParams({ workLocationId });
    for (const id of assetIds) params.append("assetId", id);
    return fetchApi<GasDefault[]>(`/gas-testing/defaults?${params.toString()}`);
  },
  place: (query: PlaceGasQuery) => {
    const params = new URLSearchParams();
    if (query.locationId) params.set("locationId", query.locationId);
    if (query.parentId !== undefined) params.set("parentId", query.parentId ?? "");
    if (query.assetId) params.set("assetId", query.assetId);
    if (query.workLocationId) params.set("workLocationId", query.workLocationId);
    if (query.parentAssetId !== undefined) params.set("parentAssetId", query.parentAssetId ?? "");
    return fetchApi<PlaceGasState>(`/gas-testing/place?${params.toString()}`);
  },
  remove: (id: string, force = false) =>
    fetchApi<GasTestingRecord>(`/gas-testing/${id}${forceQuery(force)}`, { method: "DELETE" }),
};

export type CatalogueName = { id: string; name: string };

export type HazardCategoryName = CatalogueName;

export const ppeCategoryApi = {
  list: () => fetchApi<CatalogueName[]>("/ppe-categories"),
  create: (name: string) =>
    fetchApi<CatalogueName>("/ppe-categories", { method: "POST", body: JSON.stringify({ name }) }),
  update: (id: string, name: string) =>
    fetchApi<CatalogueName>(`/ppe-categories/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  remove: (id: string, force = false) =>
    fetchApi<void>(`/ppe-categories/${id}${forceQuery(force)}`, { method: "DELETE" }),
};

export const hazardCategoryApi = {
  list: () => fetchApi<HazardCategoryName[]>("/hazard-category-names"),
  create: (name: string) =>
    fetchApi<HazardCategoryName>("/hazard-category-names", { method: "POST", body: JSON.stringify({ name }) }),
  update: (id: string, name: string) =>
    fetchApi<HazardCategoryName>(`/hazard-category-names/${id}`, { method: "PATCH", body: JSON.stringify({ name }) }),
  remove: (id: string, force = false) =>
    fetchApi<void>(`/hazard-category-names/${id}${forceQuery(force)}`, { method: "DELETE" }),
};
