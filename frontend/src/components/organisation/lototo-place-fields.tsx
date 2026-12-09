"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { listLototoProcedures } from "@/lib/lototo/api";
import type { LototoProcedureListItem } from "@/lib/lototo/types";

export type LototoPlaceDraft = {
  lototoRequired: boolean;
  lototoProcedureIds: string[];
};

type ProcedureOption = LototoProcedureListItem & { sourceName?: string };

/** Checkbox + multi-select for published procedures on this place or a parent location. */
export function LototoPlaceFields({
  placeKind,
  placeId,
  ancestors = [],
  value,
  onChange,
  newProcedureHref,
}: {
  placeKind: "work-location" | "asset";
  placeId?: string | null;
  ancestors?: Array<{ id: string; name: string }>;
  value: LototoPlaceDraft;
  onChange: (next: LototoPlaceDraft) => void;
  newProcedureHref?: string;
}) {
  const [options, setOptions] = useState<ProcedureOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [droppedNotice, setDroppedNotice] = useState<string | null>(null);
  const ancestorKey = ancestors.map((row) => row.id).join(",");

  useEffect(() => {
    let cancelled = false;
    const jobs: Array<Promise<{ rows: LototoProcedureListItem[]; sourceName?: string }>> = [];
    if (placeKind === "asset") {
      if (placeId) {
        jobs.push(listLototoProcedures({ assetId: placeId, published: true }).then((rows) => ({ rows })));
      }
      for (const ancestor of ancestors) {
        jobs.push(
          listLototoProcedures({ assetId: ancestor.id, published: true }).then((rows) => ({
            rows,
            sourceName: ancestor.name,
          })),
        );
      }
    }
    if (placeKind === "work-location") {
      if (placeId) {
        jobs.push(listLototoProcedures({ workLocationId: placeId, published: true }).then((rows) => ({ rows })));
      }
      for (const ancestor of ancestors) {
        jobs.push(
          listLototoProcedures({ workLocationId: ancestor.id, published: true }).then((rows) => ({
            rows,
            sourceName: ancestor.name,
          })),
        );
      }
    }
    if (jobs.length === 0) {
      setOptions([]);
      setLoadError(null);
      setDroppedNotice(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    Promise.all(jobs)
      .then((groups) => {
        if (cancelled) return;
        const byId = new Map<string, ProcedureOption>();
        for (const group of groups) {
          for (const row of group.rows) {
            const current = byId.get(row.id);
            if (!current || (current.sourceName && !group.sourceName)) {
              byId.set(row.id, { ...row, sourceName: group.sourceName });
            }
          }
        }
        const next = [...byId.values()];
        setOptions(next);
        const allowed = new Set(next.map((row) => row.id));
        const kept = value.lototoProcedureIds.filter((id) => allowed.has(id));
        if (kept.length !== value.lototoProcedureIds.length) {
          setDroppedNotice("Removed unpublished or inactive LOTOTO procedures from this selection.");
          onChange({ ...value, lototoProcedureIds: kept });
        } else {
          setDroppedNotice(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOptions([]);
          setLoadError("Failed to load LOTOTO procedures.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // Only re-fetch when the place changes; selection sync uses the latest options response.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeId, ancestorKey, placeKind]);

  const selected = useMemo(() => new Set(value.lototoProcedureIds), [value.lototoProcedureIds]);
  const canList = Boolean(placeId || ancestors.length > 0);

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
            {placeId && newProcedureHref ? (
              <Link href={newProcedureHref} className="text-sm text-primary underline" target="_blank" rel="noreferrer">
                Create procedure
              </Link>
            ) : null}
          </div>
          {!canList ? (
            <p className="text-sm text-muted-foreground">
              Save this {placeKind === "asset" ? "asset" : "work location"} first, publish a procedure for it, then mark
              LOTOTO required.
            </p>
          ) : loading ? (
            <p className="text-sm text-muted-foreground">Loading procedures…</p>
          ) : loadError ? (
            <p role="alert" className="text-sm text-destructive">{loadError}</p>
          ) : options.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              {ancestors.length > 0 && !placeId
                ? `No published procedures on the parent. Save this ${placeKind === "asset" ? "asset" : "work location"}, publish a procedure for it, then attach it here.`
                : "No published procedures for this place yet. Create and publish one first, then select it here."}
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
                      {row.sourceName ? (
                        <span className="mt-0.5 block text-xs text-muted-foreground">From parent: {row.sourceName}</span>
                      ) : null}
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
          <p className="text-xs text-muted-foreground">
            Published procedures for this place
            {ancestors.length > 0 ? " and its parents" : ""} are listed. Parent procedures stay on the parent; a tick
            links them here.
          </p>
        </div>
      ) : null}
    </div>
  );
}
