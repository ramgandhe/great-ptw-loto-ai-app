export interface GasLimitSource {
  kind: 'work_location' | 'asset';
  id: string;
  name: string;
}

export interface GasLimitInput {
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  source: GasLimitSource;
  catalogueId?: string;
}

export interface MergedGasLimit {
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  minimumSource: GasLimitSource;
  maximumSource: GasLimitSource;
  catalogueId?: string;
}

/** Strictest bound wins. A higher minimum or a lower maximum replaces that side. */
export function mergeGasLimits(rows: readonly GasLimitInput[]): MergedGasLimit[] {
  const byParameter = new Map<string, MergedGasLimit>();
  for (const row of rows) {
    const key = row.parameter.trim().toLowerCase();
    const existing = byParameter.get(key);
    const tighter = existing != null && (row.minimum > existing.minimum || row.maximum < existing.maximum);
    const catalogueId = !existing
      ? row.catalogueId
      : tighter
        ? row.catalogueId ?? existing.catalogueId
        : existing.catalogueId;
    const merged: MergedGasLimit = {
      parameter: existing?.parameter ?? row.parameter.trim(),
      unit: existing?.unit || row.unit,
      minimum: existing ? Math.max(existing.minimum, row.minimum) : row.minimum,
      maximum: existing ? Math.min(existing.maximum, row.maximum) : row.maximum,
      minimumSource: existing && row.minimum <= existing.minimum ? existing.minimumSource : row.source,
      maximumSource: existing && row.maximum >= existing.maximum ? existing.maximumSource : row.source,
      ...(catalogueId ? { catalogueId } : {}),
    };
    byParameter.set(key, merged);
  }
  return [...byParameter.values()];
}

/** A permit may tighten a configured range. Widening either side is refused. */
export function limitIsLooser(
  requested: { minimum: number; maximum: number },
  baseline: { minimum: number; maximum: number },
): boolean {
  return requested.minimum < baseline.minimum || requested.maximum > baseline.maximum;
}

export function gasParameterKey(parameter: string) {
  return parameter.trim().toLowerCase();
}

export type GasCatalogueRow = {
  id: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  isActive: boolean;
};

export type GasPlaceLink = {
  placeId: string;
  catalogueId: string;
  parameter: string;
  minimum: number | null;
  maximum: number | null;
  removed: boolean;
};

export type EffectiveGasTest = {
  catalogueId: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number;
  maximum: number;
  placeId: string;
};

function inside(minimum: number, maximum: number, floorMin: number, floorMax: number) {
  return minimum >= floorMin && maximum <= floorMax && minimum < maximum;
}

/**
 * Places are ordered from the root to the place itself. A later place can narrow a test,
 * remove it, or add a parameter the parent does not have. A tighter test for the same
 * parameter is kept even when it still points at its own catalogue row.
 */
export function effectiveGasTests(
  placeIdsRootToSelf: readonly string[],
  links: readonly GasPlaceLink[],
  catalogue: ReadonlyMap<string, GasCatalogueRow>,
): EffectiveGasTest[] {
  const byPlace = new Map<string, GasPlaceLink[]>();
  for (const link of links) {
    const rows = byPlace.get(link.placeId) ?? [];
    rows.push(link);
    byPlace.set(link.placeId, rows);
  }
  const current = new Map<string, EffectiveGasTest>();
  for (const placeId of placeIdsRootToSelf) {
    const rows = byPlace.get(placeId) ?? [];
    for (const link of rows) {
      if (link.removed) current.delete(gasParameterKey(link.parameter));
    }
    for (const link of rows) {
      if (link.removed) continue;
      const item = catalogue.get(link.catalogueId);
      if (!item || !item.isActive) {
        current.delete(gasParameterKey(link.parameter));
        continue;
      }
      const key = gasParameterKey(item.parameter);
      const base = current.get(key);
      if (base && base.catalogueId === item.id) {
        const minimum = link.minimum ?? base.minimum;
        const maximum = link.maximum ?? base.maximum;
        if (!inside(minimum, maximum, base.minimum, base.maximum)) continue;
        current.set(key, { ...base, minimum, maximum, placeId });
        continue;
      }
      if (base) {
        const minimum = link.minimum ?? item.minimum;
        const maximum = link.maximum ?? item.maximum;
        if (!inside(minimum, maximum, base.minimum, base.maximum)) continue;
        current.set(key, {
          catalogueId: item.id,
          name: item.name,
          parameter: item.parameter,
          unit: item.unit,
          minimum,
          maximum,
          placeId,
        });
        continue;
      }
      const minimum = link.minimum ?? item.minimum;
      const maximum = link.maximum ?? item.maximum;
      if (!inside(minimum, maximum, item.minimum, item.maximum)) continue;
      current.set(key, {
        catalogueId: item.id,
        name: item.name,
        parameter: item.parameter,
        unit: item.unit,
        minimum,
        maximum,
        placeId,
      });
    }
  }
  return [...current.values()];
}

/** A child location may tighten an inherited limit. It cannot store a wider one. */
export function widerThanAny(
  requested: { minimum: number; maximum: number },
  baselines: ReadonlyArray<{ minimum: number; maximum: number }>,
): boolean {
  return baselines.some((baseline) => limitIsLooser(requested, baseline));
}
