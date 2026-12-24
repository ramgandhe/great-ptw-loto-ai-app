"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { gasTestingApi, masterDataApi, type GasTestingRecord, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";
import { sitesApi } from "@/lib/organisation/api";
import { permitTemplatesApi, type PermitTemplate } from "@/lib/organisation/templates";
import { placeApi, type AssetRecord, type WorkLocationRecord } from "@/lib/place/api";
import { listLototoProcedures } from "@/lib/lototo/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";
import { listPermitExecutors, listPermitSafetyOfficers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";

function personName(user: TenantUser | undefined, fallback: string) {
  if (!user) return fallback;
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || fallback;
}

export default function PermitTemplateViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [template, setTemplate] = useState<PermitTemplate | null>(null);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [hazards, setHazards] = useState<HazardRecord[]>([]);
  const [ppe, setPpe] = useState<MasterDataRecord[]>([]);
  const [procedures, setProcedures] = useState<LototoProcedureListItem[]>([]);
  const [gases, setGases] = useState<GasTestingRecord[]>([]);
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [people, setPeople] = useState<TenantUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      permitTemplatesApi.get(id),
      masterDataApi.permitTypes().catch(() => []),
      masterDataApi.hazards().catch(() => []),
      masterDataApi.ppe().catch(() => []),
      gasTestingApi.list().catch(() => []),
      listLototoProcedures().catch(() => []),
      listPermitExecutors().catch(() => []),
      listPermitSafetyOfficers().catch(() => []),
      sitesApi.list().catch(() => []),
    ])
      .then(async ([row, permitTypes, hazardRows, ppeRows, gasRows, procedureRows, operators, officers, sites]) => {
        const [locationRows, assetRows] = await Promise.all([
          Promise.all(sites.map((site) => placeApi.listWorkLocations(site.id, { includeInactive: true }).catch(() => []))).then((groups) => groups.flat()),
          Promise.all(sites.map((site) => placeApi.listAssets(site.id, undefined, false, true).catch(() => []))).then((groups) => groups.flat()),
        ]);
        if (cancelled) return;
        setTemplate(row);
        setTypes(permitTypes);
        setHazards(hazardRows);
        setPpe(ppeRows);
        setGases(gasRows);
        setProcedures(procedureRows);
        setLocations(locationRows);
        setAssets(assetRows);
        const byId = new Map<string, TenantUser>();
        for (const user of [...operators, ...officers]) byId.set(user.id, user);
        setPeople([...byId.values()]);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load this template");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function publish() {
    if (!template) return;
    if (!(await confirmAction(`Publish ${template.name}? It becomes available for use.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await permitTemplatesApi.publish(template.id);
      setTemplate(next);
      toast(`${template.name} published`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not publish the template");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate() {
    if (!template) return;
    if (!(await confirmAction(`Deactivate ${template.name}? It stays on the list until you publish it again.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await permitTemplatesApi.deactivate(template.id);
      setTemplate(next);
      toast(`${template.name} deactivated`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not deactivate the template");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!template) return;
    if (!(await confirmAction(`Delete ${template.name}? This cannot be undone.`))) return;
    setSaving(true);
    setError(null);
    try {
      await permitTemplatesApi.remove(template.id);
      toast(`${template.name} deleted`);
      router.push("/organisation/templates");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the template");
      setSaving(false);
    }
  }

  const peopleById = new Map(people.map((user) => [user.id, user]));
  const crew = template?.crew.map((row) =>
    row.userId ? personName(peopleById.get(row.userId), "Saved person") : `${row.name} · ${row.phone}`,
  );

  return (
    <AdminPage>
      <AdminPageHeader
        title={template?.name ?? "Permit template"}
        description={template?.code ?? "A saved permit setup."}
        back={{ href: "/organisation/templates", label: "Permit templates" }}
        action={
          template ? (
            <Button type="button" onClick={() => router.push(`/organisation/templates/${id}/edit`)}>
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
      {!loading && template ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <OrgStatusBadge status={template.status} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Permit type</dt>
              <dd className="mt-1">{types.find((type) => type.id === template.permitTypeId)?.name ?? "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Work location</dt>
              <dd className="mt-1">{locations.find((row) => row.id === template.workLocationId)?.pathText || locations.find((row) => row.id === template.workLocationId)?.name || "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Assets</dt>
              <dd className="mt-1">
                {template.assetIds.length === 0
                  ? "None"
                  : template.assetIds.map((id) => assets.find((row) => row.id === id)?.name ?? "Saved asset").join(", ")}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap">{template.description?.trim() || "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Hazards</dt>
              <dd className="mt-1">
                {template.hazards.length === 0 ? (
                  "None"
                ) : (
                  <ul className="grid gap-1">
                    {template.hazards.map((row) => (
                      <li key={row.hazardId ?? row.customKey ?? row.customName}>
                        {row.customName || hazards.find((hazard) => hazard.id === row.hazardId)?.name || "Saved hazard"}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">PPE</dt>
              <dd className="mt-1">
                {template.ppe.length === 0 ? (
                  "None"
                ) : (
                  <ul className="grid gap-1">
                    {template.ppe.map((row) => (
                      <li key={row.ppeId}>
                        {`${ppe.find((item) => item.id === row.ppeId)?.name ?? "Saved PPE"} × ${row.quantity}`}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">LOTOTO</dt>
              <dd className="mt-1">
                {template.lototo.length === 0 ? (
                  "None"
                ) : (
                  <ul className="grid gap-1">
                    {template.lototo.map((row) => (
                      <li key={row.procedureId}>
                        {procedures.find((procedure) => procedure.id === row.procedureId)?.title ?? "Saved procedure"}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Gas tests</dt>
              <dd className="mt-1">
                {template.gasTests.length === 0 ? (
                  "None"
                ) : (
                  <ul className="grid gap-1">
                    {template.gasTests.map((row, index) => {
                      const label = row.parameter || gases.find((gas) => gas.id === row.catalogueId)?.name || "Saved gas test";
                      return (
                        <li key={`${row.catalogueId ?? "custom"}-${index}`}>
                          {row.removedReason ? `${label} (not required)` : label}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Operator</dt>
              <dd className="mt-1">{template.operatorUserId ? personName(peopleById.get(template.operatorUserId), "Saved person") : "None"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Receiver as operator</dt>
              <dd className="mt-1">{template.allowReceiverAsOperator ? "Yes, when the receiver holds the operator role" : "No"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Safety officers</dt>
              <dd className="mt-1">
                {template.safetyOfficerIds.length === 0
                  ? "None"
                  : template.safetyOfficerIds.map((userId) => personName(peopleById.get(userId), "Saved person")).join(", ")}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Crew</dt>
              <dd className="mt-1">{crew && crew.length > 0 ? crew.join(", ") : "None"}</dd>
            </div>
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            {template.status === "published" ? (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void deactivate()}>
                Deactivate
              </Button>
            ) : (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void publish()}>
                Publish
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
