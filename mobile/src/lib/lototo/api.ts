import { fetchApi } from "@/lib/api/client";
import type {
  AddIsolationPointPayload,
  AssignPersonnelPayload,
  ConfigureSequencePayload,
  CreateLototoPlanPayload,
  IsolationPoint,
  LototoAssignment,
  LototoPlan,
  LototoProcedureListItem,
} from "./types";

export type IsolationCertificateListRow = {
  certificate: {
    id: string;
    certificateNumber: string;
    title: string;
    status: string;
    procedureId?: string | null;
  };
  assetName: string | null;
  locationName: string | null;
};

export type SiteSafetyEditMode = "none" | "partial" | "full";

export type LototoTenantOptions = {
  siteSafetyEditMode: SiteSafetyEditMode;
  safetyOfficerRequired?: boolean;
};

export function listIsolationCertificates() {
  return fetchApi<IsolationCertificateListRow[]>("/lototo/certificates");
}

export function getLototoOptions() {
  return fetchApi<LototoTenantOptions>("/lototo/certificates/options");
}

export function listLototoPlans(filters?: { permitId?: string; machineryId?: string }) {
  const params = new URLSearchParams();
  if (filters?.permitId) params.set("permitId", filters.permitId);
  if (filters?.machineryId) params.set("machineryId", filters.machineryId);
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchApi<LototoPlan[]>(`/lototo/plans${query}`);
}

export function createLototoPlan(payload: CreateLototoPlanPayload) {
  return fetchApi<LototoPlan>("/lototo/plans", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function assignLototoPersonnel(planId: string, payload: AssignPersonnelPayload) {
  return fetchApi<LototoAssignment>(`/lototo/plans/${planId}/assignments`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function addIsolationPoint(planId: string, payload: AddIsolationPointPayload) {
  return fetchApi<IsolationPoint>(`/lototo/plans/${planId}/isolation-points`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function configureIsolationSequence(planId: string, payload: ConfigureSequencePayload) {
  return fetchApi<{ configured: number }>(`/lototo/plans/${planId}/sequence`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function listLototoProcedures(filters?: { machineryId?: string; assetId?: string; published?: boolean }) {
  const params = new URLSearchParams();
  if (filters?.machineryId) params.set("machineryId", filters.machineryId);
  if (filters?.assetId) params.set("assetId", filters.assetId);
  if (filters?.published) params.set("published", "true");
  const query = params.toString() ? `?${params.toString()}` : "";
  return fetchApi<LototoProcedureListItem[]>(`/lototo/procedures${query}`);
}
