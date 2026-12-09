"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { hazardsApi, sitesApi } from "@/lib/organisation/api";
import { collectInheritedGas } from "@/components/organisation/gas-place-fields";
import { locationAncestorChain, personName } from "@/components/organisation/work-location-fields";
import { listLototoProcedures } from "@/lib/lototo/api";
import { gasTestingApi, type GasTestingRecord } from "@/lib/master-data/api";
import { placeApi, type NamedType, type WorkLocationDetail, type WorkLocationRecord } from "@/lib/place/api";
import { listTenantUsers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";

function namesFor(ids: string[], userById: Map<string, string>): string[] {
  return ids.map((userId) => userById.get(userId) ?? "Person");
}

export default function WorkLocationViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [location, setLocation] = useState<WorkLocationDetail | null>(null);
  const [siteName, setSiteName] = useState("");
  const [parentName, setParentName] = useState("");
  const [typeName, setTypeName] = useState("");
  const [hazardNames, setHazardNames] = useState<string[]>([]);
  const [lototoNames, setLototoNames] = useState<string[]>([]);
  const [approverNames, setApproverNames] = useState<string[]>([]);
  const [safetyNames, setSafetyNames] = useState<string[]>([]);
  const [otherNames, setOtherNames] = useState<string[]>([]);
  const [ownGas, setOwnGas] = useState<GasTestingRecord[]>([]);
  const [inheritedGas, setInheritedGas] = useState<Array<GasTestingRecord & { sourceName?: string }>>([]);
  const [approverNote, setApproverNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      placeApi.getWorkLocation(id),
      sitesApi.list().catch(() => []),
      placeApi.listLocationTypes().catch(() => [] as NamedType[]),
      hazardsApi.list().catch(() => []),
      listTenantUsers().catch(() => [] as TenantUser[]),
    ])
      .then(async ([detail, sites, types, hazards, users]) => {
        if (cancelled) return;
        const siblings = await placeApi.listWorkLocations(detail.siteId, { includeInactive: true }).catch(() => [] as WorkLocationRecord[]);
        if (cancelled) return;
        setLocation(detail);
        setSiteName(sites.find((site) => site.id === detail.siteId)?.name ?? "Site");
        const parent = siblings.find((row) => row.id === detail.parentId);
        setParentName(parent?.pathText || parent?.name || "");
        setTypeName(types.find((type) => type.id === detail.locationTypeId)?.name ?? "");
        const hazardById = new Map(hazards.map((hazard) => [hazard.id, hazard.name]));
        setHazardNames((detail.hazardIds ?? []).map((hazardId) => hazardById.get(hazardId) ?? "Hazard"));
        const ancestors = locationAncestorChain(detail.parentId, siblings);
        const procedureLists = detail.lototoRequired
          ? await Promise.all([
              listLototoProcedures({ workLocationId: detail.id, published: true }).catch(() => []),
              ...ancestors.map((row) => listLototoProcedures({ workLocationId: row.id, published: true }).catch(() => [])),
            ])
          : [];
        const gasRows = await gasTestingApi.list().catch(() => []);
        if (cancelled) return;
        const procedureById = new Map(
          procedureLists.flat().map((row) => [row.id, `${row.code} — ${row.title}`]),
        );
        setLototoNames((detail.lototoProcedureIds ?? []).map((procedureId) => procedureById.get(procedureId) ?? "Procedure"));
        setOwnGas(gasRows.filter((row) => row.workLocationId === detail.id && row.isActive !== false));
        setInheritedGas(collectInheritedGas(gasRows, detail.parentId, siblings));
        const userById = new Map(users.map((user) => [user.id, personName(user)]));
        const approverIds = detail.ownApproverIds ?? [];
        const safetyIds = detail.ownSafetyOfficerIds ?? [];
        const memberIds = detail.memberIds ?? [];
        const otherIds = memberIds.filter((userId) => !approverIds.includes(userId) && !safetyIds.includes(userId));
        setApproverNames(namesFor(approverIds.length > 0 ? approverIds : detail.approvers.userIds, userById));
        setSafetyNames(namesFor(safetyIds, userById));
        setOtherNames(namesFor(otherIds, userById));
        if (detail.approvers.warning) {
          setApproverNote("No approver is ticked on this location or above it. Any permit approver for this site may approve.");
        } else if (detail.approvers.inheritedFrom) {
          const source = siblings.find((row) => row.id === detail.approvers.inheritedFrom);
          setApproverNote(`Approvers come from ${source?.name ?? "a parent location"} until you tick them here.`);
        } else {
          setApproverNote("These approvers are ticked on this location.");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Failed to load this work location");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  async function deactivate() {
    if (!location) return;
    if (!(await confirmAction(`Deactivate ${location.name}? It stays on closed permits.`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await placeApi.deactivateWorkLocation(location.id);
      setLocation({ ...location, ...next });
      toast(`${location.name} deactivated`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to deactivate this work location");
    } finally {
      setSaving(false);
    }
  }

  async function reactivate() {
    if (!location) return;
    if (!(await confirmAction(`Activate ${location.name}?`))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await placeApi.reactivateWorkLocation(location.id);
      setLocation({ ...location, ...next });
      toast(`${location.name} activated`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to activate this work location");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!location) return;
    if (!(await confirmAction(`Permanently delete ${location.name}? This cannot be undone.`))) return;
    setSaving(true);
    setError(null);
    const finish = async () => {
      toast(`${location.name} deleted`);
      router.push(`/organisation/work-locations?siteId=${location.siteId}`);
    };
    try {
      await placeApi.deleteWorkLocation(location.id);
      await finish();
    } catch (err) {
      if (!(err instanceof ApiError) || err.code !== "IN_USE") {
        setError(err instanceof ApiError ? err.message : "Failed to delete this work location");
        setSaving(false);
        return;
      }
      const lines = Array.isArray(err.details) ? err.details.map(String) : [];
      const extra = lines.length ? `\n\n${lines.map((line) => `• ${line}`).join("\n")}` : "";
      const openNote = lines.some((line) => line.toLowerCase().includes("open permit"))
        ? "\n\nOpen permits keep the location name. Continue?"
        : "\n\nDelete anyway? Historical records stay.";
      if (!(await confirmAction(`${location.name} is still used.${extra}${openNote}`))) {
        setSaving(false);
        return;
      }
      try {
        await placeApi.deleteWorkLocation(location.id, true);
        await finish();
      } catch (next) {
        setError(next instanceof ApiError ? next.message : "Failed to delete this work location");
      } finally {
        setSaving(false);
      }
      return;
    }
    setSaving(false);
  }

  const back = {
    href: location ? `/organisation/work-locations?siteId=${location.siteId}` : "/organisation/work-locations",
    label: "Work locations",
  };
  const active = location?.status === "active";
  const inactive = location?.status === "inactive";

  return (
    <AdminPage>
      <AdminPageHeader
        title={location?.name ?? "Work location"}
        description={location?.code ?? "Details for this work location."}
        back={back}
        action={
          location && location.status !== "archived" ? (
            <Button type="button" onClick={() => router.push(`/organisation/work-locations/${id}/edit`)}>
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
      {!loading && location ? (
        <section className="rounded-xl border border-border bg-card p-5">
          <dl className="grid gap-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Code</dt>
              <dd className="mt-1 font-mono">{location.code}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Status</dt>
              <dd className="mt-1">
                <OrgStatusBadge status={location.status} />
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Site</dt>
              <dd className="mt-1">{siteName}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Nest under</dt>
              <dd className="mt-1">{parentName || "Top of the site"}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Type</dt>
              <dd className="mt-1">{typeName || "No type"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Description</dt>
              <dd className="mt-1 whitespace-pre-wrap">{location.description?.trim() || "None"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Hazards</dt>
              <dd className="mt-1">{hazardNames.length > 0 ? hazardNames.join(", ") : "None"}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">LOTOTO</dt>
              <dd className="mt-1">
                {location.lototoRequired ? (
                  <div className="grid gap-1">
                    <span className="inline-flex w-fit rounded-md bg-muted px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      LOTOTO required
                    </span>
                    <span>{lototoNames.length > 0 ? lototoNames.join(", ") : "No published procedures linked"}</span>
                  </div>
                ) : (
                  "Not required"
                )}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Gas testing</dt>
              <dd className="mt-1">
                {ownGas.length === 0 && inheritedGas.length === 0 ? (
                  "None on this location"
                ) : (
                  <ul className="grid gap-1">
                    {inheritedGas.map((row) => (
                      <li key={row.id}>
                        {row.name?.trim() || row.parameter} · {row.parameter} {row.minimum}–{row.maximum} {row.unit}
                        <span className="text-muted-foreground"> · from {row.sourceName ?? "parent"}</span>
                      </li>
                    ))}
                    {ownGas.map((row) => (
                      <li key={row.id}>
                        {row.name?.trim() || row.parameter} · {row.parameter} {row.minimum}–{row.maximum} {row.unit}
                      </li>
                    ))}
                  </ul>
                )}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Approvers</dt>
              <dd className="mt-1">{approverNames.length > 0 ? approverNames.join(", ") : "None ticked"}</dd>
              {approverNote ? <p className="mt-1 text-muted-foreground">{approverNote}</p> : null}
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Safety officers</dt>
              <dd className="mt-1">{safetyNames.length > 0 ? safetyNames.join(", ") : "None ticked"}</dd>
              {safetyNames.length === 0 ? (
                <p className="mt-1 text-muted-foreground">Any safety officer may be assigned on a permit.</p>
              ) : null}
            </div>
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Other members</dt>
              <dd className="mt-1">{otherNames.length > 0 ? otherNames.join(", ") : "None"}</dd>
            </div>
          </dl>
          {location.status !== "archived" ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {active ? (
                <Button type="button" variant="outline" disabled={saving} onClick={() => void deactivate()}>
                  Deactivate
                </Button>
              ) : null}
              {inactive ? (
                <Button type="button" variant="outline" disabled={saving} onClick={() => void reactivate()}>
                  Activate
                </Button>
              ) : null}
              <Button type="button" variant="destructive" disabled={saving} onClick={() => void remove()}>
                Delete
              </Button>
            </div>
          ) : null}
        </section>
      ) : null}
    </AdminPage>
  );
}
