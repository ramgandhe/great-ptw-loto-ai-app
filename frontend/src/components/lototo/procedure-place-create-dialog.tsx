"use client";

import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { AppSelect } from "@/components/ui/select";
import { DEFAULT_WORK_LOCATION_CODE, DEFAULT_WORK_LOCATION_NAME, generatePlaceCode } from "@/lib/lototo/place-code";
import type { OrgRecord } from "@/lib/organisation/types";
import type { WorkLocationRecord } from "@/lib/place/api";

const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export type PlaceCreateKind = "workLocation" | "asset";

type ProcedurePlaceCreateDialogProps = {
  kind: PlaceCreateKind;
  sites: OrgRecord[];
  locations: WorkLocationRecord[];
  defaultSiteId: string;
  defaultName: string;
  defaultCode: string;
  /** Required when creating an asset: location already chosen or created. */
  workLocationId?: string;
  busy?: boolean;
  error?: string | null;
  cancelLabel?: string;
  submitLabel?: string;
  onCancel: () => void;
  onSubmit: (values: { siteId: string; name: string; code: string; workLocationId?: string }) => void;
};

export function ProcedurePlaceCreateDialog({
  kind,
  sites,
  locations,
  defaultSiteId,
  defaultName,
  defaultCode,
  workLocationId,
  busy = false,
  error = null,
  cancelLabel = "Cancel",
  submitLabel = "Add and continue",
  onCancel,
  onSubmit,
}: ProcedurePlaceCreateDialogProps) {
  const titleId = useId();
  const [siteId, setSiteId] = useState(defaultSiteId);
  const [name, setName] = useState(defaultName);
  const [code, setCode] = useState(defaultCode);
  const [locationId, setLocationId] = useState(workLocationId ?? "");
  const [codeTouched, setCodeTouched] = useState(false);

  useEffect(() => {
    setSiteId(defaultSiteId);
    setName(defaultName);
    setCode(defaultCode);
    setLocationId(workLocationId ?? "");
    setCodeTouched(false);
  }, [defaultSiteId, defaultName, defaultCode, workLocationId, kind]);

  const siteLocations = locations.filter((row) => row.siteId === siteId && row.status !== "archived");
  const title = kind === "workLocation" ? "Add work location" : "Add asset";

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-5 shadow-lg sm:p-6"
      >
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <p className="mt-1.5 text-sm text-muted-foreground">
          Minimum fields only. You can edit this later under Organisation.
        </p>
        <form
          className="mt-4 grid gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit({
              siteId,
              name: name.trim(),
              code: code.trim(),
              workLocationId: kind === "asset" ? locationId : undefined,
            });
          }}
        >
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Site</span>
            <AppSelect className={FIELD} value={siteId} disabled={busy} onChange={(e) => setSiteId(e.target.value)} required>
              <option value="">Select a site</option>
              {sites.map((site) => (
                <option key={site.id} value={site.id}>
                  {site.name}
                </option>
              ))}
            </AppSelect>
          </label>
          {kind === "asset" ? (
            <label className="grid gap-1 text-sm">
              <span className="font-medium">Work location</span>
              <AppSelect
                className={FIELD}
                value={locationId}
                disabled={busy || Boolean(workLocationId)}
                onChange={(e) => setLocationId(e.target.value)}
                required
              >
                <option value="">Select a work location</option>
                {siteLocations.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.pathText || row.name}
                  </option>
                ))}
              </AppSelect>
            </label>
          ) : null}
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Name</span>
            <input
              className={FIELD}
              value={name}
              disabled={busy}
              required
              onChange={(e) => {
                const next = e.target.value;
                setName(next);
                if (!codeTouched) {
                  setCode(
                    kind === "workLocation" && next.trim() === DEFAULT_WORK_LOCATION_NAME
                      ? DEFAULT_WORK_LOCATION_CODE
                      : generatePlaceCode(next, kind === "asset" ? "ASSET" : "LOC"),
                  );
                }
              }} placeholder={kind === "asset" ? "Name of the asset, e.g. Cooling water pump" : "Name of the location, e.g. Pump house"} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Code</span>
            <input
              className={FIELD}
              value={code}
              disabled={busy}
              required
              onChange={(e) => {
                setCodeTouched(true);
                setCode(e.target.value);
              }} placeholder={kind === "asset" ? "Short code, e.g. CWP-01" : "Short code, e.g. PUMP-HOUSE"} />
          </label>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : null}
          <div className="mt-2 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button type="submit" disabled={busy || !siteId || !name.trim() || !code.trim() || (kind === "asset" && !locationId)}>
              {busy ? "Saving…" : submitLabel}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
