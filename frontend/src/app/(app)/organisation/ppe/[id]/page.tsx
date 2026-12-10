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
import { ppeConfigurationsApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";

export default function PpeViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [item, setItem] = useState<OrgRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    ppeConfigurationsApi
      .list()
      .then((rows) => {
        if (cancelled) return;
        const found = rows.find((row) => row.id === id) ?? null;
        setItem(found);
        if (!found) setError("This PPE item was not found");
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this PPE item");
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
      const next = await ppeConfigurationsApi.update(item.id, { isActive: on });
      setItem(next);
      toast(`${item.name} ${on ? "activated" : "deactivated"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the PPE item.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!item) return;
    setSaving(true);
    setError(null);
    try {
      const ok = await deleteWithAssignmentConfirm(item.name, (force) => ppeConfigurationsApi.archive(item.id, force));
      if (!ok) return;
      toast(`${item.name} deleted`);
      router.push("/organisation/ppe");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the PPE item.");
    } finally {
      setSaving(false);
    }
  }

  const active = item ? item.isActive !== false : false;

  return (
    <AdminPage>
      <AdminPageHeader
        title={item?.name ?? "PPE item"}
        description={item?.code ?? "Details for this PPE item."}
        back={{ href: "/organisation/ppe", label: "PPE" }}
        action={
          item ? (
            <Button type="button" onClick={() => router.push(`/organisation/ppe/${id}/edit`)}>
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
              <dt className="text-muted-foreground">Code</dt>
              <dd className="mt-1 font-mono">{item.code || "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <OrgStatusBadge status={stateOf(item)} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Category</dt>
              <dd className="mt-1">{item.category || "Others"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap">{item.description?.trim() || "None"}</dd>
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
