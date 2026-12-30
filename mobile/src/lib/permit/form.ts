import type { PermitTemplate } from "@/lib/organisation/templates";
import type { DraftFields, PermitDetail, PermitFormState } from "./types";

/** Same order and stored step index as the web editor's sections (0 work … 4 forms, 5 Safety Approval, 6 review). */
export const PERMIT_WIZARD_STEPS = [
  "Work",
  "Place and time",
  "Safety",
  "Crew",
  "Check sheets",
  "Safety Approval",
  "Review",
] as const;

export function fromStoredStep(stored: number): number {
  return Math.min(Math.max(stored, 0), PERMIT_WIZARD_STEPS.length - 1);
}

export function toStoredStep(step: number): number {
  return fromStoredStep(step);
}

/**
 * Stored instants are UTC; form fields hold local "YYYY-MM-DDTHH:mm" (converted back with
 * toISOString on save). Slicing the UTC string would shift the time by the UTC offset on every save.
 */
export function toDateInputValue(value: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function createEmptyPermitForm(): PermitFormState {
  return {
    permitTypeId: "",
    title: "",
    workScope: "",
    emergencyPhone: "",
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
    lototoRequired: false,
    plannedStartAt: "",
    plannedEndAt: "",
    hazards: [{ hazardCategoryId: "", extraConsequences: [], extraRisks: [], extraControls: [], omittedConsequences: [], omittedRisks: [], omittedControls: [] }],
    ppe: [{ ppeCatalogueId: "", quantity: 1 }],
    lototo: [],
    gasTestingRequired: false,
    gasTesting: [],
    executors: [{ workforceUserId: "", isPrimary: true }],
    recordedCrew: [],
    safetyOfficers: [],
    safetyApprovalComment: "",
    safetyApprovalSignedName: "",
    formResponses: {},
    currentStep: 0,
  };
}

function lototoPeople(rows: Array<{ workforceUserId?: string | null }> | undefined) {
  return (rows ?? [])
    .map((member) => member.workforceUserId?.trim() ?? "")
    .filter(Boolean)
    .map((workforceUserId) => ({ workforceUserId }));
}

export function permitDetailToForm(detail: PermitDetail): PermitFormState {
  const { permit, draft, hazards, ppe, lototo = [], gasTesting = [], executors } = detail;
  const assetIds = (detail.assets ?? []).map((row) => row.assetId).filter(Boolean);

  return {
    permitTypeId: permit.permitTypeId,
    title: permit.title,
    workScope: permit.workScope ?? "",
    emergencyPhone: permit.emergencyPhone ?? "",
    plantId: permit.plantId ?? "",
    departmentId: permit.departmentId ?? "",
    locationId: permit.locationId ?? "",
    workstationId: permit.workstationId ?? "",
    machineryId: permit.machineryId ?? "",
    siteId: permit.siteId ?? permit.plantId ?? "",
    workLocationId: permit.workLocationId ?? permit.locationId ?? "",
    exactSpot: permit.exactSpot ?? "",
    assetIds: assetIds.length > 0 ? assetIds : permit.machineryId ? [permit.machineryId] : [],
    gasReady: true,
    lototoRequired: permit.lototoRequired === true,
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
        : [{ hazardCategoryId: "", extraConsequences: [], extraRisks: [], extraControls: [], omittedConsequences: [], omittedRisks: [], omittedControls: [] }],
    ppe:
      ppe.length > 0
        ? ppe.map((item) => ({
            ppeCatalogueId: item.ppeCatalogueId,
            quantity: item.quantity ?? 1,
          }))
        : [{ ppeCatalogueId: "", quantity: 1 }],
    lototo:
      lototo.length > 0
        ? lototo.map((item) => ({
            procedureId: item.procedureId,
            certificateId: item.certificateId ?? "",
            isolationTitle: item.isolationTitle ?? "",
            extraPoints: item.extraPoints ?? [],
            stepNa: (item.stepNa ?? []).map((row) => ({
              ...(row.basePointId ? { basePointId: row.basePointId } : {}),
              ...(row.extraPointCode ? { extraPointCode: row.extraPointCode } : {}),
              reason: row.reason,
            })),
            crew: lototoPeople(item.crew),
            verifiers: lototoPeople(item.verifiers),
          }))
        : [],
    gasTestingRequired: permit.gasTestingRequired === true,
    gasTesting:
      gasTesting.length > 0
        ? gasTesting.map((item) => ({
            gasTestingCatalogueId: item.gasTestingCatalogueId ?? undefined,
            parameter: item.parameter,
            unit: item.unit,
            minimum: item.minimum,
            maximum: item.maximum,
            removedReason: item.removedReason ?? undefined,
            sourceName: item.sourceName,
          }))
        : [],
    executors:
      executors.length > 0
        ? executors.map((e) => ({
            workforceUserId: e.workforceUserId,
            isPrimary: e.isPrimary ?? false,
          }))
        : [{ workforceUserId: "", isPrimary: true }],
    recordedCrew: (detail.recordedCrew ?? [])
      .filter((row) => row.name?.trim() && row.phone?.trim())
      .map((row) => ({ name: row.name.trim(), phone: row.phone.trim() })),
    safetyOfficers: (detail.safetyOfficers ?? []).map((row) => ({ workforceUserId: row.workforceUserId })),
    safetyApprovalComment: permit.safetyApprovalComment ?? "",
    safetyApprovalSignedName: permit.safetyApprovalSignedName ?? "",
    formResponses: Object.fromEntries((permit.formResponses ?? []).map((response) => [response.templateId, response.answers])),
    currentStep: fromStoredStep(draft?.currentStep ?? 0),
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
    lototoRequired: template.lototo.length > 0,
    hazards: hazards.length > 0 ? hazards : blank.hazards,
    ppe:
      template.ppe.length > 0
        ? template.ppe.map((row) => ({ ppeCatalogueId: row.ppeId, quantity: row.quantity || 1 }))
        : blank.ppe,
    lototo: template.lototo.map((row) => ({
      procedureId: row.procedureId,
      certificateId: "",
      isolationTitle: "",
      extraPoints: [],
      stepNa: [],
      crew: (row.crewUserIds ?? []).filter(Boolean).map((workforceUserId) => ({ workforceUserId })),
      verifiers: [],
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
      const crew: Array<{ workforceUserId: string }> = [];
      const existing = (item.crew ?? []).map((row) => row.workforceUserId.trim());
      for (const id of [operatorId, ...existing]) {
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

function optionalUuid(value: string): string | undefined {
  return value.trim() ? value.trim() : undefined;
}

function canRoleSubmitPermit(roles: string[]): boolean {
  return (
    roles.includes("permit-receiver") ||
    roles.includes("tenant-owner") ||
    roles.includes("tenant-admin") ||
    roles.includes("platform-admin")
  );
}

export function shouldSaveExecutorPayload(roles: string[]): boolean {
  return roles.includes("permit-operator") && !canRoleSubmitPermit(roles);
}

export function formToSavePayload(form: PermitFormState, options?: { executorOnly?: boolean }): DraftFields {
  const payload = {
    permitTypeId: form.permitTypeId,
    title: form.title,
    workScope: form.workScope || undefined,
    emergencyPhone: form.emergencyPhone.trim(),
    plantId: optionalUuid(form.plantId),
    departmentId: optionalUuid(form.departmentId),
    locationId: optionalUuid(form.locationId),
    workstationId: optionalUuid(form.workstationId),
    machineryId: optionalUuid(form.machineryId),
    siteId: optionalUuid(form.siteId),
    workLocationId: optionalUuid(form.workLocationId),
    exactSpot: form.exactSpot.trim() || undefined,
    assetIds: form.assetIds,
    lototoRequired: form.lototoRequired,
    plannedStartAt: form.plannedStartAt ? new Date(form.plannedStartAt).toISOString() : undefined,
    plannedEndAt: form.plannedEndAt ? new Date(form.plannedEndAt).toISOString() : undefined,
    currentStep: toStoredStep(form.currentStep),
    hazards: form.hazards
      .filter((h) => (h.hazardCategoryId ?? "").trim() || h.customName?.trim())
      .map((h) => {
        if ((h.hazardCategoryId ?? "").trim()) return h;
        return {
          customKey: h.customKey,
          customName: h.customName,
          customDescription: h.customDescription,
          catalogueRequest: h.catalogueRequest ?? "none",
          extraConsequences: h.extraConsequences,
          extraRisks: h.extraRisks ?? [],
          extraControls: h.extraControls,
          omittedConsequences: h.omittedConsequences,
          omittedRisks: h.omittedRisks,
          omittedControls: h.omittedControls,
        };
      }),
    ppe: form.ppe.filter((p) => p.ppeCatalogueId.trim()),
    lototo: form.lototo
      .filter((item) => item.procedureId.trim())
      .map((item) => ({
        procedureId: item.procedureId,
        ...(item.certificateId?.trim() ? { certificateId: item.certificateId.trim() } : {}),
        ...(!item.certificateId?.trim()
          ? { isolationTitle: (item.isolationTitle ?? "").trim() }
          : {}),
        // Saved rows carry database fields the API refuses; send only what it accepts.
        extraPoints: (item.extraPoints ?? []).map((point) => ({
          pointCode: point.pointCode,
          energyType: point.energyType,
          ...(point.energyOtherText ? { energyOtherText: point.energyOtherText } : {}),
          ...(point.magnitude ? { magnitude: point.magnitude } : {}),
          ...(point.locationText ? { locationText: point.locationText } : {}),
          ...(point.action ? { action: point.action } : {}),
          ...(point.device ? { device: point.device } : {}),
          ...(point.verificationMethod ? { verificationMethod: point.verificationMethod } : {}),
        })),
        stepNa: item.stepNa ?? [],
        crew: item.crew ?? [],
        verifiers: item.verifiers ?? [],
      })),
    gasTestingRequired: form.gasTestingRequired,
    gasTesting: form.gasTesting
      .filter((item) => (item.gasTestingCatalogueId ?? "").trim() || (item.parameter ?? "").trim())
      .map(({ sourceName: _sourceName, ...item }) => item),
    executors: form.executors.filter((e) => (e.workforceUserId ?? "").trim()),
    recordedCrew: (form.recordedCrew ?? [])
      .map((row) => ({ name: row.name.trim(), phone: row.phone.trim() }))
      .filter((row) => row.name && row.phone),
    safetyOfficers: form.safetyOfficers.filter((row) => row.workforceUserId.trim()),
  };

  if (!options?.executorOnly) {
    return payload;
  }

  return {
    currentStep: payload.currentStep,
    hazards: payload.hazards,
    ppe: payload.ppe,
    lototoRequired: payload.lototoRequired,
    lototo: payload.lototo,
    gasTestingRequired: payload.gasTestingRequired,
    gasTesting: payload.gasTesting,
    executors: payload.executors,
    recordedCrew: payload.recordedCrew,
  };
}

export function validateStep(form: PermitFormState, step: number): string[] {
  const errors: string[] = [];

  if (step === 0) {
    if (!form.permitTypeId.trim()) errors.push("Permit type is required");
    if (!form.title.trim()) errors.push("Title is required");
  }

  if (step === 1) {
    if (!form.siteId.trim()) errors.push("Site is required");
    if (!form.workLocationId.trim()) errors.push("Work location is required");
    if (!form.plannedStartAt) errors.push("Planned start is required");
    if (!form.plannedEndAt) errors.push("Planned end is required");
  }

  if (step === 2) {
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
    if (
      form.gasTestingRequired &&
      !form.gasTesting.some((item) => !item.removedReason?.trim() && ((item.gasTestingCatalogueId ?? "").trim() || (item.parameter ?? "").trim()))
    ) {
      errors.push("Select at least one gas testing item");
    }
  }

  if (step === 3) {
    if (!form.executors.some((e) => (e.workforceUserId ?? "").trim())) {
      errors.push("At least one executor is required");
    }
  }

  if (step === 5 && form.safetyOfficers.some((row) => row.workforceUserId.trim())) {
    if (!form.safetyApprovalComment.trim()) errors.push("Safety Approval comments are required");
    if (!form.safetyApprovalSignedName.trim()) errors.push("A typed name is required for Safety Approval");
  }

  return errors;
}
