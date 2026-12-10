"use client";

import { useContext, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { sitesApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { placeApi, type AssetRecord, type WorkLocationRecord } from "@/lib/place/api";
import { AppSelect } from "@/components/ui/select";
import { buttonVariants } from "@/components/ui/button";
import { AdminEmbedContext, AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";

export default function AssetsPage() {
  const embedded = useContext(AdminEmbedContext);
  const requestedSite = useSearchParams().get("siteId") ?? "";
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [siteId, setSiteId] = useState("");
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [locationFilter, setLocationFilter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const locationName = useMemo(() => new Map(locations.map((row) => [row.id, row.pathText || row.name])), [locations]);

  async function loadSite(nextSiteId: string, workLocationId = "") {
    const [locationRows, assetRows] = await Promise.all([
      placeApi.listWorkLocations(nextSiteId, { includeInactive: true }),
      placeApi.listAssets(nextSiteId, workLocationId || undefined, false, true),
    ]);
    setLocations(locationRows);
    setAssets(assetRows);
  }

  useEffect(() => {
    sitesApi
      .list()
      .then((siteRows) => {
        const active = siteRows.filter((site) => site.status !== "archived");
        setSites(active);
        const first = !embedded && requestedSite && active.some((site) => site.id === requestedSite) ? requestedSite : (active[0]?.id ?? "");
        setSiteId(first);
        if (first) return loadSite(first);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load assets"))
      .finally(() => setLoading(false));
  }, [embedded, requestedSite]);

  async function changeSite(next: string) {
    setSiteId(next);
    setLocationFilter("");
    setError(null);
    try {
      await loadSite(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load assets");
    }
  }

  async function changeLocationFilter(next: string) {
    setLocationFilter(next);
    try {
      setAssets(await placeApi.listAssets(siteId, next || undefined, false, true));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load assets");
    }
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title="Assets"
        description="Equipment register. A permit lists assets only when the job needs them. LOTOTO always needs at least one."
        back={embedded ? undefined : { href: "/organisation", label: "Organisation" }}
        action={
          siteId && locations.length > 0 ? (
            <Link href={`/organisation/assets/new?siteId=${siteId}`} className={buttonVariants({ size: "lg" })}>
              <Plus aria-hidden />
              Add asset
            </Link>
          ) : null
        }
      />
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {!loading && sites.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Add a <Link href="/organisation/sites" className="text-primary hover:underline">site</Link> first.
        </p>
      ) : null}
      {sites.length > 1 || locations.length > 0 ? (
        <div className="flex flex-wrap gap-3">
          {sites.length > 1 ? (
            <label className="grid min-w-52 gap-1.5 text-sm">
              <span className="font-medium">Site</span>
              <AppSelect className={FIELD_CLASS} value={siteId} onChange={(event) => void changeSite(event.target.value)}>
                {sites.map((site) => (
                  <option key={site.id} value={site.id}>{site.name}</option>
                ))}
              </AppSelect>
            </label>
          ) : null}
          {locations.length > 0 ? (
            <label className="grid min-w-64 flex-1 gap-1.5 text-sm">
              <span className="font-medium">Work location</span>
              <AppSelect className={FIELD_CLASS} value={locationFilter} onChange={(event) => void changeLocationFilter(event.target.value)}>
                <option value="">Whole site</option>
                {locations.map((row) => (
                  <option key={row.id} value={row.id}>{row.pathText || row.name}</option>
                ))}
              </AppSelect>
            </label>
          ) : null}
        </div>
      ) : null}
      {siteId && locations.length === 0 && !loading ? (
        <p className="text-sm text-muted-foreground">
          Add a <Link href="/organisation/work-locations" className="text-primary hover:underline">work location</Link> before registering assets.
        </p>
      ) : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {!loading && siteId && locations.length > 0 && assets.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No assets yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Register the equipment this site isolates and works on.</p>
        </div>
      ) : assets.length > 0 ? (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Work location</th>
                <th className="px-4 py-2.5 font-medium">LOTOTO</th>
                <th className="px-4 py-2.5 text-right font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {assets.map((asset) => (
                <tr key={asset.id} className="row-hover border-t border-border first:border-t-0">
                  <td className="px-4 py-3 font-mono text-xs">{asset.code}</td>
                  <td className="px-4 py-3 font-medium">
                    <span className="inline-flex items-center gap-2">
                      {asset.name}
                      {asset.status === "inactive" ? <OrgStatusBadge status="inactive" /> : null}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{locationName.get(asset.workLocationId) ?? "Unknown location"}</td>
                  <td className="px-4 py-3">
                    {asset.lototoRequired ? (
                      <span className="rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                        Required
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/organisation/assets/${asset.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div className="flex justify-end">
        <Link href="/organisation/assets/types" className={buttonVariants({ variant: "outline" })}>
          Add Asset Type
        </Link>
      </div>
    </AdminPage>
  );
}
