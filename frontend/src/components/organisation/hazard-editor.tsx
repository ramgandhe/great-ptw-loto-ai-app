"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { hazardCategoryApi, masterDataApi, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";
import { hazardsApi } from "@/lib/organisation/api";
import { emptyHazardDraft, HAZARD_CATEGORY_OTHERS, HazardFields, type HazardDraft } from "./hazard-fields";

export function HazardEditor({ hazardId }: { hazardId: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState<HazardDraft>(emptyHazardDraft);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [ppe, setPpe] = useState<MasterDataRecord[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [found, setFound] = useState(hazardId === null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      masterDataApi.permitTypes().catch(() => [] as MasterDataRecord[]),
      masterDataApi.ppe().catch(() => [] as MasterDataRecord[]),
      hazardCategoryApi.list().catch(() => []),
      hazardId ? hazardsApi.list() : Promise.resolve([] as HazardRecord[]),
    ])
      .then(([permitTypes, ppeRows, categoryRows, hazards]) => {
        setTypes(permitTypes);
        setPpe(ppeRows);
        setCategories(categoryRows.map((row) => row.name));
        if (!hazardId) return;
        const item = hazards.find((row) => row.id === hazardId);
        if (!item) {
          setError("This hazard was not found");
          return;
        }
        setFound(true);
        setForm({
          name: item.name,
          category: item.category?.trim() || HAZARD_CATEGORY_OTHERS,
          description: item.description ?? "",
          severity: item.severity ?? "medium",
          consequences: item.consequences?.length ? item.consequences : [""],
          risks: item.risks?.length ? item.risks : [""],
          controls: item.controls?.length ? item.controls : [""],
          permitTypeCodes: item.permitTypeCodes ?? [],
          ppeIds: item.ppeIds ?? [],
        });
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load the hazard"))
      .finally(() => setLoading(false));
  }, [hazardId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const payload = {
      name: form.name.trim(),
      category: form.category.trim(),
      description: form.description.trim() || undefined,
      severity: form.severity,
      consequences: form.consequences,
      risks: form.risks,
      controls: form.controls,
      permitTypeCodes: form.permitTypeCodes,
      ppeIds: form.ppeIds,
    };
    try {
      if (hazardId) {
        await hazardsApi.update(hazardId, payload);
        toast("Hazard saved");
        router.push(`/organisation/hazards/${hazardId}`);
      } else {
        const created = await hazardsApi.create(payload);
        toast("Hazard added");
        router.push(`/organisation/hazards/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the hazard.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title={hazardId ? `Edit ${form.name || "hazard"}` : "New hazard"}
        description="Name, category, and the risks and controls offered with this hazard."
        back={{ href: hazardId ? `/organisation/hazards/${hazardId}` : "/organisation/hazards", label: "Hazards" }}
      />
      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : found ? (
        <form onSubmit={(event) => void save(event)} className="grid max-w-3xl gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
          <HazardFields value={form} onChange={setForm} permitTypes={types} ppe={ppe} categories={categories} autoFocus />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : hazardId ? "Save changes" : "Add hazard"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => router.push(hazardId ? `/organisation/hazards/${hazardId}` : "/organisation/hazards")}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </AdminPage>
  );
}
