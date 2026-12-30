import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, Pressable, ScrollView, TextInput, View } from "react-native";
import { router } from "expo-router";
import { ActionBar, AppText, Banner, Button, Card, ChoiceGroup, DateTimeField, EmptyState, InfoList, PageHeader, Screen, TextField, ToggleRow } from "@/components/ui";
import { CalendarClock, Check, ChevronDown, ChevronRight, Paperclip, Pencil, Plus, Save, Search, Send, X } from "@/components/ui/icons";
import { formatWindow } from "@/lib/format";
import { hazardFitsPermitType } from "@/lib/master-data/hazard-fit";
import { ApiError } from "@/lib/api";
import { createPermit, getPermit, isRevisionConflict, savePermitDraft, submitPermit, uploadPermitAttachment } from "@/lib/permit/api";
import {
  applyCreatePeopleDefaults,
  createEmptyPermitForm,
  formFromPermitTemplate,
  lototoCrewWithOperator,
  formToSavePayload,
  PERMIT_WIZARD_STEPS,
  permitDetailToForm,
  shouldSaveExecutorPayload,
  toDateInputValue,
  toStoredStep,
  validateStep,
} from "@/lib/permit/form";
import {
  isOfflineError,
  isLocalPermitId,
  queuePermitMutation,
  saveLocalPermitDraft,
} from "@/lib/permit/offline";
import { countPendingSaves, getLocalIdMap } from "@/lib/offline";
import type { PermitDetail, PermitFormState, PermitGasTestingInput, PermitLototoInput } from "@/lib/permit/types";
import { isEditablePermitStatus } from "@/lib/permit/status";
import * as DocumentPicker from "expo-document-picker";
import { SelectField } from "@/components/ui/select-field";
import { getLototoOptions, listIsolationCertificates, listLototoProcedures, type IsolationCertificateListRow } from "@/lib/lototo/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";
import { gasDefaults, listGasTesting, type GasDefault, type GasTestingRecord } from "@/lib/master-data/api";
import { getProfile } from "@/lib/auth/api";
import { defaultIsolationTitle, isGeneratedIsolationTitle } from "@/lib/permit/isolation-title";
import { placeLototoPlan } from "@/lib/permit/place-lototo";
import { linkedPpeIds, originLabel, placeHazardPlan, ppeForHazards } from "@/lib/permit/place-hazards";
import {
  canAddCustomHazard,
  canAddGasParameter,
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
import { loadAssetDirectory, loadSiteDirectory, loadWorkLocationDirectory } from "@/lib/organisation/offline";
import { permitTemplatesApi, type PermitTemplateSummary } from "@/lib/organisation/templates";
import { getWorkLocation, type AssetRecord, type PlaceSite, type WorkLocationRecord } from "@/lib/place/api";
import { formatWorkforceOptionLabel, loadPermitFormOptions } from "@/lib/permit/form-options";
import { mergeAfterConflict, resolveConflict, type FieldConflict } from "@/lib/permit/conflict";
import { useTheme } from "@/providers/theme-provider";

type PermitWizardProps = {
  mode: "create" | "edit";
  permitId?: string;
  initialDetail?: PermitDetail;
  initialForm?: PermitFormState;
};

const GAS_REMOVED_FOR_PERMIT = "Not required for this permit";

function confirmAction(message: string, confirmLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    Alert.alert(
      "Review before continuing",
      message,
      [
        { text: "Cancel", style: "cancel", onPress: () => finish(false) },
        { text: confirmLabel, onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}

function emptyLototo(procedureId: string): PermitLototoInput {
  return {
    procedureId,
    certificateId: "",
    isolationTitle: "",
    extraPoints: [],
    stepNa: [],
    crew: [],
    verifiers: [],
  };
}

function markPlaceGasRemoved(items: PermitGasTestingInput[], placeIds: Set<string>): PermitGasTestingInput[] {
  return items.map((item) => {
    const id = item.gasTestingCatalogueId?.trim();
    if (!id || !placeIds.has(id)) return item;
    return { ...item, removedReason: item.removedReason?.trim() || GAS_REMOVED_FOR_PERMIT };
  });
}

function restorePlaceGasTests(items: PermitGasTestingInput[], defaults: GasDefault[]): PermitGasTestingInput[] {
  const rows = defaults.filter((row): row is GasDefault & { catalogueId: string } => Boolean(row.catalogueId));
  const ids = new Set(rows.map((row) => row.catalogueId));
  const present = new Set<string>();
  const next = items.map((item) => {
    const id = item.gasTestingCatalogueId?.trim();
    if (!id || !ids.has(id)) return item;
    present.add(id);
    return { ...item, removedReason: "" };
  });
  const missing = rows
    .filter((row) => !present.has(row.catalogueId))
    .map((row) => ({
      gasTestingCatalogueId: row.catalogueId,
      parameter: row.parameter,
      unit: row.unit,
      minimum: row.minimum,
      maximum: row.maximum,
      sourceName: row.minimumSource?.name,
      removedReason: "",
    }));
  return missing.length > 0 ? [...missing, ...next] : next;
}

function createLocalId() {
  return `local-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function assetLabel(asset: AssetRecord, locationId: string, locationNames: Record<string, string>) {
  const place = asset.workLocationId !== locationId ? locationNames[asset.workLocationId] : "";
  return place ? `${asset.code} — ${asset.name} · ${place}` : `${asset.code} — ${asset.name}`;
}

function PermitAssets({
  locationId,
  assets,
  selectedIds,
  disabled,
  onToggle,
  locationNames,
}: {
  locationId: string;
  assets: AssetRecord[];
  selectedIds: string[];
  disabled: boolean;
  onToggle: (assetId: string) => void;
  locationNames: Record<string, string>;
}) {
  const { tokens } = useTheme();
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = assets.filter((asset) => !needle || `${asset.code} ${asset.name} ${locationNames[asset.workLocationId] ?? ""}`.toLowerCase().includes(needle));
  const selected = selectedIds.map((id) => {
    const asset = assets.find((row) => row.id === id);
    return { id, label: asset ? assetLabel(asset, locationId, locationNames) : "Saved asset" };
  });
  return (
    <View style={{ gap: tokens.space[2] }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.space[3] }}>
        <AppText variant="label">Assets</AppText>
        {locationId && assets.length > 0 ? (
          <View style={{ flex: 1, maxWidth: 280, flexDirection: "row", alignItems: "center", gap: tokens.space[2], minHeight: 36, borderWidth: 1, borderColor: tokens.colors.inputBorder, borderRadius: tokens.radii.md, backgroundColor: tokens.colors.inputFill, paddingHorizontal: tokens.space[2] }}>
            <Search size={14} color={tokens.colors.mutedForeground} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search assets"
              placeholderTextColor={tokens.colors.mutedForeground}
              accessibilityLabel="Search assets"
              style={{ flex: 1, color: tokens.colors.foreground, fontSize: 14, paddingVertical: 6 }}
            />
          </View>
        ) : null}
      </View>
      {!locationId ? (
        <AppText variant="caption">Choose a work location to pick assets there.</AppText>
      ) : assets.length === 0 ? (
        <AppText variant="caption">No assets are recorded at this work location or under it.</AppText>
      ) : (
        <View style={{ gap: tokens.space[2] }}>
          {selected.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.space[2] }}>
              {selected.map((asset) => (
                <View key={asset.id} style={{ flexDirection: "row", alignItems: "center", gap: tokens.space[1], maxWidth: "100%", borderRadius: tokens.radii.full, backgroundColor: tokens.colors.muted, paddingLeft: tokens.space[3], paddingRight: disabled ? tokens.space[3] : tokens.space[1], paddingVertical: 4 }}>
                  <AppText variant="caption">{asset.label}</AppText>
                  {disabled ? null : (
                    <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${asset.label}`} onPress={() => onToggle(asset.id)} hitSlop={8}>
                      <X size={14} color={tokens.colors.mutedForeground} />
                    </Pressable>
                  )}
                </View>
              ))}
            </View>
          ) : null}
          {visible.length === 0 ? (
            <AppText variant="caption">{`No assets match “${query.trim()}”.`}</AppText>
          ) : (
            <ScrollView style={{ maxHeight: 320 }} nestedScrollEnabled>
              {visible.map((asset) => {
                const on = selectedIds.includes(asset.id);
                return (
                  <Pressable
                    key={asset.id}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on, disabled }}
                    disabled={disabled}
                    onPress={() => onToggle(asset.id)}
                    style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: tokens.space[2], opacity: disabled ? 0.7 : 1 }}
                  >
                    <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: on ? tokens.colors.primary : tokens.colors.inputBorder, backgroundColor: on ? tokens.colors.primary : "transparent", alignItems: "center", justifyContent: "center" }}>
                      {on ? <Check size={12} color={tokens.colors.primaryForeground} strokeWidth={3} /> : null}
                    </View>
                    <AppText variant="body">{assetLabel(asset, locationId, locationNames)}</AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
          )}
        </View>
      )}
      <AppText variant="caption">Changing the location or the assets fills hazards, PPE, LOTOTO and gas tests again.</AppText>
    </View>
  );
}

export function PermitWizard({ mode, permitId, initialDetail, initialForm }: PermitWizardProps) {
  const { tokens } = useTheme();
  const [customHazardOpen, setCustomHazardOpen] = useState(false);
  const [openHazardKeys, setOpenHazardKeys] = useState<string[]>([]);
  const [customHazardDraft, setCustomHazardDraft] = useState({ name: "", description: "", risks: "", consequences: "", controls: "" });
  function toggleHazardDetails(key: string) {
    setOpenHazardKeys((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }
  const [form, setForm] = useState<PermitFormState>(
    initialForm ?? (initialDetail ? permitDetailToForm(initialDetail) : createEmptyPermitForm()),
  );
  const [currentPermitId, setCurrentPermitId] = useState<string | undefined>(permitId);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [signedName, setSignedName] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [queuedOffline, setQueuedOffline] = useState(false);
  // The revision this form was loaded or last saved at; the server refuses saves made against an older one.
  const [revision, setRevision] = useState(initialDetail?.permit.draftRevision ?? 0);
  // The form as last loaded or saved: the common ancestor when someone else's save has to be merged in.
  const [base, setBase] = useState<PermitFormState>(() => (initialDetail ? permitDetailToForm(initialDetail) : initialForm ?? createEmptyPermitForm()));
  // Values both people changed differently; each needs a choice before saving again.
  const [conflicts, setConflicts] = useState<FieldConflict[]>([]);
  const [attachments, setAttachments] = useState(initialDetail?.attachments ?? []);
  const [formOptions, setFormOptions] = useState<Awaited<ReturnType<typeof loadPermitFormOptions>> | null>(
    null,
  );
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [assetProcedures, setAssetProcedures] = useState<LototoProcedureListItem[]>([]);
  const [isolationCertificates, setIsolationCertificates] = useState<IsolationCertificateListRow[]>([]);
  const [gasOptions, setGasOptions] = useState<GasDefault[]>([]);
  const [gasCatalogue, setGasCatalogue] = useState<GasTestingRecord[]>([]);
  const [sites, setSites] = useState<PlaceSite[]>([]);
  const [workLocations, setWorkLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [publishedTemplates, setPublishedTemplates] = useState<PermitTemplateSummary[]>([]);
  const [templateListOpen, setTemplateListOpen] = useState(false);
  const [templateNote, setTemplateNote] = useState<string | null>(null);
  const [sourcePermitTemplateId, setSourcePermitTemplateId] = useState(initialDetail?.permit.sourcePermitTemplateId ?? null);
  const [gasNotice, setGasNotice] = useState<string | null>(null);
  const [gasLimitError, setGasLimitError] = useState<string | null>(null);
  const [extraGas, setExtraGas] = useState({ parameter: "", unit: "", minimum: "", maximum: "" });
  const [gasAddNotice, setGasAddNotice] = useState<{
    kind: "duplicate" | "restore";
    name: string;
    restoreIndex?: number;
  } | null>(null);
  const [siteSafetyEditModeSetting, setSiteSafetyEditModeSetting] = useState<SiteSafetyEditMode>("none");
  const [safetyOfficerRequired, setSafetyOfficerRequired] = useState(false);
  const [userRoles, setUserRoles] = useState<string[]>([]);
  const placeSelectionRef = useRef<string | null>(null);
  /** Place key whose gas list came from a template, so the place fill does not add tests over it. */
  const templateGasKeyRef = useRef<string | null>(
    initialDetail?.permit.sourcePermitTemplateId
      ? `${initialDetail.permit.workLocationId ?? ""}|${(initialDetail.assets ?? []).map((row) => row.assetId).sort().join(",")}`
      : null,
  );
  /** Last auto-applied isolation title per procedure id (for smart refresh). */
  const isolationDefaultRef = useRef<Map<string, string>>(new Map());
  /** The mandatory safety-officer default is applied once, so clearing it stays cleared. */
  const officerDefaulted = useRef(false);

  useEffect(() => {
    loadPermitFormOptions()
      .then((options) => {
        setFormOptions(options);
        if (mode !== "create") return;
        setForm((current) =>
          applyCreatePeopleDefaults(current, {
            userId: options.userId,
            roles: options.userRoles,
            safetyOfficerRequired: false,
          }),
        );
      })
      .catch(() => {
        setMessage("Failed to load form options");
      })
      .finally(() => setOptionsLoading(false));
  }, []);

  useEffect(() => {
    getLototoOptions()
      .then((options) => {
        setSiteSafetyEditModeSetting(options.siteSafetyEditMode ?? "none");
        setSafetyOfficerRequired(options.safetyOfficerRequired === true);
      })
      .catch(() => setSiteSafetyEditModeSetting("none"));
    getProfile()
      .then((profile) => setUserRoles(profile.roles ?? []))
      .catch(() => setUserRoles([]));
  }, []);

  useEffect(() => {
    if (mode !== "create" || currentPermitId || officerDefaulted.current || !safetyOfficerRequired) return;
    const userId = formOptions?.userId?.trim() ?? "";
    const roles = formOptions?.userRoles?.length ? formOptions.userRoles : userRoles;
    if (!userId || !roles.includes("safety-officer")) return;
    officerDefaulted.current = true;
    setForm((current) =>
      applyCreatePeopleDefaults(current, {
        userId,
        roles: ["safety-officer"],
        safetyOfficerRequired: true,
      }),
    );
  }, [mode, currentPermitId, safetyOfficerRequired, formOptions?.userId, formOptions?.userRoles, userRoles]);

  useEffect(() => {
    loadSiteDirectory()
      .then((rows) => {
        setSites(rows);
        setForm((current) => ({
          ...current,
          siteId: current.siteId || (mode === "create" && rows.length === 1 ? rows[0].id : ""),
        }));
      })
      .catch(() => setSites([]));
  }, [mode]);

  useEffect(() => {
    if (mode !== "create" || currentPermitId) return;
    let cancelled = false;
    permitTemplatesApi
      .list()
      .then((rows) => {
        if (cancelled) return;
        setPublishedTemplates(rows.filter((row) => row.status === "published").sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => {
        if (!cancelled) setPublishedTemplates([]);
      });
    return () => {
      cancelled = true;
    };
  }, [mode, currentPermitId]);

  useEffect(() => {
    if (!form.siteId) {
      setWorkLocations([]);
      return;
    }
    loadWorkLocationDirectory(form.siteId).then(setWorkLocations).catch(() => setWorkLocations([]));
  }, [form.siteId]);

  useEffect(() => {
    if (!form.siteId || !form.workLocationId) {
      setAssets([]);
      return;
    }
    const locationId = form.workLocationId;
    loadAssetDirectory(form.siteId, locationId)
      .then((rows) => {
        setAssets(rows);
        const allowed = new Set(rows.map((row) => row.id));
        setForm((current) => {
          if (current.workLocationId !== locationId) return current;
          const assetIds = current.assetIds.filter((id) => allowed.has(id));
          if (assetIds.length === current.assetIds.length) return current;
          return { ...current, assetIds };
        });
      })
      .catch(() => setAssets([]));
  }, [form.siteId, form.workLocationId]);

  const assetKey = form.assetIds.join(",");
  const placeSelectionKey = `${form.workLocationId}|${[...form.assetIds].sort().join(",")}`;

  useEffect(() => {
    const jobs: Promise<LototoProcedureListItem[]>[] = [];
    if (form.workLocationId) {
      jobs.push(listLototoProcedures({ workLocationId: form.workLocationId, published: true }).catch(() => []));
    }
    for (const id of form.assetIds) {
      jobs.push(listLototoProcedures({ assetId: id, published: true }).catch(() => []));
    }
    if (jobs.length === 0) {
      setAssetProcedures([]);
      return;
    }
    Promise.all(jobs)
      .then((lists) => {
        const byId = new Map<string, LototoProcedureListItem>();
        for (const row of lists.flat()) byId.set(row.id, row);
        setAssetProcedures([...byId.values()]);
      })
      .catch(() => setAssetProcedures([]));
  }, [form.workLocationId, assetKey, form.assetIds]);

  useEffect(() => {
    // Wait for catalogue options so hazard/PPE defaults are not applied against an empty list.
    if (optionsLoading || !formOptions) return;
    if (placeSelectionRef.current === null) {
      placeSelectionRef.current = placeSelectionKey;
      return;
    }
    if (placeSelectionRef.current === placeSelectionKey) return;
    placeSelectionRef.current = placeSelectionKey;
    const hazards = formOptions.hazards.map((hazard) => ({
      id: hazard.id,
      permitTypeCodes: hazard.permitTypeCodes,
      ppeIds: hazard.ppeIds ?? [],
    }));
    const permitTypeCode = formOptions.permitTypes.find((type) => type.id === form.permitTypeId)?.code;
    const hazardPlan = placeHazardPlan({
      hazards,
      locations: workLocations,
      assets,
      workLocationId: form.workLocationId,
      assetIds: form.assetIds,
      permitTypeCode,
    });
    const lototoPlan = placeLototoPlan({
      location: workLocations.find((row) => row.id === form.workLocationId),
      assets,
      assetIds: form.assetIds,
    });
    isolationDefaultRef.current = new Map();
    setForm((current) => {
      const kept = new Map(
        current.hazards.filter((row) => row.hazardCategoryId).map((row) => [row.hazardCategoryId, row]),
      );
      const custom = current.hazards.filter((row) => !row.hazardCategoryId && row.customName?.trim());
      const nextHazards = [
        ...[...hazardPlan.defaultOn].map(
          (id) =>
            kept.get(id) ?? {
              hazardCategoryId: id,
              extraConsequences: [],
              extraRisks: [],
              extraControls: [],
              omittedConsequences: [],
              omittedRisks: [],
              omittedControls: [],
            },
        ),
        ...custom,
      ];
      return {
        ...current,
        hazards:
          nextHazards.length > 0
            ? nextHazards
            : [
                {
                  hazardCategoryId: "",
                  extraConsequences: [],
                  extraRisks: [],
                  extraControls: [],
                  omittedConsequences: [],
                  omittedRisks: [],
                  omittedControls: [],
                },
              ],
        ppe: ppeForHazards({
          hazardIds: hazardPlan.defaultOn,
          hazards,
          manualOff: [],
          manualOn: [],
          previous: current.ppe,
        }),
        lototoRequired: lototoPlan.required,
        lototo: lototoPlan.required ? lototoPlan.procedureIds.map(emptyLototo) : [],
      };
    });
  }, [
    placeSelectionKey,
    workLocations,
    assets,
    form.workLocationId,
    form.assetIds,
    form.permitTypeId,
    formOptions,
    optionsLoading,
  ]);

  useEffect(() => {
    listIsolationCertificates()
      .then(setIsolationCertificates)
      .catch(() => setIsolationCertificates([]));
  }, []);

  const lototoProcedureKey = form.lototo.map((item) => item.procedureId).join(",");
  useEffect(() => {
    if (!form.lototoRequired) return;
    setForm((current) => {
      let changed = false;
      const lototo = current.lototo.map((item) => {
        if (item.certificateId?.trim() || !item.procedureId) return item;
        const procedure = assetProcedures.find((row) => row.id === item.procedureId);
        if (!procedure) return item;
        const suggested = defaultIsolationTitle({
          permitTitle: current.title,
          procedureCode: procedure.code,
          procedureTitle: procedure.title,
        });
        const previous = isolationDefaultRef.current.get(item.procedureId) ?? "";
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
  }, [form.title, form.lototoRequired, assetProcedures, lototoProcedureKey]);

  useEffect(() => {
    let cancelled = false;
    listGasTesting()
      .then((rows) => {
        if (!cancelled) setGasCatalogue(rows.filter((row) => row.isActive !== false));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const placeKey = `${form.workLocationId}|${[...form.assetIds].sort().join(",")}`;
    if (templateGasKeyRef.current && templateGasKeyRef.current !== placeKey) templateGasKeyRef.current = null;
    if (!form.workLocationId) {
      setGasOptions([]);
      return;
    }
    let cancelled = false;
    gasDefaults(form.workLocationId, form.assetIds)
      .then((rows) => {
        if (cancelled) return;
        setGasOptions(rows);
        if (templateGasKeyRef.current === placeKey) return;
        const tests = rows.map((row) => ({
          gasTestingCatalogueId: row.catalogueId,
          parameter: row.parameter,
          unit: row.unit,
          minimum: row.minimum,
          maximum: row.maximum,
          sourceName: row.minimumSource?.name,
        }));
        if (!form.gasReady && form.gasTesting.length > 0) {
          setGasNotice("Gas tests were recalculated from this place and the selected assets. Tests you added are kept.");
        }
        setForm((current) => {
          const currentKey = `${current.workLocationId}|${[...current.assetIds].sort().join(",")}`;
          if (currentKey !== placeKey) return current;
          const removedByParameter = new Map(
            current.gasTesting
              .filter((row) => row.gasTestingCatalogueId && row.removedReason?.trim())
              .map((row) => [row.parameter?.trim().toLowerCase() ?? "", row.removedReason]),
          );
          const assigned = tests.map((row) => ({
            ...row,
            removedReason: removedByParameter.get(row.parameter?.trim().toLowerCase() ?? ""),
          }));
          const present = new Set(
            current.gasTesting.map((row) => (row.parameter ?? "").trim().toLowerCase()).filter(Boolean),
          );
          const missing = assigned.filter((row) => !present.has((row.parameter ?? "").trim().toLowerCase()));
          if (current.gasReady) {
            if (missing.length === 0) return current;
            return { ...current, gasTestingRequired: true, gasTesting: [...missing, ...current.gasTesting] };
          }
          const extra = current.gasTesting.filter((row) => {
            const key = (row.parameter ?? "").trim().toLowerCase();
            return Boolean(key) && !assigned.some((item) => (item.parameter ?? "").trim().toLowerCase() === key);
          });
          return {
            ...current,
            gasReady: true,
            gasTesting: [...assigned, ...extra],
            gasTestingRequired: assigned.length > 0 || extra.length > 0,
          };
        });
      })
      .catch(() => {
        if (!cancelled) setForm((current) => (current.gasReady ? current : { ...current, gasReady: true }));
      });
    return () => {
      cancelled = true;
    };
  }, [form.workLocationId, assetKey, form.assetIds]);

  const permitStatus = initialDetail?.permit.status ?? "draft";
  const isReadOnly = !isEditablePermitStatus(permitStatus);
  const operatorOnly = shouldSaveExecutorPayload(formOptions?.userRoles ?? userRoles);
  const customHazardReady =
    customHazardDraft.name.trim().length > 0 &&
    customHazardDraft.risks.split("\n").some((line) => line.trim()) &&
    customHazardDraft.controls.split("\n").some((line) => line.trim());

  function addCustomHazard(askOrganisation: boolean) {
    if (!customHazardReady) return;
    const lines = (value: string) => value.split("\n").map((line) => line.trim()).filter(Boolean);
    const customKey = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (char) => {
      const n = Math.floor(Math.random() * 16);
      return (char === "x" ? n : (n & 0x3) | 0x8).toString(16);
    });
    setForm({
      ...form,
      hazards: [
        ...form.hazards,
        {
          hazardCategoryId: "",
          customKey,
          customName: customHazardDraft.name.trim(),
          customDescription: customHazardDraft.description.trim(),
          catalogueRequest: askOrganisation ? "pending" : "none",
          extraRisks: lines(customHazardDraft.risks),
          extraConsequences: lines(customHazardDraft.consequences),
          extraControls: lines(customHazardDraft.controls),
          omittedConsequences: [],
          omittedRisks: [],
          omittedControls: [],
        },
      ],
    });
    setCustomHazardDraft({ name: "", description: "", risks: "", consequences: "", controls: "" });
    setCustomHazardOpen(false);
  }

  const persistDraft = useCallback(async (): Promise<{ id: string; revision: number; queued: boolean }> => {
    const payload = {
      ...formToSavePayload(form, {
        executorOnly: shouldSaveExecutorPayload(formOptions?.userRoles ?? []),
      }),
      ...(sourcePermitTemplateId ? { permitTemplateId: sourcePermitTemplateId } : {}),
    };
    let id = currentPermitId;
    let baseRevision = revision;
    // A permit created offline has a local id until its create syncs; then use the server id.
    if (id && isLocalPermitId(id)) {
      const serverId = (await getLocalIdMap()).get(id);
      if (serverId) {
        id = serverId;
        setCurrentPermitId(serverId);
      } else {
        // Created offline at revision 0; each save queued behind the create adds one.
        baseRevision = await countPendingSaves(`/permits/${id}`);
      }
    }

    try {
      if (isLocalPermitId(id)) {
        // Its create has not synced yet, so this save can only be queued behind it.
        throw new TypeError("Network request failed");
      }
      if (!id) {
        const created = await createPermit({
          permitTypeId: form.permitTypeId,
          title: form.title,
          workScope: form.workScope || undefined,
          currentStep: toStoredStep(form.currentStep),
        });
        // Keep the id before the follow-up save, so a failed save is retried as a save, not a second create.
        id = created.permit.id;
        baseRevision = created.permit.draftRevision;
        setCurrentPermitId(id);
        setRevision(baseRevision);
      }

      if (conflicts.length) {
        // Not the server's conflict code: this must not fetch and merge again.
        throw new ApiError("Choose which value to keep for each one listed above, then save again.", "CONFLICT_UNRESOLVED");
      }
      const saved = await savePermitDraft(id, { ...payload, expectedRevision: baseRevision });
      // Show what the server stored, such as Site Safety it filled in for a changed place.
      setForm(permitDetailToForm(saved));
      setBase(permitDetailToForm(saved));
      setRevision(saved.permit.draftRevision);
      if (saved.permit.sourcePermitTemplateId) {
        setSourcePermitTemplateId(saved.permit.sourcePermitTemplateId);
        templateGasKeyRef.current = `${saved.permit.workLocationId ?? ""}|${(saved.assets ?? []).map((row) => row.assetId).sort().join(",")}`;
      }
      setQueuedOffline(false);
      return { id, revision: saved.permit.draftRevision, queued: false };
    } catch (error) {
      if (isRevisionConflict(error) && id) {
        // Merge in the other person's save: their unrelated changes are kept, this person's are kept,
        // and values both changed are listed for a choice. Saving again stays an explicit step.
        const latest = await getPermit(id);
        const savedForm = permitDetailToForm(latest);
        const result = mergeAfterConflict(base, form, savedForm);
        setForm({ ...result.merged, currentStep: form.currentStep });
        setBase(savedForm);
        setConflicts(result.conflicts);
        setRevision(latest.permit.draftRevision);
        throw new ApiError(
          result.conflicts.length
            ? "Someone else saved this permit. Their other changes are now in the form and yours are kept. Choose which value to keep where you both changed it, then save again."
            : "Someone else saved this permit. Their changes are now in the form and yours are kept. Save again to save both.",
          "PERMIT_REVISION_CONFLICT",
          409,
        );
      }
      if (!isOfflineError(error)) {
        throw error;
      }

      const localId = id ?? createLocalId();
      await saveLocalPermitDraft(localId, form.title || "Untitled permit", payload);

      // A new permit is queued as one create with everything entered (it starts at revision 0).
      // Saves carry the revision they were made against; on replay a newer server copy makes
      // them fail visibly instead of overwriting it.
      if (id) {
        await queuePermitMutation({ method: "PATCH", path: `/permits/${id}`, payload: { ...payload, expectedRevision: baseRevision } });
      } else {
        await queuePermitMutation({ method: "POST", path: "/permits", payload, localRef: localId });
      }

      setCurrentPermitId(localId);
      setRevision(id ? baseRevision + 1 : 0);
      setQueuedOffline(true);
      // A queued save bumps the revision once when it replays; a create leaves it at 0.
      return { id: localId, revision: id ? baseRevision + 1 : 0, queued: true };
    }
  }, [currentPermitId, form, formOptions?.userRoles, revision, base, conflicts.length, sourcePermitTemplateId]);

  const conflictLabel = (key: string) => {
    const [kind, a] = key.split(":");
    if (kind === "field") return a.replace(/Id$/, "").replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase());
    return "Form";
  };
  const describeValue = (value: unknown): string => {
    if (value === undefined || value === null || value === "") return "empty";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (Array.isArray(value)) return value.length === 0 ? "none" : `${value.length} item${value.length === 1 ? "" : "s"}`;
    if (typeof value === "object") return (value as { name?: string }).name ?? "set";
    const lists: (readonly { id: string; name: string }[] | undefined)[] = [formOptions?.permitTypes, formOptions?.departments, sites, workLocations, assets];
    return lists.flatMap((list) => list ?? []).find((row) => row.id === value)?.name ?? String(value);
  };

  const startFromTemplate = async (templateId: string) => {
    setIsBusy(true);
    setMessage(null);
    try {
      const template = await permitTemplatesApi.get(templateId);
      let siteId = "";
      if (template.workLocationId) {
        try {
          siteId = (await getWorkLocation(template.workLocationId)).siteId;
        } catch {
          siteId = "";
        }
      }
      const roles = formOptions?.userRoles?.length ? formOptions.userRoles : userRoles;
      const next = lototoCrewWithOperator(
        applyCreatePeopleDefaults(formFromPermitTemplate(template, siteId || form.siteId), {
          userId: formOptions?.userId ?? "",
          roles,
          safetyOfficerRequired,
          allowReceiverAsOperator: template.allowReceiverAsOperator === true,
        }),
      );
      if (
        next.safetyOfficers.some((officer) => officer.workforceUserId.trim()) ||
        (safetyOfficerRequired && (formOptions?.userId ?? "").trim())
      ) {
        officerDefaulted.current = true;
      }
      const placeKey = `${next.workLocationId}|${[...next.assetIds].sort().join(",")}`;
      placeSelectionRef.current = placeKey;
      templateGasKeyRef.current = placeKey;
      isolationDefaultRef.current = new Map();
      setSourcePermitTemplateId(template.id);
      setGasNotice(null);
      setForm(next);
      setTemplateListOpen(false);
      setTemplateNote(`Using ${template.name}. Set the title, the work description, the exact spot, and the dates.`);
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "That template could not be used. Fill in the form instead.");
    } finally {
      setIsBusy(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!form.permitTypeId.trim()) {
      setMessage("Permit type is required");
      return;
    }
    if (!form.title.trim()) {
      setMessage("Title is required");
      return;
    }
    setIsBusy(true);
    setMessage(null);
    try {
      const saved = await persistDraft();
      setMessage(saved.queued ? "Draft saved on this phone. Pending server confirmation." : "Draft saved");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Failed to save draft");
    } finally {
      setIsBusy(false);
    }
  };


  const handlePickAttachment = async () => {
    if (!currentPermitId) {
      setMessage("Save the draft before uploading attachments");
      return;
    }

    const result = await DocumentPicker.getDocumentAsync({
      copyToCacheDirectory: true,
      multiple: false,
    });

    if (result.canceled || !result.assets?.[0]) {
      return;
    }

    const asset = result.assets[0];
    setIsBusy(true);
    setMessage(null);
    try {
      const uploaded = await uploadPermitAttachment(currentPermitId, {
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType ?? "application/octet-stream",
      });
      setAttachments((current) => [...current, uploaded]);
      setMessage("Attachment uploaded");
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : "Failed to upload attachment");
    } finally {
      setIsBusy(false);
    }
  };

  const handleSubmit = async () => {
    const allErrors = PERMIT_WIZARD_STEPS.flatMap((_, index) => (index === 4 ? [] : validateStep(form, index)));
    setErrors(allErrors);
    if (allErrors.length > 0) {
      return;
    }
    const initiatorName = (signedName ?? formOptions?.userName ?? "").trim();
    if (!initiatorName) {
      setMessage("Type your name before submitting.");
      return;
    }

    setIsBusy(true);
    setMessage(null);
    try {
      // Always save the current edits first; submit only after that save, at its revision.
      const { id, revision: savedRevision, queued } = await persistDraft();
      if (queued) {
        await queuePermitMutation({ method: "POST", path: `/permits/${id}/submit`, payload: { expectedRevision: savedRevision, signedName: initiatorName } });
        setMessage("Submission is waiting for the server. It is not submitted until it syncs.");
        router.replace("/permits");
        return;
      }

      await submitPermit(id, savedRevision, initiatorName);
      router.replace(`/permits/${id}`);
    } catch (error) {
      if (error instanceof ApiError && Array.isArray(error.details)) {
        setErrors(error.details as string[]);
      }
      setMessage(error instanceof ApiError ? error.message : "Failed to submit permit");
    } finally {
      setIsBusy(false);
    }
  };

  const last = PERMIT_WIZARD_STEPS.length - 1;
  const safetyOfficerCount = form.safetyOfficers.filter((row) => row.workforceUserId.trim()).length;
  const needsSafety = safetyOfficerCount > 0;
  const step = form.currentStep === 4 ? (needsSafety ? 5 : last) : form.currentStep;
  // Steps up to the furthest one reached can be revisited from the step bar; an existing permit opens all of them.
  const [reached, setReached] = useState(mode === "edit" ? last : step);
  const goTo = (next: number) => {
    setErrors([]);
    setReached((r) => Math.max(r, next));
    setForm((current) => ({ ...current, currentStep: next }));
  };
  const handleNext = () => {
    // Site safety (step 2) completeness is enforced at handoff/submit, not on Next.
    const stepErrors = isReadOnly || step === 2
      ? []
      : validateStep(form, step);
    setErrors(stepErrors);
    if (stepErrors.length === 0) goTo(step === 3 ? (needsSafety ? 5 : last) : step + 1);
  };

  const nameIn = (list: { id: string; name: string }[] | undefined, id: string) => list?.find((row) => row.id === id)?.name;
  const hazardIds = form.hazards.map((h) => h.hazardCategoryId).filter(Boolean);
  const permitTypeCode = formOptions?.permitTypes.find((type) => type.id === form.permitTypeId)?.code;
  const hazardCatalogue = (formOptions?.hazards ?? []).map((hazard) => ({
    id: hazard.id,
    permitTypeCodes: hazard.permitTypeCodes,
    ppeIds: hazard.ppeIds ?? [],
  }));
  const hazardPlan = placeHazardPlan({
    hazards: hazardCatalogue,
    locations: workLocations,
    assets,
    workLocationId: form.workLocationId,
    assetIds: form.assetIds,
    permitTypeCode,
  });
  const lototoPlan = placeLototoPlan({
    location: workLocations.find((row) => row.id === form.workLocationId),
    assets,
    assetIds: form.assetIds,
  });
  const baselineHazardIds = hazardPlan.defaultOn;
  const baselinePpeIds = linkedPpeIds(hazardPlan.defaultOn, hazardCatalogue);
  const baselineLototoIds = new Set(lototoPlan.procedureIds);
  const baselineGasIds = new Set(
    gasOptions.map((row) => row.catalogueId).filter((id): id is string => Boolean(id)),
  );
  const siteSafetyMode = effectiveSiteSafetyEditMode(siteSafetyEditModeSetting, userRoles);
  const templateLocked = Boolean(sourcePermitTemplateId) && siteSafetyMode !== "none";
  const siteDetailsLocked = isReadOnly || templateLocked;
  const offeredHazards = (formOptions?.hazards ?? []).filter(
    (hazard) =>
      hazardPlan.listedIds.has(hazard.id) ||
      hazardFitsPermitType(hazard.permitTypeCodes, permitTypeCode) ||
      hazardIds.includes(hazard.id),
  );
  const ppeIds = form.ppe.map((p) => p.ppeCatalogueId).filter(Boolean);
  const notSet = "Not set";
  const crewNames = form.executors.map((e) => nameIn(formOptions?.executors, e.workforceUserId ?? "")).filter(Boolean).join(", ");
  const reviewSections: { step: number; rows: [string, string][] }[] = [
    { step: 0, rows: [["Type", nameIn(formOptions?.permitTypes, form.permitTypeId) ?? notSet], ["Title", form.title || notSet], ["Work", form.workScope || "—"]] },
    {
      step: 1,
      rows: [
        ["Site", nameIn(sites, form.siteId) ?? notSet],
        ["Work location", workLocations.find((row) => row.id === form.workLocationId)?.pathText || nameIn(workLocations, form.workLocationId) || notSet],
        ["Exact spot", form.exactSpot.trim() || "—"],
        ["Assets", assets.filter((row) => form.assetIds.includes(row.id)).map((row) => `${row.code} — ${row.name}`).join(", ") || "—"],
        ["When", formatWindow(form.plannedStartAt || null, form.plannedEndAt || null)],
      ],
    },
    {
      step: 2,
      rows: [
        ["Hazards", hazardIds.map((id) => nameIn(formOptions?.hazards, id)).join(", ") || notSet],
        ["PPE", ppeIds.map((id) => nameIn(formOptions?.ppe, id)).join(", ") || notSet],
        ["Isolation", form.lototoRequired ? `${form.lototo.filter((l) => l.procedureId).length} procedure(s)` : "Not needed"],
        ["Gas testing", form.gasTestingRequired ? `${form.gasTesting.filter((g) => g.gasTestingCatalogueId).length} test(s)` : "Not needed"],
      ],
    },
    { step: 3, rows: [["Crew", crewNames || notSet]] },
  ];

  return (
    <Screen
      key={step}
      footer={
        <ActionBar>
          {step > 0 ? (
            <Button
              label="Back"
              variant="outline"
              onPress={() => goTo(step === 5 || (step === last && !needsSafety) ? 3 : step - 1)}
              style={{ marginRight: "auto" }}
            />
          ) : null}
          {!isReadOnly ? <Button label="Save draft" variant="secondary" icon={Save} loading={isBusy} onPress={() => void handleSaveDraft()} /> : null}
          {step < last ? (
            <Button label="Next" icon={ChevronRight} onPress={handleNext} />
          ) : !isReadOnly ? (
            <Button label="Submit" icon={Send} disabled={isBusy || !(signedName ?? formOptions?.userName ?? "").trim()} onPress={() => void handleSubmit()} />
          ) : null}
        </ActionBar>
      }
    >
      <PageHeader
        title={mode === "create" ? "Create permit" : "Edit permit"}
        description={STEP_INTRO[step]}
        back={{ label: "Permits", href: "/permits" }}
      />
      <StepBar step={step} reached={reached} onPick={goTo} />

      {queuedOffline ? <Banner tone="warning" title="Saved on this phone">Not sent yet: the permit reaches the server when the connection returns.</Banner> : null}
      {errors.length > 0 ? (
        <Banner tone="danger" title={step === last ? "Complete these before submitting" : "Complete this step to continue"}>
          <View style={{ gap: 2 }}>
            {errors.map((error) => (
              <AppText key={error} variant="caption" tone="danger">{`• ${error}`}</AppText>
            ))}
          </View>
        </Banner>
      ) : null}
      {message ? <Banner tone="info">{message}</Banner> : null}
      {conflicts.map((item) => (
        <Banner key={item.key} tone="warning" title={conflictLabel(item.key)}>
          <AppText variant="caption">{`Saved: ${describeValue(item.saved)}`}</AppText>
          <AppText variant="caption">{`Yours: ${describeValue(item.yours)}`}</AppText>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.space[2], marginTop: tokens.space[2] }}>
            {(["yours", "saved"] as const).map((keep) => (
              <Button
                key={keep}
                label={keep === "yours" ? "Keep mine" : "Use saved"}
                variant={keep === "yours" ? "primary" : "outline"}
                size="sm"
                onPress={() => {
                  setForm((current) => resolveConflict(current, item, keep));
                  setConflicts((current) => current.filter((c) => c.key !== item.key));
                }}
              />
            ))}
          </View>
        </Banner>
      ))}

      {optionsLoading ? <ActivityIndicator color={tokens.colors.primary} style={{ marginTop: tokens.space[6] }} /> : null}

      {step === 0 && !optionsLoading && mode === "create" && !currentPermitId && publishedTemplates.length > 0 ? (
        <View style={{ gap: tokens.space[2] }}>
          <Button label="Use a template" variant="outline" onPress={() => setTemplateListOpen((open) => !open)} />
          {templateListOpen ? (
            <View style={{ gap: tokens.space[2] }}>
              <AppText variant="caption">Copies the permit type, place, assets, site safety, operator, safety officers and crew. Title, description, exact spot and dates stay empty.</AppText>
              {publishedTemplates.map((template) => {
                const typeName = formOptions?.permitTypes.find((type) => type.id === template.permitTypeId)?.name;
                return (
                  <Pressable
                    key={template.id}
                    accessibilityRole="button"
                    disabled={isBusy}
                    onPress={() => void startFromTemplate(template.id)}
                    style={{ minHeight: 44, justifyContent: "center", borderWidth: 1, borderColor: tokens.colors.inputBorder, borderRadius: tokens.radii.md, paddingHorizontal: tokens.space[3], paddingVertical: tokens.space[2] }}
                  >
                    <AppText variant="body">{template.code ? `${template.name} (${template.code})` : template.name}</AppText>
                    {typeName ? <AppText variant="caption">{typeName}</AppText> : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}
        </View>
      ) : null}
      {step === 0 && templateNote ? <Banner tone="success">{templateNote}</Banner> : null}

      {step === 0 && !optionsLoading ? (
        <>
          <StepCard title="Type of work" description="Choose the one that fits best. It decides the checks that follow.">
            <ChoiceGroup
              options={(formOptions?.permitTypes ?? []).map((item) => ({ key: item.id, label: item.name, color: item.color ?? undefined, swatch: item.color ?? undefined }))}
              value={form.permitTypeId || null}
              disabled={isReadOnly || templateLocked}
              onChange={(permitTypeId) => {
                const nextCode = formOptions?.permitTypes.find((type) => type.id === permitTypeId)?.code;
                const kept = form.hazards.filter((row) => {
                  if (!row.hazardCategoryId) return true;
                  const catalogue = formOptions?.hazards.find((hazard) => hazard.id === row.hazardCategoryId);
                  return hazardFitsPermitType(catalogue?.permitTypeCodes, nextCode);
                });
                setForm({ ...form, permitTypeId, hazards: kept });
              }}
            />
          </StepCard>
          <StepCard title="The job">
            <TextField label="Title" required value={form.title} editable={!isReadOnly} onChangeText={(value) => setForm((current) => ({ ...current, title: value }))} placeholder="Title of the permit, e.g. Replace pump seal" />
            <TextField label="What will be done" multiline value={form.workScope} editable={!isReadOnly} onChangeText={(value) => setForm({ ...form, workScope: value })} placeholder="What will be done and how, e.g. Isolate, drain and replace the seal" />
          </StepCard>
        </>
      ) : null}

      {step === 1 && !optionsLoading ? (
        <>
          <StepCard title="Where">
            <SelectField
              label="Site"
              value={form.siteId}
              options={sites.map((item) => ({ value: item.id, label: item.code ? `${item.name} (${item.code})` : item.name }))}
              placeholder="Choose site"
              required
              disabled={isReadOnly || templateLocked || operatorOnly}
              onChange={(siteId) =>
                setForm({
                  ...form,
                  siteId,
                  workLocationId: "",
                  assetIds: [],
                  gasReady: false,
                  gasTesting: [],
                  gasTestingRequired: false,
                  lototo: [],
                  lototoRequired: false,
                })
              }
            />
            <SelectField
              label="Work location"
              value={form.workLocationId}
              options={workLocations.map((item) => ({ value: item.id, label: item.pathText || item.name }))}
              placeholder={form.siteId ? "Choose work location" : "Choose a site first"}
              required
              disabled={isReadOnly || templateLocked || operatorOnly || !form.siteId}
              onChange={(workLocationId) =>
                setForm({
                  ...form,
                  workLocationId,
                  assetIds: [],
                  gasReady: false,
                  gasTesting: [],
                  gasTestingRequired: false,
                  lototo: [],
                  lototoRequired: false,
                })
              }
            />
            <TextField
              label="Exact spot"
              hint="Optional"
              value={form.exactSpot}
              editable={!isReadOnly && !operatorOnly}
              onChangeText={(exactSpot) => setForm({ ...form, exactSpot })}
              placeholder="A spot inside the work location, e.g. north side of the pump skid"
            />
            <PermitAssets
              locationId={form.workLocationId}
              assets={assets}
              locationNames={Object.fromEntries(workLocations.map((row) => [row.id, row.pathText || row.name]))}
              selectedIds={form.assetIds}
              disabled={isReadOnly || templateLocked || operatorOnly}
              onToggle={(id) => {
                const assetIds = form.assetIds.includes(id) ? form.assetIds.filter((row) => row !== id) : [...form.assetIds, id];
                setForm({ ...form, assetIds, gasReady: false });
              }}
            />
          </StepCard>
          <StepCard title="When" description="Pick a common window, or set the start and end yourself.">
            {!isReadOnly ? (
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: tokens.space[2] }}>
                {schedulePresets().map((preset) => (
                  <Button key={preset.label} label={preset.label} variant="outline" size="sm" icon={CalendarClock} onPress={() => setForm({ ...form, plannedStartAt: preset.start, plannedEndAt: preset.end })} />
                ))}
              </View>
            ) : null}
            <DateTimeField label="Start" required value={form.plannedStartAt} disabled={isReadOnly} onChange={(value) => setForm({ ...form, plannedStartAt: value })} />
            <DateTimeField label="End" required value={form.plannedEndAt} disabled={isReadOnly} onChange={(value) => setForm({ ...form, plannedEndAt: value })} />
          </StepCard>
        </>
      ) : null}

      {step === 2 && !optionsLoading ? (
        <>
          <StepCard title="Hazards" description="Tap every hazard present at this job.">
            <ChoiceGroup
              options={offeredHazards.map((item) => ({ key: item.id, label: item.name }))}
              value={hazardIds}
              disabled={siteDetailsLocked}
              optionDisabled={(id, selected) => !canToggleHazard(siteSafetyMode, id, selected, baselineHazardIds)}
              onChange={(id) => {
                const selected = hazardIds.includes(id);
                if (!canToggleHazard(siteSafetyMode, id, selected, baselineHazardIds)) return;
                const custom = form.hazards.filter((row) => !row.hazardCategoryId && row.customName?.trim());
                const next = toggleRow(
                  form.hazards.filter((row) => row.hazardCategoryId),
                  "hazardCategoryId",
                  id,
                  {
                    description: "",
                    extraConsequences: [],
                    extraRisks: [],
                    extraControls: [],
                    omittedConsequences: [],
                    omittedRisks: [],
                    omittedControls: [],
                  },
                );
                setForm({ ...form, hazards: [...next, ...custom] });
              }}
            />
            {form.hazards.filter((h) => h.hazardCategoryId).map((hazard) => {
              const catalogue = formOptions?.hazards.find((row) => row.id === hazard.hazardCategoryId);
              const detailsOpen = openHazardKeys.includes(hazard.hazardCategoryId);
              const detailsLocked =
                siteDetailsLocked ||
                isConfiguredHazardLocked(siteSafetyMode, hazard.hazardCategoryId, baselineHazardIds);
              const origin = originLabel(hazardPlan.origin.get(hazard.hazardCategoryId));
              return (
                <Card key={hazard.hazardCategoryId}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: tokens.space[2] }}>
                    <View style={{ flex: 1, gap: tokens.space[1] }}>
                      <AppText variant="body">{catalogue?.name ?? "Hazard no longer offered"}</AppText>
                      <AppText variant="caption">
                        {catalogue?.category || "Uncategorised"}
                        {catalogue?.severity ? ` · ${catalogue.severity}` : ""}
                      </AppText>
                      {catalogue?.description ? <AppText variant="caption">{catalogue.description}</AppText> : null}
                      {origin ? <AppText variant="caption">{origin}</AppText> : null}
                    </View>
                    <Button
                      label={detailsOpen ? "Hide" : "View"}
                      variant="ghost"
                      size="sm"
                      icon={ChevronDown}
                      onPress={() => toggleHazardDetails(hazard.hazardCategoryId)}
                    />
                  </View>
                  {detailsOpen ? (
                    <>
                      <HazardLineList
                        title="Risks"
                        empty="No risks configured for this hazard."
                        items={catalogue?.risks ?? []}
                        omitted={hazard.omittedRisks ?? []}
                        extras={hazard.extraRisks ?? []}
                        disabled={detailsLocked}
                        onOmit={(omittedRisks) =>
                          setForm({ ...form, hazards: form.hazards.map((row) => (row.hazardCategoryId === hazard.hazardCategoryId ? { ...row, omittedRisks } : row)) })
                        }
                        onExtrasChange={(extraRisks) =>
                          setForm({ ...form, hazards: form.hazards.map((row) => (row.hazardCategoryId === hazard.hazardCategoryId ? { ...row, extraRisks } : row)) })
                        }
                      />
                      <HazardLineList
                        title="Consequences"
                        empty="No consequences configured for this hazard."
                        items={catalogue?.consequences ?? []}
                        omitted={hazard.omittedConsequences ?? []}
                        extras={hazard.extraConsequences ?? []}
                        disabled={detailsLocked}
                        onOmit={(omittedConsequences) =>
                          setForm({
                            ...form,
                            hazards: form.hazards.map((row) => (row.hazardCategoryId === hazard.hazardCategoryId ? { ...row, omittedConsequences } : row)),
                          })
                        }
                        onExtrasChange={(extraConsequences) =>
                          setForm({
                            ...form,
                            hazards: form.hazards.map((row) => (row.hazardCategoryId === hazard.hazardCategoryId ? { ...row, extraConsequences } : row)),
                          })
                        }
                      />
                      <HazardLineList
                        title="Safety / controls"
                        empty="No controls configured for this hazard."
                        items={catalogue?.controls ?? []}
                        omitted={hazard.omittedControls ?? []}
                        extras={hazard.extraControls ?? []}
                        disabled={detailsLocked}
                        onOmit={(omittedControls) =>
                          setForm({
                            ...form,
                            hazards: form.hazards.map((row) => (row.hazardCategoryId === hazard.hazardCategoryId ? { ...row, omittedControls } : row)),
                          })
                        }
                        onExtrasChange={(extraControls) =>
                          setForm({
                            ...form,
                            hazards: form.hazards.map((row) => (row.hazardCategoryId === hazard.hazardCategoryId ? { ...row, extraControls } : row)),
                          })
                        }
                      />
                      <TextField
                        label={`How ${catalogue?.name?.toLowerCase() ?? "it"} is controlled`}
                        hint="Optional"
                        value={hazard.description}
                        editable={!detailsLocked}
                        onChangeText={(description) => setForm({ ...form, hazards: form.hazards.map((h) => (h === hazard ? { ...h, description } : h)) })}
                        placeholder="How this hazard is controlled, e.g. continuous gas monitoring"
                      />
                    </>
                  ) : null}
                </Card>
              );
            })}
            {form.hazards.filter((hazard) => hazard.customName?.trim()).map((hazard) => {
              const detailsOpen = openHazardKeys.includes(hazard.customKey ?? "");
              return (
                <Card key={hazard.customKey}>
                  <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: tokens.space[2] }}>
                    <View style={{ flex: 1, gap: tokens.space[1] }}>
                      <AppText variant="body">{hazard.customName}</AppText>
                      <AppText variant="caption">Uncategorised</AppText>
                      {hazard.customDescription?.trim() ? <AppText variant="caption">{hazard.customDescription}</AppText> : null}
                      <AppText variant="caption">
                        Added for this permit
                        {hazard.catalogueRequest === "pending" ? ". Sent for the organisation hazard list" : ""}
                        {hazard.catalogueRequest === "approved" ? ". On the organisation hazard list" : ""}
                        {hazard.catalogueRequest === "rejected" ? ". Stays on this permit only" : ""}
                      </AppText>
                    </View>
                    <Button
                      label={detailsOpen ? "Hide" : "View"}
                      variant="ghost"
                      size="sm"
                      icon={ChevronDown}
                      onPress={() => toggleHazardDetails(hazard.customKey ?? "")}
                    />
                  </View>
                  {detailsOpen ? (
                    <>
                      <HazardLineList
                        title="Risks"
                        empty="No risks configured for this hazard."
                        items={[]}
                        extras={hazard.extraRisks ?? []}
                        disabled={siteDetailsLocked}
                        onExtrasChange={(extraRisks) =>
                          setForm({ ...form, hazards: form.hazards.map((row) => (row.customKey === hazard.customKey ? { ...row, extraRisks } : row)) })
                        }
                      />
                      <HazardLineList
                        title="Consequences"
                        empty="No consequences configured for this hazard."
                        items={[]}
                        extras={hazard.extraConsequences ?? []}
                        disabled={siteDetailsLocked}
                        onExtrasChange={(extraConsequences) =>
                          setForm({ ...form, hazards: form.hazards.map((row) => (row.customKey === hazard.customKey ? { ...row, extraConsequences } : row)) })
                        }
                      />
                      <HazardLineList
                        title="Safety / controls"
                        empty="No controls configured for this hazard."
                        items={[]}
                        extras={hazard.extraControls ?? []}
                        disabled={siteDetailsLocked}
                        onExtrasChange={(extraControls) =>
                          setForm({ ...form, hazards: form.hazards.map((row) => (row.customKey === hazard.customKey ? { ...row, extraControls } : row)) })
                        }
                      />
                    </>
                  ) : null}
                  {!siteDetailsLocked && canAddCustomHazard(siteSafetyMode) ? (
                    <Button
                      label="Remove"
                      variant="outline"
                      size="sm"
                      onPress={() => setForm({ ...form, hazards: form.hazards.filter((row) => row.customKey !== hazard.customKey) })}
                    />
                  ) : null}
                </Card>
              );
            })}
            {!siteDetailsLocked && canAddCustomHazard(siteSafetyMode) && customHazardOpen ? (
              <Card>
                <TextField label="Name" value={customHazardDraft.name} onChangeText={(name) => setCustomHazardDraft({ ...customHazardDraft, name })} placeholder="Hazard name, e.g. Oxygen deficiency" />
                <TextField label="Description" hint="Optional" value={customHazardDraft.description} onChangeText={(description) => setCustomHazardDraft({ ...customHazardDraft, description })} placeholder="What the hazard is and how it arises" />
                <TextField label="Risks" hint="One per line" multiline value={customHazardDraft.risks} onChangeText={(risks) => setCustomHazardDraft({ ...customHazardDraft, risks })} placeholder="One risk per line, e.g. Oxygen below 19.5%" />
                <TextField label="Consequences" hint="Optional. One per line" multiline value={customHazardDraft.consequences} onChangeText={(consequences) => setCustomHazardDraft({ ...customHazardDraft, consequences })} placeholder="One consequence per line, e.g. Unconsciousness" />
                <TextField label="Controls" hint="One per line" multiline value={customHazardDraft.controls} onChangeText={(controls) => setCustomHazardDraft({ ...customHazardDraft, controls })} placeholder="One control per line, e.g. Continuous gas monitoring" />
                <Button label="Add to this permit only" disabled={!customHazardReady} onPress={() => addCustomHazard(false)} />
                <Button label="Add to this permit and ask the organisation" variant="outline" disabled={!customHazardReady} onPress={() => addCustomHazard(true)} />
                <Button label="Cancel" variant="outline" onPress={() => setCustomHazardOpen(false)} />
              </Card>
            ) : null}
            {!siteDetailsLocked && canAddCustomHazard(siteSafetyMode) && !customHazardOpen ? (
              <Button label="Add a hazard for this permit" variant="outline" icon={Plus} onPress={() => setCustomHazardOpen(true)} />
            ) : null}
          </StepCard>
          <StepCard title="Protective equipment" description="Tap everything the crew must wear.">
            <ChoiceGroup
              options={(formOptions?.ppe ?? []).map((item) => ({ key: item.id, label: item.name }))}
              value={ppeIds}
              disabled={siteDetailsLocked}
              optionDisabled={(id, selected) => !canTogglePpe(siteSafetyMode, id, selected, baselinePpeIds)}
              onChange={(id) => {
                const selected = ppeIds.includes(id);
                if (!canTogglePpe(siteSafetyMode, id, selected, baselinePpeIds)) return;
                setForm({ ...form, ppe: toggleRow(form.ppe, "ppeCatalogueId", id, { quantity: 1 }) });
              }}
            />
          </StepCard>
          <StepCard title="Isolation and gas testing">
            <ToggleRow
              label="Isolation (LOTOTO) required"
              description={
                form.workLocationId || form.assetIds.length > 0
                  ? "Defaults come from the work location and selected assets. You can add more procedures."
                  : "Choose a work location in the previous step first."
              }
              value={form.lototoRequired}
              disabled={
                siteDetailsLocked ||
                (!form.workLocationId && form.assetIds.length === 0) ||
                !canToggleLototoRequired(siteSafetyMode, lototoPlan.required, form.lototoRequired)
              }
              onChange={(on) => {
                void (async () => {
                  if (!canToggleLototoRequired(siteSafetyMode, lototoPlan.required, form.lototoRequired)) return;
                  if (!on && lototoPlan.required) {
                    if (
                      !(await confirmAction(
                        "LOTOTO is configured for the selected work location or assets. Turning it off matters for this permit. Turn it off?",
                        "Continue",
                      ))
                    ) {
                      return;
                    }
                  }
                  if (!on) isolationDefaultRef.current = new Map();
                  setForm((current) => ({ ...current, lototoRequired: on, lototo: on ? current.lototo : [] }));
                })();
              }}
            />
            {!siteDetailsLocked && !form.lototoRequired && lototoPlan.required ? (
              <Button
                label="Restore configured LOTOTO"
                variant="outline"
                onPress={() =>
                  setForm((current) => ({
                    ...current,
                    lototoRequired: true,
                    lototo: lototoPlan.procedureIds.map(emptyLototo),
                  }))
                }
              />
            ) : null}
            {form.lototoRequired ? (
              assetProcedures.length === 0 ? (
                <AppText variant="caption">No published LOTOTO procedures for this place.</AppText>
              ) : (
                <View style={{ gap: tokens.space[3] }}>
                  <ChoiceGroup
                    label="Procedures"
                    options={assetProcedures.map((plan) => ({ key: plan.id, label: `${plan.code} — ${plan.title}` }))}
                    value={form.lototo.map((l) => l.procedureId).filter(Boolean)}
                    disabled={siteDetailsLocked}
                    optionDisabled={(id, selected) =>
                      !canToggleLototoProcedure(siteSafetyMode, id, selected, baselineLototoIds)
                    }
                    onChange={(id) => {
                      void (async () => {
                        const removing = form.lototo.some((row) => row.procedureId === id);
                        if (!canToggleLototoProcedure(siteSafetyMode, id, removing, baselineLototoIds)) return;
                        if (removing && baselineLototoIds.has(id)) {
                          if (
                            !(await confirmAction(
                              "This LOTOTO procedure is configured for the selected work location or assets. Removing it matters for this permit. Remove it?",
                              "Remove",
                            ))
                          ) {
                            return;
                          }
                        }
                        const procedure = assetProcedures.find((row) => row.id === id);
                        if (removing) {
                          isolationDefaultRef.current.delete(id);
                          setForm((current) => ({
                            ...current,
                            lototo: current.lototo.filter((row) => row.procedureId !== id),
                          }));
                          return;
                        }
                        const suggested = defaultIsolationTitle({
                          permitTitle: form.title,
                          procedureCode: procedure?.code,
                          procedureTitle: procedure?.title,
                        });
                        isolationDefaultRef.current.set(id, suggested);
                        setForm((current) => ({
                          ...current,
                          lototo: toggleRow(current.lototo, "procedureId", id, {
                            certificateId: "",
                            isolationTitle: suggested,
                            extraPoints: [],
                            stepNa: [],
                            crew: [],
                            verifiers: [],
                          }),
                        }));
                      })();
                    }}
                  />
                  {form.lototo
                    .filter((item) => item.procedureId)
                    .map((item) => {
                      const procedure = assetProcedures.find((row) => row.id === item.procedureId);
                      const matches = isolationCertificates.filter(
                        (row) =>
                          row.certificate.procedureId === item.procedureId && row.certificate.status !== "closed",
                      );
                      const creatingNew = !(item.certificateId ?? "").trim();
                      return (
                        <Card key={item.procedureId} style={{ gap: tokens.space[2] }}>
                          <AppText variant="subheading">{procedure ? `${procedure.code} — ${procedure.title}` : "Procedure"}</AppText>
                          <SelectField
                            label="Existing isolation"
                            value={item.certificateId || ""}
                            options={[
                              { value: "", label: "Create a new isolation when approved" },
                              ...matches.map((row) => ({
                                value: row.certificate.id,
                                label: `${row.certificate.certificateNumber} · ${row.certificate.title}`,
                              })),
                            ]}
                            placeholder="Create new"
                            disabled={isReadOnly}
                            onChange={(certificateId) => {
                              if (certificateId) {
                                setForm({
                                  ...form,
                                  lototo: form.lototo.map((row) =>
                                    row.procedureId === item.procedureId
                                      ? { ...row, certificateId, isolationTitle: "" }
                                      : row,
                                  ),
                                });
                                return;
                              }
                              const suggested = defaultIsolationTitle({
                                permitTitle: form.title,
                                procedureCode: procedure?.code,
                                procedureTitle: procedure?.title,
                              });
                              isolationDefaultRef.current.set(item.procedureId, suggested);
                              setForm({
                                ...form,
                                lototo: form.lototo.map((row) =>
                                  row.procedureId === item.procedureId
                                    ? { ...row, certificateId: "", isolationTitle: suggested }
                                    : row,
                                ),
                              });
                            }}
                          />
                          {creatingNew ? (
                            <TextField
                              label="Isolation name"
                              required
                              value={item.isolationTitle ?? ""}
                              editable={!isReadOnly}
                              maxLength={255}
                              onChangeText={(isolationTitle) =>
                                setForm({
                                  ...form,
                                  lototo: form.lototo.map((row) =>
                                    row.procedureId === item.procedureId ? { ...row, isolationTitle } : row,
                                  ),
                                })
                              }
                              hint="Used as the isolation title when this permit is approved."
                              placeholder="Isolation title, e.g. Compressor C-12 lockout"
                            />
                          ) : null}
                        </Card>
                      );
                    })}
                </View>
              )
            ) : null}
            <ToggleRow
              label="Gas testing required"
              description={form.workLocationId ? "Tests from this place are assigned. Any other catalogue test can be added, and it can only be narrowed." : "Choose a work location in the previous step first."}
              value={form.gasTestingRequired}
              disabled={
                siteDetailsLocked ||
                !form.workLocationId ||
                !canToggleGasRequired(siteSafetyMode, baselineGasIds.size > 0, form.gasTestingRequired)
              }
              onChange={(on) => {
                void (async () => {
                  if (!canToggleGasRequired(siteSafetyMode, baselineGasIds.size > 0, form.gasTestingRequired)) return;
                  if (!on && baselineGasIds.size > 0) {
                    if (
                      !(await confirmAction(
                        "Gas testing is configured for the selected work location or assets. Turning it off matters for this permit. Turn it off?",
                        "Continue",
                      ))
                    ) {
                      return;
                    }
                  }
                  setForm((current) => ({
                    ...current,
                    gasTestingRequired: on,
                    gasReady: true,
                    gasTesting: on ? current.gasTesting : markPlaceGasRemoved(current.gasTesting, baselineGasIds),
                  }));
                })();
              }}
            />
            {!siteDetailsLocked && !form.gasTestingRequired && baselineGasIds.size > 0 ? (
              <Button
                label="Restore configured gas tests"
                variant="outline"
                onPress={() =>
                  setForm((current) => ({
                    ...current,
                    gasTestingRequired: true,
                    gasReady: true,
                    gasTesting: restorePlaceGasTests(current.gasTesting, gasOptions),
                  }))
                }
              />
            ) : null}
            {gasNotice ? <AppText variant="caption">{gasNotice}</AppText> : null}
            {gasLimitError ? <AppText variant="caption">{gasLimitError}</AppText> : null}
            {form.gasTestingRequired ? (
              form.gasTesting.length === 0 ? (
                <AppText variant="caption">No gas tests are set for this place.</AppText>
              ) : (
                form.gasTesting.map((row, index) => {
                  const baseline =
                    gasOptions.find((item) => item.catalogueId && item.catalogueId === row.gasTestingCatalogueId) ??
                    gasCatalogue.find((item) => item.id === row.gasTestingCatalogueId);
                  const gasEditable =
                    !siteDetailsLocked &&
                    canEditConfiguredGasRow(siteSafetyMode, row.gasTestingCatalogueId, baselineGasIds);
                  const gasRemovable =
                    !siteDetailsLocked && canRemoveGasRow(siteSafetyMode, row.gasTestingCatalogueId, baselineGasIds);
                  const gasRestorable =
                    !siteDetailsLocked &&
                    canRestoreGasRow(siteSafetyMode, row.gasTestingCatalogueId, baselineGasIds);
                  return (
                    <View key={`${row.gasTestingCatalogueId ?? "added"}-${index}`} style={{ gap: tokens.space[2] }}>
                      <AppText variant="body" style={row.removedReason ? { textDecorationLine: "line-through" } : undefined}>
                        {`${row.parameter ?? "Test"} (${row.minimum ?? "—"}–${row.maximum ?? "—"} ${row.unit ?? ""})`}
                      </AppText>
                      {row.sourceName ? <AppText variant="caption">{`From ${row.sourceName}`}</AppText> : null}
                      {row.removedReason ? <AppText variant="caption">{`Removed: ${row.removedReason}`}</AppText> : null}
                      {gasEditable && !row.removedReason ? (
                        <>
                          <TextField
                            label="Minimum"
                            placeholder="Lowest allowed reading, e.g. 19.5"
                            value={row.minimum == null ? "" : String(row.minimum)}
                            keyboardType="decimal-pad"
                            onChangeText={(value) => {
                              const next = Number(value);
                              if (value.trim() && !Number.isFinite(next)) return;
                              if (baseline && Number.isFinite(next) && next < baseline.minimum) {
                                setGasLimitError("A limit cannot be loosened.");
                                return;
                              }
                              setGasLimitError(null);
                              setForm({
                                ...form,
                                gasReady: true,
                                gasTesting: form.gasTesting.map((item, i) => (i === index ? { ...item, minimum: value.trim() ? next : undefined } : item)),
                              });
                            }}
                          />
                          <TextField
                            label="Maximum"
                            placeholder="Highest allowed reading, e.g. 23.5"
                            value={row.maximum == null ? "" : String(row.maximum)}
                            keyboardType="decimal-pad"
                            onChangeText={(value) => {
                              const next = Number(value);
                              if (value.trim() && !Number.isFinite(next)) return;
                              if (baseline && Number.isFinite(next) && next > baseline.maximum) {
                                setGasLimitError("A limit cannot be loosened.");
                                return;
                              }
                              setGasLimitError(null);
                              setForm({
                                ...form,
                                gasReady: true,
                                gasTesting: form.gasTesting.map((item, i) => (i === index ? { ...item, maximum: value.trim() ? next : undefined } : item)),
                              });
                            }}
                          />
                          {gasRemovable && row.gasTestingCatalogueId && baselineGasIds.has(row.gasTestingCatalogueId) ? (
                            <Button
                              label="Remove for this permit"
                              variant="ghost"
                              size="sm"
                              onPress={() => {
                                void (async () => {
                                  if (
                                    !(await confirmAction(
                                      "This gas test is configured for the selected work location or assets. Turning it off matters for this permit. Turn it off?",
                                      "Continue",
                                    ))
                                  ) {
                                    return;
                                  }
                                  setForm((current) => ({
                                    ...current,
                                    gasReady: true,
                                    gasTesting: current.gasTesting.map((item, i) =>
                                      i === index ? { ...item, removedReason: GAS_REMOVED_FOR_PERMIT } : item,
                                    ),
                                  }));
                                })();
                              }}
                            />
                          ) : gasRemovable ? (
                            <Button
                              label="Remove"
                              variant="ghost"
                              size="sm"
                              onPress={() =>
                                setForm((current) => ({
                                  ...current,
                                  gasReady: true,
                                  gasTesting: current.gasTesting.filter((_, i) => i !== index),
                                }))
                              }
                            />
                          ) : null}
                        </>
                      ) : null}
                      {gasRestorable && row.removedReason?.trim() ? (
                        <Button
                          label="Restore"
                          variant="outline"
                          size="sm"
                          onPress={() =>
                            setForm({
                              ...form,
                              gasReady: true,
                              gasTesting: form.gasTesting.map((item, i) => (i === index ? { ...item, removedReason: "" } : item)),
                            })
                          }
                        />
                      ) : null}
                    </View>
                  );
                })
              )
            ) : null}
            {!siteDetailsLocked && form.gasTestingRequired && form.workLocationId && canAddGasParameter(siteSafetyMode) ? (
              <View style={{ gap: tokens.space[2] }}>
                <SelectField
                  label="Catalogue"
                  value=""
                  placeholder="Select a gas test"
                  options={gasCatalogue
                    .filter((row) => !form.gasTesting.some((item) => !item.removedReason?.trim() && (item.parameter ?? "").trim().toLowerCase() === row.parameter.trim().toLowerCase()))
                    .map((row) => ({
                      value: row.id,
                      label: `${row.name} (${row.parameter}, ${row.minimum}–${row.maximum} ${row.unit})`,
                    }))}
                  onChange={(id) => {
                    const item = gasCatalogue.find((row) => row.id === id);
                    if (!item) return;
                    const nameKey = item.parameter.trim().toLowerCase();
                    const active = form.gasTesting.find(
                      (row) => !row.removedReason?.trim() && (row.parameter ?? "").trim().toLowerCase() === nameKey,
                    );
                    if (active) {
                      setGasLimitError(null);
                      setGasAddNotice({ kind: "duplicate", name: active.parameter?.trim() || item.parameter });
                      return;
                    }
                    const restoreIndex = form.gasTesting.findIndex(
                      (row) =>
                        Boolean(row.removedReason?.trim()) &&
                        Boolean(row.gasTestingCatalogueId?.trim()) &&
                        (row.parameter ?? "").trim().toLowerCase() === nameKey,
                    );
                    if (restoreIndex >= 0) {
                      const removed = form.gasTesting[restoreIndex];
                      const restorable = canRestoreGasRow(siteSafetyMode, removed.gasTestingCatalogueId, baselineGasIds);
                      setGasLimitError(null);
                      setGasAddNotice({
                        kind: "restore",
                        name: removed.parameter?.trim() || item.parameter,
                        restoreIndex: restorable ? restoreIndex : undefined,
                      });
                      return;
                    }
                    setGasLimitError(null);
                    setGasAddNotice(null);
                    setForm({
                      ...form,
                      gasReady: true,
                      gasTestingRequired: true,
                      gasTesting: [
                        ...form.gasTesting,
                        {
                          gasTestingCatalogueId: item.id,
                          parameter: item.parameter,
                          unit: item.unit,
                          minimum: item.minimum,
                          maximum: item.maximum,
                          sourceName: item.name,
                        },
                      ],
                    });
                  }}
                />
                <AppText variant="label">Add a test for this permit</AppText>
                <TextField
                  label="Parameter"
                  placeholder="Gas being measured, e.g. Oxygen"
                  value={extraGas.parameter}
                  onChangeText={(parameter) => {
                    setGasAddNotice(null);
                    setExtraGas({ ...extraGas, parameter });
                  }}
                />
                <TextField label="Unit" value={extraGas.unit} onChangeText={(unit) => setExtraGas({ ...extraGas, unit })} placeholder="Unit of the reading, e.g. %" />
                <TextField label="Minimum" value={extraGas.minimum} keyboardType="decimal-pad" onChangeText={(minimum) => setExtraGas({ ...extraGas, minimum })} placeholder="Lowest allowed reading, e.g. 19.5" />
                <TextField label="Maximum" value={extraGas.maximum} keyboardType="decimal-pad" onChangeText={(maximum) => setExtraGas({ ...extraGas, maximum })} placeholder="Highest allowed reading, e.g. 23.5" />
                <Button
                  label="Add test"
                  variant="outline"
                  size="sm"
                  onPress={() => {
                    const minimum = Number(extraGas.minimum);
                    const maximum = Number(extraGas.maximum);
                    if (!extraGas.parameter.trim() || !extraGas.unit.trim() || !Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum > maximum) {
                      setGasLimitError("Enter a parameter, a unit and a range.");
                      return;
                    }
                    const name = extraGas.parameter.trim();
                    const nameKey = name.toLowerCase();
                    const active = form.gasTesting.find(
                      (row) => !row.removedReason?.trim() && (row.parameter ?? "").trim().toLowerCase() === nameKey,
                    );
                    if (active) {
                      setGasLimitError(null);
                      setGasAddNotice({ kind: "duplicate", name: active.parameter?.trim() || name });
                      return;
                    }
                    const restoreIndex = form.gasTesting.findIndex(
                      (row) =>
                        Boolean(row.removedReason?.trim()) &&
                        Boolean(row.gasTestingCatalogueId?.trim()) &&
                        (row.parameter ?? "").trim().toLowerCase() === nameKey,
                    );
                    if (restoreIndex >= 0) {
                      const removed = form.gasTesting[restoreIndex];
                      const restorable = canRestoreGasRow(
                        siteSafetyMode,
                        removed.gasTestingCatalogueId,
                        baselineGasIds,
                      );
                      setGasLimitError(null);
                      setGasAddNotice({
                        kind: "restore",
                        name: removed.parameter?.trim() || name,
                        restoreIndex: restorable ? restoreIndex : undefined,
                      });
                      return;
                    }
                    setGasLimitError(null);
                    setGasAddNotice(null);
                    setForm({
                      ...form,
                      gasReady: true,
                      gasTestingRequired: true,
                      gasTesting: [
                        ...form.gasTesting,
                        { parameter: name, unit: extraGas.unit.trim(), minimum, maximum },
                      ],
                    });
                    setExtraGas({ parameter: "", unit: "", minimum: "", maximum: "" });
                  }}
                />
                {gasAddNotice ? (
                  <View style={{ gap: tokens.space[2] }}>
                    <AppText variant="caption">
                      {gasAddNotice.kind === "duplicate"
                        ? `${gasAddNotice.name} is already on this permit. Change the name, or remove the existing test first.`
                        : gasAddNotice.restoreIndex != null
                          ? `${gasAddNotice.name} was removed from this permit. Restore it instead of adding a new test with the same name.`
                          : `${gasAddNotice.name} matches a removed configured test and cannot be added again under that name. Restore it from the list above, or choose a different name.`}
                    </AppText>
                    {gasAddNotice.kind === "restore" && gasAddNotice.restoreIndex != null ? (
                      <Button
                        label={`Restore ${gasAddNotice.name}`}
                        variant="outline"
                        size="sm"
                        onPress={() => {
                          const nameKey = gasAddNotice.name.trim().toLowerCase();
                          const preferred = gasAddNotice.restoreIndex;
                          setForm((current) => {
                            const atPreferred =
                              preferred != null &&
                              preferred >= 0 &&
                              preferred < current.gasTesting.length &&
                              Boolean(current.gasTesting[preferred]?.removedReason?.trim()) &&
                              Boolean(current.gasTesting[preferred]?.gasTestingCatalogueId?.trim()) &&
                              (current.gasTesting[preferred]?.parameter ?? "").trim().toLowerCase() === nameKey
                                ? preferred
                                : -1;
                            const index =
                              atPreferred >= 0
                                ? atPreferred
                                : current.gasTesting.findIndex(
                                    (row) =>
                                      Boolean(row.removedReason?.trim()) &&
                                      Boolean(row.gasTestingCatalogueId?.trim()) &&
                                      (row.parameter ?? "").trim().toLowerCase() === nameKey,
                                  );
                            if (index < 0) return current;
                            return {
                              ...current,
                              gasReady: true,
                              gasTesting: current.gasTesting.map((row, i) =>
                                i === index ? { ...row, removedReason: "" } : row,
                              ),
                            };
                          });
                          setGasAddNotice(null);
                          setExtraGas({ parameter: "", unit: "", minimum: "", maximum: "" });
                        }}
                      />
                    ) : null}
                    <Button label="Dismiss" variant="ghost" size="sm" onPress={() => setGasAddNotice(null)} />
                  </View>
                ) : null}
              </View>
            ) : null}
          </StepCard>
        </>
      ) : null}

      {step === 3 && !optionsLoading ? (
        <StepCard title="Who does the work" description="The first person leads the crew on site.">
          {form.executors.map((executor, index) => (
            <SelectField
              key={`executor-${index}`}
              label={index === 0 ? "Crew lead" : `Crew member ${index}`}
              value={executor.workforceUserId}
              options={(formOptions?.executors ?? []).map((person) => ({ value: person.id, label: formatWorkforceOptionLabel(person) }))}
              placeholder="Choose person"
              required={index === 0}
              disabled={isReadOnly}
              onChange={(workforceUserId) => {
                const executors = [...form.executors];
                executors[index] = { ...executor, workforceUserId };
                setForm({ ...form, executors });
              }}
            />
          ))}
          <Button label="Add crew member" variant="outline" size="sm" icon={Plus} disabled={isReadOnly} style={{ alignSelf: "flex-start" }} onPress={() => setForm({ ...form, executors: [...form.executors, { workforceUserId: "", isPrimary: false }] })} />
          {(form.recordedCrew ?? []).map((row, index) => (
            <View key={`recorded-${index}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.space[2] }}>
              <AppText variant="body">{`${row.name} · ${row.phone}`}</AppText>
              {isReadOnly ? null : (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${row.name}`}
                  onPress={() => setForm({ ...form, recordedCrew: form.recordedCrew.filter((_, rowIndex) => rowIndex !== index) })}
                  hitSlop={8}
                >
                  <X size={14} color={tokens.colors.mutedForeground} />
                </Pressable>
              )}
            </View>
          ))}
          {safetyOfficerCount > 0 ? (
            <AppText variant="caption">{`${safetyOfficerCount} safety officer${safetyOfficerCount === 1 ? "" : "s"}`}</AppText>
          ) : null}
        </StepCard>
      ) : null}

      {step === 5 ? (
        needsSafety ? (
          <EmptyState
            title="Safety Approval"
            body="An assigned safety officer comments and types their name on the web. One sign-off is enough."
          />
        ) : (
          <EmptyState title="Safety Approval is not needed" body="No safety officer is assigned on this permit." done />
        )
      ) : null}

      {step === last && !optionsLoading ? (
        <>
          {reviewSections.map((section) => (
            <StepCard
              key={section.step}
              title={PERMIT_WIZARD_STEPS[section.step]}
              action={isReadOnly ? undefined : <Button label="Change" variant="ghost" size="sm" icon={Pencil} onPress={() => goTo(section.step)} />}
            >
              <InfoList rows={section.rows} />
            </StepCard>
          ))}
          <StepCard title="Attachments">
            {attachments.length === 0 ? (
              <AppText variant="caption">No attachments yet.</AppText>
            ) : (
              attachments.map((attachment) => (
                <View key={attachment.id} style={{ flexDirection: "row", alignItems: "center", gap: tokens.space[2] }}>
                  <Paperclip size={14} color={tokens.colors.mutedForeground} />
                  <AppText variant="body">{attachment.fileName}</AppText>
                </View>
              ))
            )}
            {!isReadOnly ? (
              currentPermitId ? (
                <Button label="Add attachment" variant="outline" size="sm" icon={Paperclip} disabled={isBusy} style={{ alignSelf: "flex-start" }} onPress={() => void handlePickAttachment()} />
              ) : (
                <AppText variant="caption">Save the draft to add photos or documents.</AppText>
              )
            ) : null}
          </StepCard>
          {!isReadOnly ? (
            <TextField
              label="Typed name"
              value={signedName ?? formOptions?.userName ?? ""}
              onChangeText={setSignedName}
              placeholder="Type your full name to sign"
            />
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const STEP_INTRO = [
  "What kind of work, and what it is.",
  "Where the work happens, and when.",
  "The hazards on site and how the crew is protected.",
  "The people doing the work.",
  "",
  "Assigned safety officers sign here. Skip this step if none are assigned.",
  "Check everything, then submit for approval.",
];

const localInput = (date: Date) => toDateInputValue(date.toISOString());

/** Tap-to-toggle over a list of rows keyed by one ID field; rows with no ID chosen yet are dropped. */
function toggleRow<K extends string, R extends Record<K, string>>(rows: R[], key: K, id: string, rest: Omit<R, K>): R[] {
  const chosen = rows.filter((row) => row[key]);
  return chosen.some((row) => row[key] === id) ? chosen.filter((row) => row[key] !== id) : [...chosen, { ...rest, [key]: id } as R];
}

/** One-tap schedules for the common cases, as on the web. */
function schedulePresets(now = new Date()): { label: string; start: string; end: string }[] {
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
    { label: "Today, next 8 hours", start: localInput(soon), end: localInput(soonEnd) },
    { label: "Tomorrow, 08:00–16:00", start: localInput(tomorrow), end: localInput(tomorrowEnd) },
    { label: "5 days from tomorrow", start: localInput(tomorrow), end: localInput(weekEnd) },
  ];
}

/** Where the person is in the form: done steps ticked, the current one ringed; reached steps can be tapped. */
function StepBar({ step, reached, onPick }: { step: number; reached: number; onPick: (step: number) => void }) {
  const { tokens } = useTheme();
  const c = tokens.colors;
  return (
    <View style={{ gap: tokens.space[2] }}>
      <View style={{ flexDirection: "row", gap: 4 }}>
        {PERMIT_WIZARD_STEPS.map((name, index) => {
          if (index === 4) return null;
          const current = index === step;
          const done = index < step;
          return (
            <Pressable
              key={name}
              accessibilityRole="button"
              accessibilityLabel={`Step ${index + 1}: ${name}${done ? ", done" : current ? ", current" : ""}`}
              accessibilityState={{ selected: current, disabled: index > reached }}
              disabled={index > reached || current}
              onPress={() => onPick(index)}
              hitSlop={{ top: 12, bottom: 12 }}
              style={{ flex: 1, height: 8, borderRadius: 4, backgroundColor: done || current ? c.primaryFill : c.inputFill, borderWidth: done || current ? 0 : 1, borderColor: c.inputBorder }}
            />
          );
        })}
      </View>
      <AppText variant="label" tone="secondary">{`Step ${PERMIT_WIZARD_STEPS.slice(0, step + 1).filter((_, index) => index !== 4).length} of ${PERMIT_WIZARD_STEPS.length - 1}: ${PERMIT_WIZARD_STEPS[step]}`}</AppText>
    </View>
  );
}

function HazardLineList({
  title,
  empty,
  items,
  omitted = [],
  extras,
  disabled,
  onOmit,
  onExtrasChange,
}: {
  title: string;
  empty: string;
  items: string[];
  omitted?: string[];
  extras: string[];
  disabled: boolean;
  onOmit?: (omitted: string[]) => void;
  onExtrasChange: (extras: string[]) => void;
}) {
  const skip = new Set(omitted);
  const visible = items.filter((item) => !skip.has(item));
  const removed = omitted.filter((item) => items.includes(item));
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <AppText variant="body">{title}</AppText>
        <Button label="Add" variant="ghost" size="sm" disabled={disabled} onPress={() => onExtrasChange([...extras, ""])} />
      </View>
      {visible.length ? (
        visible.map((item) => (
          <View key={item} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <AppText variant="caption" style={{ flex: 1 }}>
              {item}
            </AppText>
            <Button label="Remove" variant="ghost" size="sm" disabled={disabled} onPress={() => onOmit?.([...omitted, item])} />
          </View>
        ))
      ) : extras.length === 0 ? (
        <AppText variant="caption">{empty}</AppText>
      ) : null}
      {extras.map((value, index) => (
        <View key={`${title}-extra-${index}`} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1 }}>
            <TextField
              label={`${title} addition ${index + 1}`}
              placeholder={`${title}, e.g. site-specific item`}
              value={value}
              editable={!disabled}
              onChangeText={(next) => {
                const rows = [...extras];
                rows[index] = next;
                onExtrasChange(rows);
              }}
            />
          </View>
          <Button label="Remove" variant="ghost" size="sm" disabled={disabled} onPress={() => onExtrasChange(extras.filter((_, i) => i !== index))} />
        </View>
      ))}
      {removed.length ? (
        <View style={{ gap: 4 }}>
          <AppText variant="caption">Removed for this permit only. Catalogue is unchanged.</AppText>
          {removed.map((item) => (
            <View key={`omitted-${item}`} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <AppText variant="caption" style={{ flex: 1 }}>
                {item}
              </AppText>
              <Button label="Restore" variant="ghost" size="sm" disabled={disabled} onPress={() => onOmit?.(omitted.filter((line) => line !== item))} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** One part of a step: a card with its title, an optional line under it and an optional action. */
function StepCard({ title, description, action, children }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  const { tokens } = useTheme();
  return (
    <Card style={{ gap: tokens.space[4] }}>
      <View style={{ gap: tokens.space[1] }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: tokens.space[2] }}>
          <AppText variant="title" style={{ flex: 1 }}>{title}</AppText>
          {action}
        </View>
        {description ? <AppText variant="caption">{description}</AppText> : null}
      </View>
      {children}
    </Card>
  );
}
