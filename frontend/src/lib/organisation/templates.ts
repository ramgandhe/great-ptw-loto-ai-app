import { fetchApi } from "@/lib/api";

export type PermitTemplateStatus = "draft" | "published" | "inactive";

export type TemplateCrewMember = {
  userId: string | null;
  name: string | null;
  phone: string | null;
};

export type PermitTemplateSummary = {
  id: string;
  name: string;
  code: string;
  description: string | null;
  status: PermitTemplateStatus | string;
  permitTypeId: string | null;
  workLocationId: string | null;
  assetId: string | null;
  updatedAt: string;
};

export type TemplateHazard = {
  hazardId: string | null;
  customKey: string | null;
  customName: string | null;
  customDescription: string | null;
  extraConsequences: string[];
  extraRisks: string[];
  extraControls: string[];
  omittedConsequences: string[];
  omittedRisks: string[];
  omittedControls: string[];
};

export type TemplatePpe = { ppeId: string; quantity: number };

export type TemplateLototo = {
  procedureId: string;
  certificateId: string | null;
  isolationTitle: string | null;
  crewUserIds: string[];
};

export type TemplateGasTest = {
  catalogueId: string | null;
  parameter: string | null;
  unit: string | null;
  minimum: number | null;
  maximum: number | null;
  removedReason: string | null;
};

export type PermitTemplate = PermitTemplateSummary & {
  operatorUserId: string | null;
  hazards: TemplateHazard[];
  ppe: TemplatePpe[];
  lototo: TemplateLototo[];
  gasTests: TemplateGasTest[];
  safetyOfficerIds: string[];
  crew: TemplateCrewMember[];
};

export type PermitTemplateInput = {
  name: string;
  code?: string;
  description?: string;
  permitTypeId?: string | null;
  workLocationId?: string | null;
  assetId?: string | null;
  operatorUserId?: string | null;
  hazards?: TemplateHazard[];
  ppe?: TemplatePpe[];
  lototo?: TemplateLototo[];
  gasTests?: TemplateGasTest[];
  safetyOfficerIds?: string[];
  crew?: TemplateCrewMember[];
};

export const permitTemplatesApi = {
  list: () => fetchApi<PermitTemplateSummary[]>("/permit-templates"),
  get: (id: string) => fetchApi<PermitTemplate>(`/permit-templates/${id}`),
  create: (payload: PermitTemplateInput) =>
    fetchApi<PermitTemplate>("/permit-templates", { method: "POST", body: JSON.stringify(payload) }),
  update: (id: string, payload: PermitTemplateInput) =>
    fetchApi<PermitTemplate>(`/permit-templates/${id}`, { method: "PATCH", body: JSON.stringify(payload) }),
  publish: (id: string) => fetchApi<PermitTemplate>(`/permit-templates/${id}/publish`, { method: "POST" }),
  deactivate: (id: string) => fetchApi<PermitTemplate>(`/permit-templates/${id}/deactivate`, { method: "POST" }),
  remove: (id: string) => fetchApi<{ id: string; deleted: boolean }>(`/permit-templates/${id}`, { method: "DELETE" }),
};
