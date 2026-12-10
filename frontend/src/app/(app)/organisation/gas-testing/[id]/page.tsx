"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { deleteWithAssignmentConfirm } from "@/lib/confirm-delete";
import { gasTestingApi, type GasTestingRecord } from "@/lib/master-data/api";

export default function GasTestViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [item, setItem] = useState<GasTestingRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    gasTestingApi
      .list()
      .then((rows) => {
        if (cancelled) return;
        const found = rows.find((row) => row.id === id) ?? null;
        setItem(found);
        if (!found) setError("This gas test was not found");
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this gas test");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function setActive(on: boolean) {
    if (!item) return;
    if (!on && !(await confirmAction(`Deactivate ${item.name}? It stays on this list but is no longer offered on permits.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await gasTestingApi.update(item.id, { isActive: on });
      setItem(next);
      toast(`${item.name} ${on ? "activated" : "deactivated"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the gas test.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!item) return;
    setSaving(true);
    setError(null);
    try {
      const ok = await deleteWithAssignmentConfirm(item.name, (force) => gasTestingApi.remove(item.id, force).then(() => undefined));
      if (!ok) return;
      toast(`${item.name} deleted`);
      router.push("/organisation/gas-testing");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the gas test.");
    } finally {
      setSaving(false);
    }
  }

  const active = item ? item.isActive !== false : false;

  return (
    <AdminPage>
      <AdminPageHeader
        title={item?.name ?? "Gas test"}
        description="Parameter and the range a place can narrow."
        back={{ href: "/organisation/gas-testing", label: "Gas testing" }}
        action={
          item ? (
            <Button type="button" onClick={() => router.push(`/organisation/gas-testing/${id}/edit`)}>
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
      {!loading && item ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Parameter</dt>
              <dd className="mt-1">{item.parameter}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Unit</dt>
              <dd className="mt-1">{item.unit}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Safe range</dt>
              <dd className="mt-1">
                {item.minimum}–{item.maximum} {item.unit}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <OrgStatusBadge status={stateOf(item)} />
              </dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {active ? (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void setActive(false)}>
                Deactivate
              </Button>
            ) : (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void setActive(true)}>
                Activate
              </Button>
            )}
            <Button type="button" variant="destructive" disabled={saving} onClick={() => void remove()}>
              Delete
            </Button>
          </div>
        </section>
      ) : null}
    </AdminPage>
  );
}
