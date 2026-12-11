"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { masterDataApi, type MasterDataRecord } from "@/lib/master-data/api";
import { permitTemplatesApi, type PermitTemplateSummary } from "@/lib/organisation/templates";

export default function PermitTemplatesPage() {
  const [items, setItems] = useState<PermitTemplateSummary[]>([]);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([permitTemplatesApi.list(), masterDataApi.permitTypes().catch(() => [])])
      .then(([templates, permitTypes]) => {
        setItems(templates);
        setTypes(permitTypes);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load permit templates"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminPage>
      <AdminPageHeader
        title="Permit templates"
        description="Saved permit setups. Only a published template is available for use."
        action={
          <Link href="/organisation/templates/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Add new template
          </Link>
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
          <p className="font-medium">No permit templates yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add a template, then publish it when the required setup is filled.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Permit type</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-border">
                  <td className="px-4 py-3 font-medium">{item.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{item.code}</td>
                  <td className="px-4 py-3">{types.find((type) => type.id === item.permitTypeId)?.name ?? "None"}</td>
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={item.status} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/organisation/templates/${item.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
