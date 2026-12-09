"use client";

import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { locationAncestorChain } from "@/components/organisation/work-location-fields";
import type { GasTestingRecord } from "@/lib/master-data/api";

export type LocationGasDraft = {
  id?: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: string;
  maximum: string;
};

export type LocationGasTestPayload = {
  id?: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
};

export function emptyLocationGasDraft(): LocationGasDraft {
  return { name: "", parameter: "", unit: "", minimum: "", maximum: "" };
}

export function toLocationGasDraft(row: GasTestingRecord): LocationGasDraft {
  return {
    id: row.id,
    name: row.name?.trim() || row.parameter,
    parameter: row.parameter,
    unit: row.unit,
    minimum: String(row.minimum),
    maximum: String(row.maximum),
  };
}

export function collectInheritedGas(
  rows: GasTestingRecord[],
  parentId: string | null,
  locations: Array<{ id: string; parentId: string | null; name: string }>,
): Array<GasTestingRecord & { sourceName?: string }> {
  return locationAncestorChain(parentId, locations).flatMap((source) =>
    rows
      .filter((row) => row.workLocationId === source.id && row.isActive !== false)
      .map((row) => ({ ...row, sourceName: source.name })),
  );
}

export function parseLocationGasTests(
  own: LocationGasDraft[],
): { tests: LocationGasTestPayload[] } | { error: string } {
  const tests: LocationGasTestPayload[] = [];
  for (const row of own) {
    const name = row.name.trim();
    const parameter = row.parameter.trim();
    const unit = row.unit.trim();
    const minRaw = row.minimum.trim();
    const maxRaw = row.maximum.trim();
    if (!name && !parameter && !unit && !minRaw && !maxRaw) continue;
    if (!name || !parameter || !unit || !minRaw || !maxRaw) {
      return { error: "Each gas test needs a name, parameter, unit, min and max." };
    }
    const minimum = Number(minRaw);
    const maximum = Number(maxRaw);
    if (!Number.isFinite(minimum) || !Number.isFinite(maximum)) {
      return { error: "Gas min and max must be numbers." };
    }
    if (minimum >= maximum) {
      return { error: "Minimum must be less than maximum" };
    }
    tests.push({
      ...(row.id ? { id: row.id } : {}),
      name,
      parameter,
      unit,
      minimum,
      maximum,
    });
  }
  return { tests };
}

export function collectAssetInheritedGas(
  rows: GasTestingRecord[],
  workLocationId: string | null,
  locations: Array<{ id: string; parentId: string | null; name: string }>,
  parentAssetId: string | null,
  assetRows: Array<{ id: string; parentAssetId: string | null; name: string }>,
): Array<GasTestingRecord & { sourceName?: string }> {
  const locationChain = workLocationId ? locationAncestorChain(workLocationId, locations) : [];
  const assetChain = locationAncestorChain(
    parentAssetId,
    assetRows.map((row) => ({ id: row.id, parentId: row.parentAssetId, name: row.name })),
  );
  const fromLocations = locationChain.flatMap((source) =>
    rows
      .filter((row) => row.workLocationId === source.id && row.isActive !== false)
      .map((row) => ({ ...row, sourceName: source.name })),
  );
  const fromAssets = assetChain.flatMap((source) =>
    rows
      .filter((row) => row.assetId === source.id && row.isActive !== false)
      .map((row) => ({ ...row, sourceName: source.name })),
  );
  return [...fromLocations, ...fromAssets];
}

export function LocationGasFields({
  inherited,
  own,
  onChange,
  canEdit,
  placeLabel = "location",
}: {
  inherited: Array<GasTestingRecord & { sourceName?: string }>;
  own: LocationGasDraft[];
  onChange?: (next: LocationGasDraft[]) => void;
  canEdit: boolean;
  placeLabel?: string;
}) {
  function patch(index: number, next: Partial<LocationGasDraft>) {
    onChange?.(own.map((row, rowIndex) => (rowIndex === index ? { ...row, ...next } : row)));
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Inherited tests apply on permits even when this {placeLabel} has none of its own. Add a test here only when it is
        new or a tighter limit.
      </p>
      {inherited.length > 0 ? (
        <div className="grid gap-2">
          <h3 className="text-sm font-medium">Inherited</h3>
          <ul className="grid gap-1 rounded-md border border-border p-3 text-sm">
            {inherited.map((row) => (
              <li key={row.id}>
                <span className="font-medium">{row.name?.trim() || row.parameter}</span>
                <span className="text-muted-foreground">
                  {" "}
                  · {row.parameter} {row.minimum}–{row.maximum} {row.unit}
                </span>
                {row.sourceName ? <span className="text-muted-foreground"> · {row.sourceName}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No parent gas tests.</p>
      )}
      {canEdit ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-medium">This {placeLabel}</h3>
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange?.([...own, emptyLocationGasDraft()])}>
              Add test
            </Button>
          </div>
          {own.length === 0 ? (
            <p className="text-sm text-muted-foreground">No tests on this {placeLabel} yet.</p>
          ) : (
            <div className="grid gap-3">
              {own.map((row, index) => (
                <div key={row.id ?? `new-${index}`} className="grid gap-2 rounded-md border border-border p-3 sm:grid-cols-4">
                  <label className="grid gap-1 text-sm sm:col-span-4">
                    <span className="font-medium">Name</span>
                    <input
                      className={FIELD_CLASS}
                      value={row.name}
                      placeholder="Oxygen Testing at storage tank"
                      onChange={(event) => patch(index, { name: event.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Parameter</span>
                    <input
                      className={FIELD_CLASS}
                      value={row.parameter}
                      onChange={(event) => patch(index, { parameter: event.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Unit</span>
                    <input
                      className={FIELD_CLASS}
                      value={row.unit}
                      onChange={(event) => patch(index, { unit: event.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Min</span>
                    <input
                      className={FIELD_CLASS}
                      inputMode="decimal"
                      value={row.minimum}
                      onChange={(event) => patch(index, { minimum: event.target.value })}
                    />
                  </label>
                  <label className="grid gap-1 text-sm">
                    <span className="font-medium">Max</span>
                    <input
                      className={FIELD_CLASS}
                      inputMode="decimal"
                      value={row.maximum}
                      onChange={(event) => patch(index, { maximum: event.target.value })}
                    />
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="sm:col-span-4 justify-self-start"
                    onClick={() => onChange?.(own.filter((_, rowIndex) => rowIndex !== index))}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Save this {placeLabel} first, then add gas tests for it on edit.</p>
      )}
    </div>
  );
}
