"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import {
  collectInheritedGas,
  LocationGasFields,
  parseLocationGasTests,
  toLocationGasDraft,
  type LocationGasDraft,
} from "@/components/organisation/gas-place-fields";
import {
  ConfigurePanel,
  locationAncestorChain,
  peoplePayload,
  WorkLocationFields,
  WorkLocationHazardFields,
  WorkLocationLototoFields,
  WorkLocationPeopleFields,
  type LocationPersonDraft,
  type WorkLocationDraft,
} from "@/components/organisation/work-location-fields";
import { gasTestingApi, type GasTestingRecord } from "@/lib/master-data/api";
import { placeApi, type NamedType, type WorkLocationRecord } from "@/lib/place/api";
import { listTenantUsers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";

export default function EditWorkLocationPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const [name, setName] = useState("");
  const [form, setForm] = useState<WorkLocationDraft | null>(null);
  const [parents, setParents] = useState<WorkLocationRecord[]>([]);
  const [types, setTypes] = useState<NamedType[]>([]);
  const [people, setPeople] = useState<TenantUser[]>([]);
  const [selection, setSelection] = useState<LocationPersonDraft[]>([]);
  const [ownGas, setOwnGas] = useState<LocationGasDraft[]>([]);
  const [gasRows, setGasRows] = useState<GasTestingRecord[]>([]);
  const [approverNote, setApproverNote] = useState<string | null>(null);
  const [codeLocked, setCodeLocked] = useState(true);
  const [openPeople, setOpenPeople] = useState(false);
  const [openHazards, setOpenHazards] = useState(false);
  const [openLototo, setOpenLototo] = useState(false);
  const [openGas, setOpenGas] = useState(false);
  const [seenGas, setSeenGas] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    placeApi
      .getWorkLocation(id)
      .then(async (detail) => {
        const [locations, locationTypes, users, rows] = await Promise.all([
          placeApi.listWorkLocations(detail.siteId, { includeInactive: true }),
          placeApi.listLocationTypes(),
          listTenantUsers().catch(() => [] as TenantUser[]),
          gasTestingApi.list().catch(() => []),
        ]);
        if (cancelled) return;
        setName(detail.name);
        setForm({
          name: detail.name,
          code: detail.code,
          parentId: detail.parentId ?? "",
          locationTypeId: detail.locationTypeId ?? "",
          description: detail.description ?? "",
          hazardIds: detail.hazardIds ?? [],
          lototoRequired: detail.lototoRequired === true,
          lototoProcedureIds: detail.lototoProcedureIds ?? [],
        });
        setParents(locations.filter((row) => row.id !== detail.id));
        setTypes(locationTypes.filter((type) => type.status !== "archived" || type.id === detail.locationTypeId));
        setPeople(users);
        setGasRows(rows);
        setOwnGas(rows.filter((row) => row.workLocationId === detail.id).map(toLocationGasDraft));
        const memberIds = new Set(detail.memberIds ?? []);
        const approvers = new Set(detail.ownApproverIds ?? []);
        const safety = new Set(detail.ownSafetyOfficerIds ?? []);
        for (const userId of [...approvers, ...safety]) memberIds.add(userId);
        setSelection(
          [...memberIds].map((userId) => ({
            userId,
            isApprover: approvers.has(userId),
            isSafetyOfficer: safety.has(userId),
          })),
        );
        if (detail.approvers.warning) {
          setApproverNote("No approver is ticked on this location or above it. Any permit approver for this site may approve.");
        } else if (detail.approvers.inheritedFrom) {
          const source = locations.find((row) => row.id === detail.approvers.inheritedFrom);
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

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!form) return;
    if (form.lototoRequired && form.lototoProcedureIds.length === 0) {
      setError("Select at least one published LOTOTO procedure, or turn LOTOTO required off.");
      return;
    }
    const gas = seenGas ? parseLocationGasTests(ownGas) : null;
    if (gas && "error" in gas) {
      setError(gas.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await placeApi.updateWorkLocation(id, {
        name: form.name.trim(),
        code: form.code.trim(),
        parentId: form.parentId || null,
        locationTypeId: form.locationTypeId || null,
        description: form.description.trim(),
        hazardIds: form.hazardIds,
        lototoRequired: form.lototoRequired,
        lototoProcedureIds: form.lototoRequired ? form.lototoProcedureIds : [],
        ...peoplePayload(selection),
        ...(gas ? { gasTests: gas.tests } : {}),
      });
      toast("Work location saved");
      router.push(`/organisation/work-locations/${id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to save this work location");
    } finally {
      setSaving(false);
    }
  }

  const ancestors = form ? locationAncestorChain(form.parentId || null, parents) : [];
  const inheritedGas = form ? collectInheritedGas(gasRows, form.parentId || null, parents) : [];
  const back = { href: `/organisation/work-locations/${id}`, label: name || "Work location" };

  return (
    <AdminPage>
      <AdminPageHeader title={name ? `Edit ${name}` : "Edit work location"} description="Name, place in the site, hazards, and people." back={back} />
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {form ? (
        <form onSubmit={(event) => void save(event)} className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
          <WorkLocationFields
            form={form}
            parents={parents}
            types={types}
            onChange={setForm}
            codeLocked={codeLocked}
            onCodeLock={() => setCodeLocked(true)}
          />
          <ConfigurePanel
            title="Configure people"
            summary={`${selection.length} ticked`}
            open={openPeople}
            onToggle={() => setOpenPeople((current) => !current)}
          >
            {approverNote ? <p className="text-sm text-muted-foreground">{approverNote}</p> : null}
            <WorkLocationPeopleFields people={people} selection={selection} onChange={setSelection} />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure hazards"
            summary={openHazards || form.hazardIds.length > 0 ? `${form.hazardIds.length} selected` : undefined}
            open={openHazards}
            onToggle={() => setOpenHazards((current) => !current)}
          >
            <WorkLocationHazardFields
              hazardIds={form.hazardIds}
              onChange={(hazardIds) => setForm({ ...form, hazardIds })}
            />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure LOTOTO"
            summary={form.lototoRequired ? "Required" : undefined}
            open={openLototo}
            onToggle={() => setOpenLototo((current) => !current)}
          >
            <WorkLocationLototoFields form={form} onChange={setForm} locationId={id} ancestors={ancestors} />
          </ConfigurePanel>
          <ConfigurePanel
            title="Configure gas testing"
            open={openGas}
            onToggle={() => setOpenGas((current) => !current)}
            onFirstOpen={() => setSeenGas(true)}
          >
            <LocationGasFields inherited={inheritedGas} own={ownGas} onChange={setOwnGas} canEdit />
          </ConfigurePanel>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Save location"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => router.push(back.href)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </AdminPage>
  );
}
