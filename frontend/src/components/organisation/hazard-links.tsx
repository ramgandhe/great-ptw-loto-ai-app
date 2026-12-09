"use client";

import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { emptyHazardDraft, HazardFields, type HazardDraft } from "@/components/organisation/hazard-fields";
import { hazardsApi } from "@/lib/organisation/api";
import { hazardCategoryApi, masterDataApi, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";

/** Link hazards that already exist, or add one with the organisation hazard fields. */
export function HazardLinks({
  hazardIds,
  onChange,
}: {
  hazardIds: string[];
  onChange: (ids: string[]) => void;
}) {
  const [hazards, setHazards] = useState<HazardRecord[]>([]);
  const [ppe, setPpe] = useState<MasterDataRecord[]>([]);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<HazardDraft>(emptyHazardDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  function reload() {
    hazardsApi
      .list()
      .then(setHazards)
      .catch(() => setHazards([]))
      .finally(() => setLoaded(true));
  }

  useEffect(() => {
    reload();
    masterDataApi.ppe().then(setPpe).catch(() => setPpe([]));
    masterDataApi.permitTypes().then(setTypes).catch(() => setTypes([]));
    hazardCategoryApi
      .list()
      .then((rows) => setCategories(rows.map((row) => row.name)))
      .catch(() => setCategories([]));
  }, []);

  function toggle(id: string) {
    onChange(hazardIds.includes(id) ? hazardIds.filter((item) => item !== id) : [...hazardIds, id]);
  }

  async function createHazard(event: React.SyntheticEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (!draft.name.trim() || !draft.category.trim()) {
      setError("Name and category are required.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await hazardsApi.create({
        name: draft.name.trim(),
        category: draft.category.trim(),
        description: draft.description.trim() || undefined,
        severity: draft.severity,
        consequences: draft.consequences,
        risks: draft.risks,
        controls: draft.controls,
        permitTypeCodes: draft.permitTypeCodes,
        ppeIds: draft.ppeIds,
      });
      toast("Hazard added");
      setDraft(emptyHazardDraft());
      setAdding(false);
      reload();
      if (!hazardIds.includes(created.id)) onChange([...hazardIds, created.id]);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the hazard.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-3 sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-medium">Hazards</span>
        <Button type="button" variant="outline" onClick={() => setAdding((open) => !open)}>
          {adding ? "Cancel new hazard" : "Add hazard"}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Optional. Link hazards from the organisation list, or add one here.</p>
      {!loaded ? (
        <p className="text-sm text-muted-foreground">Loading hazards…</p>
      ) : hazards.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hazards yet.</p>
      ) : (
        <div className="grid max-h-48 gap-1 overflow-auto rounded-lg border border-border p-2">
          {hazards.map((hazard) => (
            <label key={hazard.id} className="flex items-center gap-2 py-1 text-sm">
              <input type="checkbox" checked={hazardIds.includes(hazard.id)} onChange={() => toggle(hazard.id)} />
              <span>{hazard.name}</span>
            </label>
          ))}
        </div>
      )}
      {adding ? (
        <div className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
          <HazardFields value={draft} onChange={setDraft} permitTypes={types} ppe={ppe} categories={categories} />
          {error ? <p className="text-sm text-destructive sm:col-span-2">{error}</p> : null}
          <div>
            <Button type="button" disabled={saving} onClick={(event) => void createHazard(event)}>
              {saving ? "Saving…" : "Save hazard"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
