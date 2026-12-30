"use client";

import { AppSelect } from "@/components/ui/select";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { locationCodeFromName } from "@/components/organisation/work-location-fields";
import type { AssetRecord, NamedType, WorkLocationRecord } from "@/lib/place/api";

export type AssetDraft = {
  name: string;
  code: string;
  serialNumber: string;
  workLocationId: string;
  assetTypeId: string;
  parentAssetId: string;
  description: string;
  hazardIds: string[];
  lototoRequired: boolean;
  lototoProcedureIds: string[];
};

export function emptyAssetDraft(workLocationId = ""): AssetDraft {
  return {
    name: "",
    code: "",
    serialNumber: "",
    workLocationId,
    assetTypeId: "",
    parentAssetId: "",
    description: "",
    hazardIds: [],
    lototoRequired: false,
    lototoProcedureIds: [],
  };
}

export function AssetFields({
  form,
  locations,
  types,
  parents,
  onChange,
  codeLocked,
  onCodeLock,
}: {
  form: AssetDraft;
  locations: WorkLocationRecord[];
  types: NamedType[];
  parents: AssetRecord[];
  onChange: (next: AssetDraft) => void;
  codeLocked?: boolean;
  onCodeLock?: () => void;
}) {
  return (
    <>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Name<span className="text-destructive"> *</span>
        </span>
        <input
          required
          className={FIELD_CLASS}
          value={form.name}
          onChange={(event) => {
            const name = event.target.value;
            onChange({ ...form, name, code: codeLocked ? form.code : locationCodeFromName(name) });
          }} placeholder="Name of the asset, e.g. Cooling water pump" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Code<span className="text-destructive"> *</span>
        </span>
        <input
          required
          className={FIELD_CLASS}
          value={form.code}
          onChange={(event) => {
            onCodeLock?.();
            onChange({ ...form, code: event.target.value });
          }} placeholder="Short code, e.g. CWP-01" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Work location<span className="text-destructive"> *</span>
        </span>
        <AppSelect
          required
          className={FIELD_CLASS}
          value={form.workLocationId}
          onChange={(event) => onChange({ ...form, workLocationId: event.target.value })}
        >
          <option value="">Select a location</option>
          {locations.map((row) => (
            <option key={row.id} value={row.id}>
              {row.pathText || row.name}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Serial number<span className="font-normal text-muted-foreground"> (optional)</span>
        </span>
        <input
          className={FIELD_CLASS}
          value={form.serialNumber}
          onChange={(event) => onChange({ ...form, serialNumber: event.target.value })} placeholder="Maker serial number, e.g. SN-44821" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Type</span>
        <AppSelect className={FIELD_CLASS} value={form.assetTypeId} onChange={(event) => onChange({ ...form, assetTypeId: event.target.value })}>
          <option value="">No type</option>
          {types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Part of<span className="font-normal text-muted-foreground"> (optional)</span>
        </span>
        <AppSelect className={FIELD_CLASS} value={form.parentAssetId} onChange={(event) => onChange({ ...form, parentAssetId: event.target.value })}>
          <option value="">No parent asset</option>
          {parents.map((asset) => (
            <option key={asset.id} value={asset.id}>
              {asset.code} — {asset.name}{asset.status === "inactive" ? " (inactive)" : ""}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">Description</span>
        <textarea
          className={`${FIELD_CLASS} h-20 py-2`}
          value={form.description}
          onChange={(event) => onChange({ ...form, description: event.target.value })} placeholder="What this asset is and where it sits" />
      </label>
    </>
  );
}
