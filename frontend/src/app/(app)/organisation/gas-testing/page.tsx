"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { gasTestingApi, type GasTestingRecord } from "@/lib/master-data/api";

export default function GasTestingConfigPage() {
  const [items, setItems] = useState<GasTestingRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    gasTestingApi
      .list()
      .then((rows) => setItems([...rows].sort((a, b) => a.name.localeCompare(b.name))))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load gas tests."))
      .finally(() => setLoading(false));
  }, []);

  return (
    <AdminPage>
      <AdminPageHeader
        title="Gas testing"
        description="Parameters and the limits a place can narrow."
        action={
          <Link href="/organisation/gas-testing/new" className={buttonVariants({ size: "lg" })}>
            <Plus aria-hidden />
            Add gas test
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
          <p className="font-medium">No gas tests yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add the first gas test so a place can offer it on permits.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Parameter</th>
                <th className="px-4 py-2.5 font-medium">Safe range</th>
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
                  <td className="px-4 py-3 text-muted-foreground">{item.parameter}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {item.minimum}–{item.maximum} {item.unit}
                  </td>
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={stateOf(item)} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={`/organisation/gas-testing/${item.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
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
