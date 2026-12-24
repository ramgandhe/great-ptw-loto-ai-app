"use client";

import { useEffect, useState } from "react";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { AssetFields, emptyAssetDraft, type AssetDraft } from "@/components/organisation/asset-fields";
import { emptyPermitTypeDraft, PermitTypeFields, type PermitTypeDraft } from "@/components/organisation/permit-type-editor";
import { emptyPpeDraft, PpeFields, type PpeDraft } from "@/components/organisation/ppe-editor";
import {
  defaultLocationPeople,
  emptyWorkLocationDraft,
  peoplePayload,
  WorkLocationFields,
  type WorkLocationDraft,
} from "@/components/organisation/work-location-fields";
import { AppSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { masterDataApi, ppeCategoryApi, type MasterDataRecord } from "@/lib/master-data/api";
import { ppeConfigurationsApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { placeApi, type AssetRecord, type NamedType, type WorkLocationRecord } from "@/lib/place/api";
import { listTenantUsers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";

export function AddPermitTypePanel({
  onCreated,
  onCancel,
}: {
  onCreated: (row: MasterDataRecord) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<PermitTypeDraft>(emptyPermitTypeDraft);
  const [codeLocked, setCodeLocked] = useState(false);
  const [colorPicked, setColorPicked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save() {
    if (!form.name.trim() || !form.code.trim()) {
      setError("Name and code are required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await masterDataApi.createPermitType({
        code: form.code.trim(),
        name: form.name.trim(),
        description: form.description.trim() || undefined,
        color: form.color.toUpperCase(),
        forceDailyRevalidation: form.forceDailyRevalidation,
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the permit type");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2" data-catalogue-add>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <PermitTypeFields
        form={form}
        onChange={setForm}
        codeLocked={codeLocked}
        onCodeLock={() => setCodeLocked(true)}
        colorPicked={colorPicked}
        onColorPick={() => setColorPicked(true)}
      />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="button" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Add permit type"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function AddLocationPanel({
  sites,
  preferredSiteId,
  onCreated,
  onCancel,
}: {
  sites: OrgRecord[];
  preferredSiteId: string;
  onCreated: (row: WorkLocationRecord) => void;
  onCancel: () => void;
}) {
  const [siteId, setSiteId] = useState(preferredSiteId || sites[0]?.id || "");
  const [parents, setParents] = useState<WorkLocationRecord[]>([]);
  const [types, setTypes] = useState<NamedType[]>([]);
  const [people, setPeople] = useState<TenantUser[]>([]);
  const [peopleReady, setPeopleReady] = useState(false);
  const [form, setForm] = useState<WorkLocationDraft>(emptyWorkLocationDraft);
  const [codeLocked, setCodeLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([placeApi.listLocationTypes(), listTenantUsers().catch(() => [] as TenantUser[])])
      .then(([locationTypes, users]) => {
        setTypes(locationTypes.filter((type) => type.status !== "archived"));
        setPeople(users);
        setPeopleReady(true);
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load location fields"));
  }, []);

  useEffect(() => {
    if (!siteId) return;
    placeApi
      .listWorkLocations(siteId)
      .then(setParents)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load work locations"));
  }, [siteId]);

  async function save() {
    if (!peopleReady) {
      setError("Wait for location people to load.");
      return;
    }
    if (!siteId) {
      setError("Add a site first.");
      return;
    }
    if (!form.name.trim() || !form.code.trim()) {
      setError("Name and code are required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await placeApi.createWorkLocation({
        siteId,
        name: form.name.trim(),
        code: form.code.trim(),
        ...(form.parentId ? { parentId: form.parentId } : {}),
        ...(form.locationTypeId ? { locationTypeId: form.locationTypeId } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
        ...peoplePayload(defaultLocationPeople(people)),
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the work location");
    } finally {
      setSaving(false);
    }
  }

  if (sites.length === 0) {
    return <p className="text-sm text-muted-foreground">Add a site first.</p>;
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2" data-catalogue-add>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      {sites.length > 1 ? (
        <label className="grid gap-1.5 text-sm sm:col-span-2">
          <span className="font-medium">Site</span>
          <AppSelect
            className={FIELD_CLASS}
            value={siteId}
            onChange={(event) => {
              setSiteId(event.target.value);
              setForm((current) => ({ ...current, parentId: "" }));
            }}
          >
            {sites.map((site) => (
              <option key={site.id} value={site.id}>
                {site.name}
              </option>
            ))}
          </AppSelect>
        </label>
      ) : null}
      <WorkLocationFields form={form} parents={parents} types={types} onChange={setForm} codeLocked={codeLocked} onCodeLock={() => setCodeLocked(true)} />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="button" disabled={saving || !peopleReady} onClick={() => void save()}>
          {saving ? "Saving…" : "Add location"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function AddAssetPanel({
  workLocationId,
  location,
  assets,
  onCreated,
  onCancel,
}: {
  workLocationId: string;
  location: WorkLocationRecord | null;
  assets: AssetRecord[];
  onCreated: (row: AssetRecord) => void;
  onCancel: () => void;
}) {
  const [types, setTypes] = useState<NamedType[]>([]);
  const [form, setForm] = useState<AssetDraft>(() => emptyAssetDraft(workLocationId));
  const [codeLocked, setCodeLocked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setForm((current) => ({ ...current, workLocationId, parentAssetId: "" }));
  }, [workLocationId]);

  useEffect(() => {
    placeApi
      .listAssetTypes()
      .then((rows) => setTypes(rows.filter((type) => type.status !== "archived")))
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load asset types"));
  }, []);

  async function save() {
    if (!workLocationId) {
      setError("Choose a work location first");
      return;
    }
    if (!form.name.trim() || !form.code.trim()) {
      setError("Name and code are required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await placeApi.createAsset({
        name: form.name.trim(),
        code: form.code.trim(),
        workLocationId,
        ...(form.serialNumber.trim() ? { serialNumber: form.serialNumber.trim() } : {}),
        ...(form.assetTypeId ? { assetTypeId: form.assetTypeId } : {}),
        ...(form.parentAssetId ? { parentAssetId: form.parentAssetId } : {}),
        ...(form.description.trim() ? { description: form.description.trim() } : {}),
      });
      onCreated(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the asset");
    } finally {
      setSaving(false);
    }
  }

  if (!workLocationId || !location) {
    return <p className="text-sm text-muted-foreground">Choose a work location first.</p>;
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2" data-catalogue-add>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <AssetFields
        form={form}
        locations={[location]}
        types={types}
        parents={assets.filter((row) => row.workLocationId === workLocationId)}
        onChange={setForm}
        codeLocked={codeLocked}
        onCodeLock={() => setCodeLocked(true)}
      />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="button" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Add asset"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

export function AddPpePanel({
  onCreated,
  onCancel,
}: {
  onCreated: (row: MasterDataRecord) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<PpeDraft>(emptyPpeDraft);
  const [codeLocked, setCodeLocked] = useState(false);
  const [categories, setCategories] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    ppeCategoryApi
      .list()
      .then((rows) => setCategories(rows.map((row) => row.name)))
      .catch(() => setCategories([]));
  }, []);

  async function save() {
    if (!form.name.trim() || !form.code.trim() || !form.category.trim()) {
      setError("Name, code and category are required");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await ppeConfigurationsApi.create({
        code: form.code.trim(),
        name: form.name.trim(),
        category: form.category.trim(),
        description: form.description.trim() || undefined,
      });
      onCreated({
        id: created.id,
        code: created.code,
        name: created.name,
        description: created.description,
        isActive: created.isActive,
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the PPE item");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2" data-catalogue-add>
      {error ? <p role="alert" className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
      <PpeFields form={form} onChange={setForm} categories={categories} codeLocked={codeLocked} onCodeLock={() => setCodeLocked(true)} />
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="button" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : "Add PPE item"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
