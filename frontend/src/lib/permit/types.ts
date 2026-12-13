export type SignatureAnswer = { name: string; date?: string; time?: string };
export type FormAnswer = string | number | string[] | SignatureAnswer;
export type FormAnswers = Record<string, FormAnswer>;

/** Answers already stored on a permit from the old checklist forms. New permits do not collect these. */
export type StoredFormResponse = {
  templateId: string;
  name: string;
  config: { sections?: { fields?: { id: string; type?: string; label?: string }[] }[] };
  answers: FormAnswers;
};
/** Answers to fields signed at approval or closure, sent with that decision. */
export type StageAnswersPayload = { expectedRevision: number; formResponses: { templateId: string; answers: FormAnswers }[] };

export type PermitRecord = {
  id: string;
  tenantId: string;
  reference: string | null;
  status: string;
  permitTypeId: string;
  title: string;
  workScope: string | null;
  siteNotes?: string | null;
  emergencyPhone?: string | null;
  emergencyContactName?: string | null;
  plantId: string | null;
  departmentId: string | null;
  locationId: string | null;
  workstationId: string | null;
  machineryId: string | null;
  siteId?: string | null;
  workLocationId?: string | null;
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
  submittedBy?: string | null;
  submittedSignedName?: string | null;
  permitVersion?: number;
  permitVersionAt?: string | null;
  approvedAt?: string | null;
  approvedBy?: string | null;
  approvedSignedName?: string | null;
  executionReleasedAt?: string | null;
  executionReleasedBy?: string | null;
  executionReleaseSiteReady?: boolean;
  executionReleaseDetailsCorrect?: boolean;
  receiverSiteVisited?: boolean | null;
  executorSiteVisited?: boolean | null;
  safetyOfficerSiteVisited?: boolean | null;
  approverSiteVisited?: boolean | null;
  safetyApprovalComment?: string | null;
  safetyApprovalSignedName?: string | null;
  safetyApprovedBy?: string | null;
  safetyApprovedAt?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;
  formResponses?: StoredFormResponse[];
  /** Send back on every save and submit; the server refuses an older one with PERMIT_REVISION_CONFLICT. */
  draftRevision: number;
  sourcePermitTemplateId?: string | null;
  templateSafetyOfficerIds?: string[];
  draftHolder?: string | null;
  draftHeldBy?: string | null;
  /** Workforce user ids assigned to run this permit. */
  executorIds?: string[];
  draftReturnReason?: string | null;
  executionStart?: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
};

export type PermitHazardInput = {
  hazardCategoryId: string;
  description?: string;
  /** Set for a hazard written on this permit, not chosen from the organisation list. */
  customKey?: string;
  customName?: string;
  customDescription?: string;
  catalogueRequest?: "none" | "pending" | "approved" | "rejected" | "withdrawn";
  extraConsequences: string[];
  extraRisks: string[];
  extraControls: string[];
  omittedConsequences: string[];
  omittedRisks: string[];
  omittedControls: string[];
};

/** Saved hazard. A permit-only hazard omits the catalogue id. */
export type PermitHazardPayload = Omit<PermitHazardInput, "hazardCategoryId"> & {
  hazardCategoryId?: string;
};

export type PermitPpeInput = {
  ppeCatalogueId: string;
  quantity: number;
};

export type PermitLototoExtraInput = {
  pointCode: string;
  energyType: string;
  energyOtherText?: string;
  magnitude: string;
  locationText: string;
  action: string;
  device: string;
  verificationMethod: string;
};

export type PermitLototoStepNaInput = {
  basePointId?: string;
  extraPointCode?: string;
  reason: string;
};

export type PermitLototoInput = {
  procedureId: string;
  procedureVersionId?: string;
  certificateId?: string;
  /** Name for a new isolation; ignored when certificateId is set. */
  isolationTitle?: string;
  frozenAt?: string | null;
  extraPoints: PermitLototoExtraInput[];
  stepNa: PermitLototoStepNaInput[];
  crew: PermitAssigneeInput[];
  verifiers: PermitAssigneeInput[];
  verification?: Array<{
    phase: string;
    result: string | null;
    signedName: string | null;
    verifiedAt: string | null;
  }>;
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

export type PermitAssigneeInput = {
  workforceUserId: string;
};

export type PermitExecutorInput = {
  workforceUserId: string;
  isPrimary: boolean;
};

export type PermitRecordedCrewInput = {
  name: string;
  phone: string;
};

export type PermitFormState = {
  permitTypeId: string;
  title: string;
  workScope: string;
  siteNotes: string;
  emergencyPhone: string;
  emergencyContactName: string;
  plantId: string;
  departmentId: string;
  locationId: string;
  workstationId: string;
  machineryId: string;
  siteId: string;
  workLocationId: string;
  exactSpot: string;
  assetIds: string[];
  /** False until gas defaults have been loaded, so a save does not wipe them. */
  gasReady: boolean;
  plannedStartAt: string;
  plannedEndAt: string;
  hazards: PermitHazardInput[];
  ppe: PermitPpeInput[];
  lototoRequired: boolean;
  lototo: PermitLototoInput[];
  gasTestingRequired: boolean;
  gasTesting: PermitGasTestingInput[];
  executors: PermitExecutorInput[];
  recordedCrew: PermitRecordedCrewInput[];
  viewers: PermitAssigneeInput[];
  safetyOfficers: PermitAssigneeInput[];
  safetyApprovalComment: string;
  safetyApprovalSignedName: string;
  receiverSiteVisited: boolean;
  executorSiteVisited: boolean;
  executorSiteVisitedEvidence?: File | null;
  safetyOfficerSiteVisited: boolean;
  safetyOfficerSiteVisitedEvidence?: File | null;
  /** Answers per permit template id. */
  formResponses: Record<string, FormAnswers>;
  currentStep: number;
};

export type PermitDraft = {
  id: string;
  permitId: string;
  currentStep: number;
  formSnapshot: Record<string, unknown> | null;
  lastAutosavedAt: string;
};

export type PermitAttachment = {
  id: string;
  permitId: string;
  fileName: string;
  contentType: string;
  fileSize: number;
  storageKey: string;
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
  /** Set when a save recalculated gas defaults. */
  gasChanges?: string[];
  /** True when this permit has been approved, even if a later resubmit cleared approvedAt. */
  previouslyApproved?: boolean;
  permit: PermitRecord;
  /** Derived multi-day classification + policy. */
  multiDay?: MultiDaySummary;
  draft: PermitDraft | null;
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
  lototo: PermitLototoInput[];
  isolationCertificates?: Array<{
    id: string;
    certificateNumber: string;
    title: string;
    status: string;
  }>;
  gasTesting: Array<{
    id: string;
    gasTestingCatalogueId: string | null;
    parameter?: string;
    unit?: string;
    minimum?: number;
    maximum?: number;
    removedReason?: string | null;
    sourceKind?: string | null;
    sourceId?: string | null;
  }>;
  assets?: Array<{ assetId: string }>;
  executors: Array<{ workforceUserId: string; isPrimary: boolean | null }>;
  recordedCrew?: Array<{ name: string; phone: string }>;
  viewers: Array<{ workforceUserId: string }>;
  safetyOfficers: Array<{ workforceUserId: string }>;
  attachments: PermitAttachment[];
};

export type CreatePermitPayload = {
  permitTypeId: string;
  title: string;
  workScope?: string;
  siteNotes?: string;
  emergencyPhone?: string;
  emergencyContactName?: string;
  plantId?: string;
  departmentId?: string;
  locationId?: string;
  workstationId?: string;
  machineryId?: string;
  siteId?: string;
  workLocationId?: string;
  exactSpot?: string;
  assetIds?: string[];
  plannedStartAt?: string;
  plannedEndAt?: string;
  currentStep?: number;
  hazards?: PermitHazardPayload[];
  ppe?: PermitPpeInput[];
  lototoRequired?: boolean;
  lototo?: PermitLototoInput[];
  gasTestingRequired?: boolean;
  gasTesting?: PermitGasTestingInput[];
  executors?: PermitExecutorInput[];
  recordedCrew?: PermitRecordedCrewInput[];
  viewers?: PermitAssigneeInput[];
  safetyOfficers?: PermitAssigneeInput[];
  permitTemplateId?: string;
  safetyApprovalComment?: string;
  safetyApprovalSignedName?: string;
  receiverSiteVisited?: boolean;
  executorSiteVisited?: boolean;
  safetyOfficerSiteVisited?: boolean;
  formResponses?: { templateId: string; answers: FormAnswers }[];
};

export type DraftFields = Partial<CreatePermitPayload>;
export type SaveDraftPayload = DraftFields & { expectedRevision: number };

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
  crewLatest: { lockTagId: string; reading: string | null; comment: string | null; completedAt: string } | null;
  verificationLatest: {
    result: "pass" | "fail";
    tryOutCompleted: boolean;
    reading: string | null;
    comment: string | null;
    verifiedAt: string;
  } | null;
  restoreStatus: PermitLototoPointStatus;
  restoreLatest: { lockTagId: string; comment: string | null; restoredAt: string } | null;
  restoreVerificationLatest: { result: "pass" | "fail"; comment: string | null; verifiedAt: string } | null;
};

export type PermitLototoSequenceStep = {
  id: string;
  phase: "apply" | "remove";
  sequenceOrder: number;
  title: string;
  action: string | null;
  infoText: string | null;
  verification: string | null;
};

export type PermitLototoVerificationRun = {
  id: string;
  runNumber: number;
  status: string;
  result: string | null;
  tryOutCompleted: boolean;
  lockTagId: string | null;
  reading: string | null;
  note: string | null;
  signedName: string | null;
  verifiedAt: string | null;
  photoFileName: string | null;
  ticks: Array<{ sequenceStepId: string; note: string | null; photoFileName: string | null; tickedAt: string }>;
  nextStepId: string | null;
  canConfirm: boolean;
};

export type PermitLototoExecutionBoard = {
  permitId: string;
  permitStatus: string;
  isolated: boolean;
  restored: boolean;
  instances: Array<{
    instanceId: string;
    procedureId: string;
    procedureCode: string;
    procedureTitle: string;
    startedAt?: string | null;
    crewCompletedAt?: string | null;
    crew: Array<{ workforceUserId: string; name: string }>;
    applySteps: PermitLototoSequenceStep[];
    removeSteps: PermitLototoSequenceStep[];
    applyRun: PermitLototoVerificationRun | null;
    removeRun: PermitLototoVerificationRun | null;
    points: PermitLototoExecutionPoint[];
  }>;
};
