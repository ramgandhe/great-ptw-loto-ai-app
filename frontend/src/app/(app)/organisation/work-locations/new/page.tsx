"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppSelect } from "@/components/ui/select";
import { AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { sitesApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { placeApi, type NamedType, type WorkLocationRecord } from "@/lib/place/api";
import { listTenantUsers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";
import { PlaceGasEditor, usePlaceGasEditor } from "@/components/organisation/gas-place-fields";
import {
  ConfigurePanel,
  defaultLocationPeople,
  emptyWorkLocationDraft,
  locationAncestorChain,
  peoplePayload,
  WorkLocationFields,
  WorkLocationHazardFields,
  WorkLocationLototoFields,
  WorkLocationPeopleFields,
  type LocationPersonDraft,
  type WorkLocationDraft,
} from "@/components/organisation/work-location-fields";

export default function NewWorkLocationPage() {
  const router = useRouter();
  const requestedSite = useSearchParams().get("siteId") ?? "";
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [siteId, setSiteId] = useState(requestedSite);
  const [parents, setParents] = useState<WorkLocationRecord[]>([]);
  const [types, setTypes] = useState<NamedType[]>([]);
  const [people, setPeople] = useState<TenantUser[]>([]);
  const [selection, setSelection] = useState<LocationPersonDraft[]>([]);
  const [form, setForm] = useState<WorkLocationDraft>(emptyWorkLocationDraft());
  const [codeLocked, setCodeLocked] = useState(false);
  const [openPeople, setOpenPeople] = useState(false);
  const [openHazards, setOpenHazards] = useState(false);
  const [openLototo, setOpenLototo] = useState(false);
  const [openGas, setOpenGas] = useState(false);
  const [seenHazards, setSeenHazards] = useState(false);
  const [seenLototo, setSeenLototo] = useState(false);
  const [seenGas, setSeenGas] = useState(false);
  const placeGas = usePlaceGasEditor({ parentId: form.parentId || null });
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([sitesApi.list(), placeApi.listLocationTypes(), listTenantUsers().catch(() => [] as TenantUser[])])
      .then(([siteRows, locationTypes, users]) => {
        const active = siteRows.filter((site) => site.status !== "archived");
        setSites(active);
        setTypes(locationTypes.filter((type) => type.status !== "archived"));
        setPeople(users);
        setSelection(defaultLocationPeople(users));
        const first = active.some((site) => site.id === requestedSite) ? requestedSite : (active[0]?.id ?? "");
        setSiteId(first);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load sites"))
      .finally(() => setLoading(false));
  }, [requestedSite]);

  useEffect(() => {
    if (!siteId) return;
    placeApi
      .listWorkLocations(siteId)
      .then(setParents)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load work locations"));
  }, [siteId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!siteId) return;
    if (seenLototo && form.lototoRequired && form.lototoProcedureIds.length === 0) {
      setError("Select at least one published LOTOTO procedure, or turn LOTOTO required off.");
      return;
    }
    const gas = seenGas ? placeGas.payload() : null;
    if (gas && "error" in gas) {
      setError(gas.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await placeApi.createWorkLocation({
        siteId,
        name: form.name.trim(),
        code: form.code.trim(),
        ...(form.parentId ? { parentId: form.parentId } : {}),
        ...(form.locationTypeId ? { locationTypeId: form.locationTypeId } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        hazardIds: seenHazards ? form.hazardIds : [],
        lototoRequired: seenLototo ? form.lototoRequired : false,
        lototoProcedureIds: seenLototo && form.lototoRequired ? form.lototoProcedureIds : [],
        ...(gas ? { gasTests: gas.tests } : {}),
        ...peoplePayload(selection),
      });
      toast("Work location added");
      router.push(`/organisation/work-locations/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save this work location");
    } finally {
      setSaving(false);
    }
  }

  const ancestors = locationAncestorChain(form.parentId || null, parents);
  const back = { href: siteId ? `/organisation/work-locations?siteId=${siteId}` : "/organisation/work-locations", label: "Work locations" };

  return (
    <AdminPage>
      <AdminPageHeader title="Add location" description="A place under a site that permits can name." back={back} />
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {!loading && sites.length === 0 ? <p className="text-sm text-muted-foreground">Add a site first.</p> : null}
      {siteId ? (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
          {sites.length > 1 ? (
            <label className="grid gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium">Site</span>
              <AppSelect
                className={FIELD_CLASS}
                value={siteId}
                onChange={(event) => {
                  setSiteId(event.target.value);
                  setForm((current) => ({ ...current, parentId: "" }));
                }}
              >
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>
                    {site.name}
                  </option>
                ))}
              </AppSelect>
            </label>
          ) : null}
          <WorkLocationFields
            form={form}
            parents={parents}
            types={types}
            onChange={setForm}
            codeLocked={codeLocked}
            onCodeLock={() => setCodeLocked(true)}
          />
          <ConfigurePanel
            title="Configure people"
            summary={`${selection.length} ticked`}
            open={openPeople}
            onToggle={() => setOpenPeople((current) => !current)}
          >
            <WorkLocationPeopleFields people={people} selection={selection} onChange={setSelection} />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure hazards"
            summary={seenHazards ? `${form.hazardIds.length} selected` : undefined}
            open={openHazards}
            onToggle={() => setOpenHazards((current) => !current)}
            onFirstOpen={() => setSeenHazards(true)}
          >
            <WorkLocationHazardFields
              hazardIds={form.hazardIds}
              onChange={(hazardIds) => setForm((current) => ({ ...current, hazardIds }))}
            />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure LOTOTO"
            summary={seenLototo && form.lototoRequired ? "Required" : undefined}
            open={openLototo}
            onToggle={() => setOpenLototo((current) => !current)}
            onFirstOpen={() => setSeenLototo(true)}
          >
            <WorkLocationLototoFields form={form} onChange={setForm} ancestors={ancestors} />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure gas testing"
            summary={seenGas && placeGas.ready ? `${placeGas.inEffect} in effect` : undefined}
            open={openGas}
            onToggle={() => setOpenGas((current) => !current)}
            onFirstOpen={() => setSeenGas(true)}
          >
            <PlaceGasEditor gas={placeGas} placeLabel="location" />
          </ConfigurePanel>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Add location"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => router.push(back.href)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </AdminPage>
  );
}
