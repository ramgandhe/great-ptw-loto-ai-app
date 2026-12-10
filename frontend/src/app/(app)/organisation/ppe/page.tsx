"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { buttonVariants } from "@/components/ui/button";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { ppeConfigurationsApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";

export default function PpePage() {
  const [items, setItems] = useState<OrgRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    ppeConfigurationsApi
      .list()
      .then(setItems)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load PPE."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminPage>
      <AdminPageHeader
        title="PPE"
        description="Protective equipment offered on permits."
        action={
          <Link href="/organisation/ppe/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Add PPE item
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
          <p className="font-medium">No PPE yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add the first PPE item so it can be picked on permits.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Code</th>
                <th className="px-4 py-2.5 font-medium">Category</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-border first:border-t-0">
                  <td className="px-4 py-3 font-medium">{item.name}</td>
                  <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{item.code ?? ""}</td>
                  <td className="px-4 py-3 text-muted-foreground">{item.category || "Others"}</td>
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={stateOf(item)} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/organisation/ppe/${item.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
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
        <Link href="/organisation/ppe/categories" className={buttonVariants({ variant: "outline" })}>
          Add PPE categories
        </Link>
      </div>
    </AdminPage>
  );
}
