"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { FileDown, Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { masterDataApi, type MasterDataRecord } from "@/lib/master-data/api";
import { permitTemplatesApi, templatesForPermitType, type PermitTemplate } from "@/lib/organisation/templates";
import { Button, buttonVariants } from "@/components/ui/button";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { toast } from "@/components/ui/toast";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";

export default function PermitTypesPage() {
  const [items, setItems] = useState<MasterDataRecord[]>([]);
  const [templates, setTemplates] = useState<PermitTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);

  function load() {
    return masterDataApi
      .permitTypes()
      .then(setItems)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load permit types"));
  }

  useEffect(() => {
    load().finally(() => setLoading(false));
    permitTemplatesApi.list().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  async function handleImportDefaults() {
    setImporting(true);
    setError(null);
    try {
      const result = await masterDataApi.importDefaults();
      if (result.created + result.updated === 0) {
        toast("The standard permit types are already here.");
      } else {
        toast(
          `Added ${result.created} standard type${result.created === 1 ? "" : "s"}${
            result.updated ? `, updated ${result.updated}` : ""
          }.`,
        );
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the standard permit types");
    } finally {
      setImporting(false);
    }
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title="Permit types"
        description="The permit types this organisation can issue, such as hot work or confined space."
        action={
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="lg" disabled={importing} onClick={() => void handleImportDefaults()}>
              <FileDown aria-hidden />
              Add standard types
            </Button>
            <Link href="/organisation/permit-types/new" className={buttonVariants({ size: "lg" })}>
              <Plus aria-hidden />
              Add permit type
            </Link>
          </div>
        }
      />

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No permit types yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add the first permit type so people can raise permits.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Templates</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const linked = templatesForPermitType(templates, item.id);
                return (
                  <tr key={item.id} className="border-t border-border first:border-t-0">
                    <td className="px-4 py-3 font-medium">
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="size-4 shrink-0 rounded-full border border-border"
                          style={{ backgroundColor: item.color ?? "transparent" }}
                          aria-hidden
                        />
                        {item.name}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{item.code ?? ""}</td>
                    <td className="px-4 py-3">
                      {linked.length === 0 ? (
                        <span className="text-xs text-muted-foreground">None linked</span>
                      ) : (
                        <span className="flex flex-wrap gap-1">
                          {linked.map((template) => (
                            <Link
                              key={template.id}
                              href={`/organisation/templates/${template.id}`}
                              className="rounded-full bg-muted px-2 py-0.5 text-xs hover:underline"
                            >
                              {template.name}
                            </Link>
                          ))}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <OrgStatusBadge status={stateOf(item)} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/organisation/permit-types/${item.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                        View
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
