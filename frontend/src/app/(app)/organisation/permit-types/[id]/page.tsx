"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { deleteWithAssignmentConfirm } from "@/lib/confirm-delete";
import { masterDataApi, type MasterDataRecord } from "@/lib/master-data/api";
import { permitTemplatesApi, templatesForPermitType, type PermitTemplate } from "@/lib/organisation/templates";

export default function PermitTypeViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [permitType, setPermitType] = useState<MasterDataRecord | null>(null);
  const [templates, setTemplates] = useState<PermitTemplate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([masterDataApi.permitTypes(), permitTemplatesApi.list().catch(() => [] as PermitTemplate[])])
      .then(([types, templateRows]) => {
        if (cancelled) return;
        setTemplates(templateRows);
        const item = types.find((row) => row.id === id) ?? null;
        setPermitType(item);
        if (!item) setError("This permit type was not found");
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this permit type");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function setActive(on: boolean) {
    if (!permitType) return;
    if (!on && !(await confirmAction(`Deactivate ${permitType.name}? It stays on this list but new permits cannot use it.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await masterDataApi.updatePermitType(permitType.id, { isActive: on });
      setPermitType(next);
      toast(`${permitType.name} ${on ? "activated" : "deactivated"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the permit type.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!permitType) return;
    setSaving(true);
    setError(null);
    try {
      const ok = await deleteWithAssignmentConfirm(permitType.name, (force) =>
        masterDataApi.deletePermitType(permitType.id, force).then(() => undefined),
      );
      if (!ok) return;
      toast(`${permitType.name} deleted`);
      router.push("/organisation/permit-types");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the permit type.");
    } finally {
      setSaving(false);
    }
  }

  const linked = permitType ? templatesForPermitType(templates, permitType.id) : [];
  const active = permitType ? permitType.isActive !== false : false;

  return (
    <AdminPage>
      <AdminPageHeader
        title={permitType?.name ?? "Permit type"}
        description={permitType?.code ?? "Details for this permit type."}
        back={{ href: "/organisation/permit-types", label: "Permit types" }}
        action={
          permitType ? (
            <Button type="button" onClick={() => router.push(`/organisation/permit-types/${id}/edit`)}>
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
      {!loading && permitType ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Code</dt>
              <dd className="mt-1 font-mono">{permitType.code || "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <OrgStatusBadge status={stateOf(permitType)} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Colour</dt>
              <dd className="mt-1 inline-flex items-center gap-2">
                <span
                  className="size-4 shrink-0 rounded-full border border-border"
                  style={{ backgroundColor: permitType.color ?? "transparent" }}
                  aria-hidden
                />
                <span className="font-mono">{permitType.color || "None"}</span>
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Daily reopen</dt>
              <dd className="mt-1">{permitType.forceDailyRevalidation ? "Forced on for multi-day permits" : "Can be turned off"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap">{permitType.description?.trim() || "None"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Templates</dt>
              <dd className="mt-1">
                {linked.length === 0 ? (
                  "None linked"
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
