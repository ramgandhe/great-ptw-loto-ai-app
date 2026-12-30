"use client";

import { useEffect, useState, type ReactNode } from "react";
import { ChipPicker, ConfiguredList, ExtraStringList } from "@/components/permit/catalogue-lists";
import { FormField, fieldClassName } from "@/components/permit/form-field";
import { LototoAttachFields } from "@/components/permit/lototo-attach-fields";
import { HAZARD_CATEGORY_OTHERS } from "@/components/organisation/hazard-fields";
import { AddPpePanel } from "@/components/organisation/permit-template-catalogue-add";
import { Button } from "@/components/ui/button";
import { ChevronDown } from "lucide-react";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { ApiError } from "@/lib/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";
import { gasTestingApi, type GasDefault, type GasTestingRecord, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";
import { hazardsApi } from "@/lib/organisation/api";
import type { TemplateGasTest, TemplateHazard, TemplateLototo, TemplatePpe } from "@/lib/organisation/templates";
import { linkedPpeIds, originLabel, placeHazardPlan } from "@/lib/permit/place-hazards";
import { placeLototoPlan } from "@/lib/permit/place-lototo";
import type { PermitLototoInput } from "@/lib/permit/types";
import type { AssetRecord, WorkLocationRecord } from "@/lib/place/api";
import type { TenantUser, WorkforceRecord } from "@/lib/workforce/types";

const GAS_REMOVED = "Not required for this permit";

type SafetyValue = {
  hazards: TemplateHazard[];
  ppe: TemplatePpe[];
  lototo: TemplateLototo[];
  lototoRequired: boolean;
  gasTests: TemplateGasTest[];
  gasTestingRequired: boolean;
};

function blankHazard(hazardId: string): TemplateHazard {
  return {
    hazardId,
    customKey: null,
    customName: null,
    customDescription: null,
    extraConsequences: [],
    extraRisks: [],
    extraControls: [],
    omittedConsequences: [],
    omittedRisks: [],
    omittedControls: [],
  };
}

function personName(user: TenantUser) {
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || user.username;
}

function asWorkforce(user: TenantUser): WorkforceRecord {
  return { id: user.id, name: personName(user), email: user.email };
}

function toAttach(row: TemplateLototo): PermitLototoInput {
  return {
    procedureId: row.procedureId,
    certificateId: "",
    isolationTitle: "",
    extraPoints: [],
    stepNa: [],
    crew: row.crewUserIds.map((workforceUserId) => ({ workforceUserId })),
    verifiers: [],
  };
}

function fromAttach(next: PermitLototoInput): TemplateLototo {
  return {
    procedureId: next.procedureId,
    crewUserIds: next.crew.map((row) => row.workforceUserId),
  };
}

function lines(values: string[]) {
  return values.map((line) => line.trim()).filter(Boolean);
}

export type TemplateSection = "hazards" | "ppe" | "lototo" | "gas" | "people";

export function ConfigureBlock({
  label,
  summary,
  open,
  onToggle,
  children,
}: {
  label: string;
  summary: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-4 rounded-xl border border-border bg-card p-5">
      <div className="grid gap-1">
        <Button type="button" variant="outline" className="justify-self-start" aria-expanded={open} onClick={onToggle}>
          {label}
        </Button>
        {!open && summary ? <p className="truncate text-sm text-muted-foreground">{summary}</p> : null}
      </div>
      {open ? children : null}
    </section>
  );
}

export function PermitTemplateSafety({
  name,
  permitTypeCode,
  workLocationId,
  assetIds,
  operatorUserId,
  locations,
  assets,
  hazards,
  ppe,
  procedures,
  gases,
  operators,
  openSection,
  onOpenSection,
  value,
  onChange,
  onHazardCreated,
  onGasCreated,
  onPpeCreated,
  onAddProcedure,
}: {
  name: string;
  permitTypeCode: string | null;
  workLocationId: string;
  assetIds: string[];
  operatorUserId: string;
  locations: WorkLocationRecord[];
  assets: AssetRecord[];
  hazards: HazardRecord[];
  ppe: MasterDataRecord[];
  procedures: LototoProcedureListItem[];
  gases: GasTestingRecord[];
  operators: TenantUser[];
  openSection: TemplateSection | null;
  onOpenSection: (section: TemplateSection | null) => void;
  value: SafetyValue;
  onChange: (patch: Partial<SafetyValue>) => void;
  onHazardCreated: (row: HazardRecord) => void;
  onGasCreated: (row: GasTestingRecord) => void;
  onPpeCreated: (row: MasterDataRecord) => void;
  onAddProcedure: () => void;
}) {
  const [openHazardKeys, setOpenHazardKeys] = useState<string[]>([]);
  const [ppeAddOpen, setPpeAddOpen] = useState(false);
  const [customHazardOpen, setCustomHazardOpen] = useState(false);
  const [gasAddOpen, setGasAddOpen] = useState(false);
  const [customHazard, setCustomHazard] = useState({ name: "", description: "", risks: [""], consequences: [""], controls: [""] });
  const [extraGas, setExtraGas] = useState({ name: "", parameter: "", unit: "", minimum: "", maximum: "" });
  const [placeGas, setPlaceGas] = useState<GasDefault[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [savingCustom, setSavingCustom] = useState(false);

  useEffect(() => {
    if (!workLocationId) {
      setPlaceGas([]);
      return;
    }
    let cancelled = false;
    gasTestingApi
      .defaults(workLocationId, assetIds)
      .then((rows) => {
        if (!cancelled) setPlaceGas(rows);
      })
      .catch(() => {
        if (!cancelled) setPlaceGas([]);
      });
    return () => {
      cancelled = true;
    };
  }, [workLocationId, assetIds]);

  const hazardPlan = placeHazardPlan({
    hazards,
    locations,
    assets,
    workLocationId,
    assetIds,
    permitTypeCode,
  });
  const lototoPlan = placeLototoPlan({
    location: locations.find((row) => row.id === workLocationId) ?? null,
    assets,
    assetIds,
  });
  const placeLototoIds = new Set(lototoPlan.procedureIds);
  const placeGasIds = new Set(placeGas.map((row) => row.catalogueId).filter((id): id is string => Boolean(id)));
  const selectedHazardIds = new Set(value.hazards.map((row) => row.hazardId).filter((id): id is string => Boolean(id)));
  const offeredHazards = hazards.filter((hazard) => hazard.isActive !== false && (hazardPlan.listedIds.has(hazard.id) || selectedHazardIds.has(hazard.id)));
  const placeSet = Boolean(workLocationId || assetIds.length);
  const selectedProcedureIds = new Set(value.lototo.map((row) => row.procedureId).filter(Boolean));
  const offeredProcedures = procedures.filter((row) => {
    if (selectedProcedureIds.has(row.id)) return true;
    if (row.status !== "published") return false;
    if (!placeSet) return true;
    if (row.assetId && assetIds.includes(row.assetId)) return true;
    return Boolean(workLocationId && row.workLocationId === workLocationId && !row.assetId);
  });
  const linkedPpe = linkedPpeIds(selectedHazardIds, hazards);
  const customReady = customHazard.name.trim().length > 0 && lines(customHazard.risks).length > 0 && lines(customHazard.controls).length > 0;
  const gasMinimum = Number(extraGas.minimum);
  const gasMaximum = Number(extraGas.maximum);
  const gasReady = extraGas.parameter.trim().length > 0 && extraGas.unit.trim().length > 0 && gasMinimum < gasMaximum;
  const gasCatalogueReady = gasReady && extraGas.name.trim().length > 0;

  function toggleSection(section: TemplateSection) {
    onOpenSection(openSection === section ? null : section);
  }

  function toggleHazardDetails(key: string) {
    setOpenHazardKeys((current) => (current.includes(key) ? current.filter((item) => item !== key) : [...current, key]));
  }

  function hazardSummary() {
    return value.hazards
      .map((row) => (row.hazardId ? hazards.find((hazard) => hazard.id === row.hazardId)?.name ?? "Saved hazard" : row.customName))
      .filter((label): label is string => Boolean(label))
      .join(", ");
  }

  function ppeSummary() {
    return value.ppe
      .map((row) => {
        const item = ppe.find((entry) => entry.id === row.ppeId);
        return `${item?.name ?? "Saved PPE"} × ${row.quantity}`;
      })
      .join(", ");
  }

  function lototoSummary() {
    if (!value.lototoRequired || value.lototo.length === 0) return "";
    return value.lototo
      .map((row) => procedures.find((procedure) => procedure.id === row.procedureId)?.title || "LOTOTO procedure")
      .join(", ");
  }

  function gasSummary() {
    const active = value.gasTestingRequired ? value.gasTests.filter((row) => !row.removedReason) : [];
    return active.map((row) => row.parameter || gases.find((gas) => gas.id === row.catalogueId)?.name || "Gas test").join(", ");
  }

  function addLinkedPpe(hazardId: string, current: TemplatePpe[]) {
    const next = [...current];
    for (const ppeId of hazards.find((row) => row.id === hazardId)?.ppeIds ?? []) {
      if (!ppe.some((item) => item.id === ppeId) || next.some((row) => row.ppeId === ppeId)) continue;
      next.push({ ppeId, quantity: 1 });
    }
    return next;
  }

  async function toggleHazard(hazardId: string) {
    const selected = selectedHazardIds.has(hazardId);
    if (selected && hazardPlan.defaultOn.has(hazardId)) {
      const where = hazardPlan.origin.get(hazardId) === "asset" ? "a selected asset" : "the selected work location";
      if (!(await confirmAction(`This hazard is configured for ${where}. Turning it off matters for this template. Turn it off?`))) return;
    }
    const catalogueRows = value.hazards.filter((row) => row.hazardId);
    const customRows = value.hazards.filter((row) => !row.hazardId && row.customName?.trim());
    const nextCatalogue = selected ? catalogueRows.filter((row) => row.hazardId !== hazardId) : [...catalogueRows, blankHazard(hazardId)];
    onChange({
      hazards: [...nextCatalogue, ...customRows],
      ppe: selected ? value.ppe : addLinkedPpe(hazardId, value.ppe),
    });
  }

  async function togglePpe(ppeId: string) {
    const on = value.ppe.some((row) => row.ppeId === ppeId);
    if (on && linkedPpe.has(ppeId)) {
      if (!(await confirmAction("This PPE is required by a hazard that is on for this template. Turning it off matters. Turn it off?"))) return;
    }
    onChange({
      ppe: on ? value.ppe.filter((row) => row.ppeId !== ppeId) : [...value.ppe, { ppeId, quantity: 1 }],
    });
  }

  function clearCustomHazard() {
    setCustomHazard({ name: "", description: "", risks: [""], consequences: [""], controls: [""] });
    setCustomHazardOpen(false);
  }

  async function addCustomHazard(toCatalogue: boolean) {
    if (!customReady || savingCustom) return;
    const risks = lines(customHazard.risks);
    const consequences = lines(customHazard.consequences);
    const controls = lines(customHazard.controls);
    if (toCatalogue) {
      setSavingCustom(true);
      setNotice(null);
      try {
        const created = await hazardsApi.create({
          name: customHazard.name.trim(),
          category: HAZARD_CATEGORY_OTHERS,
          description: customHazard.description.trim() || undefined,
          risks,
          consequences,
          controls,
        });
        onHazardCreated(created);
        onChange({ hazards: [...value.hazards, blankHazard(created.id)] });
        clearCustomHazard();
      } catch (err) {
        setNotice(err instanceof ApiError ? err.message : "Could not add this hazard to the catalogue");
      } finally {
        setSavingCustom(false);
      }
      return;
    }
    onChange({
      hazards: [
        ...value.hazards,
        {
          ...blankHazard(""),
          hazardId: null,
          customKey: crypto.randomUUID(),
          customName: customHazard.name.trim(),
          customDescription: customHazard.description.trim() || null,
          extraRisks: risks,
          extraConsequences: consequences,
          extraControls: controls,
        },
      ],
    });
    clearCustomHazard();
  }

  function gasBaseline(catalogueId: string | null) {
    if (!catalogueId) return null;
    const place = placeGas.find((row) => row.catalogueId === catalogueId);
    const catalogue = gases.find((row) => row.id === catalogueId);
    const minimum = place?.minimum ?? catalogue?.minimum;
    const maximum = place?.maximum ?? catalogue?.maximum;
    if (minimum == null || maximum == null) return null;
    return { minimum, maximum };
  }

  function setGasLimit(index: number, field: "minimum" | "maximum", raw: string) {
    const row = value.gasTests[index];
    if (!row) return;
    const next = raw.trim() === "" ? null : Number(raw);
    if (next != null && !Number.isFinite(next)) return;
    const baseline = gasBaseline(row.catalogueId);
    if (row.catalogueId && baseline && next == null) {
      setNotice("A limit cannot be loosened.");
      return;
    }
    if (baseline && next != null) {
      if (field === "minimum" && next < baseline.minimum) {
        setNotice("A limit cannot be loosened.");
        return;
      }
      if (field === "maximum" && next > baseline.maximum) {
        setNotice("A limit cannot be loosened.");
        return;
      }
    }
    setNotice(null);
    onChange({
      gasTests: value.gasTests.map((item, i) => (i === index ? { ...item, [field]: next } : item)),
    });
  }

  function activeGasIndex(parameter: string) {
    const needle = parameter.trim().toLowerCase();
    return value.gasTests.findIndex((row) => !row.removedReason && (row.parameter ?? "").trim().toLowerCase() === needle);
  }

  function addCatalogueGas(catalogueId: string) {
    const item = gases.find((row) => row.id === catalogueId);
    if (!item) return;
    const existing = value.gasTests.findIndex((row) => row.catalogueId === item.id || (row.parameter ?? "").trim().toLowerCase() === item.parameter.trim().toLowerCase());
    if (existing >= 0) {
      const row = value.gasTests[existing];
      if (row.removedReason) {
        setNotice(`${item.parameter} was removed from this template. Restore it instead of adding it again.`);
        return;
      }
      setNotice(`${item.parameter} is already on this template.`);
      return;
    }
    setNotice(null);
    onChange({
      gasTestingRequired: true,
      gasTests: [
        ...value.gasTests,
        { catalogueId: item.id, parameter: item.parameter, unit: item.unit, minimum: item.minimum, maximum: item.maximum, removedReason: null },
      ],
    });
  }

  async function addCustomGas(toCatalogue: boolean) {
    if (!gasReady || savingCustom || (toCatalogue && !extraGas.name.trim())) return;
    const parameter = extraGas.parameter.trim();
    const unit = extraGas.unit.trim();
    if (activeGasIndex(parameter) >= 0) {
      setNotice(`${parameter} is already on this template.`);
      return;
    }
    if (toCatalogue) {
      setSavingCustom(true);
      setNotice(null);
      try {
        const created = await gasTestingApi.create({ name: extraGas.name.trim(), parameter, unit, minimum: gasMinimum, maximum: gasMaximum });
        onGasCreated(created);
        onChange({
          gasTestingRequired: true,
          gasTests: [
            ...value.gasTests,
            { catalogueId: created.id, parameter: created.parameter, unit: created.unit, minimum: created.minimum, maximum: created.maximum, removedReason: null },
          ],
        });
        setExtraGas({ name: "", parameter: "", unit: "", minimum: "", maximum: "" });
        setGasAddOpen(false);
      } catch (err) {
        setNotice(err instanceof ApiError ? err.message : "Could not add this gas test to the catalogue");
      } finally {
        setSavingCustom(false);
      }
      return;
    }
    setNotice(null);
    onChange({
      gasTestingRequired: true,
      gasTests: [...value.gasTests, { catalogueId: null, parameter, unit, minimum: gasMinimum, maximum: gasMaximum, removedReason: null }],
    });
    setExtraGas({ name: "", parameter: "", unit: "", minimum: "", maximum: "" });
    setGasAddOpen(false);
  }

  return (
    <>
      <ConfigureBlock label="Configure hazards and controls" summary={hazardSummary()} open={openSection === "hazards"} onToggle={() => toggleSection("hazards")}>
        <ChipPicker
          label="Hazards"
          options={offeredHazards.map((hazard) => ({ id: hazard.id, name: hazard.name, hint: originLabel(hazardPlan.origin.get(hazard.id)) }))}
          selected={[...selectedHazardIds]}
          disabled={false}
          selectionStyle="row"
          empty={permitTypeCode ? "No hazards for this permit type, work location, or asset." : "Choose a permit type to see its hazards."}
          onToggle={(hazardId) => void toggleHazard(hazardId)}
        />
        <p className="text-xs text-muted-foreground">Removing a hazard leaves its PPE until you remove that too.</p>
        {value.hazards
          .filter((row) => row.hazardId)
          .map((hazard) => {
            const catalogue = hazards.find((row) => row.id === hazard.hazardId);
            const detailsOpen = openHazardKeys.includes(hazard.hazardId ?? "");
            return (
              <div key={hazard.hazardId} className="grid gap-3 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{catalogue?.name ?? "Saved hazard"}</p>
                    <p className="text-xs text-muted-foreground">
                      {catalogue?.category || "Uncategorised"}
                      {catalogue?.severity ? ` · ${catalogue.severity}` : ""}
                    </p>
                    {catalogue?.description ? <p className="mt-1 whitespace-pre-wrap text-sm">{catalogue.description}</p> : null}
                    {originLabel(hazardPlan.origin.get(hazard.hazardId ?? "")) ? (
                      <p className="mt-1 text-xs text-muted-foreground">{originLabel(hazardPlan.origin.get(hazard.hazardId ?? ""))}</p>
                    ) : null}
                  </div>
                  <Button type="button" variant="ghost" size="sm" aria-expanded={detailsOpen} onClick={() => toggleHazardDetails(hazard.hazardId ?? "")}>
                    <ChevronDown className={`size-4 transition-transform ${detailsOpen ? "rotate-180" : ""}`} aria-hidden />
                    {detailsOpen ? "Hide" : "View"}
                  </Button>
                </div>
                {detailsOpen ? (
                  <>
                    <ConfiguredList
                      title="Risks"
                      empty="No risks configured for this hazard."
                      items={catalogue?.risks ?? []}
                      omitted={hazard.omittedRisks}
                      extras={hazard.extraRisks}
                      disabled={false}
                      onOmit={(omittedRisks) => onChange({ hazards: value.hazards.map((row) => (row.hazardId === hazard.hazardId ? { ...row, omittedRisks } : row)) })}
                      onExtrasChange={(extraRisks) => onChange({ hazards: value.hazards.map((row) => (row.hazardId === hazard.hazardId ? { ...row, extraRisks } : row)) })}
                    />
                    <ConfiguredList
                      title="Consequences"
                      empty="No consequences configured for this hazard."
                      items={catalogue?.consequences ?? []}
                      omitted={hazard.omittedConsequences}
                      extras={hazard.extraConsequences}
                      disabled={false}
                      onOmit={(omittedConsequences) => onChange({ hazards: value.hazards.map((row) => (row.hazardId === hazard.hazardId ? { ...row, omittedConsequences } : row)) })}
                      onExtrasChange={(extraConsequences) => onChange({ hazards: value.hazards.map((row) => (row.hazardId === hazard.hazardId ? { ...row, extraConsequences } : row)) })}
                    />
                    <ConfiguredList
                      title="Safety / controls"
                      empty="No controls configured for this hazard."
                      items={catalogue?.controls ?? []}
                      omitted={hazard.omittedControls}
                      extras={hazard.extraControls}
                      disabled={false}
                      onOmit={(omittedControls) => onChange({ hazards: value.hazards.map((row) => (row.hazardId === hazard.hazardId ? { ...row, omittedControls } : row)) })}
                      onExtrasChange={(extraControls) => onChange({ hazards: value.hazards.map((row) => (row.hazardId === hazard.hazardId ? { ...row, extraControls } : row)) })}
                    />
                  </>
                ) : null}
              </div>
            );
          })}
        {value.hazards
          .filter((row) => row.customName?.trim())
          .map((hazard) => {
            const detailsOpen = openHazardKeys.includes(hazard.customKey ?? "");
            return (
              <div key={hazard.customKey} className="grid gap-3 rounded-xl border border-border p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">{hazard.customName}</p>
                    <p className="text-xs text-muted-foreground">Uncategorised</p>
                    {hazard.customDescription ? <p className="mt-1 whitespace-pre-wrap text-sm">{hazard.customDescription}</p> : null}
                    <p className="mt-1 text-xs text-muted-foreground">This template only</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button type="button" variant="ghost" size="sm" aria-expanded={detailsOpen} onClick={() => toggleHazardDetails(hazard.customKey ?? "")}>
                      <ChevronDown className={`size-4 transition-transform ${detailsOpen ? "rotate-180" : ""}`} aria-hidden />
                      {detailsOpen ? "Hide" : "View"}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => onChange({ hazards: value.hazards.filter((row) => row.customKey !== hazard.customKey) })}>
                      Remove
                    </Button>
                  </div>
                </div>
                {detailsOpen ? (
                  <>
                    <ConfiguredList
                      title="Risks"
                      empty="No risks configured for this hazard."
                      items={[]}
                      extras={hazard.extraRisks}
                      disabled={false}
                      onExtrasChange={(extraRisks) => onChange({ hazards: value.hazards.map((row) => (row.customKey === hazard.customKey ? { ...row, extraRisks } : row)) })}
                    />
                    <ConfiguredList
                      title="Consequences"
                      empty="No consequences configured for this hazard."
                      items={[]}
                      extras={hazard.extraConsequences}
                      disabled={false}
                      onExtrasChange={(extraConsequences) => onChange({ hazards: value.hazards.map((row) => (row.customKey === hazard.customKey ? { ...row, extraConsequences } : row)) })}
                    />
                    <ConfiguredList
                      title="Safety / controls"
                      empty="No controls configured for this hazard."
                      items={[]}
                      extras={hazard.extraControls}
                      disabled={false}
                      onExtrasChange={(extraControls) => onChange({ hazards: value.hazards.map((row) => (row.customKey === hazard.customKey ? { ...row, extraControls } : row)) })}
                    />
                  </>
                ) : null}
              </div>
            );
          })}
        {customHazardOpen ? (
          <div className="grid gap-3 rounded-xl border border-border p-4">
            <FormField label="Name" htmlFor="template-hazard-name">
              <input id="template-hazard-name" className={fieldClassName} value={customHazard.name} onChange={(event) => setCustomHazard((current) => ({ ...current, name: event.target.value }))} placeholder="Hazard name, e.g. Oxygen deficiency" />
            </FormField>
            <FormField label="Description" htmlFor="template-hazard-description" hint="Optional">
              <textarea id="template-hazard-description" className={fieldClassName} rows={2} value={customHazard.description} onChange={(event) => setCustomHazard((current) => ({ ...current, description: event.target.value }))} placeholder="What the hazard is and how it arises" />
            </FormField>
            <ExtraStringList label="Risks" values={customHazard.risks} disabled={false} onChange={(risks) => setCustomHazard((current) => ({ ...current, risks }))} />
            <ExtraStringList label="Consequences" values={customHazard.consequences} disabled={false} onChange={(consequences) => setCustomHazard((current) => ({ ...current, consequences }))} />
            <ExtraStringList label="Controls" values={customHazard.controls} disabled={false} onChange={(controls) => setCustomHazard((current) => ({ ...current, controls }))} />
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={!customReady || savingCustom} onClick={() => void addCustomHazard(true)}>
                Add to catalogue
              </Button>
              <Button type="button" disabled={!customReady || savingCustom} onClick={() => void addCustomHazard(false)}>
                This template only
              </Button>
              <Button type="button" variant="ghost" onClick={() => setCustomHazardOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" className="justify-self-start" onClick={() => setCustomHazardOpen(true)}>
            Add a hazard
          </Button>
        )}
      </ConfigureBlock>

      <ConfigureBlock label="Configure PPE" summary={ppeSummary()} open={openSection === "ppe"} onToggle={() => toggleSection("ppe")}>
        <ChipPicker
          label="PPE"
          options={ppe.filter((item) => item.isActive !== false || value.ppe.some((row) => row.ppeId === item.id)).map((item) => ({ id: item.id, name: item.code ? `${item.name} (${item.code})` : item.name }))}
          selected={value.ppe.map((row) => row.ppeId)}
          disabled={false}
          selectionStyle="row"
          quantityFor={(ppeId) => value.ppe.find((row) => row.ppeId === ppeId)?.quantity}
          onQuantityChange={(ppeId, quantity) => onChange({ ppe: value.ppe.map((row) => (row.ppeId === ppeId ? { ...row, quantity } : row)) })}
          onToggle={(ppeId) => void togglePpe(ppeId)}
        />
        {ppeAddOpen ? (
          <AddPpePanel
            onCreated={(row) => {
              onPpeCreated(row);
              onChange({ ppe: value.ppe.some((item) => item.ppeId === row.id) ? value.ppe : [...value.ppe, { ppeId: row.id, quantity: 1 }] });
              setPpeAddOpen(false);
            }}
            onCancel={() => setPpeAddOpen(false)}
          />
        ) : (
          <Button type="button" variant="outline" className="justify-self-start" onClick={() => setPpeAddOpen(true)}>
            Add a PPE item
          </Button>
        )}
      </ConfigureBlock>

      <ConfigureBlock label="Configure LOTOTO" summary={lototoSummary()} open={openSection === "lototo"} onToggle={() => toggleSection("lototo")}>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value.lototoRequired}
            onChange={(event) => {
              const nextRequired = event.target.checked;
              void (async () => {
                if (!nextRequired && lototoPlan.required && value.lototo.length > 0) {
                  if (!(await confirmAction("LOTOTO is configured for the selected work location or asset. Turning it off matters for this template. Turn it off?"))) return;
                }
                onChange({ lototoRequired: nextRequired, lototo: nextRequired ? value.lototo : [] });
              })();
            }}
          />
          LOTOTO required
        </label>
        {!value.lototoRequired && lototoPlan.required ? (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() =>
              onChange({
                lototoRequired: true,
                lototo: lototoPlan.procedureIds
                  .filter((id) => procedures.some((row) => row.id === id))
                  .map((procedureId) => ({ procedureId, crewUserIds: operatorUserId ? [operatorUserId] : [] })),
              })
            }
          >
            Restore configured LOTOTO
          </Button>
        ) : null}
        {value.lototoRequired ? (
          <div className="grid gap-4">
            <p className="text-xs text-muted-foreground">
              {placeSet
                ? "Procedures for the selected place. A procedure already on this template stays listed."
                : "Every published procedure. Choosing a location or its assets limits this to procedures for that place."}
            </p>
            {offeredProcedures.length === 0 ? (
              <p className="text-sm text-muted-foreground">{placeSet ? "This place has no published LOTOTO procedure." : "No published LOTOTO procedure is available."}</p>
            ) : null}
            {value.lototo.map((item, index) => (
              <LototoAttachFields
                key={`${item.procedureId}-${index}`}
                item={toAttach(item)}
                index={index}
                procedures={offeredProcedures}
                people={operators.map(asWorkforce)}
                permitTitle={name}
                hideIsolationSetup
                disabled={false}
                takenProcedureIds={value.lototo.map((row) => row.procedureId).filter(Boolean)}
                onChange={(next) => {
                  void (async () => {
                    if (item.procedureId && placeLototoIds.has(item.procedureId) && next.procedureId !== item.procedureId) {
                      if (!(await confirmAction("This LOTOTO procedure is configured for the selected work location or asset. Removing it matters for this template. Remove it?"))) return;
                    }
                    onChange({ lototo: value.lototo.map((row, i) => (i === index ? fromAttach(next) : row)) });
                  })();
                }}
                onRemove={() => {
                  void (async () => {
                    if (item.procedureId && placeLototoIds.has(item.procedureId)) {
                      if (!(await confirmAction("This LOTOTO procedure is configured for the selected work location or asset. Removing it matters for this template. Remove it?"))) return;
                    }
                    onChange({ lototo: value.lototo.filter((_, i) => i !== index) });
                  })();
                }}
              />
            ))}
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              disabled={offeredProcedures.every((row) => value.lototo.some((item) => item.procedureId === row.id))}
              onClick={() => {
                const taken = new Set(value.lototo.map((row) => row.procedureId).filter(Boolean));
                const available = offeredProcedures.filter((row) => !taken.has(row.id));
                onChange({
                  lototo: [
                    ...value.lototo,
                    {
                      procedureId: available.length === 1 ? available[0].id : "",
                      crewUserIds: operatorUserId ? [operatorUserId] : [],
                    },
                  ],
                });
              }}
            >
              Apply LOTOTO procedure Isolation
            </Button>
          </div>
        ) : null}
        <Button type="button" variant="outline" className="justify-self-start" onClick={onAddProcedure}>
          Add a new procedure
        </Button>
      </ConfigureBlock>

      <ConfigureBlock label="Configure gas testing" summary={gasSummary()} open={openSection === "gas"} onToggle={() => toggleSection("gas")}>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value.gasTestingRequired}
            onChange={(event) => {
              const nextRequired = event.target.checked;
              void (async () => {
                const defaults = workLocationId
                  ? await gasTestingApi.defaults(workLocationId, assetIds).catch(() => placeGas)
                  : [];
                const ids = new Set(defaults.map((row) => row.catalogueId).filter((id): id is string => Boolean(id)));
                if (!nextRequired && ids.size > 0 && value.gasTests.some((row) => !row.removedReason)) {
                  if (!(await confirmAction("Gas testing is configured for the selected work location or asset. Turning it off matters for this template. Turn it off?"))) return;
                }
                if (defaults.length > 0) setPlaceGas(defaults);
                onChange({
                  gasTestingRequired: nextRequired,
                  gasTests: nextRequired
                    ? value.gasTests
                    : value.gasTests.map((row) =>
                        row.catalogueId && ids.has(row.catalogueId) ? { ...row, removedReason: row.removedReason?.trim() || GAS_REMOVED } : row,
                      ),
                });
              })();
            }}
          />
          Gas testing required
        </label>
        {!value.gasTestingRequired && placeGasIds.size > 0 ? (
          <Button
            type="button"
            variant="outline"
            className="justify-self-start"
            onClick={() => {
              const next = value.gasTests.map((row) => (row.catalogueId && placeGasIds.has(row.catalogueId) ? { ...row, removedReason: null } : row));
              for (const row of placeGas) {
                if (!row.catalogueId || next.some((item) => item.catalogueId === row.catalogueId)) continue;
                next.push({ catalogueId: row.catalogueId, parameter: row.parameter, unit: row.unit, minimum: row.minimum, maximum: row.maximum, removedReason: null });
              }
              onChange({ gasTestingRequired: true, gasTests: next });
            }}
          >
            Restore configured gas tests
          </Button>
        ) : null}
        {notice ? <p className="text-sm text-(--status-warning)">{notice}</p> : null}
        {value.gasTestingRequired ? (
          <div className="grid gap-3">
            {value.gasTests.length === 0 ? <p className="text-sm text-muted-foreground">No gas tests yet. Add one if this template needs it.</p> : null}
            {value.gasTests.map((item, index) => {
              const source = gases.find((row) => row.id === item.catalogueId)?.name;
              return (
                <div key={`${item.catalogueId ?? "custom"}-${index}`} className={`grid gap-2 rounded-xl border border-border p-4 text-sm ${item.removedReason ? "opacity-60" : ""}`}>
                  <p className="font-medium">
                    {item.parameter || "Gas test"}
                    {source ? ` — ${source}` : ""}
                  </p>
                  {item.removedReason ? <p>Removed for this template: {item.removedReason}</p> : null}
                  {!item.removedReason && item.catalogueId ? (
                    <div className="grid gap-2 sm:grid-cols-3">
                      <label className="grid gap-1">
                        Minimum
                        <input className={fieldClassName} type="number" value={item.minimum ?? ""} onChange={(event) => setGasLimit(index, "minimum", event.target.value)} placeholder="Lowest allowed reading, e.g. 19.5" />
                      </label>
                      <label className="grid gap-1">
                        Maximum
                        <input className={fieldClassName} type="number" value={item.maximum ?? ""} onChange={(event) => setGasLimit(index, "maximum", event.target.value)} placeholder="Highest allowed reading, e.g. 23.5" />
                      </label>
                      <p className="self-end text-muted-foreground">{item.unit}</p>
                    </div>
                  ) : null}
                  {!item.removedReason && !item.catalogueId ? (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="grid gap-1">
                        Parameter
                        <input className={fieldClassName} value={item.parameter ?? ""} onChange={(event) => onChange({ gasTests: value.gasTests.map((row, i) => (i === index ? { ...row, parameter: event.target.value } : row)) })} placeholder="Gas being measured, e.g. Oxygen" />
                      </label>
                      <label className="grid gap-1">
                        Unit
                        <input className={fieldClassName} value={item.unit ?? ""} onChange={(event) => onChange({ gasTests: value.gasTests.map((row, i) => (i === index ? { ...row, unit: event.target.value } : row)) })} placeholder="Unit of the reading, e.g. %" />
                      </label>
                      <label className="grid gap-1">
                        Minimum
                        <input className={fieldClassName} type="number" value={item.minimum ?? ""} onChange={(event) => setGasLimit(index, "minimum", event.target.value)} placeholder="Lowest allowed reading, e.g. 19.5" />
                      </label>
                      <label className="grid gap-1">
                        Maximum
                        <input className={fieldClassName} type="number" value={item.maximum ?? ""} onChange={(event) => setGasLimit(index, "maximum", event.target.value)} placeholder="Highest allowed reading, e.g. 23.5" />
                      </label>
                      <p className="text-xs text-muted-foreground sm:col-span-2">This template only.</p>
                    </div>
                  ) : null}
                  {item.removedReason ? (
                    <button type="button" className="justify-self-start text-sm underline" onClick={() => onChange({ gasTests: value.gasTests.map((row, i) => (i === index ? { ...row, removedReason: null } : row)) })}>
                      Restore
                    </button>
                  ) : item.catalogueId && placeGasIds.has(item.catalogueId) ? (
                    <button
                      type="button"
                      className="justify-self-start text-sm underline"
                      onClick={() => {
                        void (async () => {
                          if (!(await confirmAction("This gas test is configured for the selected work location or asset. Turning it off matters for this template. Turn it off?"))) return;
                          onChange({ gasTests: value.gasTests.map((row, i) => (i === index ? { ...row, removedReason: GAS_REMOVED } : row)) });
                        })();
                      }}
                    >
                      Remove for this template
                    </button>
                  ) : (
                    <button type="button" className="justify-self-start text-sm underline" onClick={() => onChange({ gasTests: value.gasTests.filter((_, i) => i !== index) })}>
                      Remove
                    </button>
                  )}
                </div>
              );
            })}
            <FormField label="Catalogue" htmlFor="template-gas-catalogue">
              <select id="template-gas-catalogue" className={fieldClassName} value="" onChange={(event) => addCatalogueGas(event.target.value)}>
                <option value="">Select a gas test</option>
                {gases
                  .filter((row) => row.isActive !== false)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.name} ({row.parameter}, {row.minimum}–{row.maximum} {row.unit})
                    </option>
                  ))}
              </select>
            </FormField>
          </div>
        ) : null}
        {gasAddOpen ? (
          <div className="grid gap-2 rounded-xl border border-dashed border-border p-4">
            <FormField label="Name" htmlFor="template-gas-name" hint="Required to add this test to the catalogue.">
              <input
                id="template-gas-name"
                className={fieldClassName}
                maxLength={255}
                value={extraGas.name}
                placeholder="Gas test name, e.g. Oxygen"
                onChange={(event) => setExtraGas((current) => ({ ...current, name: event.target.value }))}
              />
            </FormField>
            <div className="grid gap-2 sm:grid-cols-4">
              <input className={fieldClassName} placeholder="Gas being measured, e.g. Oxygen" value={extraGas.parameter} onChange={(event) => setExtraGas((current) => ({ ...current, parameter: event.target.value }))} />
              <input className={fieldClassName} placeholder="Unit of the reading, e.g. %" value={extraGas.unit} onChange={(event) => setExtraGas((current) => ({ ...current, unit: event.target.value }))} />
              <input className={fieldClassName} type="number" placeholder="Lowest allowed reading, e.g. 19.5" value={extraGas.minimum} onChange={(event) => setExtraGas((current) => ({ ...current, minimum: event.target.value }))} />
              <input className={fieldClassName} type="number" placeholder="Highest allowed reading, e.g. 23.5" value={extraGas.maximum} onChange={(event) => setExtraGas((current) => ({ ...current, maximum: event.target.value }))} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={!gasCatalogueReady || savingCustom} onClick={() => void addCustomGas(true)}>
                Add to catalogue
              </Button>
              <Button type="button" disabled={!gasReady || savingCustom} onClick={() => void addCustomGas(false)}>
                This template only
              </Button>
              <Button type="button" variant="ghost" onClick={() => setGasAddOpen(false)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" className="justify-self-start" onClick={() => setGasAddOpen(true)}>
            Add new gas testing
          </Button>
        )}
      </ConfigureBlock>
    </>
  );
}
