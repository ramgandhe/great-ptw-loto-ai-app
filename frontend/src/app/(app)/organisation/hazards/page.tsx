"use client";

import { useEffect, useRef, useState } from "react";
import { FileDown, Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { RowActions } from "@/components/ui/row-actions";
import { toast } from "@/components/ui/toast";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { OrgStatusBadge, stateOf } from "@/components/organisation/org-status-badge";
import { emptyHazardDraft, HazardFields, type HazardDraft } from "@/components/organisation/hazard-fields";
import { deleteWithAssignmentConfirm } from "@/lib/confirm-delete";
import { hazardsApi } from "@/lib/organisation/api";
import { HazardRequests } from "@/components/organisation/hazard-requests";
import { masterDataApi, type HazardRecord, type MasterDataRecord } from "@/lib/master-data/api";

export default function HazardsPage() {
  const [items, setItems] = useState<HazardRecord[]>([]);
  const [form, setForm] = useState<HazardDraft>(emptyHazardDraft);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [types, setTypes] = useState<MasterDataRecord[]>([]);
  const [ppe, setPpe] = useState<MasterDataRecord[]>([]);
  const [saving, setSaving] = useState(false);
  const [importing, setImporting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  function load() {
    return hazardsApi
      .list()
      .then(setItems)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load hazards."))
      .finally(() => setLoading(false));
  }

  useEffect(() => {
    void load();
    masterDataApi.permitTypes().then(setTypes).catch(() => setTypes([]));
    masterDataApi.ppe().then(setPpe).catch(() => setPpe([]));
  }, []);

  function resetForm() {
    setForm(emptyHazardDraft());
    setEditingId(null);
    setFormOpen(false);
  }

  function openCreate() {
    setForm(emptyHazardDraft());
    setEditingId(null);
    setFormOpen(true);
  }

  function openEdit(item: HazardRecord) {
    setForm({
      name: item.name,
      code: item.code ?? "",
      category: item.category ?? "",
      description: item.description ?? "",
      severity: item.severity ?? "medium",
      consequences: item.consequences?.length ? item.consequences : [""],
      risks: item.risks?.length ? item.risks : [""],
      controls: item.controls?.length ? item.controls : [""],
      permitTypeCodes: item.permitTypeCodes ?? [],
      ppeIds: item.ppeIds ?? [],
    });
    setEditingId(item.id);
    setFormOpen(true);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const payload = {
      name: form.name.trim(),
      code: form.code.trim(),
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
      if (editingId) {
        await hazardsApi.update(editingId, payload);
        toast("Hazard saved");
      } else {
        await hazardsApi.create(payload);
        toast("Hazard added");
      }
      resetForm();
      setLoading(true);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the hazard.");
    } finally {
      setSaving(false);
    }
  }

  async function handleImportDefaults() {
    setImporting(true);
    setError(null);
    try {
      const result = await masterDataApi.importHazardDefaults();
      if (result.created + result.updated === 0) {
        toast("The standard hazards are already here.");
      } else {
        toast(
          `Added ${result.created} standard hazard${result.created === 1 ? "" : "s"}${
            result.updated ? `, updated ${result.updated}` : ""
          }.`,
        );
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the standard hazards");
    } finally {
      setImporting(false);
    }
  }

  function typeName(code: string) {
    return types.find((type) => type.code === code)?.name ?? code;
  }

  async function handleSetActive(item: HazardRecord, on: boolean) {
    if (!on && !(await confirmAction(`Deactivate ${item.name}? It stays listed but is no longer offered on new permits.`))) {
      return;
    }
    try {
      await hazardsApi.update(item.id, { isActive: on });
      toast(`${item.name} ${on ? "activated" : "deactivated"}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not update the hazard.");
    }
  }

  async function handleArchive(item: HazardRecord) {
    try {
      const ok = await deleteWithAssignmentConfirm(item.name, (force) => hazardsApi.archive(item.id, force));
      if (!ok) return;
      toast(`${item.name} deleted`);
      if (editingId === item.id) {
        resetForm();
      }
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the hazard.");
    }
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title="Hazard configuration"
        description="Defaults for each hazard. Permits copy extras only; this catalogue stays unchanged by executors."
        action={
          !formOpen ? (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="lg" disabled={importing} onClick={() => void handleImportDefaults()}>
                <FileDown aria-hidden />
                Add standard hazards
              </Button>
              <Button type="button" size="lg" onClick={openCreate}>
                <Plus aria-hidden />
                Add hazard
              </Button>
            </div>
          ) : null
        }
      />

      <HazardRequests />

      {formOpen ? (
        <form
          ref={formRef}
          onSubmit={(event) => void handleSubmit(event)}
          className="reveal-in grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2"
        >
          <h2 className="font-semibold sm:col-span-2">{editingId ? `Edit ${form.name || "hazard"}` : "New hazard"}</h2>
          <HazardFields value={form} onChange={setForm} permitTypes={types} ppe={ppe} autoFocus />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : editingId ? "Save changes" : "Add hazard"}
            </Button>
            <Button type="button" variant="ghost" onClick={resetForm}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No hazards yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add hazards so executors can attach them to permits.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5">Hazard</th>
                <th className="px-4 py-2.5">Code</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Severity</th>
                <th className="px-4 py-2.5">Permit types</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} className="border-t border-border first:border-t-0">
                  <td className="px-4 py-3 font-medium">{item.name}</td>
                  <td className="px-4 py-3 font-mono text-xs">{item.code}</td>
                  <td className="px-4 py-3">{item.category || "—"}</td>
                  <td className="px-4 py-3 capitalize">{item.severity ?? "medium"}</td>
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {(item.permitTypeCodes ?? []).length
                      ? (item.permitTypeCodes ?? []).map(typeName).join(", ")
                      : "—"}
                  </td>
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={stateOf(item)} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <RowActions
                      actions={[
                        { label: "Edit", onClick: () => openEdit(item) },
                        item.isActive === false
                          ? { label: "Activate", onClick: () => void handleSetActive(item, true) }
                          : { label: "Deactivate", onClick: () => void handleSetActive(item, false) },
                        { label: "Delete", onClick: () => void handleArchive(item), danger: true },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
