import { and, eq, inArray, or } from 'drizzle-orm';
import type { Database } from '../../database/database.module';
import { assets, gasTestingCatalogue, placeGasTests, workLocations } from '../../database/schema';
import {
  effectiveGasTests,
  type EffectiveGasTest,
  type GasCatalogueRow,
  type GasPlaceLink,
} from './gas-test-defaults';

type GasDb = Pick<Database, 'select'>;

export type PlaceRef = { id: string; name: string; kind: 'work_location' | 'asset' };

export type PlaceGasLinkView = {
  catalogueId: string;
  name: string;
  parameter: string;
  unit: string;
  minimum: number | null;
  maximum: number | null;
  catalogueMinimum: number;
  catalogueMaximum: number;
  removed: boolean;
  inactive: boolean;
};

async function locationLineage(
  db: GasDb,
  tenantId: string,
  startId: string | null,
  nextParent?: string | null,
): Promise<PlaceRef[]> {
  const leafFirst: PlaceRef[] = [];
  const seen = new Set<string>();
  let current = startId;
  let hopped = false;
  while (current && !seen.has(current)) {
    seen.add(current);
    const [row] = await db
      .select({ id: workLocations.id, name: workLocations.name, parentId: workLocations.parentId })
      .from(workLocations)
      .where(and(eq(workLocations.id, current), eq(workLocations.tenantId, tenantId)));
    if (!row) break;
    leafFirst.push({ id: row.id, name: row.name, kind: 'work_location' });
    if (nextParent !== undefined && !hopped) {
      hopped = true;
      current = nextParent;
      continue;
    }
    current = row.parentId;
  }
  return leafFirst.reverse();
}

async function assetLineage(db: GasDb, tenantId: string, startId: string | null): Promise<PlaceRef[]> {
  const leafFirst: PlaceRef[] = [];
  const seen = new Set<string>();
  let current = startId;
  while (current && !seen.has(current)) {
    seen.add(current);
    const [row] = await db
      .select({ id: assets.id, name: assets.name, code: assets.code, parentAssetId: assets.parentAssetId })
      .from(assets)
      .where(and(eq(assets.id, current), eq(assets.tenantId, tenantId)));
    if (!row) break;
    leafFirst.push({ id: row.id, name: row.code || row.name, kind: 'asset' });
    current = row.parentAssetId;
  }
  return leafFirst.reverse();
}

export async function loadGasCatalogue(db: GasDb, tenantId: string) {
  const rows = await db
    .select({
      id: gasTestingCatalogue.id,
      name: gasTestingCatalogue.name,
      parameter: gasTestingCatalogue.parameter,
      unit: gasTestingCatalogue.unit,
      minimum: gasTestingCatalogue.minimum,
      maximum: gasTestingCatalogue.maximum,
      isActive: gasTestingCatalogue.isActive,
    })
    .from(gasTestingCatalogue)
    .where(eq(gasTestingCatalogue.tenantId, tenantId));
  return new Map(rows.map((row) => [row.id, row satisfies GasCatalogueRow]));
}

export async function loadGasLinks(db: GasDb, tenantId: string, placeIds: string[]): Promise<GasPlaceLink[]> {
  if (placeIds.length === 0) return [];
  const rows = await db
    .select({
      workLocationId: placeGasTests.workLocationId,
      assetId: placeGasTests.assetId,
      catalogueId: placeGasTests.catalogueId,
      parameter: placeGasTests.parameter,
      minimum: placeGasTests.minimum,
      maximum: placeGasTests.maximum,
      removed: placeGasTests.removed,
    })
    .from(placeGasTests)
    .where(
      and(
        eq(placeGasTests.tenantId, tenantId),
        or(inArray(placeGasTests.workLocationId, placeIds), inArray(placeGasTests.assetId, placeIds)),
      ),
    );
  return rows.flatMap((row) => {
    const placeId = row.workLocationId ?? row.assetId;
    if (!placeId || !placeIds.includes(placeId)) return [];
    return [
      {
        placeId,
        catalogueId: row.catalogueId,
        parameter: row.parameter,
        minimum: row.minimum,
        maximum: row.maximum,
        removed: row.removed,
      },
    ];
  });
}

export async function locationGasChain(
  db: GasDb,
  tenantId: string,
  locationId: string,
  nextParent?: string | null,
) {
  return locationLineage(db, tenantId, locationId, nextParent);
}

export async function assetGasChain(
  db: GasDb,
  tenantId: string,
  workLocationId: string,
  parentAssetId: string | null,
  assetId: string | null,
) {
  const locations = await locationLineage(db, tenantId, workLocationId);
  const parents = parentAssetId ? await assetLineage(db, tenantId, parentAssetId) : [];
  let self: PlaceRef[] = [];
  if (assetId) {
    const [row] = await db
      .select({ id: assets.id, name: assets.name, code: assets.code })
      .from(assets)
      .where(and(eq(assets.id, assetId), eq(assets.tenantId, tenantId)));
    if (row) self = [{ id: row.id, name: row.code || row.name, kind: 'asset' }];
  }
  return [...locations, ...parents, ...self];
}

export async function gasInEffect(
  db: GasDb,
  tenantId: string,
  chain: PlaceRef[],
): Promise<EffectiveGasTest[]> {
  const catalogue = await loadGasCatalogue(db, tenantId);
  const links = await loadGasLinks(
    db,
    tenantId,
    chain.map((row) => row.id),
  );
  return effectiveGasTests(
    chain.map((row) => row.id),
    links,
    catalogue,
  );
}

export async function placeGasState(
  db: GasDb,
  tenantId: string,
  chain: PlaceRef[],
  selfId: string | null,
) {
  const catalogue = await loadGasCatalogue(db, tenantId);
  const links = await loadGasLinks(
    db,
    tenantId,
    chain.map((row) => row.id),
  );
  const names = new Map(chain.map((row) => [row.id, row.name]));
  const parentIds = selfId ? chain.map((row) => row.id).filter((id) => id !== selfId) : chain.map((row) => row.id);
  const inherited = effectiveGasTests(parentIds, links, catalogue).map((row) => ({
    ...row,
    sourceName: names.get(row.placeId) ?? row.parameter,
  }));
  const inEffect = effectiveGasTests(
    chain.map((row) => row.id),
    links,
    catalogue,
  ).map((row) => ({
    ...row,
    sourceName: names.get(row.placeId) ?? row.parameter,
  }));
  const own = selfId ? links.filter((row) => row.placeId === selfId) : [];
  const linkViews: PlaceGasLinkView[] = own.flatMap((row) => {
    const item = catalogue.get(row.catalogueId);
    if (!item) return [];
    return [
      {
        catalogueId: item.id,
        name: item.name,
        parameter: item.parameter,
        unit: item.unit,
        minimum: row.minimum,
        maximum: row.maximum,
        catalogueMinimum: item.minimum,
        catalogueMaximum: item.maximum,
        removed: row.removed,
        inactive: !item.isActive,
      },
    ];
  });
  return { inherited, links: linkViews, inEffect };
}
