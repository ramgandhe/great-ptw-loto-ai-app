import { fetchApi } from "@/lib/api/client";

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
  updatedAt: string;
};

export type PermitTemplate = PermitTemplateSummary & {
  assetIds: string[];
  operatorUserId: string | null;
  hazards: Array<{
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
  }>;
  ppe: Array<{ ppeId: string; quantity: number }>;
  lototo: Array<{
    procedureId: string;
    certificateId: string | null;
    isolationTitle: string | null;
    crewUserIds: string[];
  }>;
  gasTests: Array<{
    catalogueId: string | null;
    parameter: string | null;
    unit: string | null;
    minimum: number | null;
    maximum: number | null;
    removedReason: string | null;
  }>;
  safetyOfficerIds: string[];
  crew: TemplateCrewMember[];
};

export const permitTemplatesApi = {
  list: () => fetchApi<PermitTemplateSummary[]>("/permit-templates"),
  get: (id: string) => fetchApi<PermitTemplate>(`/permit-templates/${id}`),
};
