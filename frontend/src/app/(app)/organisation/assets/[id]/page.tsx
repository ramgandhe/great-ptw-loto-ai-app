"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { gasEffectLines } from "@/components/organisation/gas-place-fields";
import { locationAncestorChain } from "@/components/organisation/work-location-fields";
import { ApiError } from "@/lib/api";
import { hazardsApi, sitesApi } from "@/lib/organisation/api";
import { listLototoProcedures } from "@/lib/lototo/api";
import { gasTestingApi } from "@/lib/master-data/api";
import { placeApi, type AssetRecord, type NamedType } from "@/lib/place/api";

export default function AssetViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [asset, setAsset] = useState<AssetRecord | null>(null);
  const [siteName, setSiteName] = useState("");
  const [locationName, setLocationName] = useState("");
  const [parentName, setParentName] = useState("");
  const [typeName, setTypeName] = useState("");
  const [hazardNames, setHazardNames] = useState<string[]>([]);
  const [lototoNames, setLototoNames] = useState<string[]>([]);
  const [gasLines, setGasLines] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    placeApi
      .getAsset(id)
      .then(async (detail) => {
        const [sites, locations, assets, types, hazards, gasState] = await Promise.all([
          sitesApi.list(),
          placeApi.listWorkLocations(detail.siteId, { includeInactive: true }),
          placeApi.listAssetsKeepingParent(detail.siteId, detail.parentAssetId),
          placeApi.listAssetTypes(),
          hazardsApi.list(),
          gasTestingApi.place({ assetId: detail.id }).catch(() => ({ inherited: [], links: [], inEffect: [] })),
        ]);
        if (cancelled) return;
        setAsset(detail);
        setSiteName(sites.find((site) => site.id === detail.siteId)?.name ?? "Site");
        const location = locations.find((row) => row.id === detail.workLocationId);
        setLocationName(location?.pathText || location?.name || "Work location");
        const parent = assets.find((row) => row.id === detail.parentAssetId);
        setParentName(parent ? `${parent.code} — ${parent.name}` : "");
        setTypeName(types.find((type: NamedType) => type.id === detail.assetTypeId)?.name ?? "");
        const hazardById = new Map(hazards.map((hazard) => [hazard.id, hazard.name]));
        setHazardNames((detail.hazardIds ?? []).map((hazardId) => hazardById.get(hazardId) ?? "Hazard"));
        const ancestors = locationAncestorChain(
          detail.parentAssetId,
          assets.map((row) => ({ id: row.id, parentId: row.parentAssetId, name: row.name })),
        );
        const procedureLists = detail.lototoRequired
          ? await Promise.all([
              listLototoProcedures({ assetId: detail.id, published: true }),
              ...ancestors.map((row) => listLototoProcedures({ assetId: row.id, published: true })),
            ])
          : [];
        if (cancelled) return;
        const procedureById = new Map(procedureLists.flat().map((row) => [row.id, `${row.code} — ${row.title}`]));
        setLototoNames((detail.lototoProcedureIds ?? []).map((procedureId) => procedureById.get(procedureId) ?? "Procedure"));
        setGasLines(gasEffectLines(gasState, detail.id));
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

  async function deactivate() {
    if (!asset) return;
    if (!(await confirmAction(`Deactivate ${asset.name}? It stays on closed permits.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await placeApi.deactivateAsset(asset.id);
      setAsset({ ...asset, ...next });
      toast(`${asset.name} deactivated`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to deactivate this asset");
    } finally {
      setSaving(false);
    }
  }

  async function reactivate() {
    if (!asset) return;
    if (!(await confirmAction(`Activate ${asset.name}?`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await placeApi.reactivateAsset(asset.id);
      setAsset({ ...asset, ...next });
      toast(`${asset.name} activated`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to activate this asset");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!asset) return;
    if (!(await confirmAction(`Permanently delete ${asset.code}? This cannot be undone.`))) return;
    setSaving(true);
    setError(null);
    const finish = async () => {
      toast(`${asset.code} deleted`);
      router.push(`/organisation/assets?siteId=${asset.siteId}`);
    };
    try {
      await placeApi.deleteAsset(asset.id);
      await finish();
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== "IN_USE") {
        setError(err instanceof ApiError ? err.message : "Failed to delete this asset");
        setSaving(false);
        return;
      }
      const lines = Array.isArray(err.details) ? err.details.map(String) : [];
      const extra = lines.length ? `\n\n${lines.map((line) => `• ${line}`).join("\n")}` : "";
      if (!(await confirmAction(`${asset.code} is still used.${extra}\n\nDelete anyway?`))) {
        setSaving(false);
        return;
      }
      const hasLototo = lines.some((line) => line.toLowerCase().includes("lototo"));
      const deleteLototo = hasLototo
        ? await confirmAction("Delete the LOTOTO for this asset as well?\n\nDelete removes the procedure. Cancel keeps the LOTOTO and still deletes the asset.")
        : false;
      try {
        await placeApi.deleteAsset(asset.id, { confirm: true, deleteLototo });
        await finish();
      } catch (next) {
        setError(next instanceof ApiError ? next.message : "Failed to delete this asset");
      } finally {
        setSaving(false);
      }
      return;
    }
    setSaving(false);
  }

  const back = {
    href: asset ? `/organisation/assets?siteId=${asset.siteId}` : "/organisation/assets",
    label: "Assets",
  };
  const active = asset?.status === "active";
  const inactive = asset?.status === "inactive" || asset?.status === "archived";

  return (
    <AdminPage>
      <AdminPageHeader
        title={asset?.name ?? "Asset"}
        description={asset?.code ?? "Details for this asset."}
        back={back}
        action={
          asset && asset.status !== "archived" ? (
            <Button type="button" onClick={() => router.push(`/organisation/assets/${id}/edit`)}>
              Edit
            </Button>
          ) : null
        }
      />
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {!loading && asset ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Code</dt>
              <dd className="mt-1 font-mono">{asset.code}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1"><OrgStatusBadge status={asset.status} /></dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Serial number</dt>
              <dd className="mt-1">{asset.serialNumber?.trim() || "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Site</dt>
              <dd className="mt-1">{siteName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Work location</dt>
              <dd className="mt-1">{locationName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Part of</dt>
              <dd className="mt-1">{parentName || "No parent asset"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Type</dt>
              <dd className="mt-1">{typeName || "No type"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap">{asset.description?.trim() || "None"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Hazards</dt>
              <dd className="mt-1">{hazardNames.length > 0 ? hazardNames.join(", ") : "None"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">LOTOTO</dt>
              <dd className="mt-1">
                {asset.lototoRequired
                  ? lototoNames.length > 0
                    ? lototoNames.join(", ")
                    : "Required"
                  : "Not required"}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Gas testing</dt>
              <dd className="mt-1">
                {gasLines.length === 0 ? (
                  "None"
                ) : (
                  <ul className="grid gap-1">
                    {gasLines.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
          </dl>
          <div className="mt-5 flex flex-wrap gap-2">
            {active ? (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void deactivate()}>
                Deactivate
              </Button>
            ) : null}
            {inactive ? (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void reactivate()}>
                Activate
              </Button>
            ) : null}
            <Button type="button" variant="destructive" disabled={saving} onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        </section>
      ) : null}
    </AdminPage>
  );
}
