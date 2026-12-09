"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileDown, Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { Button, buttonVariants } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { HazardRequests } from "@/components/organisation/hazard-requests";
import { hazardsApi } from "@/lib/organisation/api";
import { masterDataApi, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";

export default function HazardsPage() {
  const [items, setItems] = useState<HazardRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [importing, setImporting] = useState(false);

  function load() {
    return hazardsApi
      .list()
      .then(setItems)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load hazards."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    void load();
    masterDataApi.permitTypes().then(setTypes).catch(() => setTypes([]));
  }, []);

  async function handleImportDefaults() {
    setImporting(true);
    setError(null);
    try {
      const result = await masterDataApi.importHazardDefaults();
      if (result.created + result.updated === 0) {
        toast("The standard hazards are already here.");
      } else {
        toast(
          `Added ${result.created} standard hazard${result.created === 1 ? "" : "s"}${
            result.updated ? `, updated ${result.updated}` : ""
          }.`,
        );
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the standard hazards");
    } finally {
      setImporting(false);
    }
  }

  function typeName(code: string) {
    return types.find((type) => type.code === code)?.name ?? code;
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title="Hazard configuration"
        description="Defaults for each hazard. Permits copy extras only; this catalogue stays unchanged by executors."
        action={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="lg" disabled={importing} onClick={() => void handleImportDefaults()}>
              <FileDown aria-hidden />
              Add standard hazards
            </Button>
            <Link href="/organisation/hazards/new" className={buttonVariants({ size: "lg" })}>
              <Plus aria-hidden />
              Add hazard
            </Link>
          </div>
        }
      />

      <HazardRequests />

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No hazards yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add hazards so executors can attach them to permits.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5">Hazard</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Severity</th>
                <th className="px-4 py-2.5">Permit types</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-border first:border-t-0">
                  <td className="px-4 py-3 font-medium">{item.name}</td>
                  <td className="px-4 py-3">{item.category || "—"}</td>
                  <td className="px-4 py-3 capitalize">{item.severity ?? "medium"}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {(item.permitTypeCodes ?? []).length ? (item.permitTypeCodes ?? []).map(typeName).join(", ") : "Every permit type"}
                  </td>
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={stateOf(item)} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/organisation/hazards/${item.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="flex justify-end">
        <Link href="/organisation/hazards/categories" className={buttonVariants({ variant: "outline" })}>
          Add hazard categories
        </Link>
      </div>
    </AdminPage>
  );
}
