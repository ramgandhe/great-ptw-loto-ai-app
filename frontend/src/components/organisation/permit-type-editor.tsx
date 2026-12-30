"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPage, AdminPageHeader, FIELD_CLASS } from "@/components/layout/admin-page-header";
import { locationCodeFromName } from "@/components/organisation/work-location-fields";
import { typeFamily } from "@/components/permit/permit-type-chip";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { masterDataApi, type MasterDataRecord } from "@/lib/master-data/api";
import { NAME_HINT, NAME_PATTERN } from "@/lib/validation";

const DEFAULT_COLOR = "#2563EB";
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export type PermitTypeDraft = {
  code: string;
  name: string;
  description: string;
  color: string;
  forceDailyRevalidation: boolean;
};

export function emptyPermitTypeDraft(): PermitTypeDraft {
  return { code: "", name: "", description: "", color: DEFAULT_COLOR, forceDailyRevalidation: false };
}

export function PermitTypeFields({
  form,
  onChange,
  codeLocked,
  onCodeLock,
  colorPicked,
  onColorPick,
}: {
  form: PermitTypeDraft;
  onChange: (update: (prev: PermitTypeDraft) => PermitTypeDraft) => void;
  codeLocked: boolean;
  onCodeLock: () => void;
  colorPicked: boolean;
  onColorPick: () => void;
}) {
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
              ...(colorPicked ? {} : { color: typeFamily(name).color }),
            }));
          }} placeholder="Name of the permit type, e.g. Hot work" />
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
          }} placeholder="Short code, e.g. HOT-WORK" />
      </label>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <textarea
          value={form.description}
          rows={3}
          className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          onChange={(event) => onChange((prev) => ({ ...prev, description: event.target.value }))} placeholder="When this permit type is used" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Colour</span>
        <div className="flex items-center gap-3">
          <input
            type="color"
            aria-label="Pick colour"
            value={HEX_COLOR.test(form.color) ? form.color : DEFAULT_COLOR}
            className="h-10 w-12 cursor-pointer rounded-md border border-border bg-background"
            onChange={(event) => {
              onColorPick();
              onChange((prev) => ({ ...prev, color: event.target.value.toUpperCase() }));
            }}
          />
          <input
            required
            pattern="#[0-9A-Fa-f]{6}"
            value={form.color}
            className={`${FIELD_CLASS} flex-1 font-mono`}
            onChange={(event) => {
              onColorPick();
              onChange((prev) => ({ ...prev, color: event.target.value }));
            }} placeholder="Hex colour, e.g. #C2410C" />
        </div>
        <span className="text-xs text-muted-foreground">
          Shown on this type&rsquo;s permits. {colorPicked ? "" : "Suggested from the name until you pick one."}
        </span>
      </label>
      <label className="flex items-center gap-2 self-center text-sm sm:col-span-2">
        <input
          type="checkbox"
          checked={form.forceDailyRevalidation}
          onChange={(event) => onChange((prev) => ({ ...prev, forceDailyRevalidation: event.target.checked }))}
        />
        Force daily reopen ON for multi-day permits of this type
      </label>
    </>
  );
}

function draftFrom(item: MasterDataRecord): PermitTypeDraft {
  return {
    code: item.code ?? "",
    name: item.name,
    description: item.description ?? "",
    color: item.color && HEX_COLOR.test(item.color) ? item.color : DEFAULT_COLOR,
    forceDailyRevalidation: item.forceDailyRevalidation === true,
  };
}

export function PermitTypeEditor({ permitTypeId }: { permitTypeId: string | null }) {
  const router = useRouter();
  const [form, setForm] = useState<PermitTypeDraft>(emptyPermitTypeDraft);
  const [colorPicked, setColorPicked] = useState(permitTypeId !== null);
  const [codeLocked, setCodeLocked] = useState(permitTypeId !== null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(permitTypeId !== null);
  const [found, setFound] = useState(permitTypeId === null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!permitTypeId) return;
    masterDataApi
      .permitTypes()
      .then((rows) => {
        const item = rows.find((row) => row.id === permitTypeId);
        if (!item) {
          setError("This permit type was not found");
          return;
        }
        setFound(true);
        setColorPicked(true);
        setForm(draftFrom(item));
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load the permit type"))
      .finally(() => setLoading(false));
  }, [permitTypeId]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const description = form.description.trim();
    const payload = {
      code: form.code.trim(),
      name: form.name.trim(),
      description: permitTypeId ? description : description || undefined,
      color: form.color.toUpperCase(),
      forceDailyRevalidation: form.forceDailyRevalidation,
    };
    try {
      if (permitTypeId) {
        await masterDataApi.updatePermitType(permitTypeId, payload);
        toast("Permit type saved");
        router.push(`/organisation/permit-types/${permitTypeId}`);
      } else {
        const created = await masterDataApi.createPermitType(payload);
        toast("Permit type added");
        router.push(`/organisation/permit-types/${created.id}`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the permit type.");
    } finally {
      setSaving(false);
    }
  }

  const backHref = permitTypeId ? `/organisation/permit-types/${permitTypeId}` : "/organisation/permit-types";

  return (
    <AdminPage>
      <AdminPageHeader
        title={permitTypeId ? `Edit ${form.name || "permit type"}` : "New permit type"}
        description="Name, code, and the colour shown on permits of this type."
        back={{ href: backHref, label: "Permit types" }}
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
          <PermitTypeFields
            form={form}
            onChange={setForm}
            codeLocked={codeLocked}
            onCodeLock={() => setCodeLocked(true)}
            colorPicked={colorPicked}
            onColorPick={() => setColorPicked(true)}
          />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : permitTypeId ? "Save changes" : "Add permit type"}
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
