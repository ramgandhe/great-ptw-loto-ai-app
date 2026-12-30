"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { gasTestingApi } from "@/lib/master-data/api";
import { NAME_HINT, NAME_PATTERN } from "@/lib/validation";

export type GasDraft = {
  name: string;
  parameter: string;
  unit: string;
  minimum: string;
  maximum: string;
};

export function emptyGasDraft(): GasDraft {
  return { name: "", parameter: "", unit: "", minimum: "", maximum: "" };
}

export function gasDraftError(form: GasDraft): string | null {
  const minimum = Number(form.minimum);
  const maximum = Number(form.maximum);
  if (!form.name.trim() || !form.parameter.trim() || !form.unit.trim()) return "Name, parameter and unit are required";
  if (!Number.isFinite(minimum) || !Number.isFinite(maximum) || minimum >= maximum) return "Minimum must be less than maximum";
  return null;
}

export function gasDraftPayload(form: GasDraft) {
  return {
    name: form.name.trim(),
    parameter: form.parameter.trim(),
    unit: form.unit.trim(),
    minimum: Number(form.minimum),
    maximum: Number(form.maximum),
  };
}

export function GasTestFields({
  form,
  onChange,
  autoFocus = false,
  required = true,
}: {
  form: GasDraft;
  onChange: (next: GasDraft) => void;
  autoFocus?: boolean;
  required?: boolean;
}) {
  return (
    <>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">Name</span>
        <input
          required={required}
          autoFocus={autoFocus}
          value={form.name}
          pattern={NAME_PATTERN}
          title={NAME_HINT}
          maxLength={255}
          className={FIELD_CLASS}
          onChange={(event) => onChange({ ...form, name: event.target.value })} placeholder="Gas test name, e.g. Oxygen" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Parameter</span>
        <input
          required={required}
          value={form.parameter}
          maxLength={255}
          className={FIELD_CLASS}
          onChange={(event) => onChange({ ...form, parameter: event.target.value })} placeholder="Gas being measured, e.g. Oxygen" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Unit</span>
        <input
          required={required}
          value={form.unit}
          maxLength={32}
          className={FIELD_CLASS}
          onChange={(event) => onChange({ ...form, unit: event.target.value })} placeholder="Unit of the reading, e.g. %" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Minimum</span>
        <input
          required={required}
          inputMode="decimal"
          value={form.minimum}
          className={FIELD_CLASS}
          onChange={(event) => onChange({ ...form, minimum: event.target.value })} placeholder="Lowest allowed reading, e.g. 19.5" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Maximum</span>
        <input
          required={required}
          inputMode="decimal"
          value={form.maximum}
          className={FIELD_CLASS}
          onChange={(event) => onChange({ ...form, maximum: event.target.value })} placeholder="Highest allowed reading, e.g. 23.5" />
      </label>
    </>
  );
}

export function GasEditor({ gasId }: { gasId: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState<GasDraft>(emptyGasDraft);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(gasId !== null);
  const [found, setFound] = useState(gasId === null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!gasId) return;
    gasTestingApi
      .list()
      .then((rows) => {
        const item = rows.find((row) => row.id === gasId);
        if (!item) {
          setError("This gas test was not found");
          return;
        }
        setFound(true);
        setForm({
          name: item.name,
          parameter: item.parameter,
          unit: item.unit,
          minimum: String(item.minimum),
          maximum: String(item.maximum),
        });
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load this gas test"))
      .finally(() => setLoading(false));
  }, [gasId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const invalid = gasDraftError(form);
    if (invalid) {
      setError(invalid);
      return;
    }
    setSaving(true);
    setError(null);
    const payload = gasDraftPayload(form);
    try {
      if (gasId) {
        await gasTestingApi.update(gasId, payload);
        toast("Gas test saved");
        router.push(`/organisation/gas-testing/${gasId}`);
      } else {
        const created = await gasTestingApi.create(payload);
        toast("Gas test added");
        router.push(`/organisation/gas-testing/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the gas test.");
    } finally {
      setSaving(false);
    }
  }

  const backHref = gasId ? `/organisation/gas-testing/${gasId}` : "/organisation/gas-testing";

  return (
    <AdminPage>
      <AdminPageHeader
        title={gasId ? `Edit ${form.name || "gas test"}` : "New gas test"}
        description="The name tells two tests of the same gas apart. A place can narrow this range."
        back={{ href: backHref, label: "Gas testing" }}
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
          <GasTestFields form={form} onChange={setForm} autoFocus />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : gasId ? "Save changes" : "Add gas test"}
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
