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
import { masterDataApi, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";
import { hazardsApi } from "@/lib/organisation/api";

function lines(values?: string[]) {
  const filled = (values ?? []).map((value) => value.trim()).filter(Boolean);
  return filled.length > 0 ? filled.join(", ") : "None";
}

export default function HazardViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [hazard, setHazard] = useState<HazardRecord | null>(null);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [ppe, setPpe] = useState<MasterDataRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([hazardsApi.list(), masterDataApi.permitTypes().catch(() => []), masterDataApi.ppe().catch(() => [])])
      .then(([hazards, permitTypes, ppeRows]) => {
        if (cancelled) return;
        setTypes(permitTypes);
        setPpe(ppeRows);
        setHazard(hazards.find((row) => row.id === id) ?? null);
        if (!hazards.some((row) => row.id === id)) setError("This hazard was not found");
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this hazard");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function setActive(on: boolean) {
    if (!hazard) return;
    if (!on && !(await confirmAction(`Deactivate ${hazard.name}? It stays listed but is no longer offered on new permits.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await hazardsApi.update(hazard.id, { isActive: on });
      setHazard(next);
      toast(`${hazard.name} ${on ? "activated" : "deactivated"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the hazard.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!hazard) return;
    setSaving(true);
    setError(null);
    try {
      const ok = await deleteWithAssignmentConfirm(hazard.name, (force) => hazardsApi.archive(hazard.id, force));
      if (!ok) return;
      toast(`${hazard.name} deleted`);
      router.push("/organisation/hazards");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the hazard.");
    } finally {
      setSaving(false);
    }
  }

  const permitNames = (hazard?.permitTypeCodes ?? []).map((code) => types.find((type) => type.code === code)?.name ?? code);
  const ppeNames = (hazard?.ppeIds ?? []).map((ppeId) => ppe.find((item) => item.id === ppeId)?.name ?? "PPE");
  const active = hazard ? hazard.isActive !== false : false;

  return (
    <AdminPage>
      <AdminPageHeader
        title={hazard?.name ?? "Hazard"}
        description={hazard?.category ?? "Details for this hazard."}
        back={{ href: "/organisation/hazards", label: "Hazards" }}
        action={
          hazard ? (
            <Button type="button" onClick={() => router.push(`/organisation/hazards/${id}/edit`)}>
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
      {!loading && hazard ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Category</dt>
              <dd className="mt-1">{hazard.category || "Others"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <OrgStatusBadge status={stateOf(hazard)} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Risk / severity</dt>
              <dd className="mt-1 capitalize">{hazard.severity ?? "medium"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap">{hazard.description?.trim() || "None"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Risks</dt>
              <dd className="mt-1">{lines(hazard.risks)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Potential consequences</dt>
              <dd className="mt-1">{lines(hazard.consequences)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Controls</dt>
              <dd className="mt-1">{lines(hazard.controls)}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Permit types</dt>
              <dd className="mt-1">{permitNames.length > 0 ? permitNames.join(", ") : "Every permit type"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">PPE</dt>
              <dd className="mt-1">{ppeNames.length > 0 ? ppeNames.join(", ") : "None"}</dd>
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
