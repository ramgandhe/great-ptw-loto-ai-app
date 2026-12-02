type PlaceLototoRef = {
  id: string;
  lototoRequired?: boolean | null;
  lototoProcedureIds?: string[] | null;
};

/** Defaults for permit LOTOTO from the selected work location and assets only (OR + union). */
export function placeLototoPlan(input: {
  location?: PlaceLototoRef | null;
  assets: PlaceLototoRef[];
  assetIds: string[];
}): { required: boolean; procedureIds: string[] } {
  const selected = new Set(input.assetIds);
  const procedureIds: string[] = [];
  const seen = new Set<string>();
  let required = false;

  function take(place: PlaceLototoRef | null | undefined) {
    if (!place?.lototoRequired) return;
    required = true;
    for (const id of place.lototoProcedureIds ?? []) {
      if (!id || seen.has(id)) continue;
      seen.add(id);
      procedureIds.push(id);
    }
  }

  take(input.location);
  for (const asset of input.assets) {
    if (!selected.has(asset.id)) continue;
    take(asset);
  }

  return { required, procedureIds };
}
