"use client";
import { toast } from "@/components/ui/toast";
import { VerificationEvidenceCapture } from "@/components/common/verification-evidence-capture";
import { AppSelect } from "@/components/ui/select";

import { inUse } from "@/components/organisation/org-status-badge";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { ApiError } from "@/lib/api";
import { getProfile } from "@/lib/auth/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import {
  masterDataApi,
  type HazardRecord,
  type MasterDataRecord,
} from "@/lib/master-data/api";
import { hazardFitsPermitType } from "@/lib/master-data/hazard-fit";
import {
  linkedPpeIds,
  originLabel,
  placeHazardPlan,
  ppeForHazards,
} from "@/lib/permit/place-hazards";
import { placeLototoPlan } from "@/lib/permit/place-lototo";
import {
  canAddCustomHazard,
  canAddGasParameter,
  canChangeLototoProcedureChoice,
  canEditConfiguredGasRow,
  canRemoveGasRow,
  canRestoreGasRow,
  canToggleGasRequired,
  canToggleHazard,
  canToggleLototoProcedure,
  canToggleLototoRequired,
  canTogglePpe,
  effectiveSiteSafetyEditMode,
  isConfiguredHazardLocked,
  type SiteSafetyEditMode,
} from "@/lib/permit/site-safety-edit";
import { getLototoOptions } from "@/lib/lototo/certificates";
import {
  departmentsApi,
  locationsApi,
  machineryApi,
  plantsApi,
  sitesApi,
  workstationsApi,
} from "@/lib/organisation/api";
import {
  placeApi,
  type AssetRecord,
  type WorkLocationRecord,
} from "@/lib/place/api";
import {
  permitTemplatesApi,
  type PermitTemplateSummary,
} from "@/lib/organisation/templates";
import {
  listEmergencyContacts,
  type EmergencyContact,
} from "@/lib/workforce/api";
import type { MachineryRecord, OrgRecord } from "@/lib/organisation/types";
import { listLototoProcedures } from "@/lib/lototo/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";
import { gasTestingApi, type GasTestingRecord } from "@/lib/master-data/api";
import {
  createPermit,
  getPermit,
  handoffPermitDraft,
  removePermitAttachment,
  returnPermitDraft,
  savePermitDraft,
  isRevisionConflict,
  submitPermit,
  uploadPermitAttachment,
} from "@/lib/permit/api";
import {
  canRoleEditWizardStep,
  canRoleSubmitPermit,
  catalogueLinesForPermit,
  emptyPermitHazard,
  emptyPermitLototo,
  applyCreatePeopleDefaults,
  createEmptyPermitForm,
  formFromPermitTemplate,
  lototoCrewWithOperator,
  formToSavePayload,
  editorSectionsFor,
  ERROR_FIELDS,
  needsSafetyApproval,
  PERMIT_EDITOR_SECTIONS,
  type PermitEditorSectionId,
  permitControlLines,
  permitDetailToForm,
  shouldSaveExecutorPayload,
  shouldSaveSafetyApprovalOnly,
  validateStep,
} from "@/lib/permit/form";
import {
  handoffButtonLabel,
  handoffSectionFor,
  holderNextWork,
  holderStageLabel,
  nextDistinctHandoff,
  parseDraftHolder,
  returnButtonLabel,
  returnDistinctHandoff,
  returnSectionFor,
  stagesHeldBySamePerson,
  stepsEditableForHolder,
  type DraftHolder,
} from "@/lib/permit/handoff";
import type {
  PermitAttachment,
  PermitDetail,
  PermitFormState,
  PermitGasTestingInput,
} from "@/lib/permit/types";
import { isEditablePermitStatus } from "@/lib/permit/status";
import {
  listPermitExecutors,
  listPermitSafetyOfficers,
  listPermitViewers,
} from "@/lib/workforce/api";
import type { WorkforceRecord } from "@/lib/workforce/types";
import { ensureEndAfterStart } from "@/lib/datetime";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Copy,
  Pencil,
  PenLine,
  Search,
  X,
} from "lucide-react";
import { formatRelative } from "@/lib/format";
import { useWorkQueue } from "@/lib/work-queue-context";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { FileUploadField } from "@/components/ui/file-upload-field";
import { AssetPicker } from "./asset-picker";
import { fieldClassName, FormField } from "./form-field";
import { MasterDataSelect } from "./master-data-select";
import { formatWorkforceOptionLabel } from "@/components/lototo/select-field";
import { PlannedDateTimeField } from "./planned-datetime-field";
import { PermitStatusBadge } from "./permit-status-badge";
import { ValidationSummary } from "./validation-summary";
import { LototoAttachFields } from "./lototo-attach-fields";
import { ChipPicker, ConfiguredList, ExtraStringList } from "./catalogue-lists";
import { identityFromPermit, PermitSummary } from "./permit-summary";
import {
  mergeAfterConflict,
  resolveConflict,
  type FieldConflict,
} from "@/lib/permit/conflict";
import { useLeaveGuard } from "@/lib/leave-guard";
import {
  defaultIsolationTitle,
  isGeneratedIsolationTitle,
} from "@/lib/permit/isolation-title";
import {
  validateEmergencyPhone,
  validateName,
  validateTitle,
} from "@/lib/validation";
import { PhoneInput } from "@/components/workforce/phone-input";

function executorRoleLabel(kind?: "internal" | "contractor" | "agency") {
  if (kind === "agency") {
    return "Agency contact";
  }
  if (kind === "contractor") {
    return "Contractor";
  }
  return "Permit operator";
}

const safetyParameterClassName =
  "flex min-h-11 items-center gap-3 font-sans text-base font-semibold";
const OTHER_PERSON = "__other__";

/** Removes one row of a repeating list (viewer, hazard, PPE, executor…). */
function RemoveRowButton({
  label,
  disabled,
  onClick,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      disabled={disabled}
      aria-label={label}
      title={label}
      onClick={onClick}
      className="size-11 shrink-0 text-muted-foreground hover:text-destructive"
    >
      <X aria-hidden />
    </Button>
  );
}

function PersonSelect({
  id,
  value,
  disabled,
  options,
  onChange,
  placeholder,
  internalGroupLabel,
  externalGroupLabel = "External — contractors and agencies",
  extraOptions = [],
  ...aria
}: {
  /** Error wiring from FormField, passed to the select itself. */
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
  id: string;
  value: string;
  disabled: boolean;
  options: WorkforceRecord[];
  onChange: (value: string) => void;
  placeholder: string;
  internalGroupLabel: string;
  externalGroupLabel?: string;
  extraOptions?: { value: string; label: string }[];
}) {
  const internal = options.filter(
    (person) =>
      person.executorKind !== "contractor" && person.executorKind !== "agency",
  );
  const external = options.filter(
    (person) =>
      person.executorKind === "contractor" || person.executorKind === "agency",
  );
  return (
    <AppSelect
      id={id}
      {...aria}
      className={fieldClassName}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(event.target.value)}
    >
      <option value="">{placeholder}</option>
      {internal.length > 0 ? (
        <optgroup label={internalGroupLabel}>
          {internal.map((person) => (
            <option key={person.id} value={person.id}>
              {formatWorkforceOptionLabel(person)}
            </option>
          ))}
        </optgroup>
      ) : null}
      {external.length > 0 ? (
        <optgroup label={externalGroupLabel}>
          {external.map((person) => (
            <option key={person.id} value={person.id}>
              {formatWorkforceOptionLabel(person)}
            </option>
          ))}
        </optgroup>
      ) : null}
      {extraOptions.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </AppSelect>
  );
}

type PermitWizardProps = {
  mode: "create" | "edit";
  initialDetail?: PermitDetail;
};

/** Local "YYYY-MM-DDTHH:mm" for form fields. */
function localInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** One-tap schedules for the common cases, instead of picking four date and time values. */
function schedulePresets(
  now = new Date(),
): { label: string; start: string; end: string }[] {
  const soon = new Date(now);
  soon.setMinutes(soon.getMinutes() < 30 ? 30 : 60, 0, 0);
  const soonEnd = new Date(soon.getTime() + 8 * 3_600_000);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(8, 0, 0, 0);
  const tomorrowEnd = new Date(tomorrow);
  tomorrowEnd.setHours(16, 0, 0, 0);
  const weekEnd = new Date(tomorrowEnd);
  weekEnd.setDate(weekEnd.getDate() + 4);
  return [
    {
      label: "Today, next 8 hours",
      start: localInput(soon),
      end: localInput(soonEnd),
    },
    {
      label: "Tomorrow, 08:00 to 16:00",
      start: localInput(tomorrow),
      end: localInput(tomorrowEnd),
    },
    {
      label: "5 days from tomorrow",
      start: localInput(tomorrow),
      end: localInput(weekEnd),
    },
  ];
}

/** Matches server uniqueness: every listed parameter counts, including removed configured rows. */
function duplicateGasName(
  items: { parameter?: string | null; removedReason?: string | null }[],
): string | null {
  const seen = new Set<string>();
  for (const item of items) {
    const name = item.parameter?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) return name;
    seen.add(key);
  }
  return null;
}

function gasParameterKey(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase();
}

/** Active (non-removed) row with the same parameter name, if any. */
function findActiveGasByParameter<
  T extends { parameter?: string | null; removedReason?: string | null },
>(items: T[], parameter: string): T | undefined {
  const key = gasParameterKey(parameter);
  if (!key) return undefined;
  return items.find(
    (item) =>
      !item.removedReason?.trim() && gasParameterKey(item.parameter) === key,
  );
}

/** Removed configured catalogue row with the same parameter name (for Restore instead of re-add). */
function findRemovedConfiguredGasIndex(
  items: Array<{
    parameter?: string | null;
    removedReason?: string | null;
    gasTestingCatalogueId?: string | null;
  }>,
  parameter: string,
): number {
  const key = gasParameterKey(parameter);
  if (!key) return -1;
  return items.findIndex(
    (item) =>
      Boolean(item.removedReason?.trim()) &&
      Boolean(item.gasTestingCatalogueId?.trim()) &&
      gasParameterKey(item.parameter) === key,
  );
}

function catalogueGasNotice(
  items: Array<{
    parameter?: string | null;
    removedReason?: string | null;
    gasTestingCatalogueId?: string | null;
  }>,
  parameter: string,
  siteSafetyMode: SiteSafetyEditMode,
  baselineGasIds: Set<string>,
) {
  const active = findActiveGasByParameter(items, parameter);
  if (active)
    return {
      kind: "duplicate" as const,
      name: active.parameter?.trim() || parameter,
    };
  const restoreIndex = findRemovedConfiguredGasIndex(items, parameter);
  if (restoreIndex < 0) return null;
  const removed = items[restoreIndex];
  const restorable = canRestoreGasRow(
    siteSafetyMode,
    removed.gasTestingCatalogueId,
    baselineGasIds,
  );
  return {
    kind: "restore" as const,
    name: removed.parameter?.trim() || parameter,
    restoreIndex: restorable ? restoreIndex : undefined,
  };
}

const GAS_REMOVED_FOR_PERMIT = "Not required for this permit";

type PlaceGasDefault = {
  gasTestingCatalogueId: string;
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  sourceName: string;
};

function markPlaceGasRemoved(
  items: PermitGasTestingInput[],
  placeIds: Set<string>,
): PermitGasTestingInput[] {
  return items.map((item) => {
    const id = item.gasTestingCatalogueId?.trim();
    if (!id || !placeIds.has(id)) return item;
    return {
      ...item,
      removedReason: item.removedReason?.trim() || GAS_REMOVED_FOR_PERMIT,
    };
  });
}

function restorePlaceGasTests(
  items: PermitGasTestingInput[],
  defaults: PlaceGasDefault[],
): PermitGasTestingInput[] {
  const ids = new Set(defaults.map((row) => row.gasTestingCatalogueId));
  const present = new Set<string>();
  const next = items.map((item) => {
    const id = item.gasTestingCatalogueId?.trim();
    if (!id || !ids.has(id)) return item;
    present.add(id);
    return { ...item, removedReason: "" };
  });
  const missing = defaults.filter(
    (row) => !present.has(row.gasTestingCatalogueId),
  );
  return missing.length > 0 ? [...missing, ...next] : next;
}

function restoreRemovedConfiguredGas<
  T extends {
    parameter?: string | null;
    removedReason?: string | null;
    gasTestingCatalogueId?: string | null;
  },
>(items: T[], parameter: string, preferredIndex?: number): T[] {
  const key = gasParameterKey(parameter);
  const atPreferred =
    preferredIndex != null &&
    preferredIndex >= 0 &&
    preferredIndex < items.length &&
    Boolean(items[preferredIndex]?.removedReason?.trim()) &&
    Boolean(items[preferredIndex]?.gasTestingCatalogueId?.trim()) &&
    gasParameterKey(items[preferredIndex]?.parameter) === key
      ? preferredIndex
      : -1;
  const index =
    atPreferred >= 0
      ? atPreferred
      : findRemovedConfiguredGasIndex(items, parameter);
  if (index < 0) return items;
  return items.map((row, i) =>
    i === index ? { ...row, removedReason: "" } : row,
  );
}

const SITE_SAFETY_STEPS = [
  { id: "hazards", label: "Hazards & controls" },
  { id: "ppe", label: "PPE" },
  { id: "lototo", label: "LOTOTO" },
  { id: "gas", label: "Gas testing" },
  { id: "visit", label: "Visit and notes" },
] as const;
type SiteSafetyStep = (typeof SITE_SAFETY_STEPS)[number]["id"];

export function PermitWizard({ mode, initialDetail }: PermitWizardProps) {
  const router = useRouter();
  const { permits: visiblePermits } = useWorkQueue();
  const [publishedTemplates, setPublishedTemplates] = useState<
    PermitTemplateSummary[]
  >([]);
  const [prefillOpen, setPrefillOpen] = useState<
    "template" | "previous" | null
  >(null);
  const [prefillNote, setPrefillNote] = useState<string | null>(null);
  const [permitId, setPermitId] = useState<string | undefined>(
    initialDetail?.permit.id,
  );
  const [receiverId, setReceiverId] = useState<string | undefined>(
    initialDetail?.permit.createdBy ?? undefined,
  );
  const [form, setForm] = useState<PermitFormState>(
    initialDetail ? permitDetailToForm(initialDetail) : createEmptyPermitForm(),
  );
  const [customHazardOpen, setCustomHazardOpen] = useState(false);
  const [customHazardDraft, setCustomHazardDraft] = useState({
    name: "",
    description: "",
    risks: [""],
    consequences: [""],
    controls: [""],
  });
  const [attachments, setAttachments] = useState<PermitAttachment[]>(
    initialDetail?.attachments ?? [],
  );
  const [status, setStatus] = useState(initialDetail?.permit.status ?? "draft");
  // The revision this form was loaded or last saved at; the server refuses saves made against an older one.
  const [revision, setRevision] = useState(
    initialDetail?.permit.draftRevision ?? 0,
  );
  const [sourcePermitTemplateId, setSourcePermitTemplateId] = useState(
    initialDetail?.permit.sourcePermitTemplateId ?? null,
  );
  const [templateSafetyOfficerIds, setTemplateSafetyOfficerIds] = useState(
    initialDetail?.permit.templateSafetyOfficerIds ?? [],
  );
  const [draftHolder, setDraftHolder] = useState<DraftHolder>(
    parseDraftHolder(initialDetail?.permit.draftHolder),
  );
  const [draftHeldBy, setDraftHeldBy] = useState<string | null>(
    initialDetail?.permit.draftHeldBy ??
      initialDetail?.permit.createdBy ??
      null,
  );
  const [handoffNotice, setHandoffNotice] = useState<string | null>(null);
  const [gasNotice, setGasNotice] = useState<string[] | null>(null);
  const [gasLimitError, setGasLimitError] = useState<string | null>(null);
  const [gasBaselines, setGasBaselines] = useState<
    Map<string, { minimum: number; maximum: number }>
  >(new Map());
  const [returnReason, setReturnReason] = useState(
    initialDetail?.permit.draftReturnReason ?? "",
  );
  const [returnReasonDraft, setReturnReasonDraft] = useState("");
  const [showReturnForm, setShowReturnForm] = useState(false);
  // Set when someone else saved first: local values stay, and saving again is an explicit choice.
  const [conflict, setConflict] = useState(false);
  // The form as last loaded or saved: the common ancestor when someone else's save has to be merged in.
  const [base, setBase] = useState<PermitFormState>(() =>
    initialDetail ? permitDetailToForm(initialDetail) : createEmptyPermitForm(),
  );
  // Values both people changed differently; each needs the person's choice before saving again.
  const [conflicts, setConflicts] = useState<FieldConflict[]>([]);
  const [errors, setErrors] = useState<
    { message: string; href?: string; section?: PermitEditorSectionId }[]
  >([]);
  const [dirty, setDirty] = useState(false);
  const [saveState, setSaveState] = useState<
    "idle" | "saving" | "saved" | "error"
  >("idle");
  const [apiError, setApiError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<File | null>(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [permitTypes, setPermitTypes] = useState<MasterDataRecord[]>([]);
  const [plants, setPlants] = useState<MasterDataRecord[]>([]);
  const [departments, setDepartments] = useState<OrgRecord[]>([]);
  const [locations, setLocations] = useState<OrgRecord[]>([]);
  const [workstations, setWorkstations] = useState<MasterDataRecord[]>([]);
  const [machinery, setMachinery] = useState<MachineryRecord[]>([]);
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [workLocations, setWorkLocations] = useState<WorkLocationRecord[]>([]);
  const [siteAssets, setSiteAssets] = useState<AssetRecord[]>([]);
  const [locationQuery, setLocationQuery] = useState("");
  const [assetQuery, setAssetQuery] = useState("");
  const [siteSafetyStep, setSiteSafetyStep] =
    useState<SiteSafetyStep>("hazards");
  const [hazards, setHazards] = useState<HazardRecord[]>([]);
  const [openHazardKeys, setOpenHazardKeys] = useState<string[]>([]);
  const [ppeItems, setPpeItems] = useState<MasterDataRecord[]>([]);
  const [machineryLototo, setMachineryLototo] = useState<
    LototoProcedureListItem[]
  >([]);
  const [extraGas, setExtraGas] = useState({
    parameter: "",
    unit: "",
    minimum: "",
    maximum: "",
  });
  const [gasCatalogue, setGasCatalogue] = useState<GasTestingRecord[]>([]);
  const [placeGasDefaults, setPlaceGasDefaults] = useState<PlaceGasDefault[]>(
    [],
  );
  const [gasAddNotice, setGasAddNotice] = useState<{
    kind: "duplicate" | "restore";
    name: string;
    restoreIndex?: number;
  } | null>(null);
  const { roles: authRoles, profile: authProfile } = useAuthProfile();
  const [executorOptions, setExecutorOptions] = useState<WorkforceRecord[]>([]);
  const [viewerOptions, setViewerOptions] = useState<WorkforceRecord[]>([]);
  const [safetyOfficerOptions, setSafetyOfficerOptions] = useState<
    WorkforceRecord[]
  >([]);
  const [userRoles, setUserRoles] = useState<string[]>(authRoles);
  const [masterDataLoading, setMasterDataLoading] = useState(true);
  const [ppeManualOff, setPpeManualOff] = useState<string[]>([]);
  const [siteSafetyEditModeSetting, setSiteSafetyEditModeSetting] =
    useState<SiteSafetyEditMode>("none");
  const [safetyOfficerRequired, setSafetyOfficerRequired] = useState(false);
  const [emergencyContacts, setEmergencyContacts] = useState<
    EmergencyContact[]
  >([]);
  const [crewOther, setCrewOther] = useState({
    open: false,
    name: "",
    phone: "",
    error: "",
  });
  const [emergencyOther, setEmergencyOther] = useState(false);
  const emergencyDefaulted = useRef(false);
  const [ppeManualOn, setPpeManualOn] = useState<string[]>([]);
  const placeSelectionRef = useRef<string | null>(null);
  const isolationDefaultRef = useRef<Map<string, string>>(new Map());
  /** The mandatory safety-officer default is applied once, so clearing it stays cleared. */
  const officerDefaulted = useRef(false);
  // One step at a time. A draft reopens where it was left; the executor's part starts at Site safety.
  const [active, setActive] = useState<PermitEditorSectionId>(() =>
    mode === "edit" &&
    initialDetail?.permit.status === "rejected" &&
    parseDraftHolder(initialDetail.permit.draftHolder) === "receiver"
      ? "work"
      : mode === "edit" && authRoles.includes("safety-officer")
        ? "safety"
        : mode === "edit" && shouldSaveExecutorPayload(authRoles)
          ? "site"
          : (PERMIT_EDITOR_SECTIONS.find((section) =>
              (section.steps as readonly number[]).includes(form.currentStep),
            )?.id ?? "work"),
  );

  useEffect(() => {
    if (authRoles.length > 0) {
      setUserRoles(authRoles);
      if (
        mode === "edit" &&
        authRoles.includes("safety-officer") &&
        !(status === "rejected" && draftHolder === "receiver")
      ) {
        setActive("safety");
      }
    }
  }, [authRoles, mode]);

  useEffect(() => {
    setMasterDataLoading(true);
    Promise.all([
      masterDataApi.permitTypes(),
      plantsApi.list(),
      departmentsApi.list(),
      locationsApi.list(),
      workstationsApi.list(),
      machineryApi.list(),
      masterDataApi.hazards(),
      masterDataApi.ppe(),
      listPermitExecutors().catch(() => []),
      listPermitViewers().catch(() => []),
      listPermitSafetyOfficers().catch(() => []),
      getProfile(),
    ])
      .then(
        ([
          permitTypeRows,
          plantRows,
          departmentRows,
          locationRows,
          workstationRows,
          machineryRows,
          hazardRows,
          ppeRows,
          executorUsers,
          viewerUsers,
          safetyOfficerUsers,
          profile,
        ]) => {
          // Inactive records stay on past permits but are not offered for new choices.
          // ponytail: an existing draft that already uses a now-inactive item shows it blank; keep selected ids if that matters.
          setPermitTypes(permitTypeRows.filter(inUse));
          setPlants(plantRows.filter(inUse));
          setDepartments(departmentRows.filter(inUse));
          setLocations(locationRows.filter(inUse));
          setWorkstations(workstationRows.filter(inUse));
          setMachinery(machineryRows.filter(inUse));
          setHazards(hazardRows.filter(inUse));
          setPpeItems(ppeRows.filter(inUse));

          const displayName =
            profile.displayName?.trim() ||
            [profile.firstName, profile.lastName].filter(Boolean).join(" ") ||
            profile.username;
          const isOperator = profile.roles.includes("permit-operator");
          const isReceiver =
            profile.roles.includes("permit-receiver") ||
            profile.roles.includes("tenant-owner") ||
            profile.roles.includes("tenant-admin");
          const byId = new Map<string, WorkforceRecord>();
          for (const user of executorUsers) {
            const rawName =
              user.name ||
              [user.firstName, user.lastName].filter(Boolean).join(" ") ||
              user.email ||
              user.username;
            const name =
              user.id === profile.id ? `${displayName} (you)` : rawName;
            byId.set(user.id, {
              id: user.id,
              name,
              email: user.email ?? null,
              role: executorRoleLabel(user.executorKind),
              executorKind: user.executorKind ?? "internal",
            });
          }
          // Only operators may be assigned. Receivers appear only when they also hold permit-operator.
          if (isOperator && !byId.has(profile.id)) {
            byId.set(profile.id, {
              id: profile.id,
              name: `${displayName} (you)`,
              email: profile.email ?? null,
              role: "Permit operator",
              executorKind: "internal",
            });
          }
          setExecutorOptions(
            Array.from(byId.values()).sort((a, b) =>
              a.name.localeCompare(b.name),
            ),
          );
          setViewerOptions(
            viewerUsers.map((user) => {
              const rawName =
                user.name ||
                [user.firstName, user.lastName].filter(Boolean).join(" ") ||
                user.email ||
                user.username;
              return {
                id: user.id,
                name: user.id === profile.id ? `${displayName} (you)` : rawName,
                email: user.email ?? null,
              };
            }),
          );
          setSafetyOfficerOptions(
            safetyOfficerUsers.map((user) => {
              const rawName =
                user.name ||
                [user.firstName, user.lastName].filter(Boolean).join(" ") ||
                user.email ||
                user.username;
              return {
                id: user.id,
                name: user.id === profile.id ? `${displayName} (you)` : rawName,
                email: user.email ?? null,
              };
            }),
          );
          setUserRoles(profile.roles);

          setForm((current) => {
            const hadOperator = current.executors.some(
              (executor) =>
                executor.isPrimary && executor.workforceUserId.trim(),
            );
            const next = applyCreatePeopleDefaults(current, {
              userId: profile.id,
              roles: profile.roles,
              safetyOfficerRequired: false,
            });
            const hasOperator = next.executors.some(
              (executor) =>
                executor.isPrimary && executor.workforceUserId.trim(),
            );
            if (!hadOperator && hasOperator && !isReceiver) {
              setActive("site");
              return { ...next, currentStep: 2 };
            }
            return next;
          });
        },
      )
      .catch((error) => {
        setApiError(
          error instanceof ApiError
            ? error.message
            : "Failed to load master data",
        );
      })
      .finally(() => setMasterDataLoading(false));
  }, []);

  useEffect(() => {
    getLototoOptions()
      .then((options) => {
        setSiteSafetyEditModeSetting(options.siteSafetyEditMode ?? "none");
        setSafetyOfficerRequired(options.safetyOfficerRequired === true);
      })
      .catch(() => {
        setSiteSafetyEditModeSetting("none");
        setSafetyOfficerRequired(false);
      });
  }, []);

  useEffect(() => {
    if (
      mode !== "create" ||
      permitId ||
      officerDefaulted.current ||
      !safetyOfficerRequired
    )
      return;
    const userId = authProfile?.id?.trim() ?? "";
    const roles = authProfile?.roles?.length ? authProfile.roles : userRoles;
    if (!userId || !roles.includes("safety-officer")) return;
    officerDefaulted.current = true;
    setForm((current) =>
      applyCreatePeopleDefaults(current, {
        userId,
        roles: ["safety-officer"],
        safetyOfficerRequired: true,
      }),
    );
  }, [
    mode,
    permitId,
    safetyOfficerRequired,
    authProfile?.id,
    authProfile?.roles,
    userRoles,
  ]);

  useEffect(() => {
    sitesApi
      .list()
      .then((rows) => {
        const active = rows.filter(inUse);
        setSites(active);
        setForm((current) =>
          current.siteId || active.length !== 1
            ? current
            : { ...current, siteId: active[0]!.id },
        );
      })
      .catch(() => setSites([]));
    listEmergencyContacts()
      .then(setEmergencyContacts)
      .catch(() => setEmergencyContacts([]));
  }, []);

  useEffect(() => {
    if (mode !== "create" || emergencyDefaulted.current) return;
    const self = emergencyContacts.find(
      (contact) => contact.id === authProfile?.id,
    );
    if (!self) return;
    setForm((current) => {
      if (current.emergencyPhone.trim() || current.emergencyContactName.trim())
        return current;
      emergencyDefaulted.current = true;
      return {
        ...current,
        emergencyContactName: self.name,
        emergencyPhone: self.phone,
      };
    });
  }, [mode, emergencyContacts, authProfile?.id]);

  useEffect(() => {
    if (!form.siteId) {
      setWorkLocations([]);
      return;
    }
    placeApi
      .listWorkLocations(form.siteId)
      .then(setWorkLocations)
      .catch(() => setWorkLocations([]));
  }, [form.siteId]);

  useEffect(() => {
    if (!form.siteId || !form.workLocationId) {
      setSiteAssets([]);
      return;
    }
    const locationId = form.workLocationId;
    placeApi
      .listAssets(form.siteId, locationId)
      .then((rows) => {
        setSiteAssets(rows);
        const allowed = new Set(rows.map((row) => row.id));
        let stripped = false;
        setForm((current) => {
          if (current.workLocationId !== locationId) return current;
          const assetIds = current.assetIds.filter((id) => allowed.has(id));
          if (assetIds.length === current.assetIds.length) return current;
          stripped = true;
          return { ...current, assetIds };
        });
        if (stripped) setDirty(true);
      })
      .catch(() => setSiteAssets([]));
  }, [form.siteId, form.workLocationId]);

  useEffect(() => {
    const jobs: Promise<LototoProcedureListItem[]>[] = [];
    if (form.workLocationId) {
      jobs.push(
        listLototoProcedures({
          workLocationId: form.workLocationId,
          published: true,
        }).catch(() => []),
      );
    }
    const targets =
      form.assetIds.length > 0
        ? form.assetIds
        : form.machineryId
          ? [form.machineryId]
          : [];
    for (const id of targets) {
      jobs.push(
        listLototoProcedures(
          form.assetIds.length > 0
            ? { assetId: id, published: true }
            : { machineryId: id, published: true },
        ).catch(() => []),
      );
    }
    if (jobs.length === 0) {
      setMachineryLototo([]);
      return;
    }
    Promise.all(jobs).then((groups) => {
      const byId = new Map<string, LototoProcedureListItem>();
      for (const row of groups.flat()) byId.set(row.id, row);
      setMachineryLototo([...byId.values()]);
    });
  }, [form.assetIds, form.machineryId, form.workLocationId]);

  const placeSelectionKey = `${form.workLocationId}|${[...form.assetIds].sort().join(",")}`;
  useEffect(() => {
    if (masterDataLoading) return;
    if (placeSelectionRef.current === null) {
      placeSelectionRef.current = placeSelectionKey;
      return;
    }
    if (placeSelectionRef.current === placeSelectionKey) return;
    placeSelectionRef.current = placeSelectionKey;
    const permitTypeCode = permitTypes.find(
      (type) => type.id === form.permitTypeId,
    )?.code;
    const plan = placeHazardPlan({
      hazards,
      locations: workLocations,
      assets: siteAssets,
      workLocationId: form.workLocationId,
      assetIds: form.assetIds,
      permitTypeCode,
    });
    const lototoPlan = placeLototoPlan({
      location: workLocations.find((row) => row.id === form.workLocationId),
      assets: siteAssets,
      assetIds: form.assetIds,
    });
    setPpeManualOff([]);
    setPpeManualOn([]);
    setDirty(true);
    setForm((current) => {
      const kept = new Map(
        current.hazards
          .filter((row) => row.hazardCategoryId)
          .map((row) => [row.hazardCategoryId, row]),
      );
      const custom = current.hazards.filter(
        (row) => !row.hazardCategoryId && row.customName?.trim(),
      );
      const nextHazards = [
        ...[...plan.defaultOn].map(
          (id) => kept.get(id) ?? emptyPermitHazard(id),
        ),
        ...custom,
      ];
      const operatorId =
        current.executors.find((row) => row.isPrimary)?.workforceUserId ||
        current.executors[0]?.workforceUserId;
      return {
        ...current,
        hazards: nextHazards.length > 0 ? nextHazards : [emptyPermitHazard()],
        ppe: ppeForHazards({
          hazardIds: plan.defaultOn,
          hazards,
          manualOff: [],
          manualOn: [],
          previous: current.ppe,
        }),
        lototoRequired: lototoPlan.required,
        lototo: lototoPlan.required
          ? lototoPlan.procedureIds.map((procedureId) =>
              emptyPermitLototo(procedureId, operatorId),
            )
          : [],
      };
    });
  }, [
    placeSelectionKey,
    masterDataLoading,
    hazards,
    workLocations,
    siteAssets,
    permitTypes,
    form.permitTypeId,
    form.workLocationId,
    form.assetIds,
  ]);

  // Fill default isolation names as soon as procedures are known (do not wait for the LOTOTO tab).
  const lototoProcedureKey = form.lototo
    .map((item) => item.procedureId)
    .join(",");
  useEffect(() => {
    if (!form.lototoRequired || machineryLototo.length === 0) return;
    setForm((current) => {
      let changed = false;
      const lototo = current.lototo.map((item) => {
        if (item.certificateId?.trim() || !item.procedureId) return item;
        const procedure = machineryLototo.find(
          (row) => row.id === item.procedureId,
        );
        if (!procedure) return item;
        const suggested = defaultIsolationTitle({
          permitTitle: current.title,
          procedureCode: procedure.code,
          procedureTitle: procedure.title,
        });
        const previous =
          isolationDefaultRef.current.get(item.procedureId) ?? "";
        const currentTitle = item.isolationTitle?.trim() ?? "";
        const untouched = isGeneratedIsolationTitle(currentTitle, {
          previous,
          permitTitle: current.title,
          procedureCode: procedure.code,
          procedureTitle: procedure.title,
        });
        if (!untouched) return item;
        if (currentTitle === suggested) {
          isolationDefaultRef.current.set(item.procedureId, suggested);
          return item;
        }
        isolationDefaultRef.current.set(item.procedureId, suggested);
        changed = true;
        return { ...item, isolationTitle: suggested };
      });
      return changed ? { ...current, lototo } : current;
    });
  }, [form.title, form.lototoRequired, machineryLototo, lototoProcedureKey]);

  useEffect(() => {
    if (!form.workLocationId) {
      setPlaceGasDefaults([]);
      return;
    }
    let cancelled = false;
    const applyDefaults = !form.gasReady;
    const previous = form.gasTesting;
    gasTestingApi
      .defaults(form.workLocationId, form.assetIds)
      .then((rows) => {
        if (cancelled) return;
        const usable = rows.filter((row) => row.catalogueId);
        setGasBaselines((current) => {
          const next = new Map(
            usable.map((row) => [
              row.catalogueId!,
              { minimum: row.minimum, maximum: row.maximum },
            ]),
          );
          for (const [id, range] of current) {
            if (!next.has(id)) next.set(id, range);
          }
          return next;
        });
        const sourceName = (row: (typeof usable)[number]) =>
          row.minimumSource.name === row.maximumSource.name
            ? row.minimumSource.name
            : `${row.minimumSource.name} / ${row.maximumSource.name}`;
        const placeDefaults: PlaceGasDefault[] = usable.map((row) => ({
          gasTestingCatalogueId: row.catalogueId!,
          parameter: row.parameter,
          unit: row.unit,
          minimum: row.minimum,
          maximum: row.maximum,
          sourceName: sourceName(row),
        }));
        setPlaceGasDefaults(placeDefaults);
        if (!applyDefaults) {
          setForm((current) => {
            let changed = false;
            const gasTesting = current.gasTesting.map((item) => {
              if (item.sourceName || !item.gasTestingCatalogueId) return item;
              const row = usable.find(
                (candidate) =>
                  candidate.catalogueId === item.gasTestingCatalogueId,
              );
              if (!row) return item;
              changed = true;
              return { ...item, sourceName: sourceName(row) };
            });
            return changed ? { ...current, gasTesting } : current;
          });
          return;
        }
        const handAdded = previous.filter(
          (item) => !item.gasTestingCatalogueId && item.parameter?.trim(),
        );
        const previousDefaults = previous.filter(
          (item) => item.gasTestingCatalogueId,
        );
        const removedByParameter = new Map(
          previousDefaults
            .filter((item) => item.removedReason?.trim())
            .map((item) => [
              item.parameter?.trim().toLowerCase() ?? "",
              item.removedReason,
            ]),
        );
        const nextDefaults = placeDefaults.map((row) => ({
          ...row,
          removedReason:
            removedByParameter.get(row.parameter.trim().toLowerCase()) ||
            undefined,
        }));
        if (previousDefaults.length > 0 || handAdded.length > 0) {
          const changes: string[] = [];
          const previousByParameter = new Map(
            previousDefaults.map((item) => [
              item.parameter?.trim().toLowerCase() ?? "",
              item,
            ]),
          );
          for (const row of nextDefaults) {
            const old = previousByParameter.get(
              row.parameter.trim().toLowerCase(),
            );
            if (!old) {
              changes.push(`Added ${row.parameter} from ${row.sourceName}`);
            } else if (
              old.minimum !== row.minimum ||
              old.maximum !== row.maximum
            ) {
              const tightened =
                (old.minimum ?? row.minimum) <= row.minimum &&
                (old.maximum ?? row.maximum) >= row.maximum;
              changes.push(
                tightened
                  ? `Tightened ${row.parameter} to ${row.minimum}–${row.maximum} ${row.unit}`
                  : `Updated ${row.parameter} to ${row.minimum}–${row.maximum} ${row.unit}`,
              );
            }
          }
          for (const old of previousDefaults) {
            const key = old.parameter?.trim().toLowerCase();
            if (
              key &&
              !nextDefaults.some(
                (row) => row.parameter.trim().toLowerCase() === key,
              )
            ) {
              changes.push(
                `Removed ${old.parameter}; it is no longer a default for this place`,
              );
            }
          }
          if (changes.length > 0) setGasNotice(changes);
        }
        setForm((current) => {
          if (current.workLocationId !== form.workLocationId) return current;
          const present = new Set(
            current.gasTesting
              .map((item) => (item.parameter ?? "").trim().toLowerCase())
              .filter(Boolean),
          );
          if (current.gasReady) {
            const missing = nextDefaults.filter(
              (row) => !present.has(row.parameter.trim().toLowerCase()),
            );
            if (missing.length === 0) return current;
            return {
              ...current,
              gasTestingRequired: true,
              gasTesting: [...missing, ...current.gasTesting],
            };
          }
          const extra = current.gasTesting.filter((item) => {
            const key = (item.parameter ?? "").trim().toLowerCase();
            return (
              Boolean(key) &&
              !nextDefaults.some(
                (row) => row.parameter.trim().toLowerCase() === key,
              )
            );
          });
          return {
            ...current,
            gasReady: true,
            gasTestingRequired:
              nextDefaults.some((row) => !row.removedReason) ||
              extra.length > 0 ||
              current.gasTestingRequired,
            gasTesting: [...nextDefaults, ...extra],
          };
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [form.workLocationId, form.assetIds]);

  useEffect(() => {
    let cancelled = false;
    gasTestingApi
      .list()
      .then((rows) => {
        if (cancelled) return;
        const active = rows.filter((row) => row.isActive !== false);
        setGasCatalogue(active);
        setGasBaselines((current) => {
          const next = new Map(current);
          for (const row of active) {
            if (!next.has(row.id))
              next.set(row.id, { minimum: row.minimum, maximum: row.maximum });
          }
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (initialDetail) {
      setForm(permitDetailToForm(initialDetail));
      setAttachments(initialDetail.attachments);
      setStatus(initialDetail.permit.status);
      setPermitId(initialDetail.permit.id);
      setRevision(initialDetail.permit.draftRevision);
      setSourcePermitTemplateId(
        initialDetail.permit.sourcePermitTemplateId ?? null,
      );
      setTemplateSafetyOfficerIds(
        initialDetail.permit.templateSafetyOfficerIds ?? [],
      );
      setBase(permitDetailToForm(initialDetail));
      setConflicts([]);
      setConflict(false);
    }
  }, [initialDetail]);

  /** Every edit by the person goes through here, so the editor knows what is unsaved. */
  const edit: typeof setForm = (update) => {
    setDirty(true);
    setForm(update);
  };

  const prefilled = form;

  const persistDraft = async () => {
    const roles = authRoles.length > 0 ? authRoles : userRoles;
    const coversSafety = coveredStages.includes("safety_officer");
    const assignedSafetyOfficer = prefilled.safetyOfficers.some(
      (row) => row.workforceUserId && row.workforceUserId === authProfile?.id,
    );
    const payload = {
      ...formToSavePayload(prefilled, {
        executorOnly: shouldSaveExecutorPayload(roles),
        safetyApprovalOnly: shouldSaveSafetyApprovalOnly(roles),
        includeSafetyApproval:
          needsSafetyApproval(prefilled) &&
          (hasAnyRole(roles, [
            "tenant-owner",
            "tenant-admin",
            "platform-admin",
          ]) ||
            (coversSafety &&
              (assignedSafetyOfficer ||
                hasAnyRole(roles, ["safety-officer"])))),
      }),
      ...(sourcePermitTemplateId
        ? { permitTemplateId: sourcePermitTemplateId }
        : {}),
    };

    let id = permitId;
    let baseRevision = revision;
    if (!id) {
      const created = await createPermit({
        permitTypeId: form.permitTypeId,
        title: form.title,
        workScope: form.workScope,
        currentStep: form.currentStep,
      });
      // Keep the id before the follow-up save, so a failed save is retried as a save, not a second create.
      id = created.permit.id;
      baseRevision = created.permit.draftRevision;
      setPermitId(id);
      setRevision(baseRevision);
      setStatus(created.permit.status);
      if (created.permit.createdBy) {
        setReceiverId(created.permit.createdBy);
      }
      // Update the address only: a router navigation would remount the editor.
      window.history.replaceState(null, "", `/permits/${id}/edit`);
    }

    // Create stores only type, title and scope; this save stores the rest of the form.
    try {
      if (form.executorSiteVisited && form.executorSiteVisitedEvidence) {
        await uploadPermitAttachment(id, form.executorSiteVisitedEvidence);
        edit((current) => ({ ...current, executorSiteVisitedEvidence: null }));
      }
      if (
        form.safetyOfficerSiteVisited &&
        form.safetyOfficerSiteVisitedEvidence
      ) {
        await uploadPermitAttachment(id, form.safetyOfficerSiteVisitedEvidence);
        edit((current) => ({
          ...current,
          safetyOfficerSiteVisitedEvidence: null,
        }));
      }
      const saved = await savePermitDraft(id, {
        ...payload,
        expectedRevision: baseRevision,
      });
      setGasNotice(
        saved.gasChanges && saved.gasChanges.length > 0
          ? saved.gasChanges
          : null,
      );
      setRevision(saved.permit.draftRevision);
      // Show what the server stored, such as Site Safety it filled in for a changed place.
      setForm(permitDetailToForm(saved));
      if (saved.permit.sourcePermitTemplateId) {
        setSourcePermitTemplateId(saved.permit.sourcePermitTemplateId);
        setTemplateSafetyOfficerIds(
          saved.permit.templateSafetyOfficerIds ?? [],
        );
      }
      setDraftHolder(parseDraftHolder(saved.permit.draftHolder));
      setDraftHeldBy(
        saved.permit.draftHeldBy ?? saved.permit.createdBy ?? null,
      );
      setReturnReason(saved.permit.draftReturnReason ?? "");
      // What the server now holds, exactly: the ancestor for any later merge.
      setBase(permitDetailToForm(saved));
      setConflict(false);
      return { id, revision: saved.permit.draftRevision };
    } catch (error) {
      if (isRevisionConflict(error)) {
        // Merge in the other person's save: their unrelated changes are kept, this person's are kept,
        // and values both changed are listed for a choice. Saving again stays an explicit step.
        const latest = await getPermit(id);
        const savedForm = permitDetailToForm(latest);
        const result = mergeAfterConflict(base, form, savedForm);
        setForm(result.merged);
        setBase(savedForm);
        setConflicts(result.conflicts);
        setRevision(latest.permit.draftRevision);
        setConflict(true);
      }
      throw error;
    }
  };

  /** The submit error for one field, shown under it. */
  const fieldError = (id: string) =>
    errors.find((e) => e.href === `#${id}`)?.message;

  /** The person's choice for one value both people changed. */
  const chooseConflict = (item: FieldConflict, keep: "saved" | "yours") => {
    edit((current) => resolveConflict(current, item, keep));
    setConflicts((current) => current.filter((c) => c.key !== item.key));
  };
  const FIELD_LABELS: Record<string, string> = {
    permitTypeId: "Permit type",
    title: "Title",
    workScope: "Work scope",
    emergencyPhone: "Emergency phone",
    emergencyContactName: "Emergency contact",
    siteId: "Site",
    workLocationId: "Work location",
    exactSpot: "Exact spot",
    assetIds: "Assets",
    recordedCrew: "Recorded crew",
    plantId: "Plant",
    departmentId: "Department",
    locationId: "Location",
    workstationId: "Workstation",
    machineryId: "Equipment",
    plannedStartAt: "Planned start",
    plannedEndAt: "Planned end",
    hazards: "Hazards",
    ppe: "PPE",
    lototoRequired: "LOTOTO required",
    lototo: "LOTOTO plans",
    gasTestingRequired: "Gas testing required",
    gasTesting: "Gas tests",
    siteNotes: "Notes",
    executors: "Executors and crew",
    viewers: "Viewers",
    safetyOfficers: "Safety officers",
    safetyApprovalComment: "Safety Approval comments",
    safetyApprovalSignedName: "Safety Approval signed name",
  };
  const conflictLabel = (key: string) => {
    const [kind, a] = key.split(":");
    if (kind === "field") return FIELD_LABELS[a] ?? a;
    return "Form";
  };
  const describeValue = (value: unknown): string => {
    if (value === undefined || value === null || value === "") return "empty";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value))
      return value.length === 0
        ? "none"
        : typeof value[0] === "string"
          ? value.join(", ")
          : `${value.length} item${value.length === 1 ? "" : "s"}`;
    if (typeof value === "object")
      return (value as { name?: string }).name ?? JSON.stringify(value);
    const text = String(value);
    const named = [
      ...permitTypes,
      ...plants,
      ...departments,
      ...locations,
      ...workstations,
      ...machinery,
    ].find((row) => row.id === text);
    return (
      named?.name ??
      (text === "yes"
        ? "Yes"
        : text === "no"
          ? "No"
          : text === "na"
            ? "N/A"
            : text)
    );
  };

  const signerName =
    authProfile?.displayName?.trim() ||
    [authProfile?.firstName, authProfile?.lastName].filter(Boolean).join(" ") ||
    authProfile?.username ||
    "";
  const [initiatorSignedName, setInitiatorSignedName] = useState<string | null>(
    null,
  );
  const initiatorName = initiatorSignedName ?? signerName;

  useEffect(() => {
    if (mode !== "create" || permitId) return;
    let cancelled = false;
    permitTemplatesApi
      .list()
      .then((rows) => {
        if (cancelled) return;
        setPublishedTemplates(
          rows
            .filter((row) => row.status === "published")
            .sort((a, b) => a.name.localeCompare(b.name)),
        );
      })
      .catch(() => {
        if (!cancelled) setPublishedTemplates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, permitId]);

  const recentPermits = [...visiblePermits]
    // Drafts, cancelled and rejected permits make poor templates.
    .filter(
      (p) => !["draft", "cancelled", "rejected", "deferred"].includes(p.status),
    )
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, 4);

  /** Prefill from an earlier permit so repeat work isn't typed again; dates are left for the new job. */
  const startFrom = async (sourceId: string) => {
    setIsSaving(true);
    setApiError(null);
    try {
      const source = await getPermit(sourceId);
      const copy = permitDetailToForm(source);
      // Answers already stored on the earlier permit stay there. This draft starts without them.
      const next = {
        ...copy,
        plannedStartAt: "",
        plannedEndAt: "",
        formResponses: {},
        safetyApprovalComment: "",
        safetyApprovalSignedName: "",
        receiverSiteVisited: false,
        executorSiteVisited: false,
        safetyOfficerSiteVisited: false,
        currentStep: 0,
      };
      placeSelectionRef.current = `${next.workLocationId}|${[...next.assetIds].sort().join(",")}`;
      isolationDefaultRef.current = new Map();
      setPpeManualOff([]);
      setPpeManualOn([]);
      setLocationQuery("");
      setAssetQuery("");
      setGasNotice(null);
      setPrefillOpen(null);
      edit(next);
      setPrefillNote(
        `Copied from ${source.permit.reference ?? source.permit.title}. Check the scope and title, and set the dates.`,
      );
      toast("Draft created from permit successfully");
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : "That permit could not be copied. Fill in the form instead.";
      setApiError(msg);
      toast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  };

  /** Copy a published template onto this unsaved permit. A later place change still refills safety. */
  const startFromTemplate = async (templateId: string) => {
    setIsSaving(true);
    setApiError(null);
    try {
      const template = await permitTemplatesApi.get(templateId);
      let siteId = "";
      if (template.workLocationId) {
        try {
          siteId = (await placeApi.getWorkLocation(template.workLocationId))
            .siteId;
        } catch {
          siteId = "";
        }
      }
      const roles = authProfile?.roles?.length ? authProfile.roles : userRoles;
      const next = lototoCrewWithOperator(
        applyCreatePeopleDefaults(
          formFromPermitTemplate(template, siteId || form.siteId),
          {
            userId: authProfile?.id ?? "",
            roles,
            safetyOfficerRequired,
            allowReceiverAsOperator: template.allowReceiverAsOperator === true,
          },
        ),
      );
      if (
        next.safetyOfficers.some((officer) => officer.workforceUserId.trim()) ||
        (safetyOfficerRequired && (authProfile?.id ?? "").trim())
      ) {
        officerDefaulted.current = true;
      }
      const self = emergencyContacts.find(
        (contact) => contact.id === authProfile?.id,
      );
      if (self) {
        next.emergencyContactName = self.name;
        next.emergencyPhone = self.phone;
        emergencyDefaulted.current = true;
      }
      placeSelectionRef.current = `${next.workLocationId}|${[...next.assetIds].sort().join(",")}`;
      setSourcePermitTemplateId(template.id);
      setTemplateSafetyOfficerIds(template.safetyOfficerIds ?? []);
      isolationDefaultRef.current = new Map();
      setPpeManualOff([]);
      setPpeManualOn([]);
      setLocationQuery("");
      setAssetQuery("");
      setGasNotice(null);
      setPrefillOpen(null);
      edit(next);
      setPrefillNote(
        `Using ${template.name}. Set the title, the work description, the exact spot, and the dates.`,
      );
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : "That template could not be used. Fill in the form instead.";
      setApiError(msg);
      toast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const isReadOnly = !isEditablePermitStatus(status);
  const isResubmit = status === "deferred" || status === "rejected";
  const canSubmit = canRoleSubmitPermit(userRoles);
  const isExecutor = shouldSaveExecutorPayload(userRoles);
  const privilegedEditor = hasAnyRole(userRoles, [
    "tenant-owner",
    "tenant-admin",
    "platform-admin",
  ]);
  const assignedExecutor = form.executors.some(
    (row) => row.workforceUserId && row.workforceUserId === authProfile?.id,
  );
  const primaryExecutorId =
    form.executors.find((e) => e.isPrimary)?.workforceUserId ||
    form.executors[0]?.workforceUserId ||
    "";
  const hasSafetyOfficer = needsSafetyApproval(form);
  const draftPeople = {
    receiverId:
      receiverId ?? (mode === "create" ? (authProfile?.id ?? null) : null),
    operatorId: primaryExecutorId || null,
    safetyOfficerId:
      form.safetyOfficers.find((row) => row.workforceUserId)?.workforceUserId ??
      null,
    hasSafetyOfficer,
  };
  const coveredStages = stagesHeldBySamePerson(draftHolder, draftPeople);
  const nextHold = nextDistinctHandoff(draftHolder, draftPeople);
  const returnHold = returnDistinctHandoff(draftHolder, draftPeople);
  const effectiveHeldBy =
    draftHeldBy ?? receiverId ?? (mode === "create" ? authProfile?.id : null);
  const isCurrentHolder =
    Boolean(authProfile?.id && effectiveHeldBy === authProfile.id) ||
    privilegedEditor;
  const samePersonSteps = coveredStages.flatMap((stage) =>
    stepsEditableForHolder(stage),
  );
  const editable = (step: number) => {
    if (isReadOnly) return false;
    if (privilegedEditor) return true;
    if (isCurrentHolder && samePersonSteps.includes(step)) return true;
    if (!stepsEditableForHolder(draftHolder).includes(step)) return false;
    if (draftHolder === "operator") return assignedExecutor;
    if (draftHolder === "safety_officer")
      return hasAnyRole(userRoles, ["safety-officer"]);
    return canRoleEditWizardStep(userRoles, step);
  };
  const soAssignable =
    !isReadOnly &&
    hasAnyRole(userRoles, [
      "permit-receiver",
      "permit-operator",
      "permit-approver",
      "tenant-owner",
      "tenant-admin",
      "platform-admin",
    ]);
  const safetyEditable =
    editable(5) &&
    Boolean(authProfile?.id) &&
    (hasAnyRole(userRoles, [
      "tenant-owner",
      "tenant-admin",
      "platform-admin",
    ]) ||
      form.safetyOfficers.some(
        (row) => row.workforceUserId === authProfile?.id,
      ));
  const missing: Record<PermitEditorSectionId, string[]> = {
    work: validateStep(prefilled, 0),
    place: validateStep(prefilled, 1),
    site: validateStep(prefilled, 2, machinery),
    crew: validateStep(prefilled, 3),
    safety: validateStep(prefilled, 5),
    review: [],
  };
  const handoffAtEndOfSiteAssessment =
    active !== "site" ||
    siteSafetyStep === SITE_SAFETY_STEPS[SITE_SAFETY_STEPS.length - 1].id;
  const coveredReady =
    (!coveredStages.includes("receiver") ||
      missing.work.length + missing.place.length === 0) &&
    (!coveredStages.includes("operator") ||
      missing.site.length + missing.crew.length === 0) &&
    (!coveredStages.includes("safety_officer") || missing.safety.length === 0);
  const handoffStage =
    (["safety_officer", "operator", "receiver"] as const).find((stage) =>
      coveredStages.includes(stage),
    ) ?? null;
  const showHandoff =
    isEditablePermitStatus(status) &&
    Boolean(nextHold) &&
    isCurrentHolder &&
    handoffAtEndOfSiteAssessment &&
    handoffStage !== null &&
    handoffSectionFor(handoffStage) === active &&
    coveredReady;
  const showReturn =
    isEditablePermitStatus(status) &&
    Boolean(returnHold) &&
    isCurrentHolder &&
    (returnSectionFor(draftHolder) === active ||
      (handoffStage !== null && handoffSectionFor(handoffStage) === active));
  const canReviewSubmit =
    canSubmit &&
    isCurrentHolder &&
    coveredStages.includes("ready_for_review") &&
    nextHold === null;

  // Leaving with unsaved changes asks first: tab close and in-app links alike.
  useLeaveGuard(dirty);

  const visibleSections = editorSectionsFor(prefilled);
  const reviewSections = visibleSections.filter(
    (section) => section.id !== "review",
  );
  const activeIndex = Math.max(
    0,
    visibleSections.findIndex((section) => section.id === active),
  );
  useEffect(() => {
    if (active === "safety" && !needsSafetyApproval(form)) {
      setActive("review");
    }
  }, [active, form.safetyOfficers]);
  const goTo = (id: PermitEditorSectionId) => {
    setActive(id);
    // Always walk Site Safety from Hazards — no smart-skip to Verification.
    if (id === "site") {
      setSiteSafetyStep("hazards");
    }
    const step = PERMIT_EDITOR_SECTIONS.find((section) => section.id === id)!
      .steps[0];
    setForm((current) => ({ ...current, currentStep: step }));
    window.scrollTo({ top: 0 });
  };
  const sectionEditable = (id: PermitEditorSectionId) =>
    id === "review" ||
    editable(
      PERMIT_EDITOR_SECTIONS.find((section) => section.id === id)!.steps[0],
    );
  const errorsFor = (id: PermitEditorSectionId) =>
    missing[id].map((message) => ({
      message,
      section: id,
      href: `#${ERROR_FIELDS[message] ?? `section-${id}`}`,
    }));
  useEffect(() => {
    if (!apiError?.includes("listed more than once")) return;
    if (!duplicateGasName(form.gasTesting)) {
      setApiError(null);
    }
  }, [apiError, form.gasTesting]);
  /** Next checks only this step, and only when this person fills it in. */
  const handleNext = () => {
    if (active === "site" && siteSafetyStep === "gas") {
      const duplicate = duplicateGasName(form.gasTesting);
      if (duplicate) {
        setApiError(`Gas test ${duplicate} is listed more than once`);
        return;
      }
      setApiError((current) =>
        current?.includes("listed more than once") ? null : current,
      );
    }
    if (active === "site") {
      const safetyIndex = SITE_SAFETY_STEPS.findIndex(
        (step) => step.id === siteSafetyStep,
      );
      if (safetyIndex < SITE_SAFETY_STEPS.length - 1) {
        setSiteSafetyStep(SITE_SAFETY_STEPS[safetyIndex + 1].id);
        setErrors([]);
        return;
      }
      // Leaving Site Safety via Next: completeness is enforced at handoff/submit, not here.
      setErrors([]);
      goTo(visibleSections[activeIndex + 1].id);
      return;
    }
    const stepErrors = sectionEditable(active) ? errorsFor(active) : [];
    setErrors(stepErrors);
    if (stepErrors.length) {
      requestAnimationFrame(() =>
        document.getElementById("validation-summary")?.focus(),
      );
      return;
    }
    goTo(visibleSections[activeIndex + 1].id);
  };
  const handleBack = () => {
    if (active === "site") {
      const safetyIndex = SITE_SAFETY_STEPS.findIndex(
        (step) => step.id === siteSafetyStep,
      );
      if (safetyIndex > 0) {
        setSiteSafetyStep(SITE_SAFETY_STEPS[safetyIndex - 1].id);
        setErrors([]);
        return;
      }
    }
    goTo(visibleSections[activeIndex - 1].id);
  };

  const applyHandoffDetail = (detail: PermitDetail, message: string) => {
    setRevision(detail.permit.draftRevision);
    setDraftHolder(parseDraftHolder(detail.permit.draftHolder));
    setDraftHeldBy(
      detail.permit.draftHeldBy ?? detail.permit.createdBy ?? null,
    );
    setReturnReason(detail.permit.draftReturnReason ?? "");
    setShowReturnForm(false);
    setReturnReasonDraft("");
    setHandoffNotice(message);
    setDirty(false);
  };

  const holderSectionsComplete = () => coveredReady;

  const handleHandoff = async () => {
    if (!nextHold) return;
    const stepErrors = holderSectionsComplete()
      ? []
      : [
          ...(coveredStages.includes("receiver")
            ? [...errorsFor("work"), ...errorsFor("place")]
            : []),
          ...(coveredStages.includes("operator")
            ? [...errorsFor("site"), ...errorsFor("crew")]
            : []),
          ...(coveredStages.includes("safety_officer")
            ? errorsFor("safety")
            : []),
        ];
    setErrors(stepErrors);
    if (stepErrors.length) {
      requestAnimationFrame(() =>
        document.getElementById("validation-summary")?.focus(),
      );
      return;
    }
    const label = handoffButtonLabel(nextHold);
    const nextName =
      nextHold === "operator"
        ? personName(primaryExecutorId)
        : nextHold === "safety_officer"
          ? "the assigned safety officer"
          : "the permit receiver";
    if (
      !(await confirmAction(
        `${label}? ${nextName} will be notified. Your sections will lock.`,
      ))
    ) {
      return;
    }
    setIsSaving(true);
    setApiError(null);
    try {
      const saved = await persistDraft();
      const result = await handoffPermitDraft(saved.id, {
        to: nextHold,
        expectedRevision: saved.revision,
      });
      applyHandoffDetail(
        result,
        `Your part is done. ${nextName} has been notified.`,
      );
      toast("Draft handed over");
      if (nextHold === "operator") {
        setSiteSafetyStep("hazards");
        setActive("site");
      } else if (nextHold === "safety_officer") {
        setActive("safety");
      } else {
        setActive("review");
      }
    } catch (error) {
      if (error instanceof ApiError) {
        const details = Array.isArray(error.details)
          ? error.details.filter(
              (detail): detail is string => typeof detail === "string",
            )
          : [];
        const fullMsg = [
          error.message,
          ...details.map((detail) => `- ${detail}`),
        ].join("\n");
        setApiError(fullMsg);
        toast(error.message, "error");
      } else {
        setApiError("Could not hand over the draft");
        toast("Could not hand over the draft", "error");
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleReturnDraft = async () => {
    if (!returnHold) return;
    const reason = returnReasonDraft.trim();
    if (!reason) {
      setApiError("Why return is required");
      return;
    }
    setIsSaving(true);
    setApiError(null);
    try {
      if (dirty) {
        await persistDraft();
      }
      const result = await returnPermitDraft(permitId!, revision, reason);
      applyHandoffDetail(
        result,
        `Draft returned. ${holderStageLabel(parseDraftHolder(result.permit.draftHolder))} holds it now.`,
      );
      toast("Draft returned");
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : "Could not return the draft";
      setApiError(msg);
      toast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!form.permitTypeId.trim()) {
      setApiError("Permit type is required");
      toast("Permit type is required", "error");
      return;
    }
    if (!form.title.trim()) {
      setApiError("Title is required");
      toast("Title is required", "error");
      return;
    }
    const titleErr = validateTitle(form.title, "Title");
    if (titleErr) {
      setApiError(titleErr);
      toast(titleErr, "error");
      return;
    }
    setIsSaving(true);
    setApiError(null);
    setSaveState("saving");
    try {
      await persistDraft();
      setDirty(false);
      setSaveState("saved");
      toast(
        isExecutor
          ? "Preparation saved successfully"
          : "Draft saved successfully",
      );
    } catch (error) {
      setSaveState("error");
      const msg =
        error instanceof ApiError ? error.message : "Failed to save draft";
      setApiError(msg);
      toast(msg, "error");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSubmit = async () => {
    const allErrors = visibleSections.flatMap((section) =>
      errorsFor(section.id),
    );
    setErrors(allErrors);
    if (allErrors.length > 0) {
      // Open the first step with something to fix; the summary links to the rest.
      setActive(allErrors[0].section);
      requestAnimationFrame(() =>
        document.getElementById("validation-summary")?.focus(),
      );
      return;
    }
    if (
      safetyOfficerRequired &&
      !form.safetyOfficers.some((officer) => officer.workforceUserId.trim())
    ) {
      setErrors([
        {
          message: "At least one safety officer is required",
          section: "crew",
          href: "#safety-officers",
        },
      ]);
      setActive("crew");
      return;
    }
    if (!initiatorName.trim()) {
      setApiError("Type your name before submitting.");
      return;
    }
    const nameErr = validateName(initiatorName, "Your name");
    if (nameErr) {
      setApiError(nameErr);
      return;
    }
    if (
      !(await confirmAction(
        isResubmit
          ? "Resubmit this permit for approval?"
          : "Submit this permit for approval?",
      ))
    ) {
      return;
    }

    setIsSubmitting(true);
    setApiError(null);
    try {
      // Always save the current edits first; submit only after that save succeeded, at its revision.
      const saved = await persistDraft();
      setDirty(false);
      const result = await submitPermit(
        saved.id,
        saved.revision,
        initiatorName.trim(),
      );
      setStatus(result.permit.status);
      toast(
        isResubmit ? "Permit resubmitted" : "Permit submitted for approval",
      );
      router.push(`/permits/${saved.id}`);
    } catch (error) {
      if (error instanceof ApiError && Array.isArray(error.details)) {
        setErrors((error.details as string[]).map((message) => ({ message })));
      }
      const msg =
        error instanceof ApiError ? error.message : "Failed to submit permit";
      setApiError(msg);
      toast(msg, "error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleUpload = async (file: File) => {
    if (!permitId) {
      setApiError("Save the draft before uploading attachments");
      return;
    }

    setApiError(null);
    try {
      const uploaded = await uploadPermitAttachment(permitId, file);
      setAttachments((current) => [...current, uploaded]);
      toast("Attachment uploaded");
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : "Failed to upload attachment";
      setApiError(msg);
      toast(msg, "error");
    }
  };

  const handleRemoveAttachment = async (attachmentId: string) => {
    if (!permitId) {
      return;
    }

    try {
      await removePermitAttachment(permitId, attachmentId);
      setAttachments((current) =>
        current.filter((item) => item.id !== attachmentId),
      );
      toast("Attachment removed");
    } catch (error) {
      const msg =
        error instanceof ApiError
          ? error.message
          : "Failed to remove attachment";
      setApiError(msg);
      toast(msg, "error");
    }
  };

  const personName = (id: string) => {
    if (authProfile && id === authProfile.id) {
      const selfDisplayName =
        authProfile.displayName?.trim() ||
        [authProfile.firstName, authProfile.lastName]
          .filter(Boolean)
          .join(" ") ||
        authProfile.username;
      return `${selfDisplayName} (you)`;
    }
    return (
      executorOptions.find((o) => o.id === id)?.name ??
      (id ? "Person no longer available" : "")
    );
  };
  const showDraftMeta =
    status === "draft" || status === "deferred" || status === "rejected";
  const heldByName = effectiveHeldBy
    ? personName(effectiveHeldBy)
    : holderStageLabel(draftHolder);
  const heldByRole = holderStageLabel(draftHolder);
  const activeWorkStages = coveredStages.filter(
    (stage) => stage !== "ready_for_review",
  );
  const heldByWorkSummary =
    activeWorkStages.length > 1
      ? `${activeWorkStages.map((stage) => holderNextWork(stage)).join(", ")}.${nextHold ? "" : " Submit when these are complete."}`
      : `${holderNextWork(draftHolder)}.`;
  const hasActionableHoldNotice = Boolean(
    returnReason.trim() || handoffNotice || (gasNotice && gasNotice.length > 0),
  );
  function toggleHazardDetails(key: string) {
    setOpenHazardKeys((current) =>
      current.includes(key)
        ? current.filter((item) => item !== key)
        : [...current, key],
    );
  }
  const hazardRows = form.hazards.filter((h) => h.hazardCategoryId);
  const customHazardCount = form.hazards.filter(
    (row) => !row.hazardCategoryId && row.customName?.trim(),
  ).length;
  const permitSafetyControls = hazardRows.flatMap((hazard) => {
    const catalogue = hazards.find((row) => row.id === hazard.hazardCategoryId);
    return permitControlLines(
      catalogue?.controls,
      hazard.extraControls,
      hazard.omittedControls,
    ).map((control) => ({
      hazard: catalogue?.name ?? "Hazard",
      control,
    }));
  });
  const permitSafetyRisks = hazardRows.flatMap((hazard) => {
    const catalogue = hazards.find((row) => row.id === hazard.hazardCategoryId);
    const lines = [
      ...catalogueLinesForPermit(catalogue?.risks, hazard.omittedRisks),
      ...(hazard.extraRisks ?? []),
    ]
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.map((risk) => ({ hazard: catalogue?.name ?? "Hazard", risk }));
  });
  const permitTypeCode = permitTypes.find(
    (type) => type.id === form.permitTypeId,
  )?.code;
  const selectedWorkLocation = workLocations.find(
    (row) => row.id === form.workLocationId,
  );
  const selectedHazardIds = new Set(hazardRows.map((h) => h.hazardCategoryId));
  const hazardPlan = placeHazardPlan({
    hazards,
    locations: workLocations,
    assets: siteAssets,
    workLocationId: form.workLocationId,
    assetIds: form.assetIds,
    permitTypeCode,
  });
  const lototoPlan = placeLototoPlan({
    location: selectedWorkLocation,
    assets: siteAssets,
    assetIds: form.assetIds,
  });
  const defaultLototoIds = new Set(lototoPlan.procedureIds);
  const offeredHazards = hazards.filter(
    (hazard) =>
      hazardPlan.listedIds.has(hazard.id) || selectedHazardIds.has(hazard.id),
  );
  const ppeRows = form.ppe.filter((p) => p.ppeCatalogueId);
  const crewRows = form.executors.filter((e) =>
    (e.workforceUserId ?? "").trim(),
  );
  const saveLabel = isExecutor ? "Save preparation" : "Save draft";
  const rolesForLocks = authRoles.length > 0 ? authRoles : userRoles;
  const siteSafetyMode = effectiveSiteSafetyEditMode(
    siteSafetyEditModeSetting,
    rolesForLocks,
  );
  const baselineHazardIds = hazardPlan.defaultOn;
  const baselinePpeIds = linkedPpeIds(hazardPlan.defaultOn, hazards);
  const baselineGasIds = new Set(gasBaselines.keys());
  const placeGasIds = new Set(
    placeGasDefaults.map((row) => row.gasTestingCatalogueId),
  );

  const placeEditable = editable(1);
  const siteEditable = editable(2);
  const templateLocked =
    Boolean(sourcePermitTemplateId) && siteSafetyMode !== "none";
  const siteDetailsEditable = siteEditable && !templateLocked;
  const customHazardReady =
    customHazardDraft.name.trim().length > 0 &&
    customHazardDraft.risks.some((line) => line.trim()) &&
    customHazardDraft.controls.some((line) => line.trim());

  function addCustomHazard(askOrganisation: boolean) {
    if (!customHazardReady) return;
    const customKey = crypto.randomUUID();
    edit((current) => ({
      ...current,
      hazards: [
        ...current.hazards,
        {
          hazardCategoryId: "",
          customKey,
          customName: customHazardDraft.name.trim(),
          customDescription: customHazardDraft.description.trim(),
          catalogueRequest: askOrganisation ? "pending" : "none",
          extraRisks: customHazardDraft.risks
            .map((line) => line.trim())
            .filter(Boolean),
          extraConsequences: customHazardDraft.consequences
            .map((line) => line.trim())
            .filter(Boolean),
          extraControls: customHazardDraft.controls
            .map((line) => line.trim())
            .filter(Boolean),
          omittedConsequences: [],
          omittedRisks: [],
          omittedControls: [],
        },
      ],
    }));
    setCustomHazardDraft({
      name: "",
      description: "",
      risks: [""],
      consequences: [""],
      controls: [""],
    });
    setCustomHazardOpen(false);
  }
  const crewEditable = editable(3);

  return (
    <div className="flex flex-col gap-5 px-4 pb-28 sm:px-8">
      <PageHeader
        back={
          permitId
            ? { href: `/permits/${permitId}`, label: "Back to permit" }
            : { href: "/permits", label: "Permits" }
        }
        title={
          mode === "create"
            ? "Create permit"
            : isResubmit
              ? "Revise and resubmit permit"
              : "Edit draft permit"
        }
        description={
          isExecutor
            ? "Add the site details, crew and form answers. The job issuer submits."
            : "Describe the work and set the place, time and executor. Submit once the executor has added the site details."
        }
        actions={
          showDraftMeta ? (
            <div className="flex max-w-md flex-wrap items-center justify-end gap-2">
              <PermitStatusBadge status={status} />
              <p className="text-sm text-muted-foreground">
                Held by {heldByName} · {holderNextWork(draftHolder)}
              </p>
            </div>
          ) : undefined
        }
      />

      <div className="grid min-w-0 gap-5 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
        <nav
          aria-label="Permit steps"
          className="min-w-0 lg:sticky lg:top-24 lg:self-start"
        >
          <div className="mb-2 flex items-center justify-between lg:block">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Permit setup
            </p>
            <p className="text-xs text-muted-foreground lg:mt-1">
              Step {activeIndex + 1} of {visibleSections.length}
            </p>
          </div>
          <ol className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:gap-1 lg:overflow-visible lg:rounded-xl lg:border lg:border-border lg:bg-card lg:p-2">
            {visibleSections.map((section, index) => {
              const left = missing[section.id].length;
              const current = section.id === active;
              const complete = !left && section.id !== "review";
              return (
                <li
                  key={section.id}
                  className="w-40 shrink-0 lg:w-auto lg:shrink"
                >
                  <button
                    type="button"
                    aria-current={current ? "step" : undefined}
                    onClick={() => goTo(section.id)}
                    className={cn(
                      "group flex h-13 min-h-13 w-full items-center gap-2.5 rounded-lg border px-3 text-left text-xs transition-colors lg:border-transparent lg:text-sm",
                      current
                        ? "border-primary bg-primary text-primary-foreground shadow-sm lg:border-primary"
                        : "border-border bg-card hover:bg-muted lg:bg-transparent",
                    )}
                  >
                    <span
                      className={cn(
                        "grid size-6 shrink-0 place-items-center rounded-full font-mono text-[10px]",
                        current
                          ? "bg-primary-foreground/15 text-primary-foreground"
                          : complete
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {complete ? (
                        <Check className="size-3.5" aria-hidden />
                      ) : (
                        String(index + 1).padStart(2, "0")
                      )}
                    </span>
                    <span className="line-clamp-2 min-w-0 whitespace-normal font-semibold leading-tight lg:flex-1">
                      {section.label}
                    </span>
                    {left ? (
                      <span
                        className={cn(
                          "hidden text-[11px] lg:inline",
                          current
                            ? "text-primary-foreground/80"
                            : "text-amber-700",
                        )}
                      >
                        {left} to do
                      </span>
                    ) : null}
                    {complete ? (
                      <span className="hidden text-[10px] font-medium text-emerald-800 lg:inline">
                        Ready
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="mt-3 hidden rounded-lg border border-border bg-muted/50 p-3 text-xs leading-5 text-muted-foreground lg:block">
            <p className="font-semibold text-foreground">
              Drafts are not authorization
            </p>
            <p>
              Work must not start until the permit is approved and site controls
              are verified.
            </p>
          </div>
        </nav>
        <div className="grid min-w-0 content-start gap-5">
          {showDraftMeta && hasActionableHoldNotice ? (
            <div
              className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm"
              role="status"
            >
              {returnReason.trim() ? (
                <p>Why return: {returnReason.trim()}</p>
              ) : null}
              {handoffNotice ? (
                <p
                  className={cn(
                    returnReason.trim() && "mt-1",
                    "font-medium text-(--status-success)",
                  )}
                >
                  {handoffNotice}
                </p>
              ) : null}
              {gasNotice && gasNotice.length > 0 ? (
                <div
                  className={cn(
                    (returnReason.trim() || handoffNotice) && "mt-2",
                  )}
                >
                  <p className="font-medium">Gas tests were recalculated.</p>
                  <ul className="mt-1 list-disc pl-5">
                    {gasNotice.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          ) : null}

          {active === "work" &&
          mode === "create" &&
          !permitId &&
          editable(0) &&
          (publishedTemplates.length > 0 || recentPermits.length > 0) ? (
            <div className="rounded-xl border border-border bg-card px-4 py-2">
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                {publishedTemplates.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={prefillOpen === "template"}
                    onClick={() =>
                      setPrefillOpen((open) =>
                        open === "template" ? null : "template",
                      )
                    }
                    className={cn(
                      "min-h-11 text-left text-sm font-semibold",
                      prefillOpen === "template" && "text-primary",
                    )}
                  >
                    Use a template
                  </button>
                ) : null}
                {recentPermits.length > 0 ? (
                  <button
                    type="button"
                    aria-expanded={prefillOpen === "previous"}
                    onClick={() =>
                      setPrefillOpen((open) =>
                        open === "previous" ? null : "previous",
                      )
                    }
                    className={cn(
                      "min-h-11 text-left text-sm font-semibold",
                      prefillOpen === "previous" && "text-primary",
                    )}
                  >
                    Use a previous permit
                  </button>
                ) : null}
              </div>
              {prefillOpen === "template" ? (
                <div className="mt-2 grid max-h-80 gap-2 overflow-y-auto">
                  <p className="text-sm text-muted-foreground">
                    Copies the permit type, place, assets, site safety,
                    operator, safety officers and crew. Title, description,
                    exact spot, dates and signatures stay empty.
                  </p>
                  {publishedTemplates.map((template) => {
                    const typeName = permitTypes.find(
                      (type) => type.id === template.permitTypeId,
                    )?.name;
                    return (
                      <button
                        key={template.id}
                        type="button"
                        disabled={isSaving}
                        onClick={() => void startFromTemplate(template.id)}
                        className="flex w-full min-h-11 items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                      >
                        <Copy
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="min-w-0 flex-1 truncate">
                          {template.code
                            ? `${template.name} (${template.code})`
                            : template.name}
                        </span>
                        {typeName ? (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {typeName}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {prefillOpen === "previous" ? (
                <div className="mt-2">
                  <p className="text-sm text-muted-foreground">
                    Copies the type, scope, place, crew and site controls.
                    Dates, form answers and signatures start empty.
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {recentPermits.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        disabled={isSaving}
                        onClick={() => void startFrom(p.id)}
                        className="flex max-w-full items-center gap-2 rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50"
                      >
                        <Copy
                          className="size-3.5 shrink-0 text-muted-foreground"
                          aria-hidden
                        />
                        <span className="truncate">{p.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatRelative(p.createdAt)}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          {prefillNote ? (
            <p
              role="status"
              className="text-sm font-medium text-(--status-success)"
            >
              {prefillNote}
            </p>
          ) : null}

          <ValidationSummary
            errors={errors}
            onGo={(error) => error.section && setActive(error.section)}
          />
          {apiError ? (
            <div
              role="alert"
              className="whitespace-pre-line rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {apiError}
              {conflict ? (
                <div className="mt-2 grid gap-3 text-foreground">
                  <p>
                    Another person saved this permit after you opened it. Their
                    changes to other fields are now in the form below, and yours
                    are kept.
                    {conflicts.length
                      ? ` You both changed ${conflicts.length === 1 ? "one value" : `${conflicts.length} values`}: choose which to keep, then ${saveLabel.toLowerCase()} again.`
                      : ` ${saveLabel} again to save the combined permit.`}{" "}
                    Submit stays unavailable until then.
                  </p>
                  {conflicts.length ? (
                    <ul
                      className="grid gap-2"
                      aria-label="Values you both changed"
                    >
                      {conflicts.map((item) => (
                        <li
                          key={item.key}
                          className="grid gap-2 rounded-lg border border-border bg-card p-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                        >
                          <div className="grid gap-0.5">
                            <p className="font-medium">
                              {conflictLabel(item.key)}
                            </p>
                            <p className="text-muted-foreground">
                              Saved:{" "}
                              <span className="text-foreground">
                                {describeValue(item.saved)}
                              </span>
                            </p>
                            <p className="text-muted-foreground">
                              Yours:{" "}
                              <span className="text-foreground">
                                {describeValue(item.yours)}
                              </span>
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => chooseConflict(item, "yours")}
                            >
                              Keep mine
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => chooseConflict(item, "saved")}
                            >
                              Use saved
                            </Button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          {active === "work" ? (
            <EditorSection
              id="work"
              title="Work"
              owner="Permit receiver"
              editable={editable(0)}
              left={missing.work.length}
              note={
                !editable(0)
                  ? "Read-only until the current holder returns the draft."
                  : undefined
              }
            >
              <FormField
                label="Title"
                htmlFor="title"
                error={fieldError("title")}
              >
                <input
                  id="title"
                  className={fieldClassName}
                  placeholder="Title of the permit, e.g. Replace pump seal"
                  value={form.title}
                  disabled={!editable(0)}
                  onChange={(e) => {
                    const val = e.target.value;
                    edit((current) => ({ ...current, title: val }));
                    if (fieldError("title")) {
                      const err = val.trim()
                        ? validateTitle(val, "Title")
                        : "Title is required";
                      setErrors((prev) => {
                        const filtered = prev.filter(
                          (item) => item.href !== "#title",
                        );
                        return err
                          ? [
                              ...filtered,
                              { message: err, section: "work", href: "#title" },
                            ]
                          : filtered;
                      });
                    }
                  }}
                  onBlur={() => {
                    if (form.title?.trim()) {
                      const err = validateTitle(form.title, "Title");
                      if (err) {
                        setErrors((prev) => [
                          ...prev.filter((e) => e.href !== "#title"),
                          { message: err, section: "work", href: "#title" },
                        ]);
                      }
                    }
                  }}
                />
              </FormField>
              <div className="grid gap-2">
                <p id="permit-type-label" className="text-sm font-medium">
                  Permit type
                </p>
                {masterDataLoading ? (
                  <p className="text-sm text-muted-foreground">
                    Loading permit types…
                  </p>
                ) : permitTypes.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No permit types yet. An administrator adds them under
                    Organisation, Permit types.
                  </p>
                ) : (
                  <div
                    role="radiogroup"
                    aria-labelledby="permit-type-label"
                    className="grid gap-x-8 sm:grid-cols-2"
                  >
                    {permitTypes.map((type) => {
                      const selected = form.permitTypeId === type.id;
                      return (
                        <label
                          key={type.id}
                          className={cn(
                            "flex min-h-12 cursor-pointer items-center gap-3 border-b border-border px-2 py-2.5 text-sm transition-colors hover:bg-muted/60 focus-within:bg-muted/60 has-disabled:cursor-not-allowed has-disabled:opacity-60",
                            selected && "bg-primary/5 font-semibold",
                          )}
                        >
                          <input
                            type="radio"
                            name="permitTypeId"
                            value={type.id}
                            checked={selected}
                            disabled={!editable(0) || templateLocked}
                            onChange={() => {
                              const plan = placeHazardPlan({
                                hazards,
                                locations: workLocations,
                                assets: siteAssets,
                                workLocationId: form.workLocationId,
                                assetIds: form.assetIds,
                                permitTypeCode: type.code,
                              });
                              const kept = form.hazards.filter((row) => {
                                if (!row.hazardCategoryId) return true;
                                if (plan.defaultOn.has(row.hazardCategoryId))
                                  return true;
                                const catalogue = hazards.find(
                                  (hazard) =>
                                    hazard.id === row.hazardCategoryId,
                                );
                                return hazardFitsPermitType(
                                  catalogue?.permitTypeCodes,
                                  type.code,
                                );
                              });
                              edit({
                                ...form,
                                permitTypeId: type.id,
                                hazards: kept.length
                                  ? kept
                                  : [emptyPermitHazard()],
                              });
                            }}
                            className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          />
                          <span
                            aria-hidden
                            className="size-2.5 shrink-0 rounded-full bg-border"
                            style={
                              type.color
                                ? { backgroundColor: type.color }
                                : undefined
                            }
                          />
                          <span className="min-w-0 flex-1">{type.name}</span>
                          {type.code ? (
                            <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">
                              {type.code}
                            </span>
                          ) : null}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
              <FormField
                label="Work scope"
                htmlFor="workScope"
                hint="What will be done and how."
              >
                <textarea
                  id="workScope"
                  className={`${fieldClassName} min-h-24 py-2`}
                  placeholder="What will be done and how, e.g. Isolate, drain and replace the seal"
                  value={form.workScope}
                  disabled={!editable(0)}
                  onChange={(e) => {
                    const workScope = e.target.value;
                    edit((current) => ({ ...current, workScope }));
                  }}
                />
              </FormField>
              <FormField
                label="Emergency phone"
                htmlFor="emergencyPhone"
                error={
                  fieldError("emergencyPhone") ||
                  fieldError("emergencyContactName")
                }
                hint="Optional. Who to call if something goes wrong on this job."
              >
                {editable(0) ? (
                  <>
                    <AppSelect
                      id="emergencyPhone"
                      className={fieldClassName}
                      value={
                        emergencyOther
                          ? OTHER_PERSON
                          : !form.emergencyPhone.trim() &&
                              !form.emergencyContactName.trim()
                            ? ""
                            : (emergencyContacts.find(
                                (contact) =>
                                  contact.id !== OTHER_PERSON &&
                                  contact.phone ===
                                    form.emergencyPhone.trim() &&
                                  contact.name ===
                                    form.emergencyContactName.trim(),
                              )?.id ?? OTHER_PERSON)
                      }
                      onChange={(event) => {
                        const value = event.target.value;
                        setEmergencyOther(value === OTHER_PERSON);
                        if (!value || value === OTHER_PERSON) {
                          edit({
                            ...form,
                            emergencyContactName: "",
                            emergencyPhone: "",
                          });
                          setErrors((prev) =>
                            prev.filter(
                              (item) =>
                                item.href !== "#emergencyPhone" &&
                                item.href !== "#emergencyContactName",
                            ),
                          );
                          return;
                        }
                        const contact = emergencyContacts.find(
                          (row) => row.id === value,
                        );
                        if (!contact) return;
                        edit({
                          ...form,
                          emergencyContactName: contact.name,
                          emergencyPhone: contact.phone,
                        });
                      }}
                    >
                      <option value="">Select a number</option>
                      {emergencyContacts.map((contact) => (
                        <option key={contact.id} value={contact.id}>
                          {contact.name} · {contact.phone}
                        </option>
                      ))}
                      <option value={OTHER_PERSON}>Others</option>
                    </AppSelect>
                    {emergencyOther ||
                    ((form.emergencyPhone.trim() ||
                      form.emergencyContactName.trim()) &&
                      !emergencyContacts.some(
                        (contact) =>
                          contact.phone === form.emergencyPhone.trim() &&
                          contact.name === form.emergencyContactName.trim(),
                      )) ? (
                      <div className="mt-3 grid gap-3">
                        <FormField
                          label="Name"
                          htmlFor="emergencyContactName"
                          error={fieldError("emergencyContactName")}
                        >
                          <input
                            id="emergencyContactName"
                            className={fieldClassName}
                            placeholder="Emergency contact name, e.g. John Doe"
                            value={form.emergencyContactName}
                            onChange={(event) =>
                              edit({
                                ...form,
                                emergencyContactName: event.target.value,
                              })
                            }
                            onBlur={() => {
                              const err = form.emergencyContactName.trim()
                                ? validateName(
                                    form.emergencyContactName,
                                    "Name",
                                  )
                                : null;
                              setErrors((prev) => {
                                const filtered = prev.filter(
                                  (item) =>
                                    item.href !== "#emergencyContactName",
                                );
                                return err
                                  ? [
                                      ...filtered,
                                      {
                                        message: err,
                                        section: "work",
                                        href: "#emergencyContactName",
                                      },
                                    ]
                                  : filtered;
                              });
                            }}
                          />
                        </FormField>
                        <FormField
                          label="Phone number"
                          htmlFor="emergencyOtherPhone"
                          error={fieldError("emergencyPhone")}
                        >
                          <PhoneInput
                            value={form.emergencyPhone}
                            onChange={(emergencyPhone) => {
                              edit({ ...form, emergencyPhone });
                              const err = emergencyPhone.trim()
                                ? validateEmergencyPhone(emergencyPhone)
                                : null;
                              setErrors((prev) => {
                                const filtered = prev.filter(
                                  (item) => item.href !== "#emergencyPhone",
                                );
                                return err
                                  ? [
                                      ...filtered,
                                      {
                                        message: err,
                                        section: "work",
                                        href: "#emergencyPhone",
                                      },
                                    ]
                                  : filtered;
                              });
                            }}
                          />
                        </FormField>
                      </div>
                    ) : form.emergencyPhone.trim() ? (
                      <p className="mt-2 text-sm text-muted-foreground">
                        {form.emergencyContactName.trim()
                          ? `${form.emergencyContactName.trim()} · `
                          : ""}
                        {form.emergencyPhone.trim()}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <p className="text-sm">
                    {form.emergencyContactName.trim() ||
                    form.emergencyPhone.trim()
                      ? [
                          form.emergencyContactName.trim(),
                          form.emergencyPhone.trim(),
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : "Not provided"}
                  </p>
                )}
              </FormField>
              <div className="grid gap-3">
                <h3 className="text-sm font-semibold">
                  Attachments (optional)
                </h3>
                <FileUploadField
                  id="permit-attachment"
                  label="Add attachment"
                  hint={
                    permitId
                      ? "Supporting documents, photos, or drawings"
                      : `${saveLabel} first, then add attachments.`
                  }
                  disabled={isReadOnly || isUploadingAttachment || !permitId}
                  value={pendingAttachment}
                  onChange={(file) => {
                    setPendingAttachment(file);
                    if (file) {
                      void (async () => {
                        setIsUploadingAttachment(true);
                        setApiError(null);
                        try {
                          await handleUpload(file);
                          setPendingAttachment(null);
                        } finally {
                          setIsUploadingAttachment(false);
                        }
                      })();
                    }
                  }}
                />
                {attachments.length ? (
                  <ul className="grid gap-2 text-sm">
                    {attachments.map((attachment) => (
                      <li
                        key={attachment.id}
                        className="flex items-center justify-between rounded-lg border border-border px-3 py-2"
                      >
                        <span>
                          {attachment.fileName} (
                          {Math.round(attachment.fileSize / 1024)} KB)
                        </span>
                        {status === "draft" ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-11"
                            onClick={() =>
                              void handleRemoveAttachment(attachment.id)
                            }
                          >
                            Remove
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            </EditorSection>
          ) : null}

          {active === "place" ? (
            <EditorSection
              id="place"
              title="Place and schedule"
              owner="Permit receiver"
              editable={placeEditable}
              left={missing.place.length}
              note={
                !placeEditable
                  ? "Read-only until the current holder returns the draft."
                  : undefined
              }
            >
              <div className="grid gap-4 md:grid-cols-2">
                {sites.length > 1 ? (
                  <>
                    <FormField
                      label="Site"
                      htmlFor="siteId"
                      error={fieldError("siteId")}
                      required
                    >
                      <MasterDataSelect
                        id="siteId"
                        value={form.siteId}
                        options={sites}
                        disabled={!placeEditable || templateLocked}
                        placeholder="Select site"
                        onChange={(siteId) => {
                          setAssetQuery("");
                          edit((current) => ({
                            ...current,
                            siteId,
                            workLocationId: "",
                            assetIds: [],
                            gasReady: false,
                            gasTesting: [],
                          }));
                        }}
                      />
                    </FormField>
                    <FormField
                      label="Exact spot"
                      htmlFor="exactSpot"
                      hint="Optional. A spot inside the work location."
                    >
                      <input
                        id="exactSpot"
                        className={fieldClassName}
                        placeholder="A spot inside the work location, e.g. north side of the pump skid"
                        value={form.exactSpot}
                        disabled={!placeEditable}
                        onChange={(e) =>
                          edit((current) => ({
                            ...current,
                            exactSpot: e.target.value,
                          }))
                        }
                      />
                    </FormField>
                  </>
                ) : null}
                <div
                  id="workLocationId"
                  className="md:col-span-2 grid gap-2 scroll-mt-20"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <label
                      className="text-sm font-semibold"
                      htmlFor="work-location-search"
                    >
                      Work location <span className="text-destructive">*</span>
                    </label>
                    <div className="relative w-full sm:w-72">
                      <Search
                        aria-hidden
                        className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"
                      />
                      <input
                        id="work-location-search"
                        className={cn(fieldClassName, "h-7 pl-8")}
                        value={locationQuery}
                        disabled={!placeEditable || !form.siteId}
                        placeholder={
                          form.siteId
                            ? "Search the location path"
                            : sites.length > 1
                              ? "Select a site first"
                              : "Loading sites…"
                        }
                        onChange={(e) => setLocationQuery(e.target.value)}
                      />
                    </div>
                  </div>
                  {form.workLocationId ? (
                    <p
                      aria-live="polite"
                      className="flex min-h-10 items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 text-sm font-medium"
                    >
                      <Check
                        aria-hidden
                        className="size-4 shrink-0 text-primary"
                      />
                      <span className="text-muted-foreground">Selected:</span>
                      <span className="min-w-0 truncate">
                        {selectedWorkLocation?.pathText ||
                          selectedWorkLocation?.name ||
                          "Selected work location"}
                      </span>
                    </p>
                  ) : null}
                  <div
                    className={cn(
                      "max-h-48 overflow-y-auto rounded-md border border-border",
                      fieldError("workLocationId") && "border-destructive",
                    )}
                  >
                    {workLocations
                      .filter(
                        (row) =>
                          !locationQuery.trim() ||
                          `${row.pathText} ${row.name}`
                            .toLowerCase()
                            .includes(locationQuery.trim().toLowerCase()),
                      )
                      .map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          disabled={!placeEditable || templateLocked}
                          aria-pressed={form.workLocationId === row.id}
                          className={cn(
                            "flex min-h-11 w-full items-center justify-between gap-3 border-b border-border px-3 py-2 text-left text-sm last:border-b-0 hover:bg-muted",
                            form.workLocationId === row.id &&
                              "bg-primary/10 font-semibold text-foreground ring-1 ring-inset ring-primary/50",
                          )}
                          onClick={() => {
                            setAssetQuery("");
                            edit((current) => ({
                              ...current,
                              workLocationId: row.id,
                              assetIds: [],
                              gasReady: false,
                              gasTesting: [],
                              gasTestingRequired: false,
                            }));
                          }}
                        >
                          <span>{row.pathText || row.name}</span>
                          {form.workLocationId === row.id ? (
                            <Check
                              className="size-4 shrink-0 text-primary"
                              aria-label="Selected"
                            />
                          ) : null}
                        </button>
                      ))}
                  </div>
                  {fieldError("workLocationId") ? (
                    <p className="text-sm text-destructive">
                      {fieldError("workLocationId")}
                    </p>
                  ) : null}
                </div>
                <AssetPicker
                  className="md:col-span-2"
                  searchId="permit-asset-search"
                  locationId={form.workLocationId}
                  assets={siteAssets}
                  locationNames={Object.fromEntries(
                    workLocations.map((row) => [
                      row.id,
                      row.pathText || row.name,
                    ]),
                  )}
                  selectedIds={form.assetIds}
                  query={assetQuery}
                  onQueryChange={setAssetQuery}
                  disabled={!placeEditable || templateLocked}
                  error={fieldError("assetIds")}
                  onToggle={(assetId) =>
                    edit((current) => ({
                      ...current,
                      assetIds: current.assetIds.includes(assetId)
                        ? current.assetIds.filter((id) => id !== assetId)
                        : [...current.assetIds, assetId],
                      gasReady: false,
                    }))
                  }
                />
                <FormField
                  label="Primary Operator"
                  htmlFor="primary-executor"
                  error={fieldError("primary-executor")}
                  required
                  hint="Permit operators only. They fill Site safety and Crew, then run the work."
                >
                  <PersonSelect
                    id="primary-executor"
                    value={
                      form.executors.find((e) => e.isPrimary)
                        ?.workforceUserId ?? ""
                    }
                    disabled={!placeEditable || masterDataLoading}
                    options={executorOptions}
                    placeholder="Select Operator"
                    internalGroupLabel="Internal — Operators"
                    onChange={(workforceUserId) => {
                      edit((current) => ({
                        ...current,
                        executors: [
                          { workforceUserId, isPrimary: true },
                          ...current.executors
                            .filter(
                              (e) =>
                                !e.isPrimary &&
                                e.workforceUserId &&
                                e.workforceUserId !== workforceUserId,
                            )
                            .map((e) => ({ ...e, isPrimary: false })),
                        ],
                        lototo: current.lototo.map((item) =>
                          item.frozenAt ||
                          (item.crew ?? []).some((row) =>
                            row.workforceUserId.trim(),
                          )
                            ? item
                            : {
                                ...item,
                                crew: workforceUserId
                                  ? [{ workforceUserId }]
                                  : [],
                              },
                        ),
                      }));
                    }}
                  />
                </FormField>
              </div>
              <div className="grid gap-3">
                {placeEditable ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">When</span>
                    {schedulePresets().map((preset) => (
                      <button
                        key={preset.label}
                        type="button"
                        aria-pressed={
                          form.plannedStartAt === preset.start &&
                          form.plannedEndAt === preset.end
                        }
                        onClick={() =>
                          edit((current) => ({
                            ...current,
                            plannedStartAt: preset.start,
                            plannedEndAt: preset.end,
                          }))
                        }
                        className="min-h-11 rounded-full border border-input bg-input-fill px-3.5 text-sm hover:bg-muted aria-pressed:border-2 aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:font-semibold"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="grid gap-4 md:grid-cols-2">
                  <FormField
                    label="Planned start"
                    htmlFor="plannedStartAt"
                    error={fieldError("plannedStartAt")}
                    required
                  >
                    <PlannedDateTimeField
                      id="plannedStartAt"
                      value={form.plannedStartAt}
                      disabled={!placeEditable}
                      onChange={(plannedStartAt) =>
                        edit((current) => ({
                          ...current,
                          plannedStartAt,
                          plannedEndAt: current.plannedEndAt
                            ? ensureEndAfterStart(
                                plannedStartAt,
                                current.plannedEndAt,
                              )
                            : current.plannedEndAt,
                        }))
                      }
                    />
                  </FormField>
                  <FormField
                    label="Planned end"
                    htmlFor="plannedEndAt"
                    error={fieldError("plannedEndAt")}
                    hint={
                      form.plannedStartAt
                        ? "Must be after planned start"
                        : undefined
                    }
                    required
                  >
                    <PlannedDateTimeField
                      id="plannedEndAt"
                      value={form.plannedEndAt}
                      minValue={form.plannedStartAt || undefined}
                      disabled={!placeEditable || !form.plannedStartAt}
                      onChange={(plannedEndAt) =>
                        edit({ ...form, plannedEndAt })
                      }
                    />
                  </FormField>
                </div>
              </div>
              <details
                className="rounded-lg border border-border px-3 py-2"
                open={form.viewers.length > 0 || undefined}
              >
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
                  Viewers (optional)
                  {form.viewers.length ? `: ${form.viewers.length}` : ""}
                </summary>
                <div className="mt-3 grid gap-3">
                  {form.viewers.map((viewer, index) => (
                    <div
                      key={`viewer-${index}`}
                      className="flex items-center gap-2"
                    >
                      <PersonSelect
                        id={`viewer-${index}`}
                        value={viewer.workforceUserId}
                        disabled={!placeEditable || masterDataLoading}
                        options={viewerOptions.filter(
                          (person) =>
                            person.id === viewer.workforceUserId ||
                            !form.viewers.some(
                              (v) => v.workforceUserId === person.id,
                            ),
                        )}
                        placeholder={
                          viewerOptions.length
                            ? "Select a person"
                            : "No people in this organisation yet"
                        }
                        internalGroupLabel="People in this organisation"
                        onChange={(workforceUserId) => {
                          const viewers = [...form.viewers];
                          viewers[index] = { workforceUserId };
                          edit({ ...form, viewers });
                        }}
                      />
                      <RemoveRowButton
                        label="Remove viewer"
                        disabled={!placeEditable}
                        onClick={() =>
                          edit({
                            ...form,
                            viewers: form.viewers.filter((_, i) => i !== index),
                          })
                        }
                      />
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 justify-self-start"
                    disabled={!placeEditable}
                    onClick={() =>
                      edit({
                        ...form,
                        viewers: [...form.viewers, { workforceUserId: "" }],
                      })
                    }
                  >
                    Add viewer
                  </Button>
                </div>
              </details>
            </EditorSection>
          ) : null}

          {active === "site" ? (
            <EditorSection
              id="site"
              title="Site safety"
              owner="Permit operator"
              editable={siteEditable}
              left={missing.site.length}
              note={
                !siteEditable
                  ? "Read-only until the operator holds the draft (or returns it)."
                  : "Complete each safety area. Hazard-linked risks and controls stay with their hazard."
              }
            >
              <div className="grid gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      Safety assessment
                    </p>
                  </div>
                  <p
                    className="text-xs text-muted-foreground"
                    aria-live="polite"
                  >
                    Step{" "}
                    {SITE_SAFETY_STEPS.findIndex(
                      (step) => step.id === siteSafetyStep,
                    ) + 1}{" "}
                    of {SITE_SAFETY_STEPS.length}
                    {" · "}
                    {hazardRows.length + customHazardCount} hazard
                    {hazardRows.length + customHazardCount === 1 ? "" : "s"} ·{" "}
                    {ppeRows.length} PPE item{ppeRows.length === 1 ? "" : "s"}
                    {form.lototoRequired ? " · LOTOTO required" : ""}
                    {form.gasTestingRequired ? " · Gas test required" : ""}
                  </p>
                </div>
                <nav
                  aria-label="Site safety sections"
                  className="flex gap-1 overflow-x-auto border-b border-border"
                >
                  {SITE_SAFETY_STEPS.map((step, index) => {
                    const selected = siteSafetyStep === step.id;
                    return (
                      <button
                        key={step.id}
                        type="button"
                        aria-current={selected ? "step" : undefined}
                        aria-label={`${step.label}, step ${index + 1} of ${SITE_SAFETY_STEPS.length}`}
                        onClick={() => setSiteSafetyStep(step.id)}
                        className={cn(
                          "relative flex min-h-9 shrink-0 items-center gap-1.5 px-2.5 text-xs font-medium transition-colors after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-transparent sm:px-3 sm:text-sm",
                          selected
                            ? "text-primary after:bg-primary"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        <span
                          className={cn(
                            "font-mono text-[10px]",
                            selected
                              ? "text-primary"
                              : "text-muted-foreground/70",
                          )}
                        >
                          {String(index + 1).padStart(2, "0")}
                        </span>
                        <span className="min-w-0">{step.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              {siteSafetyStep === "hazards" ? (
                <div className="grid gap-2">
                  <ChipPicker
                    label="Hazards"
                    options={offeredHazards.map((hazard) => ({
                      id: hazard.id,
                      name: hazard.name,
                      hint: originLabel(hazardPlan.origin.get(hazard.id)),
                    }))}
                    selected={hazardRows.map((h) => h.hazardCategoryId)}
                    disabled={!siteDetailsEditable || masterDataLoading}
                    selectionStyle="row"
                    optionDisabled={(hazardCategoryId, selected) =>
                      !canToggleHazard(
                        siteSafetyMode,
                        hazardCategoryId,
                        selected,
                        baselineHazardIds,
                      )
                    }
                    empty={
                      form.permitTypeId
                        ? "No hazards for this permit type, work location, or selected assets."
                        : undefined
                    }
                    onToggle={(hazardCategoryId) => {
                      void (async () => {
                        const selected = form.hazards.some(
                          (row) => row.hazardCategoryId === hazardCategoryId,
                        );
                        if (
                          !canToggleHazard(
                            siteSafetyMode,
                            hazardCategoryId,
                            selected,
                            baselineHazardIds,
                          )
                        )
                          return;
                        if (
                          selected &&
                          hazardPlan.defaultOn.has(hazardCategoryId)
                        ) {
                          const where =
                            hazardPlan.origin.get(hazardCategoryId) === "asset"
                              ? "a selected asset"
                              : "the selected work location";
                          if (
                            !(await confirmAction(
                              `This hazard is configured for ${where}. Turning it off matters for this permit. Turn it off?`,
                            ))
                          )
                            return;
                        }
                        const rows = form.hazards.filter(
                          (row) => row.hazardCategoryId,
                        );
                        const custom = form.hazards.filter(
                          (row) =>
                            !row.hazardCategoryId && row.customName?.trim(),
                        );
                        const nextRows = selected
                          ? rows.filter(
                              (row) =>
                                row.hazardCategoryId !== hazardCategoryId,
                            )
                          : [...rows, emptyPermitHazard(hazardCategoryId)];
                        const nextIds = nextRows.map(
                          (row) => row.hazardCategoryId,
                        );
                        const linked = linkedPpeIds(nextIds, hazards);
                        const added = new Set(
                          hazards.find((row) => row.id === hazardCategoryId)
                            ?.ppeIds ?? [],
                        );
                        const nextOn = selected
                          ? ppeManualOn.filter((id) => linked.has(id))
                          : ppeManualOn;
                        const nextOff = selected
                          ? ppeManualOff
                          : ppeManualOff.filter((id) => !added.has(id));
                        setPpeManualOn(nextOn);
                        setPpeManualOff(nextOff);
                        const combined = [...nextRows, ...custom];
                        edit((current) => ({
                          ...current,
                          hazards:
                            combined.length > 0
                              ? combined
                              : [emptyPermitHazard()],
                          ppe: ppeForHazards({
                            hazardIds: nextIds,
                            hazards,
                            manualOff: nextOff,
                            manualOn: nextOn,
                            previous: current.ppe,
                          }),
                        }));
                      })();
                    }}
                  />
                  {hazardRows.map((hazard) => {
                    const catalogue = hazards.find(
                      (h) => h.id === hazard.hazardCategoryId,
                    );
                    const name = catalogue?.name ?? "Hazard no longer offered";
                    const hazardDetailsLocked =
                      !siteDetailsEditable ||
                      isConfiguredHazardLocked(
                        siteSafetyMode,
                        hazard.hazardCategoryId,
                        baselineHazardIds,
                      );
                    const detailsOpen = openHazardKeys.includes(
                      hazard.hazardCategoryId,
                    );
                    return (
                      <div
                        key={hazard.hazardCategoryId}
                        className="grid gap-3 rounded-xl border border-border p-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <p className="text-sm font-medium">{name}</p>
                            <p className="text-xs text-muted-foreground">
                              {catalogue?.category || "Uncategorised"}
                              {catalogue?.severity
                                ? ` · ${catalogue.severity}`
                                : ""}
                            </p>
                            {catalogue?.description ? (
                              <p className="mt-1 whitespace-pre-wrap text-sm">
                                {catalogue.description}
                              </p>
                            ) : null}
                            {originLabel(
                              hazardPlan.origin.get(hazard.hazardCategoryId),
                            ) ? (
                              <p className="mt-1 text-xs text-muted-foreground">
                                {originLabel(
                                  hazardPlan.origin.get(
                                    hazard.hazardCategoryId,
                                  ),
                                )}
                              </p>
                            ) : null}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            aria-expanded={detailsOpen}
                            onClick={() =>
                              toggleHazardDetails(hazard.hazardCategoryId)
                            }
                          >
                            <ChevronDown
                              className={`size-4 transition-transform ${detailsOpen ? "rotate-180" : ""}`}
                              aria-hidden
                            />
                            {detailsOpen ? "Hide" : "View"}
                          </Button>
                        </div>
                        {detailsOpen ? (
                          <>
                            <ConfiguredList
                              title="Risks"
                              empty="No risks configured for this hazard."
                              items={catalogue?.risks ?? []}
                              omitted={hazard.omittedRisks ?? []}
                              extras={hazard.extraRisks ?? []}
                              disabled={hazardDetailsLocked}
                              onOmit={(omittedRisks) =>
                                edit((current) => ({
                                  ...current,
                                  hazards: current.hazards.map((h) =>
                                    h.hazardCategoryId ===
                                    hazard.hazardCategoryId
                                      ? { ...h, omittedRisks }
                                      : h,
                                  ),
                                }))
                              }
                              onExtrasChange={(extraRisks) =>
                                edit((current) => ({
                                  ...current,
                                  hazards: current.hazards.map((h) =>
                                    h.hazardCategoryId ===
                                    hazard.hazardCategoryId
                                      ? { ...h, extraRisks }
                                      : h,
                                  ),
                                }))
                              }
                            />
                            <ConfiguredList
                              title="Consequences"
                              empty="No consequences configured for this hazard."
                              items={catalogue?.consequences ?? []}
                              omitted={hazard.omittedConsequences ?? []}
                              extras={hazard.extraConsequences ?? []}
                              disabled={hazardDetailsLocked}
                              onOmit={(omittedConsequences) =>
                                edit((current) => ({
                                  ...current,
                                  hazards: current.hazards.map((h) =>
                                    h.hazardCategoryId ===
                                    hazard.hazardCategoryId
                                      ? { ...h, omittedConsequences }
                                      : h,
                                  ),
                                }))
                              }
                              onExtrasChange={(extraConsequences) =>
                                edit((current) => ({
                                  ...current,
                                  hazards: current.hazards.map((h) =>
                                    h.hazardCategoryId ===
                                    hazard.hazardCategoryId
                                      ? { ...h, extraConsequences }
                                      : h,
                                  ),
                                }))
                              }
                            />
                            <ConfiguredList
                              title="Safety / controls"
                              empty="No controls configured for this hazard."
                              items={catalogue?.controls ?? []}
                              omitted={hazard.omittedControls ?? []}
                              extras={hazard.extraControls ?? []}
                              disabled={hazardDetailsLocked}
                              onOmit={(omittedControls) =>
                                edit((current) => ({
                                  ...current,
                                  hazards: current.hazards.map((h) =>
                                    h.hazardCategoryId ===
                                    hazard.hazardCategoryId
                                      ? { ...h, omittedControls }
                                      : h,
                                  ),
                                }))
                              }
                              onExtrasChange={(extraControls) =>
                                edit((current) => ({
                                  ...current,
                                  hazards: current.hazards.map((h) =>
                                    h.hazardCategoryId ===
                                    hazard.hazardCategoryId
                                      ? { ...h, extraControls }
                                      : h,
                                  ),
                                }))
                              }
                            />
                          </>
                        ) : null}
                      </div>
                    );
                  })}
                  {form.hazards
                    .filter((hazard) => hazard.customName?.trim())
                    .map((hazard) => {
                      const detailsOpen = openHazardKeys.includes(
                        hazard.customKey ?? "",
                      );
                      return (
                        <div
                          key={hazard.customKey}
                          className="grid gap-3 rounded-xl border border-border p-4"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="text-sm font-medium">
                                {hazard.customName}
                              </p>
                              <p className="text-xs text-muted-foreground">
                                Uncategorised
                              </p>
                              {hazard.customDescription?.trim() ? (
                                <p className="mt-1 whitespace-pre-wrap text-sm">
                                  {hazard.customDescription}
                                </p>
                              ) : null}
                              <p className="mt-1 text-xs text-muted-foreground">
                                Added for this permit
                                {hazard.catalogueRequest === "pending"
                                  ? " · Sent for the organisation hazard list"
                                  : ""}
                                {hazard.catalogueRequest === "approved"
                                  ? " · On the organisation hazard list"
                                  : ""}
                                {hazard.catalogueRequest === "rejected"
                                  ? " · Stays on this permit only"
                                  : ""}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                aria-expanded={detailsOpen}
                                onClick={() =>
                                  toggleHazardDetails(hazard.customKey ?? "")
                                }
                              >
                                <ChevronDown
                                  className={`size-4 transition-transform ${detailsOpen ? "rotate-180" : ""}`}
                                  aria-hidden
                                />
                                {detailsOpen ? "Hide" : "View"}
                              </Button>
                              {siteDetailsEditable &&
                              canAddCustomHazard(siteSafetyMode) ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() =>
                                    edit((current) => ({
                                      ...current,
                                      hazards: current.hazards.filter(
                                        (row) =>
                                          row.customKey !== hazard.customKey,
                                      ),
                                    }))
                                  }
                                >
                                  Remove
                                </Button>
                              ) : null}
                            </div>
                          </div>
                          {detailsOpen ? (
                            <>
                              <ConfiguredList
                                title="Risks"
                                empty="No risks configured for this hazard."
                                items={[]}
                                extras={hazard.extraRisks}
                                disabled={!siteDetailsEditable}
                                onExtrasChange={(extraRisks) =>
                                  edit((current) => ({
                                    ...current,
                                    hazards: current.hazards.map((row) =>
                                      row.customKey === hazard.customKey
                                        ? { ...row, extraRisks }
                                        : row,
                                    ),
                                  }))
                                }
                              />
                              <ConfiguredList
                                title="Consequences"
                                empty="No consequences configured for this hazard."
                                items={[]}
                                extras={hazard.extraConsequences}
                                disabled={!siteDetailsEditable}
                                onExtrasChange={(extraConsequences) =>
                                  edit((current) => ({
                                    ...current,
                                    hazards: current.hazards.map((row) =>
                                      row.customKey === hazard.customKey
                                        ? { ...row, extraConsequences }
                                        : row,
                                    ),
                                  }))
                                }
                              />
                              <ConfiguredList
                                title="Safety / controls"
                                empty="No controls configured for this hazard."
                                items={[]}
                                extras={hazard.extraControls}
                                disabled={!siteDetailsEditable}
                                onExtrasChange={(extraControls) =>
                                  edit((current) => ({
                                    ...current,
                                    hazards: current.hazards.map((row) =>
                                      row.customKey === hazard.customKey
                                        ? { ...row, extraControls }
                                        : row,
                                    ),
                                  }))
                                }
                              />
                            </>
                          ) : null}
                        </div>
                      );
                    })}
                  {siteDetailsEditable && canAddCustomHazard(siteSafetyMode) ? (
                    customHazardOpen ? (
                      <div className="grid gap-3 rounded-xl border border-border p-4">
                        <FormField label="Name" htmlFor="custom-hazard-name">
                          <input
                            id="custom-hazard-name"
                            className={fieldClassName}
                            placeholder="Hazard name, e.g. Oxygen deficiency"
                            value={customHazardDraft.name}
                            onChange={(event) =>
                              setCustomHazardDraft((current) => ({
                                ...current,
                                name: event.target.value,
                              }))
                            }
                          />
                        </FormField>
                        <FormField
                          label="Description"
                          htmlFor="custom-hazard-description"
                          hint="Optional"
                        >
                          <textarea
                            id="custom-hazard-description"
                            className={fieldClassName}
                            rows={2}
                            placeholder="What the hazard is and how it arises"
                            value={customHazardDraft.description}
                            onChange={(event) =>
                              setCustomHazardDraft((current) => ({
                                ...current,
                                description: event.target.value,
                              }))
                            }
                          />
                        </FormField>
                        <ExtraStringList
                          label="Risks"
                          values={customHazardDraft.risks}
                          disabled={false}
                          onChange={(risks) =>
                            setCustomHazardDraft((current) => ({
                              ...current,
                              risks,
                            }))
                          }
                        />
                        <ExtraStringList
                          label="Consequences"
                          values={customHazardDraft.consequences}
                          disabled={false}
                          onChange={(consequences) =>
                            setCustomHazardDraft((current) => ({
                              ...current,
                              consequences,
                            }))
                          }
                        />
                        <ExtraStringList
                          label="Controls"
                          values={customHazardDraft.controls}
                          disabled={false}
                          onChange={(controls) =>
                            setCustomHazardDraft((current) => ({
                              ...current,
                              controls,
                            }))
                          }
                        />
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            disabled={!customHazardReady}
                            onClick={() => addCustomHazard(false)}
                          >
                            Add to this permit only
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            disabled={!customHazardReady}
                            onClick={() => addCustomHazard(true)}
                          >
                            Add to this permit and ask the organisation
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => setCustomHazardOpen(false)}
                          >
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setCustomHazardOpen(true)}
                      >
                        Add a hazard for this permit
                      </Button>
                    )
                  ) : null}
                </div>
              ) : null}

              {siteSafetyStep === "ppe" ? (
                <div className="grid gap-2">
                  <ChipPicker
                    label="PPE"
                    options={ppeItems.map((item) => ({
                      id: item.id,
                      name: item.code
                        ? `${item.name} (${item.code})`
                        : item.name,
                    }))}
                    selected={ppeRows.map((p) => p.ppeCatalogueId)}
                    disabled={!siteEditable || masterDataLoading}
                    selectionStyle="row"
                    optionDisabled={(ppeCatalogueId, selected) =>
                      templateLocked ||
                      !canTogglePpe(
                        siteSafetyMode,
                        ppeCatalogueId,
                        selected,
                        baselinePpeIds,
                      )
                    }
                    quantityFor={(ppeCatalogueId) =>
                      ppeRows.find((p) => p.ppeCatalogueId === ppeCatalogueId)
                        ?.quantity
                    }
                    onQuantityChange={(ppeCatalogueId, quantity) =>
                      edit((current) => ({
                        ...current,
                        ppe: current.ppe.map((p) =>
                          p.ppeCatalogueId === ppeCatalogueId
                            ? { ...p, quantity }
                            : p,
                        ),
                      }))
                    }
                    onToggle={(ppeCatalogueId) => {
                      void (async () => {
                        const rows = form.ppe.filter(
                          (row) => row.ppeCatalogueId,
                        );
                        const on = rows.some(
                          (row) => row.ppeCatalogueId === ppeCatalogueId,
                        );
                        if (
                          templateLocked ||
                          !canTogglePpe(
                            siteSafetyMode,
                            ppeCatalogueId,
                            on,
                            baselinePpeIds,
                          )
                        )
                          return;
                        const linked = linkedPpeIds(
                          form.hazards
                            .map((row) => row.hazardCategoryId)
                            .filter(Boolean),
                          hazards,
                        );
                        if (on && linked.has(ppeCatalogueId)) {
                          if (
                            !(await confirmAction(
                              "This PPE is required by a hazard that is on for this permit. Turning it off matters. Turn it off?",
                            ))
                          )
                            return;
                        }
                        const nextOff = on
                          ? linked.has(ppeCatalogueId)
                            ? [...new Set([...ppeManualOff, ppeCatalogueId])]
                            : ppeManualOff
                          : ppeManualOff.filter((id) => id !== ppeCatalogueId);
                        const nextOn = on
                          ? ppeManualOn.filter((id) => id !== ppeCatalogueId)
                          : linked.has(ppeCatalogueId)
                            ? ppeManualOn
                            : [...ppeManualOn, ppeCatalogueId];
                        setPpeManualOff(nextOff);
                        setPpeManualOn(nextOn);
                        edit((current) => ({
                          ...current,
                          ppe: on
                            ? rows.filter(
                                (row) => row.ppeCatalogueId !== ppeCatalogueId,
                              )
                            : [...rows, { ppeCatalogueId, quantity: 1 }],
                        }));
                      })();
                    }}
                  />
                </div>
              ) : null}

              {siteSafetyStep === "lototo" ? (
                <div id="lototo" className="grid gap-4">
                  <label className={safetyParameterClassName}>
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      checked={form.lototoRequired}
                      disabled={
                        !siteDetailsEditable ||
                        !form.workLocationId ||
                        !canToggleLototoRequired(
                          siteSafetyMode,
                          lototoPlan.required,
                          form.lototoRequired,
                        )
                      }
                      onChange={(event) => {
                        const nextRequired = event.target.checked;
                        void (async () => {
                          if (
                            !canToggleLototoRequired(
                              siteSafetyMode,
                              lototoPlan.required,
                              form.lototoRequired,
                            )
                          )
                            return;
                          if (!nextRequired && lototoPlan.required) {
                            if (
                              !(await confirmAction(
                                "LOTOTO is configured for the selected work location or assets. Turning it off matters for this permit. Turn it off?",
                              ))
                            ) {
                              return;
                            }
                          }
                          edit((current) => ({
                            ...current,
                            lototoRequired: nextRequired,
                            lototo: nextRequired
                              ? current.lototo.length ||
                                machineryLototo.length !== 1
                                ? current.lototo
                                : [
                                    emptyPermitLototo(
                                      machineryLototo[0].id,
                                      current.executors.find(
                                        (row) => row.isPrimary,
                                      )?.workforceUserId ||
                                        current.executors[0]?.workforceUserId,
                                    ),
                                  ]
                              : [],
                          }));
                        })();
                      }}
                    />
                    LOTOTO required
                    {!form.workLocationId && siteDetailsEditable ? (
                      <span className="text-sm font-normal text-muted-foreground">
                        (choose a work location first)
                      </span>
                    ) : null}
                  </label>
                  {siteDetailsEditable &&
                  !form.lototoRequired &&
                  lototoPlan.required ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 justify-self-start"
                      onClick={() =>
                        edit((current) => {
                          const operatorId =
                            current.executors.find((row) => row.isPrimary)
                              ?.workforceUserId ||
                            current.executors[0]?.workforceUserId;
                          return {
                            ...current,
                            lototoRequired: true,
                            lototo: lototoPlan.procedureIds.map((procedureId) =>
                              emptyPermitLototo(procedureId, operatorId),
                            ),
                          };
                        })
                      }
                    >
                      Restore configured LOTOTO
                    </Button>
                  ) : null}
                  {fieldError("lototo") ? (
                    <p className="text-sm text-destructive">
                      {fieldError("lototo")}
                    </p>
                  ) : null}
                  {form.lototoRequired ? (
                    <div className="grid gap-3">
                      {machineryLototo.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          {form.assetIds.length > 0
                            ? "This location and the selected assets have no LOTOTO plan yet."
                            : "This location has no LOTOTO plan yet."}{" "}
                          <a
                            href="/lototo/procedures"
                            target="_blank"
                            rel="noreferrer"
                            className="font-medium text-(--act-do) underline underline-offset-2"
                          >
                            Create one in a new tab
                          </a>
                          , then{" "}
                          <button
                            type="button"
                            className="font-medium underline underline-offset-2"
                            onClick={() => {
                              const jobs: Promise<LototoProcedureListItem[]>[] =
                                [];
                              if (form.workLocationId)
                                jobs.push(
                                  listLototoProcedures({
                                    workLocationId: form.workLocationId,
                                    published: true,
                                  }).catch(() => []),
                                );
                              for (const assetId of form.assetIds)
                                jobs.push(
                                  listLototoProcedures({
                                    assetId,
                                    published: true,
                                  }).catch(() => []),
                                );
                              void Promise.all(jobs)
                                .then((groups) => {
                                  const byId = new Map<
                                    string,
                                    LototoProcedureListItem
                                  >();
                                  for (const row of groups.flat())
                                    byId.set(row.id, row);
                                  setMachineryLototo([...byId.values()]);
                                })
                                .catch(() => setMachineryLototo([]));
                            }}
                          >
                            refresh the list
                          </button>
                          .
                        </p>
                      ) : (
                        <div className="grid gap-4">
                          {form.lototo.map((item, index) => (
                            <LototoAttachFields
                              key={`${item.procedureId}-${index}`}
                              item={item}
                              index={index}
                              procedures={machineryLototo}
                              people={executorOptions}
                              permitTitle={form.title}
                              disabled={!siteEditable || Boolean(item.frozenAt)}
                              procedureLocked={
                                templateLocked ||
                                (Boolean(item.procedureId) &&
                                  !canChangeLototoProcedureChoice(
                                    siteSafetyMode,
                                    item.procedureId,
                                    defaultLototoIds,
                                  ))
                              }
                              takenProcedureIds={form.lototo
                                .map((row) => row.procedureId)
                                .filter((id): id is string =>
                                  Boolean(id?.trim()),
                                )}
                              onChange={(next) =>
                                edit((current) => ({
                                  ...current,
                                  lototo: current.lototo.map((row, i) =>
                                    i === index ? next : row,
                                  ),
                                }))
                              }
                              onRemove={() => {
                                void (async () => {
                                  if (
                                    item.procedureId &&
                                    !canToggleLototoProcedure(
                                      siteSafetyMode,
                                      item.procedureId,
                                      true,
                                      defaultLototoIds,
                                    )
                                  ) {
                                    return;
                                  }
                                  if (
                                    item.procedureId &&
                                    defaultLototoIds.has(item.procedureId)
                                  ) {
                                    if (
                                      !(await confirmAction(
                                        "This LOTOTO procedure is configured for the selected work location or assets. Removing it matters for this permit. Remove it?",
                                      ))
                                    ) {
                                      return;
                                    }
                                  }
                                  edit((current) => ({
                                    ...current,
                                    lototo: current.lototo.filter(
                                      (_, i) => i !== index,
                                    ),
                                  }));
                                })();
                              }}
                            />
                          ))}
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11 justify-self-start"
                            disabled={
                              !siteDetailsEditable ||
                              form.lototo.some((item) =>
                                Boolean(item.frozenAt),
                              ) ||
                              siteSafetyMode === "full" ||
                              machineryLototo.every((row) =>
                                form.lototo.some(
                                  (item) => item.procedureId === row.id,
                                ),
                              )
                            }
                            onClick={() =>
                              edit((current) => {
                                const taken = new Set(
                                  current.lototo
                                    .map((row) => row.procedureId)
                                    .filter((id) => Boolean(id?.trim())),
                                );
                                const available = machineryLototo.filter(
                                  (row) => !taken.has(row.id),
                                );
                                return {
                                  ...current,
                                  lototo: [
                                    ...current.lototo,
                                    emptyPermitLototo(
                                      available.length === 1
                                        ? available[0].id
                                        : "",
                                      current.executors.find((e) => e.isPrimary)
                                        ?.workforceUserId ||
                                        current.executors[0]?.workforceUserId,
                                    ),
                                  ],
                                };
                              })
                            }
                          >
                            Apply LOTOTO procedure Isolation
                          </Button>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {siteSafetyStep === "gas" ? (
                <div className="grid gap-4">
                  <label className={safetyParameterClassName}>
                    <input
                      type="checkbox"
                      className="size-4 shrink-0 accent-primary"
                      checked={form.gasTestingRequired}
                      disabled={
                        !siteDetailsEditable ||
                        !form.workLocationId ||
                        !canToggleGasRequired(
                          siteSafetyMode,
                          baselineGasIds.size > 0,
                          form.gasTestingRequired,
                        )
                      }
                      onChange={(event) => {
                        const nextRequired = event.target.checked;
                        void (async () => {
                          if (
                            !canToggleGasRequired(
                              siteSafetyMode,
                              baselineGasIds.size > 0,
                              form.gasTestingRequired,
                            )
                          )
                            return;
                          if (!nextRequired && placeGasIds.size > 0) {
                            if (
                              !(await confirmAction(
                                "Gas testing is configured for the selected work location or assets. Turning it off matters for this permit. Turn it off?",
                              ))
                            ) {
                              return;
                            }
                          }
                          edit((current) => ({
                            ...current,
                            gasTestingRequired: nextRequired,
                            gasReady: true,
                            gasTesting: nextRequired
                              ? current.gasTesting
                              : markPlaceGasRemoved(
                                  current.gasTesting,
                                  placeGasIds,
                                ),
                          }));
                        })();
                      }}
                    />
                    Gas testing required
                    {!form.workLocationId && siteDetailsEditable ? (
                      <span className="text-sm font-normal text-muted-foreground">
                        (the receiver sets the work location first)
                      </span>
                    ) : null}
                  </label>
                  {siteDetailsEditable &&
                  !form.gasTestingRequired &&
                  placeGasIds.size > 0 ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 justify-self-start"
                      onClick={() =>
                        edit((current) => ({
                          ...current,
                          gasTestingRequired: true,
                          gasReady: true,
                          gasTesting: restorePlaceGasTests(
                            current.gasTesting,
                            placeGasDefaults,
                          ),
                        }))
                      }
                    >
                      Restore configured gas tests
                    </Button>
                  ) : null}
                  {gasLimitError ? (
                    <p className="text-sm text-(--status-warning)">
                      {gasLimitError}
                    </p>
                  ) : null}
                  {form.gasTestingRequired ? (
                    <div className="grid gap-3">
                      {form.gasTesting.length === 0 ? (
                        <p className="text-sm text-muted-foreground">
                          No gas tests come from this location or the selected
                          assets. Add one for this permit if the job needs it.
                        </p>
                      ) : (
                        form.gasTesting.map((item, index) => {
                          const gasRowLocked =
                            !siteDetailsEditable ||
                            !canEditConfiguredGasRow(
                              siteSafetyMode,
                              item.gasTestingCatalogueId,
                              baselineGasIds,
                            );
                          const gasRemovable =
                            siteDetailsEditable &&
                            canRemoveGasRow(
                              siteSafetyMode,
                              item.gasTestingCatalogueId,
                              baselineGasIds,
                            );
                          const gasRestorable =
                            siteDetailsEditable &&
                            canRestoreGasRow(
                              siteSafetyMode,
                              item.gasTestingCatalogueId,
                              baselineGasIds,
                            );
                          const sourceLabel =
                            item.sourceName ||
                            gasCatalogue.find(
                              (row) => row.id === item.gasTestingCatalogueId,
                            )?.name;
                          return (
                            <div
                              key={`${item.gasTestingCatalogueId}-${index}`}
                              className={cn(
                                "grid gap-2 rounded-xl border border-border p-4 text-sm",
                                item.removedReason && "opacity-60",
                              )}
                            >
                              <p className="font-medium">
                                {item.parameter || "Gas test"}
                                {sourceLabel ? ` — ${sourceLabel}` : ""}
                              </p>
                              {item.removedReason ? (
                                <p>
                                  Removed for this permit: {item.removedReason}
                                </p>
                              ) : item.gasTestingCatalogueId ? (
                                <div className="grid gap-2 sm:grid-cols-3">
                                  <label className="grid gap-1">
                                    Minimum
                                    <input
                                      className={fieldClassName}
                                      type="number"
                                      value={item.minimum ?? ""}
                                      disabled={gasRowLocked}
                                      onChange={(e) => {
                                        const next = Number(e.target.value);
                                        const baseline = gasBaselines.get(
                                          item.gasTestingCatalogueId!,
                                        );
                                        if (
                                          baseline &&
                                          e.target.value !== "" &&
                                          Number.isFinite(next) &&
                                          next < baseline.minimum
                                        ) {
                                          setGasLimitError(
                                            "A limit cannot be loosened.",
                                          );
                                          return;
                                        }
                                        setGasLimitError(null);
                                        edit((current) => ({
                                          ...current,
                                          gasReady: true,
                                          gasTesting: current.gasTesting.map(
                                            (row, i) =>
                                              i === index
                                                ? {
                                                    ...row,
                                                    minimum: Number(
                                                      e.target.value,
                                                    ),
                                                  }
                                                : row,
                                          ),
                                        }));
                                      }}
                                      placeholder="Lowest allowed reading, e.g. 19.5"
                                    />
                                  </label>
                                  <label className="grid gap-1">
                                    Maximum
                                    <input
                                      className={fieldClassName}
                                      type="number"
                                      value={item.maximum ?? ""}
                                      disabled={gasRowLocked}
                                      onChange={(e) => {
                                        const next = Number(e.target.value);
                                        const baseline = gasBaselines.get(
                                          item.gasTestingCatalogueId!,
                                        );
                                        if (
                                          baseline &&
                                          e.target.value !== "" &&
                                          Number.isFinite(next) &&
                                          next > baseline.maximum
                                        ) {
                                          setGasLimitError(
                                            "A limit cannot be loosened.",
                                          );
                                          return;
                                        }
                                        setGasLimitError(null);
                                        edit((current) => ({
                                          ...current,
                                          gasReady: true,
                                          gasTesting: current.gasTesting.map(
                                            (row, i) =>
                                              i === index
                                                ? {
                                                    ...row,
                                                    maximum: Number(
                                                      e.target.value,
                                                    ),
                                                  }
                                                : row,
                                          ),
                                        }));
                                      }}
                                      placeholder="Highest allowed reading, e.g. 23.5"
                                    />
                                  </label>
                                  <p className="self-end text-muted-foreground">
                                    {item.unit}
                                  </p>
                                </div>
                              ) : (
                                <div className="grid gap-2 sm:grid-cols-2">
                                  <label className="grid gap-1">
                                    Parameter
                                    <input
                                      className={fieldClassName}
                                      value={item.parameter}
                                      disabled={
                                        !siteDetailsEditable ||
                                        siteSafetyMode === "full"
                                      }
                                      onChange={(e) => {
                                        edit((current) => ({
                                          ...current,
                                          gasReady: true,
                                          gasTesting: current.gasTesting.map(
                                            (row, i) =>
                                              i === index
                                                ? {
                                                    ...row,
                                                    parameter: e.target.value,
                                                  }
                                                : row,
                                          ),
                                        }));
                                      }}
                                      placeholder="Gas being measured, e.g. Oxygen"
                                    />
                                  </label>
                                  <label className="grid gap-1">
                                    Unit
                                    <input
                                      className={fieldClassName}
                                      value={item.unit}
                                      disabled={
                                        !siteDetailsEditable ||
                                        siteSafetyMode === "full"
                                      }
                                      onChange={(e) => {
                                        edit((current) => ({
                                          ...current,
                                          gasReady: true,
                                          gasTesting: current.gasTesting.map(
                                            (row, i) =>
                                              i === index
                                                ? {
                                                    ...row,
                                                    unit: e.target.value,
                                                  }
                                                : row,
                                          ),
                                        }));
                                      }}
                                      placeholder="Unit of the reading, e.g. %"
                                    />
                                  </label>
                                  <label className="grid gap-1">
                                    Minimum
                                    <input
                                      className={fieldClassName}
                                      type="number"
                                      value={item.minimum ?? ""}
                                      disabled={
                                        !siteDetailsEditable ||
                                        siteSafetyMode === "full"
                                      }
                                      onChange={(e) => {
                                        edit((current) => ({
                                          ...current,
                                          gasReady: true,
                                          gasTesting: current.gasTesting.map(
                                            (row, i) =>
                                              i === index
                                                ? {
                                                    ...row,
                                                    minimum: Number(
                                                      e.target.value,
                                                    ),
                                                  }
                                                : row,
                                          ),
                                        }));
                                      }}
                                      placeholder="Lowest allowed reading, e.g. 19.5"
                                    />
                                  </label>
                                  <label className="grid gap-1">
                                    Maximum
                                    <input
                                      className={fieldClassName}
                                      type="number"
                                      value={item.maximum ?? ""}
                                      disabled={
                                        !siteDetailsEditable ||
                                        siteSafetyMode === "full"
                                      }
                                      onChange={(e) => {
                                        edit((current) => ({
                                          ...current,
                                          gasReady: true,
                                          gasTesting: current.gasTesting.map(
                                            (row, i) =>
                                              i === index
                                                ? {
                                                    ...row,
                                                    maximum: Number(
                                                      e.target.value,
                                                    ),
                                                  }
                                                : row,
                                          ),
                                        }));
                                      }}
                                      placeholder="Highest allowed reading, e.g. 23.5"
                                    />
                                  </label>
                                </div>
                              )}
                              {gasRemovable && !item.gasTestingCatalogueId ? (
                                <button
                                  type="button"
                                  className="justify-self-start text-sm underline"
                                  onClick={() =>
                                    edit((current) => ({
                                      ...current,
                                      gasReady: true,
                                      gasTesting: current.gasTesting.filter(
                                        (_, i) => i !== index,
                                      ),
                                    }))
                                  }
                                >
                                  Remove
                                </button>
                              ) : null}
                              {item.gasTestingCatalogueId &&
                              item.removedReason &&
                              gasRestorable ? (
                                <button
                                  type="button"
                                  className="justify-self-start text-sm underline"
                                  onClick={() =>
                                    edit((current) => ({
                                      ...current,
                                      gasReady: true,
                                      gasTesting: current.gasTesting.map(
                                        (row, i) =>
                                          i === index
                                            ? { ...row, removedReason: "" }
                                            : row,
                                      ),
                                    }))
                                  }
                                >
                                  Restore
                                </button>
                              ) : null}
                              {gasRemovable &&
                              item.gasTestingCatalogueId &&
                              !item.removedReason ? (
                                <button
                                  type="button"
                                  className="justify-self-start text-sm underline"
                                  onClick={() => {
                                    const catalogueId =
                                      item.gasTestingCatalogueId;
                                    if (!catalogueId) return;
                                    if (!placeGasIds.has(catalogueId)) {
                                      edit((current) => ({
                                        ...current,
                                        gasReady: true,
                                        gasTesting: current.gasTesting.filter(
                                          (_, i) => i !== index,
                                        ),
                                      }));
                                      return;
                                    }
                                    void (async () => {
                                      if (
                                        !(await confirmAction(
                                          "This gas test is configured for the selected work location or assets. Turning it off matters for this permit. Turn it off?",
                                        ))
                                      ) {
                                        return;
                                      }
                                      edit((current) => ({
                                        ...current,
                                        gasReady: true,
                                        gasTesting: current.gasTesting.map(
                                          (row, i) =>
                                            i === index
                                              ? {
                                                  ...row,
                                                  removedReason:
                                                    GAS_REMOVED_FOR_PERMIT,
                                                }
                                              : row,
                                        ),
                                      }));
                                    })();
                                  }}
                                >
                                  {placeGasIds.has(item.gasTestingCatalogueId)
                                    ? "Remove for this permit"
                                    : "Remove"}
                                </button>
                              ) : null}
                            </div>
                          );
                        })
                      )}
                      {siteDetailsEditable &&
                      canAddGasParameter(siteSafetyMode) ? (
                        <div className="grid gap-2 rounded-xl border border-dashed border-border p-4 sm:grid-cols-4">
                          <label className="grid gap-1 text-sm sm:col-span-4">
                            <span className="font-medium">Catalogue</span>
                            <AppSelect
                              className={fieldClassName}
                              value=""
                              onChange={(event) => {
                                const item = gasCatalogue.find(
                                  (row) => row.id === event.target.value,
                                );
                                if (!item) return;
                                const notice = catalogueGasNotice(
                                  form.gasTesting,
                                  item.parameter,
                                  siteSafetyMode,
                                  baselineGasIds,
                                );
                                if (notice) {
                                  setGasAddNotice(notice);
                                  return;
                                }
                                setGasAddNotice(null);
                                setGasBaselines((current) => {
                                  if (current.has(item.id)) return current;
                                  const next = new Map(current);
                                  next.set(item.id, {
                                    minimum: item.minimum,
                                    maximum: item.maximum,
                                  });
                                  return next;
                                });
                                edit((current) => ({
                                  ...current,
                                  gasReady: true,
                                  gasTestingRequired: true,
                                  gasTesting: [
                                    ...current.gasTesting,
                                    {
                                      gasTestingCatalogueId: item.id,
                                      parameter: item.parameter,
                                      unit: item.unit,
                                      minimum: item.minimum,
                                      maximum: item.maximum,
                                      sourceName: item.name,
                                    },
                                  ],
                                }));
                              }}
                            >
                              <option value="">Select a gas test</option>
                              {gasCatalogue
                                .filter(
                                  (row) =>
                                    !findActiveGasByParameter(
                                      form.gasTesting,
                                      row.parameter,
                                    ),
                                )
                                .map((row) => (
                                  <option key={row.id} value={row.id}>
                                    {row.name} ({row.parameter}, {row.minimum}–
                                    {row.maximum} {row.unit})
                                  </option>
                                ))}
                            </AppSelect>
                          </label>
                          <input
                            className={fieldClassName}
                            placeholder="Gas being measured, e.g. Oxygen"
                            value={extraGas.parameter}
                            onChange={(e) => {
                              setGasAddNotice(null);
                              setExtraGas((current) => ({
                                ...current,
                                parameter: e.target.value,
                              }));
                            }}
                          />
                          <input
                            className={fieldClassName}
                            placeholder="Unit of the reading, e.g. %"
                            value={extraGas.unit}
                            onChange={(e) =>
                              setExtraGas((current) => ({
                                ...current,
                                unit: e.target.value,
                              }))
                            }
                          />
                          <input
                            className={fieldClassName}
                            type="number"
                            placeholder="Lowest allowed reading, e.g. 19.5"
                            value={extraGas.minimum}
                            onChange={(e) =>
                              setExtraGas((current) => ({
                                ...current,
                                minimum: e.target.value,
                              }))
                            }
                          />
                          <input
                            className={fieldClassName}
                            type="number"
                            placeholder="Highest allowed reading, e.g. 23.5"
                            value={extraGas.maximum}
                            onChange={(e) =>
                              setExtraGas((current) => ({
                                ...current,
                                maximum: e.target.value,
                              }))
                            }
                          />
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-11 sm:col-span-4 justify-self-start"
                            onClick={() => {
                              const minimum = Number(extraGas.minimum);
                              const maximum = Number(extraGas.maximum);
                              if (
                                !extraGas.parameter.trim() ||
                                !extraGas.unit.trim() ||
                                !(minimum < maximum)
                              )
                                return;
                              const name = extraGas.parameter.trim();
                              const notice = catalogueGasNotice(
                                form.gasTesting,
                                name,
                                siteSafetyMode,
                                baselineGasIds,
                              );
                              if (notice) {
                                setGasAddNotice(notice);
                                return;
                              }
                              setGasAddNotice(null);
                              setApiError((current) =>
                                current?.includes("listed more than once")
                                  ? null
                                  : current,
                              );
                              edit((current) => ({
                                ...current,
                                gasReady: true,
                                gasTestingRequired: true,
                                gasTesting: [
                                  ...current.gasTesting,
                                  {
                                    gasTestingCatalogueId: undefined,
                                    parameter: name,
                                    unit: extraGas.unit.trim(),
                                    minimum,
                                    maximum,
                                    sourceName: "Added for this permit",
                                  },
                                ],
                              }));
                              setExtraGas({
                                parameter: "",
                                unit: "",
                                minimum: "",
                                maximum: "",
                              });
                            }}
                          >
                            Add a test for this permit
                          </Button>
                          {gasAddNotice ? (
                            <div className="sm:col-span-4 grid gap-2 rounded-lg border border-(--status-warning)/30 bg-(--status-warning-bg) p-3 text-sm">
                              {gasAddNotice.kind === "duplicate" ? (
                                <p>
                                  {gasAddNotice.name} is already on this permit.
                                  Change the name, or remove the existing test
                                  first.
                                </p>
                              ) : gasAddNotice.restoreIndex != null ? (
                                <>
                                  <p>
                                    {gasAddNotice.name} was removed from this
                                    permit. Restore it instead of adding a new
                                    test with the same name.
                                  </p>
                                  <Button
                                    type="button"
                                    size="sm"
                                    className="justify-self-start"
                                    onClick={() => {
                                      edit((current) => ({
                                        ...current,
                                        gasReady: true,
                                        gasTesting: restoreRemovedConfiguredGas(
                                          current.gasTesting,
                                          gasAddNotice.name,
                                          gasAddNotice.restoreIndex,
                                        ),
                                      }));
                                      setGasAddNotice(null);
                                      setExtraGas({
                                        parameter: "",
                                        unit: "",
                                        minimum: "",
                                        maximum: "",
                                      });
                                    }}
                                  >
                                    Restore {gasAddNotice.name}
                                  </Button>
                                </>
                              ) : (
                                <p>
                                  {gasAddNotice.name} matches a removed
                                  configured test and cannot be added again
                                  under that name. Restore it from the list
                                  above, or choose a different name.
                                </p>
                              )}
                              <button
                                type="button"
                                className="justify-self-start text-sm underline"
                                onClick={() => setGasAddNotice(null)}
                              >
                                Dismiss
                              </button>
                            </div>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {siteSafetyStep === "visit" ? (
                <div className="grid gap-4">
                  <div>
                    <label className={safetyParameterClassName}>
                      <input
                        type="checkbox"
                        className="size-4 shrink-0 accent-primary"
                        disabled={!siteEditable}
                        checked={form.executorSiteVisited}
                        onChange={(e) =>
                          edit({
                            ...form,
                            executorSiteVisited: e.target.checked,
                          })
                        }
                      />
                      Site visited and verified
                    </label>
                    <VerificationEvidenceCapture
                      visible={Boolean(form.executorSiteVisited)}
                      label="Operator site visit evidence"
                      file={form.executorSiteVisitedEvidence ?? null}
                      onFileChange={(file) =>
                        edit({ ...form, executorSiteVisitedEvidence: file })
                      }
                      disabled={!siteEditable}
                    />
                  </div>
                  <label className="grid gap-1.5 text-sm">
                    <span className="font-medium">
                      Additional job notes{" "}
                      <span className="font-normal text-muted-foreground">
                        (optional)
                      </span>
                    </span>
                    <textarea
                      rows={3}
                      maxLength={4000}
                      disabled={!siteEditable}
                      value={form.siteNotes}
                      placeholder="Anything specific about this job"
                      className={fieldClassName}
                      onChange={(event) =>
                        edit({ ...form, siteNotes: event.target.value })
                      }
                    />
                  </label>
                </div>
              ) : null}
            </EditorSection>
          ) : null}

          {active === "crew" ? (
            <EditorSection
              id="crew"
              title="Crew"
              owner="Permit operator"
              editable={crewEditable}
              left={missing.crew.length}
              note={
                !crewEditable
                  ? "Read-only until the operator holds the draft."
                  : undefined
              }
            >
              <div className="grid gap-2">
                <ul className="grid gap-2">
                  {crewRows.map((executor) => (
                    <li
                      key={executor.workforceUserId}
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {personName(executor.workforceUserId)}
                      </span>
                      <label className="flex min-h-11 items-center gap-2">
                        <input
                          type="checkbox"
                          checked={executor.isPrimary}
                          disabled={!siteEditable}
                          onChange={(e) =>
                            edit((current) => ({
                              ...current,
                              executors: current.executors.map((row) =>
                                row.workforceUserId === executor.workforceUserId
                                  ? { ...row, isPrimary: e.target.checked }
                                  : row,
                              ),
                            }))
                          }
                        />
                        Primary
                      </label>
                      <RemoveRowButton
                        label={`Remove ${personName(executor.workforceUserId)}`}
                        disabled={!siteEditable || crewRows.length === 1}
                        onClick={() =>
                          edit((current) => ({
                            ...current,
                            executors: current.executors.filter(
                              (row) =>
                                row.workforceUserId !==
                                executor.workforceUserId,
                            ),
                          }))
                        }
                      />
                    </li>
                  ))}
                  {form.recordedCrew.map((row, index) => (
                    <li
                      key={`recorded-${index}`}
                      className="flex flex-wrap items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm"
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {row.name}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {row.phone}
                      </span>
                      <RemoveRowButton
                        label={`Remove ${row.name}`}
                        disabled={!siteEditable}
                        onClick={() =>
                          edit((current) => ({
                            ...current,
                            recordedCrew: current.recordedCrew.filter(
                              (_, rowIndex) => rowIndex !== index,
                            ),
                          }))
                        }
                      />
                    </li>
                  ))}
                </ul>
                {siteEditable ? (
                  <div className="max-w-md">
                    <label htmlFor="add-crew" className="sr-only">
                      Add crew member
                    </label>
                    <PersonSelect
                      id="add-crew"
                      value=""
                      disabled={masterDataLoading}
                      options={executorOptions.filter(
                        (person) =>
                          !crewRows.some(
                            (row) => row.workforceUserId === person.id,
                          ),
                      )}
                      placeholder="Add crew member"
                      internalGroupLabel="Internal — Operators"
                      extraOptions={[{ value: OTHER_PERSON, label: "Others" }]}
                      onChange={(workforceUserId) => {
                        if (workforceUserId === OTHER_PERSON) {
                          setCrewOther({
                            open: true,
                            name: "",
                            phone: "",
                            error: "",
                          });
                          return;
                        }
                        if (!workforceUserId) return;
                        setCrewOther({
                          open: false,
                          name: "",
                          phone: "",
                          error: "",
                        });
                        edit((current) => ({
                          ...current,
                          executors: [
                            ...current.executors.filter(
                              (row) => row.workforceUserId,
                            ),
                            { workforceUserId, isPrimary: false },
                          ],
                        }));
                      }}
                    />
                    {crewOther.open ? (
                      <div className="mt-3 grid gap-3">
                        <FormField label="Name" htmlFor="crew-other-name">
                          <input
                            id="crew-other-name"
                            className={fieldClassName}
                            placeholder="Crew member name, e.g. Ravi Kumar"
                            value={crewOther.name}
                            onChange={(event) =>
                              setCrewOther((current) => ({
                                ...current,
                                name: event.target.value,
                                error: "",
                              }))
                            }
                          />
                        </FormField>
                        <FormField
                          label="Phone number"
                          htmlFor="crew-other-phone"
                        >
                          <PhoneInput
                            value={crewOther.phone}
                            onChange={(phone) =>
                              setCrewOther((current) => ({
                                ...current,
                                phone,
                                error: "",
                              }))
                            }
                          />
                        </FormField>
                        {crewOther.error ? (
                          <p className="text-sm text-destructive">
                            {crewOther.error}
                          </p>
                        ) : null}
                        <Button
                          type="button"
                          className="min-h-11 justify-self-start"
                          onClick={() => {
                            const nameErr = validateName(
                              crewOther.name,
                              "Name",
                            );
                            const phoneErr = crewOther.phone.trim()
                              ? validateEmergencyPhone(crewOther.phone)
                              : "Phone number is required";
                            if (nameErr || phoneErr) {
                              setCrewOther((current) => ({
                                ...current,
                                error: nameErr || phoneErr || "",
                              }));
                              return;
                            }
                            const name = crewOther.name.trim();
                            const phone = crewOther.phone.trim();
                            if (
                              form.recordedCrew.some(
                                (row) =>
                                  row.name.trim().toLowerCase() ===
                                    name.toLowerCase() &&
                                  row.phone.trim() === phone,
                              )
                            ) {
                              setCrewOther((current) => ({
                                ...current,
                                error:
                                  "That name and phone number are already on this permit.",
                              }));
                              return;
                            }
                            edit((current) => ({
                              ...current,
                              recordedCrew: [
                                ...current.recordedCrew,
                                { name, phone },
                              ],
                            }));
                            setCrewOther({
                              open: false,
                              name: "",
                              phone: "",
                              error: "",
                            });
                          }}
                        >
                          Add
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              <details
                id="safety-officers"
                className="rounded-lg border border-border px-3 py-2"
                open={
                  safetyOfficerRequired ||
                  form.safetyOfficers.length > 0 ||
                  undefined
                }
              >
                <summary className="flex min-h-11 cursor-pointer items-center text-sm font-medium">
                  Safety officers{safetyOfficerRequired ? "" : " (optional)"}
                  {form.safetyOfficers.length
                    ? `: ${form.safetyOfficers.length}`
                    : ""}
                  {safetyOfficerRequired ? (
                    <span className="ml-2 font-normal text-muted-foreground">
                      Required before submit
                    </span>
                  ) : null}
                </summary>
                <div className="mt-3 grid gap-3">
                  {form.safetyOfficers.map((officer, index) => (
                    <div
                      key={`so-${index}`}
                      className="flex items-center gap-2"
                    >
                      <PersonSelect
                        id={`safety-officer-${index}`}
                        value={officer.workforceUserId}
                        disabled={
                          !soAssignable ||
                          masterDataLoading ||
                          (templateLocked &&
                            templateSafetyOfficerIds.includes(
                              officer.workforceUserId,
                            ))
                        }
                        options={safetyOfficerOptions}
                        placeholder="Select safety officer"
                        internalGroupLabel="Internal Safety Officers"
                        onChange={(workforceUserId) => {
                          const safetyOfficers = [...form.safetyOfficers];
                          safetyOfficers[index] = { workforceUserId };
                          edit({ ...form, safetyOfficers });
                        }}
                      />
                      <RemoveRowButton
                        label="Remove safety officer"
                        disabled={
                          !soAssignable ||
                          (templateLocked &&
                            templateSafetyOfficerIds.includes(
                              officer.workforceUserId,
                            ))
                        }
                        onClick={() =>
                          edit({
                            ...form,
                            safetyOfficers: form.safetyOfficers.filter(
                              (_, i) => i !== index,
                            ),
                          })
                        }
                      />
                    </div>
                  ))}
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 justify-self-start"
                    disabled={!soAssignable}
                    onClick={() =>
                      edit({
                        ...form,
                        safetyOfficers: [
                          ...form.safetyOfficers,
                          { workforceUserId: "" },
                        ],
                      })
                    }
                  >
                    Add safety officer
                  </Button>
                </div>
              </details>
            </EditorSection>
          ) : null}

          {active === "safety" ? (
            <EditorSection
              id="safety"
              title="Safety Approval"
              owner="Assigned safety officer"
              editable={safetyEditable}
              left={missing.safety.length}
            >
              <p className="text-sm text-muted-foreground">
                One assigned safety officer comments and types their name. That
                is enough to pass this step.
              </p>
              <div className="grid gap-2">
                <h3 className="text-sm font-semibold">Risks on this permit</h3>
                <p className="text-sm text-muted-foreground">
                  Set by the operator in Site safety. Preview only here.
                </p>
                {permitSafetyRisks.length ? (
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {permitSafetyRisks.map((line) => (
                      <li key={`${line.hazard}:${line.risk}`}>
                        {line.hazard} — {line.risk}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No risks listed on this permit.
                  </p>
                )}
              </div>
              <div className="grid gap-2">
                <h3 className="text-sm font-semibold">
                  Safety controls on this permit
                </h3>
                <p className="text-sm text-muted-foreground">
                  Set by the operator in Site safety. Preview only here.
                </p>
                {permitSafetyControls.length ? (
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {permitSafetyControls.map((line) => (
                      <li key={`${line.hazard}:${line.control}`}>
                        {line.hazard} — {line.control}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    No safety controls listed on this permit.
                  </p>
                )}
              </div>
              <div>
                <label className={safetyParameterClassName}>
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-primary"
                    disabled={!safetyEditable}
                    checked={form.safetyOfficerSiteVisited}
                    onChange={(e) =>
                      edit({
                        ...form,
                        safetyOfficerSiteVisited: e.target.checked,
                      })
                    }
                  />
                  Site visited and verified
                </label>
                <VerificationEvidenceCapture
                  visible={Boolean(form.safetyOfficerSiteVisited)}
                  label="Safety officer site visit evidence"
                  file={form.safetyOfficerSiteVisitedEvidence ?? null}
                  onFileChange={(file) =>
                    edit({ ...form, safetyOfficerSiteVisitedEvidence: file })
                  }
                  disabled={!safetyEditable}
                />
              </div>
              <ul className="grid gap-1 text-sm">
                {form.safetyOfficers
                  .filter((row) => row.workforceUserId)
                  .map((row) => (
                    <li key={row.workforceUserId}>
                      {personName(row.workforceUserId)}
                    </li>
                  ))}
              </ul>
              <FormField
                label="Comments"
                htmlFor="safetyApprovalComment"
                error={fieldError("safetyApprovalComment")}
              >
                <textarea
                  id="safetyApprovalComment"
                  className={`${fieldClassName} min-h-24 py-2`}
                  placeholder="Any extra notes for this approval"
                  value={form.safetyApprovalComment}
                  disabled={!safetyEditable}
                  onChange={(e) =>
                    edit({ ...form, safetyApprovalComment: e.target.value })
                  }
                />
              </FormField>
              <FormField
                label="Typed name"
                htmlFor="safetyApprovalSignedName"
                error={fieldError("safetyApprovalSignedName")}
              >
                <div className="flex flex-wrap gap-2">
                  <input
                    id="safetyApprovalSignedName"
                    className={`${fieldClassName} min-w-48 flex-1`}
                    placeholder="Type your full name to sign"
                    value={form.safetyApprovalSignedName}
                    disabled={!safetyEditable}
                    onChange={(e) => {
                      const val = e.target.value;
                      edit({ ...form, safetyApprovalSignedName: val });
                      if (fieldError("safetyApprovalSignedName")) {
                        const err = val.trim()
                          ? validateName(
                              val,
                              "A typed name for Safety Approval",
                            )
                          : "A typed name is required for Safety Approval";
                        setErrors((prev) => {
                          const filtered = prev.filter(
                            (item) => item.href !== "#safetyApprovalSignedName",
                          );
                          return err
                            ? [
                                ...filtered,
                                {
                                  message: err,
                                  section: "safety",
                                  href: "#safetyApprovalSignedName",
                                },
                              ]
                            : filtered;
                        });
                      }
                    }}
                    onBlur={() => {
                      if (form.safetyApprovalSignedName?.trim()) {
                        const err = validateName(
                          form.safetyApprovalSignedName,
                          "A typed name for Safety Approval",
                        );
                        if (err) {
                          setErrors((prev) => [
                            ...prev.filter(
                              (e) => e.href !== "#safetyApprovalSignedName",
                            ),
                            {
                              message: err,
                              section: "safety",
                              href: "#safetyApprovalSignedName",
                            },
                          ]);
                        }
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    disabled={!safetyEditable}
                    onClick={() => {
                      const nextVal = signerName || "";
                      edit({ ...form, safetyApprovalSignedName: nextVal });
                      if (fieldError("safetyApprovalSignedName")) {
                        const err = nextVal.trim()
                          ? validateName(
                              nextVal,
                              "A typed name for Safety Approval",
                            )
                          : "A typed name is required for Safety Approval";
                        setErrors((prev) => {
                          const filtered = prev.filter(
                            (item) => item.href !== "#safetyApprovalSignedName",
                          );
                          return err
                            ? [
                                ...filtered,
                                {
                                  message: err,
                                  section: "safety",
                                  href: "#safetyApprovalSignedName",
                                },
                              ]
                            : filtered;
                        });
                      }
                    }}
                  >
                    <PenLine aria-hidden />
                    Me
                  </Button>
                </div>
              </FormField>
            </EditorSection>
          ) : null}

          {active === "review" ? (
            <EditorSection
              id="review"
              title="Review"
              owner="Permit receiver"
              editable={canReviewSubmit}
              left={0}
              note={
                !canReviewSubmit
                  ? "Submit after the last handoff (Ready for review)."
                  : undefined
              }
            >
              <div className="flex flex-wrap gap-2">
                {visibleSections
                  .filter((section) => section.id !== "review")
                  .map((section) => (
                    <Button
                      key={section.id}
                      type="button"
                      variant="ghost"
                      className="min-h-11"
                      onClick={() => goTo(section.id)}
                    >
                      <Pencil aria-hidden />
                      Change {section.label}
                    </Button>
                  ))}
              </div>
              <section
                aria-labelledby="submission-readiness-title"
                className="overflow-hidden rounded-xl border border-border"
              >
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-3">
                  <div>
                    <h3
                      id="submission-readiness-title"
                      className="text-sm font-semibold"
                    >
                      Submission readiness
                    </h3>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Check each section before sending this permit for
                      approval.
                    </p>
                  </div>
                  <span
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs font-semibold",
                      reviewSections.some(
                        (section) => missing[section.id].length,
                      )
                        ? "bg-(--status-warning-bg) text-(--status-warning)"
                        : "bg-(--status-success-bg) text-(--status-success)",
                    )}
                  >
                    {reviewSections.filter(
                      (section) => missing[section.id].length,
                    ).length
                      ? `${reviewSections.filter((section) => missing[section.id].length).length} sections need attention`
                      : "Ready for final review"}
                  </span>
                </header>
                <ul className="divide-y divide-border">
                  {reviewSections.map((section) => {
                    const sectionGaps = missing[section.id];
                    const ready = sectionGaps.length === 0;
                    return (
                      <li
                        key={section.id}
                        className="flex flex-wrap items-start gap-3 px-4 py-3"
                      >
                        {ready ? (
                          <Check
                            className="mt-0.5 size-4 shrink-0 text-(--status-success)"
                            aria-label="Ready"
                          />
                        ) : (
                          <CircleAlert
                            className="mt-0.5 size-4 shrink-0 text-(--status-warning)"
                            aria-label="Needs attention"
                          />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium">{section.label}</p>
                          <p
                            className={cn(
                              "mt-0.5 text-xs",
                              ready
                                ? "text-muted-foreground"
                                : "text-(--status-warning)",
                            )}
                          >
                            {ready
                              ? "Required information is present"
                              : sectionGaps.join("; ")}
                          </p>
                        </div>
                        {!ready ? (
                          <Button
                            type="button"
                            variant="ghost"
                            className="min-h-9 shrink-0 px-2 text-xs"
                            onClick={() => goTo(section.id)}
                          >
                            Fix section
                          </Button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </section>
              <PermitSummary
                form={form}
                status={status}
                attachments={attachments}
                showHeader={false}
                showSectionNavigation
                placeText={[
                  sites.find((row) => row.id === form.siteId)?.name,
                  workLocations.find((row) => row.id === form.workLocationId)
                    ?.pathText,
                  form.exactSpot,
                  siteAssets
                    .filter((row) => form.assetIds.includes(row.id))
                    .map((row) => `${row.code} ${row.name}`)
                    .join(", "),
                ]
                  .filter(Boolean)
                  .join(" — ")}
                identity={
                  initialDetail
                    ? identityFromPermit(initialDetail.permit)
                    : { version: 1 }
                }
              />
              <label className={safetyParameterClassName}>
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-primary"
                  disabled={isExecutor}
                  checked={form.receiverSiteVisited}
                  onChange={(e) =>
                    edit({ ...form, receiverSiteVisited: e.target.checked })
                  }
                />
                Site visited and verified
              </label>
              {canReviewSubmit ? (
                <FormField label="Typed name" htmlFor="initiatorSignedName">
                  <div className="flex gap-2">
                    <input
                      id="initiatorSignedName"
                      className={fieldClassName}
                      placeholder="Type your full name to sign"
                      value={initiatorName}
                      onChange={(event) =>
                        setInitiatorSignedName(event.target.value)
                      }
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() =>
                        setInitiatorSignedName(
                          initiatorName.trim() || signerName,
                        )
                      }
                    >
                      Me
                    </Button>
                  </div>
                </FormField>
              ) : null}
              <p className="text-sm text-muted-foreground">
                {isExecutor
                  ? `${saveLabel} when you are done. The job issuer reviews the permit and submits it for approval.`
                  : "Submitting saves your changes and sends the permit for approval. Saving the draft does not authorise any work."}
              </p>
            </EditorSection>
          ) : null}
        </div>
      </div>

      {showDraftMeta ? (
        <div className="rounded-xl border border-border bg-muted/40 px-4 py-3 text-sm">
          <p>
            Held by {heldByName} ({heldByRole}) — {heldByWorkSummary}
          </p>
          {status === "draft" ? (
            <p className="mt-1 text-muted-foreground">
              Changes are saved as a draft until you submit for approval.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:-mx-8 sm:px-8">
        <p role="status" className="mr-auto text-sm text-muted-foreground">
          {saveState === "saving"
            ? "Saving…"
            : saveState === "error"
              ? "Could not save. Your changes are still here."
              : dirty
                ? "Unsaved changes"
                : saveState === "saved"
                  ? isExecutor
                    ? "Saved. The job issuer reviews next."
                    : "Saved"
                  : ""}
        </p>
        {status === "draft" ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 px-4"
            variant="secondary"
            onClick={() => void handleSaveDraft()}
            disabled={isSaving || isSubmitting || conflicts.length > 0}
          >
            {isSaving ? "Saving…" : saveLabel}
          </Button>
        ) : null}
        {showReturn && showReturnForm && returnHold ? (
          <div className="flex w-full flex-col gap-2 sm:max-w-md">
            <label htmlFor="why-return" className="text-sm font-medium">
              Why return
            </label>
            <textarea
              id="why-return"
              className={`${fieldClassName} min-h-20 py-2`}
              value={returnReasonDraft}
              onChange={(e) => setReturnReasonDraft(e.target.value)}
              required
              placeholder="Why this draft is being returned"
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="lg"
                variant="outline"
                className="min-h-11 px-4"
                disabled={isSaving}
                onClick={() => setShowReturnForm(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="lg"
                className="min-h-11 px-4"
                disabled={isSaving || isSubmitting || !returnReasonDraft.trim()}
                onClick={() => void handleReturnDraft()}
              >
                {returnButtonLabel(returnHold)}
              </Button>
            </div>
          </div>
        ) : null}
        {showReturn && !showReturnForm ? (
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-4"
            disabled={isSaving || isSubmitting}
            onClick={() => setShowReturnForm(true)}
          >
            {returnHold ? returnButtonLabel(returnHold) : "Return"}
          </Button>
        ) : null}
        {showHandoff ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 px-4"
            disabled={isSaving || isSubmitting || conflict}
            onClick={() => void handleHandoff()}
          >
            {nextHold ? handoffButtonLabel(nextHold) : "Hand over"}
          </Button>
        ) : null}
        {activeIndex > 0 ||
        (active === "site" && siteSafetyStep !== SITE_SAFETY_STEPS[0].id) ? (
          <Button
            type="button"
            size="lg"
            variant="outline"
            className="min-h-11 px-4"
            onClick={handleBack}
          >
            <ChevronLeft aria-hidden />
            Back
          </Button>
        ) : null}
        {active !== "review" ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 px-4"
            onClick={handleNext}
          >
            {active === "site" &&
            siteSafetyStep !==
              SITE_SAFETY_STEPS[SITE_SAFETY_STEPS.length - 1].id
              ? "Next safety section"
              : active === "site"
                ? "Continue to Crew"
                : "Next"}
            <ChevronRight aria-hidden />
          </Button>
        ) : canReviewSubmit ? (
          <Button
            type="button"
            size="lg"
            className="min-h-11 px-4"
            onClick={() => void handleSubmit()}
            disabled={
              isSubmitting ||
              isSaving ||
              isReadOnly ||
              conflict ||
              !initiatorName.trim()
            }
          >
            {isSubmitting
              ? "Submitting…"
              : isResubmit
                ? "Resubmit permit"
                : "Submit permit"}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** One section of the permit editor, with its owner and what is left to fill in. */
function EditorSection({
  id,
  title,
  owner,
  editable,
  left,
  note,
  children,
}: {
  id: PermitEditorSectionId;
  title: string;
  owner: string;
  editable: boolean;
  left: number;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={`section-${id}`}
      aria-labelledby={`section-${id}-title`}
      // Jumps land below the sticky app header (3.5rem) and page header with the section links.
      style={{ scrollMarginTop: "calc(var(--page-head-h, 0px) + 4.5rem)" }}
      className="grid gap-4 rounded-xl border border-border bg-card p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id={`section-${id}-title`} className="text-base font-semibold">
          {title}
        </h2>
        <p className="text-xs text-muted-foreground">
          {owner}
          {left ? ` · ${left} to do` : ""}
        </p>
      </header>
      {note ? (
        <p className="rounded-lg bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
          {note}
        </p>
      ) : null}
      {children}
    </section>
  );
}
