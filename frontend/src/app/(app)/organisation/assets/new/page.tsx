"use client";

import { useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AppSelect } from "@/components/ui/select";
import { AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { AssetFields, emptyAssetDraft, type AssetDraft } from "@/components/organisation/asset-fields";
import { PlaceGasEditor, usePlaceGasEditor } from "@/components/organisation/gas-place-fields";
import { ConfigurePanel, locationAncestorChain, WorkLocationHazardFields } from "@/components/organisation/work-location-fields";
import { LototoPlaceFields } from "@/components/organisation/lototo-place-fields";
import { ApiError } from "@/lib/api";
import { sitesApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { placeApi, type AssetRecord, type NamedType, type WorkLocationRecord } from "@/lib/place/api";

export default function NewAssetPage() {
  const router = useRouter();
  const requestedSite = useSearchParams().get("siteId") ?? "";
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [siteId, setSiteId] = useState(requestedSite);
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [types, setTypes] = useState<NamedType[]>([]);
  const [form, setForm] = useState<AssetDraft>(emptyAssetDraft());
  const [codeLocked, setCodeLocked] = useState(false);
  const [openHazards, setOpenHazards] = useState(false);
  const [openLototo, setOpenLototo] = useState(false);
  const [openGas, setOpenGas] = useState(false);
  const [seenHazards, setSeenHazards] = useState(false);
  const [seenLototo, setSeenLototo] = useState(false);
  const [seenGas, setSeenGas] = useState(false);
  const placeGas = usePlaceGasEditor(
    form.workLocationId
      ? { workLocationId: form.workLocationId, parentAssetId: form.parentAssetId || null }
      : null,
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([sitesApi.list(), placeApi.listAssetTypes()])
      .then(([siteRows, assetTypes]) => {
        const active = siteRows.filter((site) => site.status !== "archived");
        setSites(active);
        setTypes(assetTypes.filter((type) => type.status !== "archived"));
        const first = active.some((site) => site.id === requestedSite) ? requestedSite : (active[0]?.id ?? "");
        setSiteId(first);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load sites"))
      .finally(() => setLoading(false));
  }, [requestedSite]);

  useEffect(() => {
    if (!siteId) return;
    Promise.all([
      placeApi.listWorkLocations(siteId, { includeInactive: true }),
      placeApi.listAssets(siteId),
    ])
      .then(([locationRows, assetRows]) => {
        setLocations(locationRows);
        setAssets(assetRows);
        setForm((current) => ({
          ...current,
          workLocationId: locationRows.some((row) => row.id === current.workLocationId) ? current.workLocationId : "",
          parentAssetId: "",
        }));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load work locations"));
  }, [siteId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form.workLocationId) {
      setError("Work location is required.");
      return;
    }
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
      const created = await placeApi.createAsset({
        name: form.name.trim(),
        code: form.code.trim(),
        workLocationId: form.workLocationId,
        ...(form.serialNumber.trim() ? { serialNumber: form.serialNumber.trim() } : {}),
        ...(form.assetTypeId ? { assetTypeId: form.assetTypeId } : {}),
        ...(form.parentAssetId ? { parentAssetId: form.parentAssetId } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        hazardIds: seenHazards ? form.hazardIds : [],
        lototoRequired: seenLototo ? form.lototoRequired : false,
        lototoProcedureIds: seenLototo && form.lototoRequired ? form.lototoProcedureIds : [],
        ...(gas ? { gasTests: gas.tests } : {}),
      });
      toast("Asset added");
      router.push(`/organisation/assets/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save this asset");
    } finally {
      setSaving(false);
    }
  }

  const parentChain = locationAncestorChain(
    form.parentAssetId || null,
    assets.map((row) => ({ id: row.id, parentId: row.parentAssetId, name: row.name })),
  );
  const back = { href: siteId ? `/organisation/assets?siteId=${siteId}` : "/organisation/assets", label: "Assets" };

  return (
    <AdminPage>
      <AdminPageHeader title="Add asset" description="Equipment on a work location. Code is filled from the name until you change it." back={back} />
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {!loading && sites.length === 0 ? <p className="text-sm text-muted-foreground">Add a site first.</p> : null}
      {siteId && locations.length === 0 && !loading ? (
        <p className="text-sm text-muted-foreground">Add a work location before registering assets.</p>
      ) : null}
      {siteId && locations.length > 0 ? (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
          {sites.length > 1 ? (
            <label className="grid gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium">Site</span>
              <AppSelect className={FIELD_CLASS} value={siteId} onChange={(event) => setSiteId(event.target.value)}>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>{site.name}</option>
                ))}
              </AppSelect>
            </label>
          ) : null}
          <AssetFields
            form={form}
            locations={locations}
            types={types}
            parents={assets}
            onChange={setForm}
            codeLocked={codeLocked}
            onCodeLock={() => setCodeLocked(true)}
          />
          <ConfigurePanel
            title="Configure hazards"
            summary={seenHazards ? `${form.hazardIds.length} selected` : undefined}
            open={openHazards}
            onToggle={() => setOpenHazards((current) => !current)}
            onFirstOpen={() => setSeenHazards(true)}
          >
            <WorkLocationHazardFields hazardIds={form.hazardIds} onChange={(hazardIds) => setForm({ ...form, hazardIds })} />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure LOTOTO"
            summary={seenLototo && form.lototoRequired ? "Required" : undefined}
            open={openLototo}
            onToggle={() => setOpenLototo((current) => !current)}
            onFirstOpen={() => setSeenLototo(true)}
          >
            <LototoPlaceFields
              placeKind="asset"
              ancestors={parentChain}
              value={{ lototoRequired: form.lototoRequired, lototoProcedureIds: form.lototoProcedureIds }}
              onChange={(lototo) => setForm({ ...form, ...lototo })}
            />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure gas testing"
            summary={seenGas && placeGas.ready ? `${placeGas.inEffect} in effect` : undefined}
            open={openGas}
            onToggle={() => setOpenGas((current) => !current)}
            onFirstOpen={() => setSeenGas(true)}
          >
            <PlaceGasEditor gas={placeGas} placeLabel="asset" />
          </ConfigurePanel>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Add asset"}</Button>
            <Button type="button" variant="ghost" onClick={() => router.push(back.href)}>Cancel</Button>
          </div>
        </form>
      ) : null}
    </AdminPage>
  );
}
