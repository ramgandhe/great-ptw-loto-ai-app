"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { AssetFields, emptyAssetDraft, type AssetDraft } from "@/components/organisation/asset-fields";
import {
  collectAssetInheritedGas,
  LocationGasFields,
  parseLocationGasTests,
  toLocationGasDraft,
  type LocationGasDraft,
} from "@/components/organisation/gas-place-fields";
import { ConfigurePanel, locationAncestorChain, WorkLocationHazardFields } from "@/components/organisation/work-location-fields";
import { LototoPlaceFields } from "@/components/organisation/lototo-place-fields";
import { ApiError } from "@/lib/api";
import { gasTestingApi, type GasTestingRecord } from "@/lib/master-data/api";
import { placeApi, type AssetRecord, type NamedType, type WorkLocationRecord } from "@/lib/place/api";

export default function EditAssetPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [types, setTypes] = useState<NamedType[]>([]);
  const [form, setForm] = useState<AssetDraft | null>(null);
  const [codeLocked, setCodeLocked] = useState(true);
  const [openHazards, setOpenHazards] = useState(false);
  const [openLototo, setOpenLototo] = useState(false);
  const [openGas, setOpenGas] = useState(false);
  const [seenGas, setSeenGas] = useState(false);
  const [ownGas, setOwnGas] = useState<LocationGasDraft[]>([]);
  const [gasRows, setGasRows] = useState<GasTestingRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    placeApi
      .getAsset(id)
      .then(async (asset) => {
        const [locationRows, assetRows, assetTypes, rows] = await Promise.all([
          placeApi.listWorkLocations(asset.siteId, { includeInactive: true }),
          placeApi.listAssetsKeepingParent(asset.siteId, asset.parentAssetId),
          placeApi.listAssetTypes(),
          gasTestingApi.list(),
        ]);
        if (cancelled) return;
        setLocations(locationRows);
        setAssets(assetRows.filter((row) => row.id !== asset.id));
        setTypes(assetTypes.filter((type) => type.status !== "archived"));
        setGasRows(rows);
        setOwnGas(rows.filter((row) => row.assetId === asset.id).map(toLocationGasDraft));
        setForm({
          ...emptyAssetDraft(asset.workLocationId),
          name: asset.name,
          code: asset.code,
          serialNumber: asset.serialNumber ?? "",
          workLocationId: asset.workLocationId,
          assetTypeId: asset.assetTypeId ?? "",
          parentAssetId: asset.parentAssetId ?? "",
          description: asset.description ?? "",
          hazardIds: asset.hazardIds ?? [],
          lototoRequired: asset.lototoRequired === true,
          lototoProcedureIds: asset.lototoProcedureIds ?? [],
        });
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Failed to load this asset");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    if (!form.workLocationId) {
      setError("Work location is required.");
      return;
    }
    if (form.lototoRequired && form.lototoProcedureIds.length === 0) {
      setError("Select at least one published LOTOTO procedure, or turn LOTOTO required off.");
      return;
    }
    const gas = seenGas ? parseLocationGasTests(ownGas) : null;
    if (gas && "error" in gas) {
      setError(gas.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await placeApi.updateAsset(id, {
        name: form.name.trim(),
        code: form.code.trim(),
        workLocationId: form.workLocationId,
        serialNumber: form.serialNumber.trim() || null,
        assetTypeId: form.assetTypeId || null,
        parentAssetId: form.parentAssetId || null,
        description: form.description.trim(),
        hazardIds: form.hazardIds,
        lototoRequired: form.lototoRequired,
        lototoProcedureIds: form.lototoRequired ? form.lototoProcedureIds : [],
        ...(gas ? { gasTests: gas.tests } : {}),
      });
      toast("Asset saved");
      router.push(`/organisation/assets/${id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save this asset");
    } finally {
      setSaving(false);
    }
  }

  const parentChain = form
    ? locationAncestorChain(
        form.parentAssetId || null,
        assets.map((row) => ({ id: row.id, parentId: row.parentAssetId, name: row.name })),
      )
    : [];
  const inheritedGas = form
    ? collectAssetInheritedGas(gasRows, form.workLocationId || null, locations, form.parentAssetId || null, assets)
    : [];
  const back = { href: `/organisation/assets/${id}`, label: form?.name || "Asset" };

  return (
    <AdminPage>
      <AdminPageHeader title="Edit asset" description="Name, code, serial number, and the tests and procedures for this asset." back={back} />
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {form ? (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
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
            summary={`${form.hazardIds.length} selected`}
            open={openHazards}
            onToggle={() => setOpenHazards((current) => !current)}
          >
            <WorkLocationHazardFields hazardIds={form.hazardIds} onChange={(hazardIds) => setForm({ ...form, hazardIds })} />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure LOTOTO"
            summary={form.lototoRequired ? "Required" : undefined}
            open={openLototo}
            onToggle={() => setOpenLototo((current) => !current)}
          >
            <LototoPlaceFields
              placeKind="asset"
              placeId={id}
              ancestors={parentChain}
              value={{ lototoRequired: form.lototoRequired, lototoProcedureIds: form.lototoProcedureIds }}
              onChange={(lototo) => setForm({ ...form, ...lototo })}
              newProcedureHref={`/lototo/procedures/new?assetId=${id}`}
            />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure gas testing"
            summary={seenGas ? `${ownGas.length} on this asset` : undefined}
            open={openGas}
            onToggle={() => setOpenGas((current) => !current)}
            onFirstOpen={() => setSeenGas(true)}
          >
            <LocationGasFields
              inherited={inheritedGas}
              own={ownGas}
              canEdit
              placeLabel="asset"
              onChange={setOwnGas}
            />
          </ConfigurePanel>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save asset"}</Button>
            <Button type="button" variant="ghost" onClick={() => router.push(back.href)}>Cancel</Button>
          </div>
        </form>
      ) : null}
    </AdminPage>
  );
}
