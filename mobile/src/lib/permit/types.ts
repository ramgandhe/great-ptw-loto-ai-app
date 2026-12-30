import type { FormAnswers, StoredFormResponse } from "./forms";

export type PermitRecord = {
  id: string;
  tenantId: string;
  reference: string | null;
  status: string;
  permitTypeId: string;
  title: string;
  workScope: string | null;
  emergencyPhone?: string | null;
  plantId: string | null;
  departmentId: string | null;
  locationId: string | null;
  workstationId: string | null;
  machineryId: string | null;
  siteId: string | null;
  workLocationId: string | null;
  exactSpot?: string | null;
  placePath?: string | null;
  lototoRequired?: boolean;
  /** False while a LOTOTO permit still needs a passing energy-restoration sequence. */
  lototoRestored?: boolean;
  gasTestingRequired?: boolean;
  plannedStartAt: string | null;
  plannedEndAt: string | null;
  dailyRevalidationRequired?: boolean;
  emergencyOverrideAllowed?: boolean;
  submittedAt: string | null;
  submittedSignedName?: string | null;
  permitVersion?: number;
  permitVersionAt?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  approvedSignedName?: string | null;
  submittedBy?: string | null;
  createdBy?: string | null;
  executionReleasedAt?: string | null;
  executorIds?: string[];
  safetyApprovalComment?: string | null;
  safetyApprovalSignedName?: string | null;
  /** Send back on every save and submit; the server refuses an older one with PERMIT_REVISION_CONFLICT. */
  draftRevision: number;
  sourcePermitTemplateId?: string | null;
  templateSafetyOfficerIds?: string[];
  /** Filled-in forms and check sheets, each with the form as it was when filled in. */
  formResponses?: StoredFormResponse[];
  createdAt: string;
  updatedAt: string;
};

export type PermitHazardInput = {
  hazardCategoryId: string;
  description?: string;
  customKey?: string;
  customName?: string;
  customDescription?: string;
  catalogueRequest?: "none" | "pending" | "approved" | "rejected" | "withdrawn";
  extraConsequences: string[];
  extraControls: string[];
  omittedConsequences: string[];
  extraRisks?: string[];
  omittedRisks: string[];
  omittedControls: string[];
};

export type PermitHazardPayload = Omit<PermitHazardInput, "hazardCategoryId"> & {
  hazardCategoryId?: string;
};

export type PermitPpeInput = {
  ppeCatalogueId: string;
  quantity: number;
};

export type PermitLototoExtraPoint = {
  pointCode: string;
  energyType: string;
  energyOtherText?: string | null;
  magnitude?: string | null;
  locationText?: string | null;
  action?: string | null;
  device?: string | null;
  verificationMethod?: string | null;
};

export type PermitLototoStepNa = { basePointId?: string; extraPointCode?: string; reason: string };

export type PermitLototoInput = {
  procedureId: string;
  certificateId?: string;
  isolationTitle?: string;
  extraPoints?: PermitLototoExtraPoint[];
  stepNa?: PermitLototoStepNa[];
  crew?: Array<{ workforceUserId: string }>;
  verifiers?: Array<{ workforceUserId: string }>;
};

export type PermitGasTestingInput = {
  gasTestingCatalogueId?: string;
  parameter?: string;
  unit?: string;
  minimum?: number;
  maximum?: number;
  removedReason?: string;
  sourceName?: string;
};

export type PermitExecutorInput = {
  workforceUserId: string;
  isPrimary: boolean;
};

export type PermitFormState = {
  permitTypeId: string;
  title: string;
  workScope: string;
  emergencyPhone: string;
  plantId: string;
  departmentId: string;
  locationId: string;
  workstationId: string;
  machineryId: string;
  siteId: string;
  workLocationId: string;
  exactSpot: string;
  assetIds: string[];
  /** False until gas defaults for the current place and assets have been applied. */
  gasReady: boolean;
  lototoRequired: boolean;
  plannedStartAt: string;
  plannedEndAt: string;
  hazards: PermitHazardInput[];
  ppe: PermitPpeInput[];
  lototo: PermitLototoInput[];
  gasTestingRequired: boolean;
  gasTesting: PermitGasTestingInput[];
  executors: PermitExecutorInput[];
  recordedCrew: { name: string; phone: string }[];
  safetyOfficers: { workforceUserId: string }[];
  safetyApprovalComment: string;
  safetyApprovalSignedName: string;
  /** Answers per template id. */
  formResponses: Record<string, FormAnswers>;
  currentStep: number;
};

export type MultiDaySummary = {
  isMultiDay: boolean;
  startOperationalDate: string | null;
  endOperationalDate: string | null;
  endPastCutoffSameDay: boolean;
  dailyRevalidationRequired: boolean;
  emergencyOverrideAllowed: boolean;
  operationalDayCutoff: string;
  timezone: string;
  maxMultiDayValidityDays: number;
};

export type PermitDetail = {
  permit: PermitRecord;
  multiDay?: MultiDaySummary;
  draft: {
    currentStep: number;
    formSnapshot: Record<string, unknown> | null;
  } | null;
  hazards: Array<{
    hazardCategoryId: string | null;
    customKey?: string | null;
    customName?: string | null;
    customDescription?: string | null;
    catalogueRequest?: "none" | "pending" | "approved" | "rejected" | "withdrawn" | null;
    extraConsequences?: string[] | null;
    extraRisks?: string[] | null;
    extraControls?: string[] | null;
    omittedConsequences?: string[] | null;
    omittedRisks?: string[] | null;
    omittedControls?: string[] | null;
  }>;
  ppe: Array<{ ppeCatalogueId: string; quantity: number | null }>;
  lototo?: Array<{
    procedureId: string;
    certificateId?: string | null;
    isolationTitle?: string | null;
    extraPoints?: PermitLototoExtraPoint[];
    stepNa?: Array<{ basePointId?: string | null; extraPointCode?: string | null; reason: string }>;
    crew?: Array<{ workforceUserId?: string | null }>;
    verifiers?: Array<{ workforceUserId?: string | null }>;
  }>;
  gasTesting?: PermitGasTestingInput[];
  assets?: Array<{ assetId: string }>;
  executors: Array<{ workforceUserId: string; isPrimary: boolean | null }>;
  recordedCrew?: Array<{ name: string; phone: string }>;
  safetyOfficers?: Array<{ workforceUserId: string }>;
  attachments: Array<{ id: string; fileName: string; fileSize: number }>;
};

export type PermitLototoPointStatus = "na" | "pending_crew" | "pending_verify" | "failed" | "passed";

export type PermitLototoExecutionPoint = {
  basePointId: string | null;
  extraPointId: string | null;
  pointCode: string;
  energyType: string;
  action: string | null;
  locationText: string | null;
  na: boolean;
  naReason: string | null;
  status: PermitLototoPointStatus;
  restoreStatus: PermitLototoPointStatus;
};

export type PermitLototoSequenceStep = {
  id: string;
  sequenceOrder: number;
  title: string;
  action: string | null;
};

export type PermitLototoVerificationRun = {
  result: string | null;
  nextStepId: string | null;
  canConfirm: boolean;
  ticks: Array<{ sequenceStepId: string }>;
};

export type PermitLototoExecutionBoard = {
  permitId: string;
  permitStatus: string;
  isolated: boolean;
  restored: boolean;
  instances: Array<{
    instanceId: string;
    procedureCode: string;
    procedureTitle: string;
    points: PermitLototoExecutionPoint[];
    removeSteps?: PermitLototoSequenceStep[];
    removeRun?: PermitLototoVerificationRun | null;
  }>;
};

export type CreatePermitPayload = {
  permitTypeId: string;
  title: string;
  workScope?: string;
  emergencyPhone?: string;
  plantId?: string;
  departmentId?: string;
  locationId?: string;
  workstationId?: string;
  machineryId?: string;
  siteId?: string;
  workLocationId?: string;
  exactSpot?: string;
  assetIds?: string[];
  lototoRequired?: boolean;
  plannedStartAt?: string;
  plannedEndAt?: string;
  currentStep?: number;
  hazards?: PermitHazardPayload[];
  ppe?: PermitPpeInput[];
  lototo?: PermitLototoInput[];
  gasTestingRequired?: boolean;
  gasTesting?: PermitGasTestingInput[];
  executors?: PermitExecutorInput[];
  recordedCrew?: { name: string; phone: string }[];
  safetyOfficers?: { workforceUserId: string }[];
  permitTemplateId?: string;
  formResponses?: { templateId: string; answers: FormAnswers }[];
};

export type DraftFields = Partial<CreatePermitPayload>;
export type SaveDraftPayload = DraftFields & { expectedRevision: number };
