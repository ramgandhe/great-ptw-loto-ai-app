"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { listLototoProcedures } from "@/lib/lototo/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";

export type LototoPlaceDraft = {
  lototoRequired: boolean;
  lototoProcedureIds: string[];
};

/** Checkbox + multi-select for published procedures defined on this place. */
export function LototoPlaceFields({
  placeKind,
  placeId,
  value,
  onChange,
  newProcedureHref,
}: {
  placeKind: "work-location" | "asset";
  placeId?: string | null;
  value: LototoPlaceDraft;
  onChange: (next: LototoPlaceDraft) => void;
  newProcedureHref?: string;
}) {
  const [options, setOptions] = useState<LototoProcedureListItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [droppedNotice, setDroppedNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!placeId) {
      setOptions([]);
      setDroppedNotice(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const query =
      placeKind === "asset"
        ? listLototoProcedures({ assetId: placeId, published: true })
        : listLototoProcedures({ workLocationId: placeId, published: true });
    query
      .then((rows) => {
        if (cancelled) return;
        setOptions(rows);
        const allowed = new Set(rows.map((row) => row.id));
        const kept = value.lototoProcedureIds.filter((id) => allowed.has(id));
        if (kept.length !== value.lototoProcedureIds.length) {
          setDroppedNotice("Removed unpublished or inactive LOTOTO procedures from this selection.");
          onChange({ ...value, lototoProcedureIds: kept });
        } else {
          setDroppedNotice(null);
        }
      })
      .catch(() => {
        if (!cancelled) setOptions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Only re-fetch when the place changes; selection sync uses the latest options response.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId, placeKind]);

  const selected = useMemo(() => new Set(value.lototoProcedureIds), [value.lototoProcedureIds]);

  function toggleRequired(checked: boolean) {
    if (!checked) {
      setDroppedNotice(null);
      onChange({ lototoRequired: false, lototoProcedureIds: [] });
      return;
    }
    onChange({ ...value, lototoRequired: true });
  }

  function toggleProcedure(id: string) {
    const next = selected.has(id)
      ? value.lototoProcedureIds.filter((item) => item !== id)
      : [...value.lototoProcedureIds, id];
    onChange({ ...value, lototoProcedureIds: next });
  }

  return (
    <div className="grid gap-3 sm:col-span-2">
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-1"
          checked={value.lototoRequired}
          onChange={(event) => toggleRequired(event.target.checked)}
        />
        <span>
          <span className="font-medium">Is LOTOTO required</span>
          <span className="mt-0.5 block text-muted-foreground">
            When set, permits for this place default LOTOTO on with the procedures you select.
          </span>
        </span>
      </label>
      {value.lototoRequired ? (
        <div className="grid gap-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-medium">
              LOTOTO procedures<span className="text-destructive"> *</span>
            </span>
            {newProcedureHref ? (
              <Link href={newProcedureHref} className="text-sm text-primary underline" target="_blank" rel="noreferrer">
                Create procedure
              </Link>
            ) : null}
          </div>
          {!placeId ? (
            <p className="text-sm text-muted-foreground">
              Save this {placeKind === "asset" ? "asset" : "work location"} first, publish a procedure for it, then mark
              LOTOTO required.
            </p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground">Loading procedures…</p>
          ) : options.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No published procedures for this place yet. Create and publish one first, then select it here.
            </p>
          ) : (
            <ul className="grid max-h-48 gap-1 overflow-y-auto">
              {options.map((row) => (
                <li key={row.id}>
                  <label className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted/60">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={selected.has(row.id)}
                      onChange={() => toggleProcedure(row.id)}
                    />
                    <span>
                      <span className="font-medium">{row.code}</span>
                      <span className="text-muted-foreground"> — {row.title}</span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          {droppedNotice ? <p className="text-sm text-(--status-warning)">{droppedNotice}</p> : null}
          {value.lototoRequired && value.lototoProcedureIds.length === 0 ? (
            <p className="text-sm text-destructive">Select at least one published procedure, or turn LOTOTO required off.</p>
          ) : null}
          <p className="text-xs text-muted-foreground">Only published procedures defined for this place are listed.</p>
        </div>
      ) : null}
    </div>
  );
}
