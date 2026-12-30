"use client";

import { useEffect, useRef, useState } from "react";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { AppSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { emptyGasDraft, gasDraftError, gasDraftPayload, GasTestFields, type GasDraft } from "@/components/organisation/gas-editor";
import { ApiError } from "@/lib/api";
import {
  gasTestingApi,
  type GasTestingRecord,
  type PlaceGasQuery,
  type PlaceGasState,
} from "@/lib/master-data/api";

export type PlaceGasTestPayload = {
  catalogueId: string;
  removed?: boolean;
  minimum?: number;
  maximum?: number;
};

type InheritedGas = {
  catalogueId: string;
  name: string;
  parameter: string;
  unit: string;
  floorMin: number;
  floorMax: number;
  sourceName: string;
  minimum: string;
  maximum: string;
  removed: boolean;
};

type AddedGas = {
  catalogueId: string;
  name: string;
  parameter: string;
  unit: string;
  floorMin: number;
  floorMax: number;
  minimum: string;
  maximum: string;
  inactive: boolean;
};

type GasEdit = { minimum: string; maximum: string; removed: boolean };

function parameterKey(parameter: string) {
  return parameter.trim().toLowerCase();
}

function queryKey(query: PlaceGasQuery | null) {
  if (!query) return "";
  return JSON.stringify(query);
}

function gasEditsFromState(state: PlaceGasState) {
  const edits = new Map<string, GasEdit>();
  const links = new Map(state.links.map((row) => [parameterKey(row.parameter), row]));
  const inheritedKeys = new Set(state.inherited.map((row) => parameterKey(row.parameter)));
  for (const row of state.inherited) {
    const link = links.get(parameterKey(row.parameter));
    if (!link) continue;
    if (link.removed) {
      edits.set(parameterKey(row.parameter), { minimum: "", maximum: "", removed: true });
      continue;
    }
    const minimum = link.minimum ?? link.catalogueMinimum;
    const maximum = link.maximum ?? link.catalogueMaximum;
    const sameRange = minimum === row.minimum && maximum === row.maximum;
    if (!sameRange && minimum >= row.minimum && maximum <= row.maximum && minimum < maximum) {
      edits.set(parameterKey(row.parameter), {
        minimum: String(minimum),
        maximum: String(maximum),
        removed: false,
      });
    }
  }
  const added: AddedGas[] = [];
  for (const link of state.links) {
    if (link.removed || inheritedKeys.has(parameterKey(link.parameter))) continue;
    added.push({
      catalogueId: link.catalogueId,
      name: link.name,
      parameter: link.parameter,
      unit: link.unit,
      floorMin: link.catalogueMinimum,
      floorMax: link.catalogueMaximum,
      minimum: link.minimum == null ? "" : String(link.minimum),
      maximum: link.maximum == null ? "" : String(link.maximum),
      inactive: link.inactive,
    });
  }
  return { edits, added };
}

function readLimits(
  minimumText: string,
  maximumText: string,
  floorMin: number,
  floorMax: number,
  wideMessage: string,
): { limits?: { minimum: number; maximum: number } } | { error: string } {
  const minimumRaw = minimumText.trim();
  const maximumRaw = maximumText.trim();
  if (!minimumRaw && !maximumRaw) return {};
  if (!minimumRaw || !maximumRaw) {
    return { error: "Set both the minimum and the maximum, or leave both blank" };
  }
  const minimum = Number(minimumRaw);
  const maximum = Number(maximumRaw);
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum >= maximum) {
    return { error: "Minimum must be less than maximum" };
  }
  if (minimum < floorMin || maximum > floorMax) return { error: wideMessage };
  return { limits: { minimum, maximum } };
}

export function gasEffectLines(state: PlaceGasState, selfId?: string): string[] {
  return state.inEffect.map((row) => {
    const source = selfId && row.placeId === selfId ? "" : ` · from ${row.sourceName}`;
    return `${row.name} · ${row.parameter} ${row.minimum}–${row.maximum} ${row.unit}${source}`;
  });
}

export function usePlaceGasEditor(query: PlaceGasQuery | null) {
  const [server, setServer] = useState<PlaceGasState | null>(null);
  const [edits, setEdits] = useState<Map<string, GasEdit>>(new Map());
  const [added, setAdded] = useState<AddedGas[]>([]);
  const [catalogue, setCatalogue] = useState<GasTestingRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const seeded = useRef(false);
  const editsRef = useRef(edits);
  const addedRef = useRef(added);
  const queryRef = useRef(query);
  editsRef.current = edits;
  addedRef.current = added;
  queryRef.current = query;
  const key = queryKey(query);

  useEffect(() => {
    gasTestingApi.list().then(setCatalogue).catch(() => setCatalogue([]));
  }, []);

  useEffect(() => {
    const current = queryRef.current;
    if (!current) {
      setLoading(false);
      setServer(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    gasTestingApi
      .place(current)
      .then((state) => {
        if (cancelled) return;
        setServer(state);
        setError(null);
        if (!seeded.current) {
          seeded.current = true;
          const built = gasEditsFromState(state);
          const inheritedKeys = new Set(state.inherited.map((row) => parameterKey(row.parameter)));
          const nextEdits = new Map(built.edits);
          const kept = [...built.added];
          const seen = new Set(kept.map((row) => row.catalogueId));
          for (const row of addedRef.current) {
            const rowKey = parameterKey(row.parameter);
            if (inheritedKeys.has(rowKey)) {
              if (!nextEdits.has(rowKey)) nextEdits.set(rowKey, { minimum: row.minimum, maximum: row.maximum, removed: false });
              continue;
            }
            if (!seen.has(row.catalogueId)) kept.push(row);
          }
          setEdits(nextEdits);
          setAdded(kept);
          return;
        }
        const inheritedKeys = new Set(state.inherited.map((row) => parameterKey(row.parameter)));
        const nextEdits = new Map(editsRef.current);
        const kept: AddedGas[] = [];
        for (const row of addedRef.current) {
          const rowKey = parameterKey(row.parameter);
          if (!inheritedKeys.has(rowKey)) {
            kept.push(row);
            continue;
          }
          if (!nextEdits.has(rowKey)) {
            nextEdits.set(rowKey, { minimum: row.minimum, maximum: row.maximum, removed: false });
          }
        }
        setEdits(nextEdits);
        setAdded(kept);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Could not load gas tests");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [key]);

  const inherited: InheritedGas[] = (server?.inherited ?? []).map((row) => {
    const edit = edits.get(parameterKey(row.parameter));
    return {
      catalogueId: row.catalogueId,
      name: row.name,
      parameter: row.parameter,
      unit: row.unit,
      floorMin: row.minimum,
      floorMax: row.maximum,
      sourceName: row.sourceName,
      minimum: edit?.minimum ?? "",
      maximum: edit?.maximum ?? "",
      removed: edit?.removed ?? false,
    };
  });

  function patchInherited(parameter: string, patch: Partial<GasEdit>) {
    setEdits((current) => {
      const next = new Map(current);
      const rowKey = parameterKey(parameter);
      const previous = next.get(rowKey) ?? { minimum: "", maximum: "", removed: false };
      next.set(rowKey, { ...previous, ...patch });
      return next;
    });
  }

  const taken = new Set([
    ...inherited.filter((row) => !row.removed).map((row) => parameterKey(row.parameter)),
    ...added.map((row) => parameterKey(row.parameter)),
  ]);
  const options = catalogue.filter((row) => row.isActive !== false && !taken.has(parameterKey(row.parameter)));

  async function add(catalogueId: string) {
    const item = catalogue.find((row) => row.id === catalogueId);
    if (!item || item.isActive === false) return;
    const inheritedRow = inherited.find((row) => parameterKey(row.parameter) === parameterKey(item.parameter));
    if (inheritedRow?.removed) {
      const ok = await confirmAction(`${item.parameter} comes from ${inheritedRow.sourceName}. Restore it?`);
      if (!ok) return;
      patchInherited(item.parameter, { removed: false, minimum: "", maximum: "" });
      return;
    }
    if (inheritedRow || added.some((row) => parameterKey(row.parameter) === parameterKey(item.parameter))) return;
    setAdded((current) => [
      ...current,
      {
        catalogueId: item.id,
        name: item.name?.trim() || item.parameter,
        parameter: item.parameter,
        unit: item.unit,
        floorMin: item.minimum,
        floorMax: item.maximum,
        minimum: "",
        maximum: "",
        inactive: false,
      },
    ]);
  }

  async function createNew(draft: GasDraft): Promise<string | null> {
    const invalid = gasDraftError(draft);
    if (invalid) return invalid;
    const parameter = draft.parameter.trim();
    const inheritedRow = inherited.find((row) => parameterKey(row.parameter) === parameterKey(parameter));
    if (inheritedRow?.removed) {
      const ok = await confirmAction(`${parameter} comes from ${inheritedRow.sourceName}. Restore it?`);
      if (ok) patchInherited(parameter, { removed: false, minimum: "", maximum: "" });
      return ok ? null : "cancelled";
    }
    if (inheritedRow || added.some((row) => parameterKey(row.parameter) === parameterKey(parameter))) {
      return `${parameter} is already on this place`;
    }
    try {
      const created = await gasTestingApi.create(gasDraftPayload(draft));
      setCatalogue((current) => [...current, created]);
      setAdded((current) => [
        ...current,
        {
          catalogueId: created.id,
          name: created.name,
          parameter: created.parameter,
          unit: created.unit,
          floorMin: created.minimum,
          floorMax: created.maximum,
          minimum: "",
          maximum: "",
          inactive: created.isActive === false,
        },
      ]);
      return null;
    } catch (err) {
      return err instanceof ApiError ? err.message : "Could not add the gas test";
    }
  }

  function payload(): { tests: PlaceGasTestPayload[] } | { error: string } {
    if (error) return { error };
    if (query && (loading || !server)) return { error: "Gas tests are still loading." };
    const tests: PlaceGasTestPayload[] = [];
    for (const row of inherited) {
      if (row.removed) {
        tests.push({ catalogueId: row.catalogueId, removed: true });
        continue;
      }
      const parsed = readLimits(row.minimum, row.maximum, row.floorMin, row.floorMax, "A place can only narrow an inherited gas test");
      if ("error" in parsed) return parsed;
      if (parsed.limits) tests.push({ catalogueId: row.catalogueId, ...parsed.limits });
    }
    for (const row of added) {
      const parsed = readLimits(row.minimum, row.maximum, row.floorMin, row.floorMax, "A place can only narrow the catalogue range");
      if ("error" in parsed) return parsed;
      tests.push({ catalogueId: row.catalogueId, ...(parsed.limits ?? {}) });
    }
    return { tests };
  }

  return {
    loading,
    error,
    inherited,
    added,
    options,
    inEffect: inherited.filter((row) => !row.removed).length + added.length,
    ready: server !== null && !loading,
    patchInherited,
    patchAdded: (catalogueId: string, patch: Partial<Pick<AddedGas, "minimum" | "maximum">>) =>
      setAdded((current) => current.map((row) => (row.catalogueId === catalogueId ? { ...row, ...patch } : row))),
    removeAdded: (catalogueId: string) => setAdded((current) => current.filter((row) => row.catalogueId !== catalogueId)),
    add,
    createNew,
    payload,
  };
}

function LimitInputs({
  minimum,
  maximum,
  floorMin,
  floorMax,
  unit,
  onChange,
}: {
  minimum: string;
  maximum: string;
  floorMin: number;
  floorMax: number;
  unit: string;
  onChange: (patch: { minimum?: string; maximum?: string }) => void;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Minimum</span>
        <input
          className={FIELD_CLASS}
          inputMode="decimal"
          value={minimum}
          placeholder={`Lowest allowed reading, e.g. ${floorMin}`}
          onChange={(event) => onChange({ minimum: event.target.value })}
        />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Maximum</span>
        <input
          className={FIELD_CLASS}
          inputMode="decimal"
          value={maximum}
          placeholder={`Highest allowed reading, e.g. ${floorMax} ${unit}`}
          onChange={(event) => onChange({ maximum: event.target.value })}
        />
      </label>
    </div>
  );
}

export function PlaceGasEditor({
  gas,
  placeLabel,
}: {
  gas: ReturnType<typeof usePlaceGasEditor>;
  placeLabel: string;
}) {
  const [draft, setDraft] = useState(emptyGasDraft());
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  async function createGas() {
    setCreating(true);
    const message = await gas.createNew(draft);
    setCreating(false);
    if (message && message !== "cancelled") {
      setCreateError(message);
      return;
    }
    setCreateError(null);
    if (!message) setDraft(emptyGasDraft());
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        Inherited tests apply on permits. Leave the limits blank to keep them, or enter a narrower range. A parameter can
        be added once on this {placeLabel}.
      </p>
      {gas.error ? <p className="text-sm text-destructive">{gas.error}</p> : null}
      {gas.loading && gas.inherited.length === 0 && gas.added.length === 0 ? (
        <p className="text-sm text-muted-foreground">Loading gas tests…</p>
      ) : null}
      {gas.inherited.length === 0 && gas.added.length === 0 && !gas.loading ? (
        <p className="text-sm text-muted-foreground">No gas tests on this {placeLabel} yet.</p>
      ) : null}
      {gas.inherited.map((row) => (
        <div key={row.catalogueId} className="grid gap-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">{row.name}</span>
              <span className="text-muted-foreground">
                {" "}
                · {row.parameter} {row.floorMin}–{row.floorMax} {row.unit} · from {row.sourceName}
              </span>
            </p>
            {row.removed ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() =>
                  void confirmAction(`${row.parameter} comes from ${row.sourceName}. Restore it?`).then((ok) => {
                    if (ok) gas.patchInherited(row.parameter, { removed: false, minimum: "", maximum: "" });
                  })
                }
              >
                Restore
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => gas.patchInherited(row.parameter, { removed: true, minimum: "", maximum: "" })}
              >
                Remove
              </Button>
            )}
          </div>
          {row.removed ? (
            <p className="text-sm text-muted-foreground">Removed on this {placeLabel}.</p>
          ) : (
            <LimitInputs
              minimum={row.minimum}
              maximum={row.maximum}
              floorMin={row.floorMin}
              floorMax={row.floorMax}
              unit={row.unit}
              onChange={(patch) => gas.patchInherited(row.parameter, patch)}
            />
          )}
        </div>
      ))}
      {gas.added.map((row) => (
        <div key={row.catalogueId} className="grid gap-2 rounded-md border border-border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">{row.name}</span>
              <span className="text-muted-foreground">
                {" "}
                · {row.parameter} {row.floorMin}–{row.floorMax} {row.unit}
                {row.inactive ? " · inactive" : ""}
              </span>
            </p>
            <Button type="button" variant="ghost" size="sm" onClick={() => gas.removeAdded(row.catalogueId)}>
              Remove
            </Button>
          </div>
          <LimitInputs
            minimum={row.minimum}
            maximum={row.maximum}
            floorMin={row.floorMin}
            floorMax={row.floorMax}
            unit={row.unit}
            onChange={(patch) => gas.patchAdded(row.catalogueId, patch)}
          />
        </div>
      ))}
      {gas.options.length > 0 ? (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Add a gas test</span>
          <AppSelect className={FIELD_CLASS} value="" onChange={(event) => void gas.add(event.target.value)}>
            <option value="">Select a test</option>
            {gas.options.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name} · {row.parameter}
              </option>
            ))}
          </AppSelect>
        </label>
      ) : null}
      <div className="grid gap-3 rounded-md border border-dashed border-border p-3 sm:grid-cols-2">
        <p className="text-sm font-medium sm:col-span-2">New gas test</p>
        <GasTestFields form={draft} onChange={setDraft} required={false} />
        {createError ? <p className="text-sm text-destructive sm:col-span-2">{createError}</p> : null}
        <Button type="button" variant="outline" className="justify-self-start" disabled={creating || gas.loading} onClick={() => void createGas()}>
          {creating ? "Adding…" : "Add gas test"}
        </Button>
      </div>
    </div>
  );
}

