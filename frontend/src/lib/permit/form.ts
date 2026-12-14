import { hasTimeComponent } from "@/lib/datetime";
import type { PermitTemplate } from "@/lib/organisation/templates";
import {
  EMERGENCY_PHONE_MESSAGE,
  NAME_MESSAGE,
  TITLE_MESSAGE,
  validateEmergencyPhone,
  validateName,
  validateTitle,
  validateText,
} from "@/lib/validation";
import type {
  DraftFields,
  PermitDetail,
  PermitFormState,
  PermitHazardInput,
  PermitLototoExtraInput,
  PermitLototoInput,
} from "./types";

/** "shared": either the issuer or the assigned executor fills it in. */
export type WizardParticipant = "permit-receiver" | "permit-operator" | "shared" | "safety-officer";

export const PERMIT_WIZARD_STEPS = [
  { label: "Basic information", owner: "permit-receiver" satisfies WizardParticipant },
  { label: "Location & schedule", owner: "permit-receiver" satisfies WizardParticipant },
  { label: "On-site details", owner: "permit-operator" satisfies WizardParticipant },
  { label: "Crew assignment", owner: "permit-operator" satisfies WizardParticipant },
  { label: "Forms & check sheets", owner: "shared" satisfies WizardParticipant },
  { label: "Safety Approval", owner: "safety-officer" satisfies WizardParticipant },
  { label: "Review & submit", owner: "permit-receiver" satisfies WizardParticipant },
] as const;

/**
 * The editor's steps (one shown at a time), over the stored step indices above (the server, the journey page
 * and the native app keep using those). `steps[0]` is what currentStep records for the section.
 */
export const PERMIT_EDITOR_SECTIONS = [
  { id: "work", label: "Work", steps: [0] },
  { id: "place", label: "Place and schedule", steps: [1] },
  { id: "site", label: "Site safety", steps: [2] },
  { id: "crew", label: "Crew", steps: [3] },
  { id: "safety", label: "Safety Approval", steps: [5] },
  { id: "review", label: "Review", steps: [6] },
] as const;
export type PermitEditorSectionId = (typeof PERMIT_EDITOR_SECTIONS)[number]["id"];

/**
 * A short title suggested from the work scope: its first line or sentence, at most 120 characters.
 * @deprecated Decoupled under Issue #325 — permit Title and Work Scope are managed independently.
 */
export function titleFromScope(scope: string): string {
  const first = scope.trim().split(/\n|(?<=[.!?])\s/)[0]?.trim().replace(/[.!?]+$/, "") ?? "";
  if (first.length <= 120) return first;
  const cut = first.slice(0, 120);
  return cut.slice(0, cut.lastIndexOf(" ") > 60 ? cut.lastIndexOf(" ") : 120).trimEnd() + "…";
}

export function emptyPermitLototo(procedureId: string, operatorId?: string): PermitLototoInput {
  return {
    procedureId,
    certificateId: "",
    isolationTitle: "",
    extraPoints: [],
    stepNa: [],
    crew: operatorId ? [{ workforceUserId: operatorId }] : [],
    verifiers: operatorId ? [{ workforceUserId: operatorId }] : [],
  };
}

export function emptyLototoExtraPoint(): PermitLototoExtraInput {
  return {
    pointCode: "",
    energyType: "electrical",
    energyOtherText: "",
    magnitude: "",
    locationText: "",
    action: "",
    device: "",
    verificationMethod: "",
  };
}

export function getWizardStepOwner(step: number): WizardParticipant {
  return PERMIT_WIZARD_STEPS[step]?.owner ?? "permit-receiver";
}

export function canRoleEditWizardStep(roles: string[], step: number): boolean {
  const owner = getWizardStepOwner(step);
  const privileged =
    roles.includes("tenant-owner") || roles.includes("tenant-admin") || roles.includes("platform-admin");
  if (owner === "shared") {
    return roles.includes("permit-receiver") || roles.includes("permit-operator") || privileged;
  }
  if (owner === "permit-receiver") {
    return roles.includes("permit-receiver") || privileged;
  }
  if (owner === "safety-officer") {
    return roles.includes("safety-officer") || privileged;
  }
  return roles.includes("permit-operator") || privileged;
}

export function needsSafetyApproval(form: PermitFormState): boolean {
  return form.safetyOfficers.some((row) => (row.workforceUserId ?? "").trim());
}

export function editorSectionsFor(form: PermitFormState) {
  return PERMIT_EDITOR_SECTIONS.filter((section) => section.id !== "safety" || needsSafetyApproval(form));
}

export function canRoleSubmitPermit(roles: string[]): boolean {
  return (
    roles.includes("permit-receiver") ||
    roles.includes("tenant-owner") ||
    roles.includes("tenant-admin") ||
    roles.includes("platform-admin")
  );
}

export function emptyPermitHazard(hazardCategoryId = ""): PermitHazardInput {
  return {
    hazardCategoryId,
    extraConsequences: [],
    extraRisks: [],
    extraControls: [],
    omittedConsequences: [],
    omittedRisks: [],
    omittedControls: [],
  };
}

export function catalogueLinesForPermit(
  catalogue: string[] | null | undefined,
  omitted: string[] | null | undefined,
): string[] {
  const skip = new Set((omitted ?? []).map((line) => line.trim()).filter(Boolean));
  return (catalogue ?? []).map((line) => line.trim()).filter((line) => line && !skip.has(line));
}

export function permitControlLines(
  catalogue: string[] | null | undefined,
  extra: string[] | null | undefined,
  omitted: string[] | null | undefined,
): string[] {
  return [
    ...catalogueLinesForPermit(catalogue, omitted),
    ...(extra ?? []).map((line) => line.trim()).filter(Boolean),
  ];
}

export function createEmptyPermitForm(): PermitFormState {
  return {
    permitTypeId: "",
    title: "",
    workScope: "",
    siteNotes: "",
    emergencyPhone: "",
    emergencyContactName: "",
    plantId: "",
    departmentId: "",
    locationId: "",
    workstationId: "",
    machineryId: "",
    siteId: "",
    workLocationId: "",
    exactSpot: "",
    assetIds: [],
    gasReady: false,
    plannedStartAt: "",
    plannedEndAt: "",
    hazards: [emptyPermitHazard()],
    ppe: [{ ppeCatalogueId: "", quantity: 1 }],
    lototoRequired: false,
    lototo: [],
    gasTestingRequired: false,
    gasTesting: [],
    executors: [{ workforceUserId: "", isPrimary: true }],
    recordedCrew: [],
    viewers: [],
    safetyOfficers: [],
    safetyApprovalComment: "",
    safetyApprovalSignedName: "",
    receiverSiteVisited: false,
    executorSiteVisited: false,
    safetyOfficerSiteVisited: false,
    formResponses: {},
    currentStep: 0,
  };
}

/** A new permit filled from a published template. Title, description, exact spot, dates and signatures stay empty. */
export function formFromPermitTemplate(template: PermitTemplate, siteId: string): PermitFormState {
  const operatorId = template.operatorUserId?.trim() ?? "";
  const crewUserIds = template.crew.map((row) => row.userId?.trim() ?? "").filter(Boolean);
  const blank = createEmptyPermitForm();
  const hazards = template.hazards
    .filter((row) => row.hazardId?.trim() || row.customName?.trim())
    .map((row) => ({
      hazardCategoryId: row.hazardId?.trim() ?? "",
      ...(row.hazardId?.trim()
        ? {}
        : {
            customKey: row.customKey ?? undefined,
            customName: row.customName ?? undefined,
            customDescription: row.customDescription ?? undefined,
            catalogueRequest: "none" as const,
          }),
      extraConsequences: row.extraConsequences ?? [],
      extraRisks: row.extraRisks ?? [],
      extraControls: row.extraControls ?? [],
      omittedConsequences: row.omittedConsequences ?? [],
      omittedRisks: row.omittedRisks ?? [],
      omittedControls: row.omittedControls ?? [],
    }));
  return {
    ...blank,
    permitTypeId: template.permitTypeId ?? "",
    siteId,
    workLocationId: template.workLocationId ?? "",
    assetIds: template.assetIds,
    gasReady: true,
    hazards: hazards.length > 0 ? hazards : blank.hazards,
    ppe:
      template.ppe.length > 0
        ? template.ppe.map((row) => ({ ppeCatalogueId: row.ppeId, quantity: row.quantity || 1 }))
        : blank.ppe,
    lototoRequired: template.lototo.length > 0,
    lototo: template.lototo.map((row) => ({
      ...emptyPermitLototo(row.procedureId),
      crew: (row.crewUserIds ?? []).filter(Boolean).map((workforceUserId) => ({ workforceUserId })),
    })),
    gasTestingRequired: template.gasTests.some((row) => !row.removedReason?.trim()),
    gasTesting: template.gasTests.map((row) => ({
      gasTestingCatalogueId: row.catalogueId ?? undefined,
      parameter: row.parameter ?? undefined,
      unit: row.unit ?? undefined,
      minimum: row.minimum ?? undefined,
      maximum: row.maximum ?? undefined,
      removedReason: row.removedReason ?? undefined,
      sourceName: row.catalogueId ? undefined : "Added for this permit",
    })),
    executors: [
      { workforceUserId: operatorId, isPrimary: true },
      ...crewUserIds.filter((id) => id !== operatorId).map((workforceUserId) => ({ workforceUserId, isPrimary: false })),
    ],
    recordedCrew: template.crew
      .filter((row) => !row.userId?.trim() && row.name?.trim() && row.phone?.trim())
      .map((row) => ({ name: row.name!.trim(), phone: row.phone!.trim() })),
    safetyOfficers: template.safetyOfficerIds.filter(Boolean).map((workforceUserId) => ({ workforceUserId })),
  };
}

/** Assigned operator first, then each procedure's existing crew, with each person once. */
export function lototoCrewWithOperator(form: PermitFormState): PermitFormState {
  const operatorId = form.executors.find((row) => row.isPrimary)?.workforceUserId.trim() ?? "";
  if (!operatorId) return form;
  return {
    ...form,
    lototo: form.lototo.map((item) => {
      const seen = new Set<string>();
      const crew: PermitLototoInput["crew"] = [];
      for (const id of [operatorId, ...item.crew.map((row) => row.workforceUserId.trim())]) {
        if (!id || seen.has(id)) continue;
        seen.add(id);
        crew.push({ workforceUserId: id });
      }
      return { ...item, crew };
    }),
  };
}

/** The signed-in person fills an empty operator, or takes the job when the template allows it, and fills a mandatory safety officer. */
export function applyCreatePeopleDefaults(
  form: PermitFormState,
  input: { userId: string; roles: readonly string[]; safetyOfficerRequired: boolean; allowReceiverAsOperator?: boolean },
): PermitFormState {
  const userId = input.userId.trim();
  if (!userId) return form;
  let next = form;
  const receiverIsOperator = input.roles.includes("permit-operator");
  const hasOperator = next.executors.some((row) => row.isPrimary && row.workforceUserId.trim());
  if (receiverIsOperator && (input.allowReceiverAsOperator || !hasOperator)) {
    const rest = next.executors.filter((row) => {
      const id = row.workforceUserId.trim();
      if (!id || id === userId) return false;
      return !(input.allowReceiverAsOperator && row.isPrimary);
    });
    next = {
      ...next,
      executors: [
        { workforceUserId: userId, isPrimary: true },
        ...rest.map((row) => ({ workforceUserId: row.workforceUserId, isPrimary: false })),
      ],
    };
  }
  const hasOfficer = next.safetyOfficers.some((row) => row.workforceUserId.trim());
  if (!hasOfficer && input.safetyOfficerRequired && input.roles.includes("safety-officer")) {
    next = { ...next, safetyOfficers: [{ workforceUserId: userId }] };
  }
  return next;
}

/**
 * Stored instants are UTC; form fields hold local "YYYY-MM-DDTHH:mm" (converted back with
 * toISOString on save). Slicing the UTC string would shift the time by the UTC offset on every save.
 */
function toDateInputValue(value: string | null): string {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function permitDetailToForm(detail: PermitDetail): PermitFormState {
  const { permit, draft, hazards, ppe, lototo, gasTesting, executors, viewers, safetyOfficers } = detail;
  const primaryOperatorId =
    executors.find((row) => row.isPrimary)?.workforceUserId || executors[0]?.workforceUserId || "";

  return {
    permitTypeId: permit.permitTypeId,
    title: permit.title,
    workScope: permit.workScope ?? "",
    siteNotes: permit.siteNotes ?? "",
    emergencyPhone: permit.emergencyPhone ?? "",
    emergencyContactName: permit.emergencyContactName ?? "",
    plantId: permit.plantId ?? "",
    departmentId: permit.departmentId ?? "",
    locationId: permit.locationId ?? "",
    workstationId: permit.workstationId ?? "",
    machineryId: permit.machineryId ?? "",
    siteId: permit.siteId ?? "",
    workLocationId: permit.workLocationId ?? "",
    exactSpot: permit.exactSpot ?? "",
    assetIds: (detail.assets ?? []).map((row) => row.assetId),
    gasReady: true,
    plannedStartAt: toDateInputValue(permit.plannedStartAt),
    plannedEndAt: toDateInputValue(permit.plannedEndAt),
    hazards:
      hazards.length > 0
        ? hazards.map((h) => ({
            hazardCategoryId: h.hazardCategoryId ?? "",
            customKey: h.customKey ?? undefined,
            customName: h.customName ?? undefined,
            customDescription: h.customDescription ?? undefined,
            catalogueRequest: h.catalogueRequest ?? "none",
            extraConsequences: h.extraConsequences ?? [],
            extraRisks: h.extraRisks ?? [],
            extraControls: h.extraControls ?? [],
            omittedConsequences: h.omittedConsequences ?? [],
            omittedRisks: h.omittedRisks ?? [],
            omittedControls: h.omittedControls ?? [],
          }))
        : [emptyPermitHazard()],
    ppe:
      ppe.length > 0
        ? ppe.map((item) => ({
            ppeCatalogueId: item.ppeCatalogueId,
            quantity: item.quantity ?? 1,
          }))
        : [{ ppeCatalogueId: "", quantity: 1 }],
    lototoRequired: permit.lototoRequired === true,
    lototo:
      lototo.length > 0
        ? lototo.map((item) => {
            const crew = item.crew ?? [];
            const verifiers = item.verifiers?.length
              ? item.verifiers
              : primaryOperatorId
                ? [{ workforceUserId: primaryOperatorId }]
                : [];
            return {
              ...emptyPermitLototo(item.procedureId),
              frozenAt: item.frozenAt ?? null,
              certificateId: item.certificateId ?? "",
              isolationTitle: item.isolationTitle ?? "",
              extraPoints: item.extraPoints ?? [],
              stepNa: item.stepNa ?? [],
              crew,
              verifiers,
              verification: item.verification ?? [],
            };
          })
        : [],
    gasTestingRequired: permit.gasTestingRequired === true,
    gasTesting:
      gasTesting.length > 0
        ? gasTesting
            .filter((item) => item.gasTestingCatalogueId || (item.parameter?.trim() && item.unit?.trim()))
            .map((item) => ({
              gasTestingCatalogueId: item.gasTestingCatalogueId ?? undefined,
              parameter: item.parameter,
              unit: item.unit,
              minimum: item.minimum,
              maximum: item.maximum,
              removedReason: item.removedReason ?? "",
              sourceName: item.gasTestingCatalogueId ? undefined : "Added for this permit",
            }))
        : [],
    executors:
      executors.length > 0
        ? executors.map((e) => ({
            workforceUserId: e.workforceUserId ?? "",
            isPrimary: e.isPrimary ?? false,
          }))
        : [{ workforceUserId: "", isPrimary: true }],
    recordedCrew: (detail.recordedCrew ?? []).map((row) => ({
      name: row.name,
      phone: row.phone,
    })),
    viewers: (viewers ?? []).map((row) => ({ workforceUserId: row.workforceUserId })),
    safetyOfficers: (safetyOfficers ?? []).map((row) => ({ workforceUserId: row.workforceUserId })),
    safetyApprovalComment: permit.safetyApprovalComment ?? "",
    safetyApprovalSignedName: permit.safetyApprovalSignedName ?? "",
    receiverSiteVisited: permit.receiverSiteVisited === true,
    executorSiteVisited: permit.executorSiteVisited === true,
    safetyOfficerSiteVisited: permit.safetyOfficerSiteVisited === true,
    formResponses: Object.fromEntries((permit.formResponses ?? []).map((response) => [response.templateId, response.answers])),
    currentStep: draft?.currentStep ?? 0,
  };
}

export function shouldSaveExecutorPayload(roles: string[]): boolean {
  return roles.includes("permit-operator") && !canRoleSubmitPermit(roles);
}

export function shouldSaveSafetyApprovalOnly(roles: string[]): boolean {
  return (
    roles.includes("safety-officer") &&
    !canRoleSubmitPermit(roles) &&
    !shouldSaveExecutorPayload(roles)
  );
}

function optionalUuid(value: string): string | undefined {
  return value.trim() ? value.trim() : undefined;
}

export function formToSavePayload(
  form: PermitFormState,
  options?: { executorOnly?: boolean; includeSafetyApproval?: boolean; safetyApprovalOnly?: boolean },
): DraftFields {
  const payload = {
    permitTypeId: form.permitTypeId,
    title: form.title,
    workScope: form.workScope || undefined,
    siteNotes: form.siteNotes.trim(),
    emergencyPhone: form.emergencyPhone.trim() || "",
    emergencyContactName: form.emergencyContactName.trim() || "",
    plantId: optionalUuid(form.plantId),
    departmentId: optionalUuid(form.departmentId),
    locationId: optionalUuid(form.locationId),
    workstationId: optionalUuid(form.workstationId),
    machineryId: optionalUuid(form.machineryId),
    siteId: optionalUuid(form.siteId),
    workLocationId: optionalUuid(form.workLocationId),
    exactSpot: form.exactSpot.trim() || undefined,
    assetIds: form.assetIds,
    plannedStartAt:
      form.plannedStartAt && hasTimeComponent(form.plannedStartAt)
        ? new Date(form.plannedStartAt).toISOString()
        : undefined,
    plannedEndAt:
      form.plannedEndAt && hasTimeComponent(form.plannedEndAt)
        ? new Date(form.plannedEndAt).toISOString()
        : undefined,
    currentStep: form.currentStep,
    hazards: form.hazards
      .filter((h) => (h.hazardCategoryId ?? "").trim() || h.customName?.trim())
      .map((h) => {
        const lists = {
          extraConsequences: (h.extraConsequences ?? []).map((value) => value.trim()).filter(Boolean),
          extraRisks: (h.extraRisks ?? []).map((value) => value.trim()).filter(Boolean),
          extraControls: (h.extraControls ?? []).map((value) => value.trim()).filter(Boolean),
          omittedConsequences: (h.omittedConsequences ?? []).map((value) => value.trim()).filter(Boolean),
          omittedRisks: (h.omittedRisks ?? []).map((value) => value.trim()).filter(Boolean),
          omittedControls: (h.omittedControls ?? []).map((value) => value.trim()).filter(Boolean),
        };
        if (!(h.hazardCategoryId ?? "").trim()) {
          return {
            customKey: h.customKey,
            customName: h.customName?.trim(),
            customDescription: h.customDescription?.trim() || undefined,
            catalogueRequest: h.catalogueRequest ?? "none",
            ...lists,
          };
        }
        return { hazardCategoryId: h.hazardCategoryId, ...lists };
      }),
    ppe: form.ppe.filter((p) => p.ppeCatalogueId.trim()),
    lototoRequired: form.lototoRequired,
    lototo: form.lototo
      .filter((item) => item.procedureId.trim())
      .map((item) => ({
        procedureId: item.procedureId,
        ...(item.certificateId?.trim()
          ? { certificateId: item.certificateId.trim() }
          : { isolationTitle: (item.isolationTitle ?? "").trim() }),
        extraPoints: (item.extraPoints ?? [])
          .filter((point) => point.pointCode.trim())
          .map((point) => ({
            pointCode: point.pointCode,
            energyType: point.energyType,
            magnitude: point.magnitude,
            locationText: point.locationText,
            action: point.action,
            device: point.device,
            verificationMethod: point.verificationMethod,
          })),
        stepNa: (item.stepNa ?? [])
          .filter((row) => row.reason.trim())
          .map((row) => ({
            ...(row.basePointId ? { basePointId: row.basePointId } : {}),
            ...(row.extraPointCode ? { extraPointCode: row.extraPointCode } : {}),
            reason: row.reason,
          })),
        crew: (item.crew ?? [])
          .filter((row) => row.workforceUserId.trim())
          .map((row) => ({ workforceUserId: row.workforceUserId })),
        verifiers: (item.verifiers ?? [])
          .filter((row) => row.workforceUserId.trim())
          .map((row) => ({ workforceUserId: row.workforceUserId })),
      })),
    gasTestingRequired: form.gasTestingRequired,
    ...(form.gasReady
      ? {
          gasTesting: form.gasTesting
            .filter((item) => item.gasTestingCatalogueId?.trim() || (item.parameter?.trim() && item.unit?.trim() && item.minimum != null && item.maximum != null))
            .map((item) => item.gasTestingCatalogueId?.trim()
              ? {
                  gasTestingCatalogueId: item.gasTestingCatalogueId,
                  ...(item.minimum != null ? { minimum: item.minimum } : {}),
                  ...(item.maximum != null ? { maximum: item.maximum } : {}),
                  ...(item.removedReason?.trim() ? { removedReason: item.removedReason.trim() } : {}),
                }
              : {
                  parameter: item.parameter!.trim(),
                  unit: item.unit!.trim(),
                  minimum: item.minimum!,
                  maximum: item.maximum!,
                }),
        }
      : {}),
    executors: form.executors.filter((e) => (e.workforceUserId ?? "").trim()),
    recordedCrew: form.recordedCrew
      .map((row) => ({ name: row.name.trim(), phone: row.phone.trim() }))
      .filter((row) => row.name && row.phone),
    viewers: form.viewers.filter((e) => (e.workforceUserId ?? "").trim()),
    safetyOfficers: form.safetyOfficers.filter((e) => (e.workforceUserId ?? "").trim()),
    receiverSiteVisited: form.receiverSiteVisited,
    executorSiteVisited: form.executorSiteVisited,
  };

  const safetyApproval = options?.includeSafetyApproval || options?.safetyApprovalOnly
    ? {
        safetyApprovalComment: form.safetyApprovalComment.trim(),
        safetyApprovalSignedName: form.safetyApprovalSignedName.trim(),
        safetyOfficerSiteVisited: form.safetyOfficerSiteVisited,
      }
    : {};

  if (options?.safetyApprovalOnly) {
    return safetyApproval;
  }

  if (!options?.executorOnly) {
    return { ...payload, ...safetyApproval };
  }

  return {
    workstationId: payload.workstationId,
    machineryId: payload.machineryId,
    assetIds: payload.assetIds,
    ...(payload.gasTesting ? { gasTesting: payload.gasTesting } : {}),
    currentStep: payload.currentStep,
    hazards: payload.hazards,
    ppe: payload.ppe,
    lototoRequired: payload.lototoRequired,
    lototo: payload.lototo,
    gasTestingRequired: payload.gasTestingRequired,
    siteNotes: payload.siteNotes,
    executors: payload.executors,
    recordedCrew: payload.recordedCrew,
    safetyOfficers: payload.safetyOfficers,
    executorSiteVisited: payload.executorSiteVisited,
    ...safetyApproval,
  };
}

/** The control each editor error belongs to, so its link and its message go to the field itself. */
export const ERROR_FIELDS: Record<string, string> = {
  "Title is required": "title",
  [TITLE_MESSAGE("Title")]: "title",
  [EMERGENCY_PHONE_MESSAGE]: "emergencyPhone",
  [NAME_MESSAGE("Name")]: "emergencyContactName",
  "Department is required": "departmentId",
  "Site is required": "siteId",
  "Work location is required": "workLocationId",
  "Location is required": "locationId",
  "Planned start date and time are required": "plannedStartAt",
  "Planned start time is required": "plannedStartAt",
  "Planned end date and time are required": "plannedEndAt",
  "Planned end time is required": "plannedEndAt",
  "Planned end must be after planned start": "plannedEndAt",
  "Assign a primary executor before handing off on-site details": "primary-executor",
  "Workstation is required": "workstationId",
  "Machinery is required": "machineryId",
  "A work location is required when attaching LOTOTO procedures": "workLocationId",
  "LOTOTO procedures must belong to the selected location or a selected asset": "lototo",
  "Machinery is required when LOTOTO is required": "machineryId",
  "Safety Approval comments are required": "safetyApprovalComment",
  "A typed name is required for Safety Approval": "safetyApprovalSignedName",
  [NAME_MESSAGE("A typed name for Safety Approval")]: "safetyApprovalSignedName",
};

export function validateStep(
  form: PermitFormState,
  step: number,
  machinery: { workstationId?: string | null }[] = [],
): string[] {
  const errors: string[] = [];

  if (step === 0) {
    if (!form.permitTypeId.trim()) errors.push("Permit type is required");
    if (!form.title.trim()) {
      errors.push("Title is required");
    } else {
      const titleErr = validateTitle(form.title, "Title");
      if (titleErr) errors.push(titleErr);
    }
    if (form.emergencyPhone && form.emergencyPhone.trim()) {
      const phoneErr = validateEmergencyPhone(form.emergencyPhone);
      if (phoneErr) errors.push(phoneErr);
    }
    if (form.emergencyContactName.trim()) {
      const nameErr = validateName(form.emergencyContactName, "Name");
      if (nameErr) errors.push(nameErr);
    }
    if (form.workScope) {
      const scopeErr = validateText(form.workScope, "Work scope");
      if (scopeErr) errors.push(scopeErr);
    }
  }

  if (step === 1) {
    if (!form.siteId.trim()) errors.push("Site is required");
    if (!form.workLocationId.trim()) errors.push("Work location is required");
    if (!form.plannedStartAt) {
      errors.push("Planned start date and time are required");
    } else if (!hasTimeComponent(form.plannedStartAt)) {
      errors.push("Planned start time is required");
    }
    if (!form.plannedEndAt) {
      errors.push("Planned end date and time are required");
    } else if (!hasTimeComponent(form.plannedEndAt)) {
      errors.push("Planned end time is required");
    }
    if (form.plannedStartAt && form.plannedEndAt) {
      if (hasTimeComponent(form.plannedStartAt) && hasTimeComponent(form.plannedEndAt)) {
        if (form.plannedEndAt <= form.plannedStartAt) {
          errors.push("Planned end must be after planned start");
        }
      }
    }
    if (!form.executors.some((executor) => (executor.workforceUserId ?? "").trim())) {
      errors.push("Assign a primary executor before handing off on-site details");
    }
  }

  if (step === 2) {
    void machinery;
    if (form.siteNotes) {
      const notesErr = validateText(form.siteNotes, "Site notes");
      if (notesErr) errors.push(notesErr);
    }
    if (!form.hazards.some((h) => (h.hazardCategoryId ?? "").trim() || h.customName?.trim())) {
      errors.push("At least one hazard is required");
    }
    if (form.lototoRequired) {
      if (!form.lototo.some((item) => item.procedureId.trim())) {
        errors.push("Select at least one LOTOTO procedure");
      }
      for (const item of form.lototo) {
        if (!item.procedureId.trim() || item.certificateId?.trim()) continue;
        if (!item.isolationTitle?.trim()) {
          errors.push("Give each new isolation a name");
          break;
        }
      }
    }
    if (form.gasTestingRequired) {
      if (!form.gasTesting.some((item) => !item.removedReason?.trim() && (item.gasTestingCatalogueId?.trim() || item.parameter?.trim()))) {
        errors.push("Select at least one gas testing item");
      }
    }
  }

  if (step === 3) {
    if (!form.executors.some((executor) => (executor.workforceUserId ?? "").trim())) {
      errors.push("At least one executor is required");
    }
  }

  if (step === 5 && needsSafetyApproval(form)) {
    if (!form.safetyApprovalComment.trim()) {
      errors.push("Safety Approval comments are required");
    } else {
      const commentErr = validateText(form.safetyApprovalComment, "Safety Approval comments");
      if (commentErr) errors.push(commentErr);
    }
    if (!form.safetyApprovalSignedName.trim()) {
      errors.push("A typed name is required for Safety Approval");
    } else {
      const nameErr = validateName(form.safetyApprovalSignedName, "A typed name for Safety Approval");
      if (nameErr) errors.push(nameErr);
    }
  }

  return errors;
}
