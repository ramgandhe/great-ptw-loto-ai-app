"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";
import { AddAssetPanel, AddLocationPanel, AddPermitTypePanel } from "@/components/organisation/permit-template-catalogue-add";
import { locationCodeFromName } from "@/components/organisation/work-location-fields";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { gasTestingApi, masterDataApi, type GasTestingRecord, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";
import { sitesApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import {
  permitTemplatesApi,
  type PermitTemplateInput,
  type TemplateCrewMember,
  type TemplateGasTest,
  type TemplateHazard,
  type TemplateLototo,
  type TemplatePpe,
} from "@/lib/organisation/templates";
import { ConfigureBlock, PermitTemplateSafety, type TemplateSection } from "./permit-template-safety";
import { placeApi, type AssetRecord, type WorkLocationRecord } from "@/lib/place/api";
import { listLototoProcedures } from "@/lib/lototo/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";
import { AssetPicker } from "@/components/permit/asset-picker";
import { placeHazardPlan } from "@/lib/permit/place-hazards";
import { placeLototoPlan } from "@/lib/permit/place-lototo";
import { listPermitExecutors, listPermitSafetyOfficers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";
import { cn } from "@/lib/utils";
import { NAME_HINT, NAME_PATTERN, validateEmergencyPhone, validateName } from "@/lib/validation";

type Draft = {
  name: string;
  code: string;
  description: string;
  permitTypeId: string;
  workLocationId: string;
  assetIds: string[];
  allowReceiverAsOperator: boolean;
  operatorUserId: string;
  hazards: TemplateHazard[];
  ppe: TemplatePpe[];
  lototo: TemplateLototo[];
  lototoRequired: boolean;
  gasTests: TemplateGasTest[];
  gasTestingRequired: boolean;
  safetyOfficerIds: string[];
  crew: TemplateCrewMember[];
};

function placeKey(workLocationId: string, assetIds: string[]) {
  return `${workLocationId}|${[...assetIds].sort().join(",")}`;
}

const EMPTY: Draft = {
  name: "",
  code: "",
  description: "",
  permitTypeId: "",
  workLocationId: "",
  assetIds: [],
  allowReceiverAsOperator: false,
  operatorUserId: "",
  hazards: [],
  ppe: [],
  lototo: [],
  lototoRequired: false,
  gasTests: [],
  gasTestingRequired: false,
  safetyOfficerIds: [],
  crew: [],
};

function personName(user: TenantUser) {
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || user.username;
}

function peopleSummary(form: Draft, operators: TenantUser[]) {
  const operator = operators.find((user) => user.id === form.operatorUserId);
  return [
    form.allowReceiverAsOperator ? "Receiver may be the operator" : "",
    form.operatorUserId ? (operator ? personName(operator) : "Operator") : "",
    form.safetyOfficerIds.length ? `${form.safetyOfficerIds.length} safety ${form.safetyOfficerIds.length === 1 ? "officer" : "officers"}` : "",
    form.crew.length ? `${form.crew.length} crew` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function toggle(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((row) => row !== id) : [...ids, id];
}

function OfficerList({ options, selected, onChange }: { options: { id: string; name: string }[]; selected: string[]; onChange: (ids: string[]) => void }) {
  return (
    <fieldset className="grid gap-2">
      <legend className="text-sm font-medium">Safety officers</legend>
      <div className="grid max-h-48 gap-1 overflow-y-auto rounded-lg border border-border p-2">
        {options.length === 0 ? <p className="px-1 py-2 text-sm text-muted-foreground">None</p> : null}
        {options.map((option) => (
          <label key={option.id} className="flex items-center gap-2 rounded-md px-1 py-1 text-sm hover:bg-muted/60">
            <input type="checkbox" checked={selected.includes(option.id)} onChange={() => onChange(toggle(selected, option.id))} />
            <span>{option.name}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function PermitTemplateEditor({ templateId }: { templateId?: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [form, setForm] = useState<Draft>(EMPTY);
  const [recordId, setRecordId] = useState(templateId);
  const [codeLocked, setCodeLocked] = useState(Boolean(templateId));
  const [boot, setBoot] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [hazards, setHazards] = useState<HazardRecord[]>([]);
  const [ppe, setPpe] = useState<MasterDataRecord[]>([]);
  const [procedures, setProcedures] = useState<LototoProcedureListItem[]>([]);
  const [gases, setGases] = useState<GasTestingRecord[]>([]);
  const [operators, setOperators] = useState<TenantUser[]>([]);
  const [officers, setOfficers] = useState<TenantUser[]>([]);
  const [other, setOther] = useState({ name: "", phone: "" });
  const [openSection, setOpenSection] = useState<TemplateSection | null>(null);
  const [assetQuery, setAssetQuery] = useState("");
  const [addTypeOpen, setAddTypeOpen] = useState(false);
  const [addLocationOpen, setAddLocationOpen] = useState(false);
  const [addAssetOpen, setAddAssetOpen] = useState(false);
  const seenPlace = useRef<string | null>(null);
  const appliedReturnProcedure = useRef(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      templateId ? permitTemplatesApi.get(templateId) : Promise.resolve(null),
      masterDataApi.permitTypes().catch(() => []),
      masterDataApi.hazards().catch(() => []),
      masterDataApi.ppe().catch(() => []),
      gasTestingApi.list().catch(() => []),
      listLototoProcedures().catch(() => []),
      listPermitExecutors().catch(() => []),
      listPermitSafetyOfficers().catch(() => []),
      sitesApi.list().catch(() => []),
    ])
      .then(async ([template, permitTypes, hazardRows, ppeRows, gasRows, procedureRows, operatorRows, officerRows, sites]) => {
        const [locationRows, assetRows] = await Promise.all([
          Promise.all(sites.map((site) => placeApi.listWorkLocations(site.id, { includeInactive: true }).catch(() => []))).then((groups) => groups.flat()),
          Promise.all(sites.map((site) => placeApi.listAssets(site.id, undefined, false, true).catch(() => []))).then((groups) => groups.flat()),
        ]);
        if (cancelled) return;
        setTypes(permitTypes);
        setHazards(hazardRows);
        setPpe(ppeRows);
        setGases(gasRows);
        setProcedures(procedureRows);
        setOperators(operatorRows.filter((user) => user.enabled));
        setOfficers(officerRows.filter((user) => user.enabled));
        setSites(sites.filter((site) => site.status !== "archived"));
        setLocations(locationRows);
        setAssets(assetRows);
        if (template) {
          setForm({
            name: template.name,
            code: template.code,
            description: template.description ?? "",
            permitTypeId: template.permitTypeId ?? "",
            workLocationId: template.workLocationId ?? "",
            assetIds: template.assetIds ?? [],
            allowReceiverAsOperator: template.allowReceiverAsOperator === true,
            operatorUserId: template.operatorUserId ?? "",
            hazards: template.hazards,
            ppe: template.ppe,
            lototo: template.lototo,
            lototoRequired: template.lototo.length > 0,
            gasTests: template.gasTests,
            gasTestingRequired: template.gasTests.some((row) => !row.removedReason),
            safetyOfficerIds: template.safetyOfficerIds,
            crew: template.crew,
          });
          setCodeLocked(true);
        } else if (templateId) {
          setError("This template was not found");
        }
        setBoot(true);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load the template");
      });
    return () => {
      cancelled = true;
    };
  }, [templateId]);

  useEffect(() => {
    if (!boot) return;
    const key = placeKey(form.workLocationId, form.assetIds);
    if (seenPlace.current === null) {
      seenPlace.current = key;
      return;
    }
    if (seenPlace.current === key) return;
    seenPlace.current = key;
    let cancelled = false;
    const location = locations.find((row) => row.id === form.workLocationId) ?? null;
    const plan = placeHazardPlan({
      hazards,
      locations,
      assets,
      workLocationId: form.workLocationId,
      assetIds: form.assetIds,
    });
    const nextHazards: TemplateHazard[] = [...plan.defaultOn].map((hazardId) => ({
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
    }));
    const nextPpe: TemplatePpe[] = [
      ...new Set(hazards.filter((hazard) => plan.defaultOn.has(hazard.id)).flatMap((hazard) => hazard.ppeIds ?? [])),
    ]
      .filter((id) => ppe.some((item) => item.id === id))
      .map((ppeId) => ({ ppeId, quantity: 1 }));
    const lototo = placeLototoPlan({ location, assets, assetIds: form.assetIds });
    const nextLototo: TemplateLototo[] = lototo.required
      ? lototo.procedureIds
          .filter((id) => procedures.some((row) => row.id === id))
          .map((procedureId) => ({
            procedureId,
            crewUserIds: form.operatorUserId ? [form.operatorUserId] : [],
          }))
      : [];
    const gasTask = form.workLocationId
      ? gasTestingApi.defaults(form.workLocationId, form.assetIds).catch(() => [])
      : Promise.resolve([]);
    void gasTask.then((defaults) => {
      if (cancelled) return;
      const nextGas: TemplateGasTest[] = defaults
        .filter((row) => row.catalogueId)
        .map((row) => ({
          catalogueId: row.catalogueId ?? null,
          parameter: row.parameter,
          unit: row.unit,
          minimum: row.minimum,
          maximum: row.maximum,
          removedReason: null,
        }));
      setForm((prev) => {
        if (placeKey(prev.workLocationId, prev.assetIds) !== key) return prev;
        return {
          ...prev,
          hazards: nextHazards,
          ppe: nextPpe,
          lototo: nextLototo,
          lototoRequired: nextLototo.length > 0,
          gasTests: nextGas,
          gasTestingRequired: nextGas.length > 0,
        };
      });
    });
    return () => {
      cancelled = true;
    };
  }, [boot, form.workLocationId, form.assetIds, hazards, locations, assets, ppe, procedures]);

  useEffect(() => {
    if (!boot || appliedReturnProcedure.current) return;
    const procedureId = searchParams.get("lototoProcedureId");
    const unpublished = searchParams.get("lototoUnpublished") === "1";
    if (!procedureId && !unpublished) return;
    appliedReturnProcedure.current = true;
    const id = recordId ?? templateId;
    if (id) router.replace(`/organisation/templates/${id}/edit`, { scroll: false });
    const procedure = procedures.find((row) => row.id === procedureId);
    if (!procedureId || !procedure || procedure.status !== "published") {
      setError("This procedure is not published. It cannot be added to the template until it is published.");
      return;
    }
    const nextLototo = form.lototo.some((row) => row.procedureId === procedureId)
      ? form.lototo
      : [...form.lototo, { procedureId, crewUserIds: form.operatorUserId ? [form.operatorUserId] : [] }];
    setForm((prev) => ({ ...prev, lototoRequired: true, lototo: nextLototo }));
    if (!id) return;
    void permitTemplatesApi
      .update(id, payload({ ...form, lototoRequired: true, lototo: nextLototo }))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not save the template"));
  }, [boot, form, procedures, recordId, router, searchParams, templateId]);

  function payload(draft = form): PermitTemplateInput {
    return {
      name: draft.name.trim(),
      code: draft.code.trim(),
      description: draft.description.trim(),
      permitTypeId: draft.permitTypeId || null,
      workLocationId: draft.workLocationId || null,
      assetIds: draft.assetIds,
      allowReceiverAsOperator: draft.allowReceiverAsOperator,
      operatorUserId: draft.operatorUserId || null,
      hazards: draft.hazards,
      ppe: draft.ppe,
      lototo: draft.lototoRequired
        ? draft.lototo
            .filter((row) => row.procedureId)
            .map((row) => ({ ...row, crewUserIds: row.crewUserIds.filter(Boolean) }))
        : [],
      gasTests: draft.gasTestingRequired ? draft.gasTests : draft.gasTests.filter((row) => row.removedReason),
      safetyOfficerIds: draft.safetyOfficerIds,
      crew: draft.crew.map((row) =>
        row.userId ? { userId: row.userId, name: null, phone: null } : { userId: null, name: row.name, phone: row.phone },
      ),
    };
  }

  async function save(publish: boolean, stay = false) {
    if (!form.name.trim()) {
      setError("Name is required");
      return null;
    }
    if (!form.workLocationId) {
      setError("Work location is required");
      return null;
    }
    setSaving(true);
    setError(null);
    try {
      const saved = recordId
        ? await permitTemplatesApi.update(recordId, payload())
        : await permitTemplatesApi.create(payload());
      setRecordId(saved.id);
      setCodeLocked(true);
      if (publish) await permitTemplatesApi.publish(saved.id);
      toast(publish ? `${saved.name} published` : `${saved.name} saved as a draft`);
      if (!stay) router.push(`/organisation/templates/${saved.id}`);
      else if (!templateId) router.replace(`/organisation/templates/${saved.id}/edit`);
      return saved;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the template");
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function addNewProcedure() {
    if (!form.name.trim() || !form.workLocationId) {
      setError("A name and a work location are required before adding a LOTOTO procedure");
      return;
    }
    if (!(await confirmAction("Save this template as a draft, then open the LOTOTO procedure page?"))) return;
    const saved = await save(false, true);
    if (!saved) return;
    const params = new URLSearchParams({ returnTemplate: saved.id, workLocationId: form.workLocationId });
    router.push(`/lototo/procedures/new?${params.toString()}`);
  }

  function addCrewUser(userId: string) {
    if (!userId || form.crew.some((row) => row.userId === userId) || userId === form.operatorUserId) return;
    setForm((prev) => ({ ...prev, crew: [...prev.crew, { userId, name: null, phone: null }] }));
  }

  function addOther() {
    const name = other.name.trim();
    const phone = other.phone.trim();
    const nameError = validateName(name, "Name");
    const phoneError = validateEmergencyPhone(phone);
    if (!name || nameError || !phone || phoneError) {
      setError(nameError || phoneError || "A crew member needs a name and phone");
      return;
    }
    setError(null);
    setForm((prev) => ({ ...prev, crew: [...prev.crew, { userId: null, name, phone }] }));
    setOther({ name: "", phone: "" });
  }

  const activeLocations = locations.filter((row) => row.status === "active" || row.id === form.workLocationId);
  const locationIds = new Set<string>();
  if (form.workLocationId) {
    locationIds.add(form.workLocationId);
    const children = new Map<string, string[]>();
    for (const row of locations) {
      if (!row.parentId) continue;
      const list = children.get(row.parentId) ?? [];
      list.push(row.id);
      children.set(row.parentId, list);
    }
    const stack = [...(children.get(form.workLocationId) ?? [])];
    while (stack.length > 0) {
      const id = stack.pop()!;
      if (locationIds.has(id)) continue;
      locationIds.add(id);
      stack.push(...(children.get(id) ?? []));
    }
  }
  const locationAssets = assets.filter(
    (row) => locationIds.has(row.workLocationId) && (row.status === "active" || form.assetIds.includes(row.id)),
  );
  return (
    <AdminPage>
      <AdminPageHeader
        title={templateId ? `Edit ${form.name || "template"}` : "New permit template"}
        description="A saved permit setup. Saving keeps it as a draft until you publish it."
        back={{ href: templateId ? `/organisation/templates/${templateId}` : "/organisation/templates", label: templateId ? "Template" : "Permit templates" }}
      />
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {!boot ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <form
          className="grid max-w-3xl gap-6"
          noValidate
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              event.target instanceof HTMLInputElement &&
              event.target.closest("[data-catalogue-add]")
            ) {
              event.preventDefault();
            }
          }}
          onSubmit={(event) => {
            event.preventDefault();
            const invalid = Array.from(event.currentTarget.elements).find(
              (element): element is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
                (element instanceof HTMLInputElement || element instanceof HTMLSelectElement || element instanceof HTMLTextAreaElement) &&
                !element.closest("[data-catalogue-add]") &&
                !element.checkValidity(),
            );
            if (invalid) {
              invalid.reportValidity();
              return;
            }
            void save(false);
          }}
        >
          <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Name</span>
              <input
                required
                autoFocus
                placeholder="Name of the template, e.g. Pump seal replacement"
                value={form.name}
                pattern={NAME_PATTERN}
                title={NAME_HINT}
                maxLength={255}
                className={FIELD_CLASS}
                onChange={(event) => {
                  const name = event.target.value;
                  setForm((prev) => ({ ...prev, name, ...(codeLocked ? {} : { code: locationCodeFromName(name) }) }));
                }}
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Code</span>
              <input
                value={form.code}
                maxLength={64}
                className={`${FIELD_CLASS} font-mono`}
                onChange={(event) => {
                  setCodeLocked(true);
                  setForm((prev) => ({ ...prev, code: event.target.value }));
                }} placeholder="Short code, e.g. PUMP-SEAL" />
            </label>
            <label className="grid gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium">Description</span>
              <textarea
                placeholder="What this template is for, e.g. routine pump seal jobs"
                value={form.description}
                maxLength={4000}
                rows={3}
                className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))}
              />
            </label>
            <div className="grid gap-1.5 text-sm sm:col-span-2">
              <span id="template-permit-type" className="font-medium">Permit type</span>
              <div role="radiogroup" aria-labelledby="template-permit-type" className="grid gap-x-8 sm:grid-cols-2">
                {types
                  .filter((type) => type.isActive !== false || type.id === form.permitTypeId)
                  .map((type) => {
                    const selected = form.permitTypeId === type.id;
                    return (
                      <label
                        key={type.id}
                        className={cn(
                          "flex min-h-12 cursor-pointer items-center gap-3 border-b border-border px-2 py-2.5 transition-colors hover:bg-muted/60 focus-within:bg-muted/60",
                          selected && "bg-primary/5 font-semibold",
                        )}
                      >
                        <input
                          type="radio"
                          name="templatePermitType"
                          value={type.id}
                          checked={selected}
                          onChange={() => setForm((prev) => ({ ...prev, permitTypeId: type.id }))}
                          className="size-4 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        />
                        <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-border" style={type.color ? { backgroundColor: type.color } : undefined} />
                        <span className="min-w-0 flex-1">{type.name}</span>
                        {type.code ? <span className="shrink-0 font-mono text-xs font-normal text-muted-foreground">{type.code}</span> : null}
                      </label>
                    );
                  })}
              </div>
              {addTypeOpen ? (
                <AddPermitTypePanel
                  onCreated={(row) => {
                    setTypes((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]));
                    setForm((prev) => ({ ...prev, permitTypeId: row.id }));
                    setAddTypeOpen(false);
                  }}
                  onCancel={() => setAddTypeOpen(false)}
                />
              ) : (
                <Button type="button" variant="outline" className="justify-self-start" onClick={() => setAddTypeOpen(true)}>
                  Add a permit type
                </Button>
              )}
            </div>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Work location</span>
              <select
                value={form.workLocationId}
                required
                className={FIELD_CLASS}
                onChange={(event) => {
                  const workLocationId = event.target.value;
                  setAssetQuery("");
                  setForm((prev) => ({
                    ...prev,
                    workLocationId,
                    assetIds: [],
                  }));
                }}
              >
                <option value="">Choose a work location</option>
                {activeLocations.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.pathText || row.name}
                  </option>
                ))}
              </select>
            </label>
            {addLocationOpen ? (
              <div className="sm:col-span-2">
                <AddLocationPanel
                  sites={sites}
                  preferredSiteId={locations.find((row) => row.id === form.workLocationId)?.siteId ?? ""}
                  onCreated={(row) => {
                    setLocations((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]));
                    setAssetQuery("");
                    setForm((prev) => ({ ...prev, workLocationId: row.id, assetIds: [] }));
                    setAddLocationOpen(false);
                  }}
                  onCancel={() => setAddLocationOpen(false)}
                />
              </div>
            ) : (
              <Button type="button" variant="outline" className="justify-self-start" onClick={() => setAddLocationOpen(true)}>
                Add a location
              </Button>
            )}
            <AssetPicker
              className="sm:col-span-2"
              searchId="template-asset-search"
              locationId={form.workLocationId}
              assets={locationAssets}
              locationNames={Object.fromEntries(locations.map((row) => [row.id, row.pathText || row.name]))}
              selectedIds={form.assetIds}
              query={assetQuery}
              onQueryChange={setAssetQuery}
              onToggle={(assetId) => setForm((prev) => ({ ...prev, assetIds: toggle(prev.assetIds, assetId) }))}
            />
            {addAssetOpen ? (
              <div className="sm:col-span-2">
                <AddAssetPanel
                  workLocationId={form.workLocationId}
                  location={locations.find((row) => row.id === form.workLocationId) ?? null}
                  assets={assets}
                  onCreated={(row) => {
                    setAssets((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]));
                    setForm((prev) => ({ ...prev, assetIds: prev.assetIds.includes(row.id) ? prev.assetIds : [...prev.assetIds, row.id] }));
                    setAddAssetOpen(false);
                  }}
                  onCancel={() => setAddAssetOpen(false)}
                />
              </div>
            ) : (
              <Button type="button" variant="outline" className="justify-self-start sm:col-span-2" onClick={() => setAddAssetOpen(true)}>
                Add an asset
              </Button>
            )}
          </section>

          <PermitTemplateSafety
            name={form.name}
            permitTypeCode={types.find((type) => type.id === form.permitTypeId)?.code ?? null}
            workLocationId={form.workLocationId}
            assetIds={form.assetIds}
            operatorUserId={form.operatorUserId}
            locations={locations}
            assets={assets}
            hazards={hazards}
            ppe={ppe}
            procedures={procedures}
            gases={gases}
            operators={operators}
            openSection={openSection}
            onOpenSection={setOpenSection}
            value={{
              hazards: form.hazards,
              ppe: form.ppe,
              lototo: form.lototo,
              lototoRequired: form.lototoRequired,
              gasTests: form.gasTests,
              gasTestingRequired: form.gasTestingRequired,
            }}
            onChange={(patch) => setForm((prev) => ({ ...prev, ...patch }))}
            onHazardCreated={(row) => setHazards((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]))}
            onGasCreated={(row) => setGases((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]))}
            onPpeCreated={(row) => setPpe((prev) => (prev.some((item) => item.id === row.id) ? prev : [...prev, row]))}
            onAddProcedure={() => void addNewProcedure()}
          />

          <ConfigureBlock
            label="Configure operator, safety officers and crew"
            summary={peopleSummary(form, operators)}
            open={openSection === "people"}
            onToggle={() => setOpenSection((current) => (current === "people" ? null : "people"))}
          >
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={form.allowReceiverAsOperator}
                onChange={(event) => setForm((prev) => ({ ...prev, allowReceiverAsOperator: event.target.checked }))}
              />
              Allow the receiver to be the operator for this template
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Operator</span>
              <select
                value={form.operatorUserId}
                className={FIELD_CLASS}
                onChange={(event) => {
                  const operatorUserId = event.target.value;
                  setForm((prev) => ({
                    ...prev,
                    operatorUserId,
                    crew: prev.crew.filter((row) => row.userId !== operatorUserId),
                  }));
                }}
              >
                <option value="">None</option>
                {operators.map((user) => (
                  <option key={user.id} value={user.id}>
                    {personName(user)}
                  </option>
                ))}
              </select>
              <span className="text-xs font-normal text-muted-foreground">Used when the receiver does not take the operator job.</span>
            </label>
            <OfficerList
              options={officers.map((user) => ({ id: user.id, name: personName(user) }))}
              selected={form.safetyOfficerIds}
              onChange={(safetyOfficerIds) => setForm((prev) => ({ ...prev, safetyOfficerIds }))}
            />
            <div className="grid gap-2">
              <p className="text-sm font-medium">Crew</p>
              <p className="text-xs text-muted-foreground">Existing operators, or a name and phone for someone with no account. The operator is not added here.</p>
              {form.crew.length === 0 ? <p className="text-sm text-muted-foreground">None</p> : null}
              <ul className="grid gap-1">
                {form.crew.map((row, index) => {
                  const named = row.userId ? operators.find((user) => user.id === row.userId) : null;
                  const label = named ? personName(named) : `${row.name} · ${row.phone}`;
                  return (
                    <li key={`${row.userId ?? row.name}-${index}`} className="flex items-center justify-between gap-2 text-sm">
                      <span>{label}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setForm((prev) => ({ ...prev, crew: prev.crew.filter((_, i) => i !== index) }))}
                      >
                        Remove
                      </Button>
                    </li>
                  );
                })}
              </ul>
              <select
                value=""
                className={FIELD_CLASS}
                onChange={(event) => {
                  addCrewUser(event.target.value);
                  event.target.value = "";
                }}
              >
                <option value="">Add an operator</option>
                {operators
                  .filter((user) => user.id !== form.operatorUserId && !form.crew.some((row) => row.userId === user.id))
                  .map((user) => (
                    <option key={user.id} value={user.id}>
                      {personName(user)}
                    </option>
                  ))}
              </select>
              <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
                <input
                  value={other.name}
                  placeholder="Crew member name, e.g. Ravi Kumar"
                  maxLength={255}
                  className={FIELD_CLASS}
                  onChange={(event) => setOther((prev) => ({ ...prev, name: event.target.value }))}
                />
                <input
                  value={other.phone}
                  placeholder="Phone number, e.g. 9876543210"
                  maxLength={32}
                  className={FIELD_CLASS}
                  onChange={(event) => setOther((prev) => ({ ...prev, phone: event.target.value }))}
                />
                <Button type="button" variant="outline" onClick={addOther}>
                  Add
                </Button>
              </div>
            </div>
          </ConfigureBlock>

          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving}>
              Save draft
            </Button>
            <Button type="button" variant="outline" disabled={saving} onClick={() => void save(true)}>
              Publish
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            A name and a work location are required to save. Publish also needs one permit type and at least one hazard. PPE, LOTOTO, gas tests, assets, operator, safety officers and crew can be empty.
          </p>
        </form>
      )}
    </AdminPage>
  );
}
