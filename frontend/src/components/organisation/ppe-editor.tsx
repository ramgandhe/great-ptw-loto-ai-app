"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";
import { locationCodeFromName } from "@/components/organisation/work-location-fields";
import { AppSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { ppeCategoryApi } from "@/lib/master-data/api";
import { ppeConfigurationsApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { NAME_HINT, NAME_PATTERN } from "@/lib/validation";

export const PPE_CATEGORY_OTHERS = "Others";

export type PpeDraft = {
  code: string;
  name: string;
  category: string;
  description: string;
};

export function emptyPpeDraft(): PpeDraft {
  return { code: "", name: "", category: PPE_CATEGORY_OTHERS, description: "" };
}

export function PpeFields({
  form,
  onChange,
  categories,
  codeLocked,
  onCodeLock,
}: {
  form: PpeDraft;
  onChange: (update: (prev: PpeDraft) => PpeDraft) => void;
  categories: string[];
  codeLocked: boolean;
  onCodeLock: () => void;
}) {
  const categoryOptions = [...new Set([form.category, ...categories].map((name) => name.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );
  return (
    <>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Name</span>
        <input
          required
          autoFocus
          value={form.name}
          pattern={NAME_PATTERN}
          title={NAME_HINT}
          maxLength={255}
          className={FIELD_CLASS}
          onChange={(event) => {
            const name = event.target.value;
            onChange((prev) => ({
              ...prev,
              name,
              ...(codeLocked ? {} : { code: locationCodeFromName(name) }),
            }));
          }} placeholder="Name of the PPE, e.g. Safety harness" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Code</span>
        <input
          required
          value={form.code}
          maxLength={64}
          className={`${FIELD_CLASS} font-mono`}
          onChange={(event) => {
            onCodeLock();
            onChange((prev) => ({ ...prev, code: event.target.value }));
          }} placeholder="Short code, e.g. HARNESS" />
      </label>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">Category</span>
        <AppSelect
          required
          className={FIELD_CLASS}
          value={form.category}
          onChange={(event) => onChange((prev) => ({ ...prev, category: event.target.value }))}
        >
          {categoryOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <textarea
          value={form.description}
          rows={3}
          className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          onChange={(event) => onChange((prev) => ({ ...prev, description: event.target.value }))} placeholder="When this PPE is required" />
      </label>
    </>
  );
}

function draftFrom(item: OrgRecord): PpeDraft {
  return {
    code: item.code ?? "",
    name: item.name,
    category: item.category?.trim() || PPE_CATEGORY_OTHERS,
    description: item.description ?? "",
  };
}

export function PpeEditor({ ppeId }: { ppeId: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState<PpeDraft>(emptyPpeDraft);
  const [categories, setCategories] = useState<string[]>([]);
  const [codeLocked, setCodeLocked] = useState(ppeId !== null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [found, setFound] = useState(ppeId === null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      ppeCategoryApi.list().catch(() => []),
      ppeId ? ppeConfigurationsApi.list() : Promise.resolve([] as OrgRecord[]),
    ])
      .then(([categoryRows, items]) => {
        setCategories(categoryRows.map((row) => row.name));
        if (!ppeId) return;
        const item = items.find((row) => row.id === ppeId);
        if (!item) {
          setError("This PPE item was not found");
          return;
        }
        setFound(true);
        setCodeLocked(true);
        setForm(draftFrom(item));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load the PPE item"))
      .finally(() => setLoading(false));
  }, [ppeId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const description = form.description.trim();
    const payload = {
      code: form.code.trim(),
      name: form.name.trim(),
      category: form.category.trim(),
      description: ppeId ? description : description || undefined,
    };
    try {
      if (ppeId) {
        await ppeConfigurationsApi.update(ppeId, payload);
        toast("PPE item saved");
        router.push(`/organisation/ppe/${ppeId}`);
      } else {
        const created = await ppeConfigurationsApi.create(payload);
        toast("PPE item added");
        router.push(`/organisation/ppe/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the PPE item.");
    } finally {
      setSaving(false);
    }
  }

  const backHref = ppeId ? `/organisation/ppe/${ppeId}` : "/organisation/ppe";

  return (
    <AdminPage>
      <AdminPageHeader
        title={ppeId ? `Edit ${form.name || "PPE item"}` : "New PPE item"}
        description="Name, code, and the category offered with this item."
        back={{ href: backHref, label: "PPE" }}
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
          <PpeFields form={form} onChange={setForm} categories={categories} codeLocked={codeLocked} onCodeLock={() => setCodeLocked(true)} />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : ppeId ? "Save changes" : "Add PPE item"}
            </Button>
            <Button type="button" variant="ghost" onClick={() => router.push(backHref)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
    </AdminPage>
  );
}
