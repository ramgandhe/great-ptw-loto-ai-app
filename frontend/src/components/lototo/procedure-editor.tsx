"use client";
import { AppSelect } from "@/components/ui/select";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { deleteWithAssignmentConfirm } from "@/lib/confirm-delete";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import { LOTOTO_LIBRARY_WRITE_ROLES, LOTOTO_PROCEDURE_IMPORT_ROLES, ORGANISATION_WRITE_ROLES } from "@/lib/auth/roles";
import { ProcedureExcelImport } from "@/components/lototo/procedure-excel-import";
import { ProcedurePdfImport } from "@/components/lototo/procedure-pdf-import";
import { ProcedurePlaceCreateDialog } from "@/components/lototo/procedure-place-create-dialog";
import { energySourceChoices, useEnergySourceOptions } from "@/lib/lototo/energy-sources";
import { energyLevelHint, ISOLATION_METHODS, proofsForEnergy } from "@/lib/lototo/point-fields";
import {
  DEFAULT_WORK_LOCATION_CODE,
  DEFAULT_WORK_LOCATION_NAME,
  generatePlaceCode,
} from "@/lib/lototo/place-code";
import {
  createLototoProcedure,
  deactivateLototoProcedure,
  deleteLototoProcedure,
  getLototoProcedure,
  publishLototoProcedure,
  reactivateLototoProcedure,
  recordLototoProcedureInspection,
  removeLototoPointPhoto,
  removeLototoStepPhoto,
  reviseLototoProcedure,
  updateLototoProcedure,
  uploadLototoPointPhoto,
  uploadLototoStepPhoto,
} from "@/lib/lototo/api";
import { getLototoOptions } from "@/lib/lototo/certificates";
import type {
  LototoLockoutPoint,
  LototoProcedure,
  LototoProcedurePayload,
  LototoSequenceStep,
} from "@/lib/lototo/types";
import { sitesApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { placeApi, type AssetRecord, type WorkLocationRecord } from "@/lib/place/api";

const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

const ROLE_OPTIONS = [
  { value: "permit-operator", label: "Permit operator" },
  { value: "safety-officer", label: "Safety officer" },
  { value: "permit-approver", label: "Permit approver" },
  { value: "permit-receiver", label: "Permit receiver" },
];

function emptyPoint(order: number): LototoLockoutPoint {
  return {
    sortOrder: order,
    pointCode: "",
    energyType: "electrical",
    energyOtherText: "",
    magnitude: "",
    locationText: "",
    method: "lock_closed",
    normalPosition: "",
    isolatedPosition: "",
    action: "",
    restoreAction: "",
    device: "",
    proof: "meter",
    drawingReference: "",
    removeOrder: null,
    verificationMethod: "",
  };
}

function emptyStep(phase: "apply" | "remove", order: number): LototoSequenceStep {
  return {
    phase,
    sequenceOrder: order,
    title: "",
    action: "",
    infoText: "",
    verification: "",
    note: "",
    description: "",
  };
}

type FormState = {
  machineryId: string;
  workLocationId: string;
  assetId: string;
  workstationId: string;
  code: string;
  title: string;
  reviewDueOn: string;
  facility: string;
  locationText: string;
  purpose: string;
  scope: string;
  authorization: string;
  enforcement: string;
  description: string;
  note: string;
  lockoutPoints: LototoLockoutPoint[];
  sequenceSteps: LototoSequenceStep[];
  authorizedRoles: string[];
};

function dateInput(value: string | null | undefined) {
  return value ? value.slice(0, 10) : "";
}

function fromProcedure(detail: LototoProcedure): FormState {
  const version = detail.draftVersion ?? detail.publishedVersion;
  return {
    machineryId: detail.machineryId ?? "",
    workLocationId: detail.workLocationId ?? "",
    assetId: detail.assetId || detail.machineryId || "",
    workstationId: detail.workstationId ?? "",
    code: detail.code,
    title: detail.title,
    reviewDueOn: dateInput(detail.reviewDueOn),
    facility: version?.facility ?? "",
    locationText: version?.locationText ?? "",
    purpose: version?.purpose ?? "",
    scope: version?.scope ?? "",
    authorization: version?.authorization ?? "",
    enforcement: version?.enforcement ?? "",
    description: version?.description ?? "",
    note: version?.note ?? "",
    lockoutPoints: version?.lockoutPoints.length
      ? version.lockoutPoints.map((point) => ({
          ...point,
          proof: point.proof || proofsForEnergy(point.energyType)[0]?.value || "visual",
          method: point.method || "lock_closed",
          verificationMethod: point.verificationMethod ?? "",
        }))
      : [emptyPoint(1)],
    sequenceSteps: version?.sequenceSteps?.length ? version.sequenceSteps : [],
    authorizedRoles: version?.authorizedRoles ?? [],
  };
}

function payloadOf(form: FormState): LototoProcedurePayload {
  return {
    // Always send place fields so clearing the dropdown unlinks on save.
    assetId: form.assetId || null,
    workLocationId: form.assetId ? null : form.workLocationId || null,
    machineryId: form.assetId || form.workLocationId ? null : form.machineryId || null,
    workstationId: form.workstationId || undefined,
    code: form.code.trim(),
    title: form.title.trim(),
    reviewDueOn: form.reviewDueOn || null,
    facility: form.facility.trim() || undefined,
    locationText: form.locationText.trim() || undefined,
    purpose: form.purpose.trim() || undefined,
    scope: form.scope.trim() || undefined,
    authorization: form.authorization.trim() || undefined,
    enforcement: form.enforcement.trim() || undefined,
    description: form.description.trim() || undefined,
    note: form.note.trim() || undefined,
    lockoutPoints: form.lockoutPoints
      .filter((point) => point.pointCode.trim())
      .map((point, index) => ({
        sortOrder: index + 1,
        pointCode: point.pointCode.trim(),
        energyType: point.energyType,
        energyOtherText: point.energyType === "other" ? point.energyOtherText?.trim() || undefined : undefined,
        magnitude: point.magnitude?.trim() || undefined,
        locationText: point.locationText?.trim() || undefined,
        method: point.method || undefined,
        normalPosition: point.normalPosition?.trim() || undefined,
        isolatedPosition: point.isolatedPosition?.trim() || undefined,
        action: point.action?.trim() || undefined,
        restoreAction: point.restoreAction?.trim() || undefined,
        device: point.device?.trim() || undefined,
        proof: point.proof || undefined,
        drawingReference: point.drawingReference?.trim() || undefined,
        removeOrder: point.removeOrder || undefined,
        verificationMethod: point.verificationMethod?.trim() || undefined,
      })),
    sequenceSteps: (["apply", "remove"] as const).flatMap((phase) =>
      form.sequenceSteps
        .filter((step) => step.phase === phase && step.title.trim())
        .map((step, index) => ({
          phase,
          sequenceOrder: index + 1,
          title: step.title.trim(),
          action: step.action?.trim() || undefined,
          infoText: step.infoText?.trim() || undefined,
          verification: step.verification?.trim() || undefined,
          note: step.note?.trim() || undefined,
          description: step.description?.trim() || undefined,
        })),
    ),
    authorizedRoles: form.authorizedRoles,
  };
}

export function LototoProcedureEditor({
  procedureId,
  initialMachineryId,
}: {
  procedureId?: string;
  initialMachineryId?: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const returnTemplate = searchParams.get("returnTemplate") ?? "";
  const initialWorkLocationId = searchParams.get("workLocationId") ?? "";
  const energyOptions = useEnergySourceOptions();
  const { roles } = useAuthProfile();
  const canWrite = hasAnyRole(roles, LOTOTO_LIBRARY_WRITE_ROLES);
  const canImport = !procedureId && hasAnyRole(roles, LOTOTO_PROCEDURE_IMPORT_ROLES);
  const canCreatePlace = hasAnyRole(roles, ORGANISATION_WRITE_ROLES);
  const [allowCreatePlaceOnProcedure, setAllowCreatePlaceOnProcedure] = useState(true);
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [detail, setDetail] = useState<LototoProcedure | null>(null);
  const [form, setForm] = useState<FormState>({
    machineryId: "",
    workLocationId: procedureId ? "" : initialWorkLocationId,
    assetId: initialMachineryId ?? "",
    workstationId: "",
    code: "",
    title: "",
    reviewDueOn: "",
    facility: "",
    locationText: "",
    purpose: "",
    scope: "",
    authorization: "",
    enforcement: "",
    description: "",
    note: "",
    lockoutPoints: [emptyPoint(1)],
    sequenceSteps: [],
    authorizedRoles: [],
  });
  const [error, setError] = useState<string | null>(null);
  const [reviewNotes, setReviewNotes] = useState<string | null>(null);
  const [loading, setLoading] = useState(Boolean(procedureId));
  const [saving, setSaving] = useState(false);
  const [placeDialog, setPlaceDialog] = useState<"workLocation" | "asset" | null>(null);
  const [placeDialogError, setPlaceDialogError] = useState<string | null>(null);
  const [placeDialogBusy, setPlaceDialogBusy] = useState(false);
  const [pendingLocationId, setPendingLocationId] = useState<string>("");
  const [pendingSiteId, setPendingSiteId] = useState<string>("");

  const locked = Boolean(detail && !detail.draftVersion && (detail.status === "published" || detail.status === "inactive"));
  const readOnly = !canWrite || locked;
  const placeMissing = !form.workLocationId && !form.assetId && !form.machineryId;

  async function reloadPlaces() {
    try {
      const listed = await sitesApi.list();
      const active = listed.filter((site) => site.status !== "archived");
      setSites(active);
      const [assetGroups, locationGroups] = await Promise.all([
        Promise.all(active.map((site) => placeApi.listAssets(site.id).catch(() => []))),
        Promise.all(active.map((site) => placeApi.listWorkLocations(site.id).catch(() => []))),
      ]);
      setAssets(assetGroups.flat());
      setLocations(locationGroups.flat());
      return active;
    } catch {
      setSites([]);
      setAssets([]);
      setLocations([]);
      return [] as OrgRecord[];
    }
  }

  useEffect(() => {
    void reloadPlaces();
  }, []);

  useEffect(() => {
    getLototoOptions()
      .then((opts) => setAllowCreatePlaceOnProcedure(opts.allowCreatePlaceOnProcedure !== false))
      .catch(() => setAllowCreatePlaceOnProcedure(true));
  }, []);

  useEffect(() => {
    const onFocus = () => {
      void reloadPlaces();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);

  useEffect(() => {
    if (form.workLocationId || !form.assetId) return;
    const asset = assets.find((item) => item.id === form.assetId);
    if (!asset?.workLocationId) return;
    setForm((current) => (current.workLocationId ? current : { ...current, workLocationId: asset.workLocationId }));
  }, [assets, form.assetId, form.workLocationId]);

  useEffect(() => {
    if (!procedureId) return;
    getLototoProcedure(procedureId)
      .then((row) => {
        setDetail(row);
        setForm(fromProcedure(row));
        const notes = sessionStorage.getItem(`lototo-pdf-warnings:${row.id}`);
        if (notes) {
          sessionStorage.removeItem(`lototo-pdf-warnings:${row.id}`);
          setReviewNotes(notes);
        }
      })
      .catch((err) => setError(err instanceof ApiError ? err.message : "Procedure could not be loaded."))
      .finally(() => setLoading(false));
  }, [procedureId]);

  const selectedAsset = useMemo(
    () => assets.find((item) => item.id === form.assetId),
    [assets, form.assetId],
  );
  const locationAssets = assets.filter((item) => item.workLocationId === form.workLocationId);
  const defaultSiteId = pendingSiteId || sites[0]?.id || "";
  const suggestedLocationName =
    form.locationText.trim() || form.facility.trim() || DEFAULT_WORK_LOCATION_NAME;
  const suggestedLocationCode =
    suggestedLocationName === DEFAULT_WORK_LOCATION_NAME
      ? DEFAULT_WORK_LOCATION_CODE
      : generatePlaceCode(suggestedLocationName, "LOC");
  const suggestedAssetName = form.title.trim() || form.code.trim() || "Asset";
  const suggestedAssetCode = generatePlaceCode(suggestedAssetName, "ASSET");

  function setPoint(index: number, patch: Partial<LototoLockoutPoint>) {
    setForm((current) => ({
      ...current,
      lockoutPoints: current.lockoutPoints.map((point, i) => {
        if (i !== index) return point;
        const next = { ...point, ...patch };
        if (patch.energyType && !proofsForEnergy(next.energyType).some((item) => item.value === next.proof)) {
          next.proof = proofsForEnergy(next.energyType)[0]?.value ?? "visual";
        }
        return next;
      }),
    }));
  }

  function setStep(index: number, patch: Partial<LototoSequenceStep>) {
    setForm((current) => ({
      ...current,
      sequenceSteps: current.sequenceSteps.map((step, i) => (i === index ? { ...step, ...patch } : step)),
    }));
  }

  async function save(options?: { quiet?: boolean; nextForm?: FormState }) {
    const next = options?.nextForm ?? form;
    setSaving(true);
    setError(null);
    try {
      const saved = procedureId
        ? await updateLototoProcedure(procedureId, payloadOf(next))
        : await createLototoProcedure(payloadOf(next));
      setDetail(saved);
      setForm(fromProcedure(saved));
      if (!options?.quiet) toast("Procedure saved");
      if (!procedureId) {
        const query = returnTemplate
          ? `?${new URLSearchParams({ returnTemplate, ...(initialWorkLocationId ? { workLocationId: initialWorkLocationId } : {}) }).toString()}`
          : "";
        router.replace(`/lototo/procedures/${saved.id}${query}`);
      }
      return saved;
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not save the procedure.";
      setError(msg);
      toast(msg, "error");
      return null;
    } finally {
      setSaving(false);
    }
  }

  function closePlaceDialog() {
    setPlaceDialog(null);
    setPlaceDialogError(null);
    setPlaceDialogBusy(false);
    setPendingLocationId("");
    setPendingSiteId("");
  }

  async function cancelPlaceDialog() {
    if (placeDialog === "asset" && pendingLocationId) {
      const linked: FormState = {
        ...form,
        workLocationId: pendingLocationId,
        assetId: "",
        machineryId: "",
      };
      closePlaceDialog();
      await save({ nextForm: linked });
      return;
    }
    closePlaceDialog();
    toast("Procedure kept as draft");
  }

  /** Save draft; if place is missing, offer to add work location (then optional asset) when allowed. */
  async function saveDraft() {
    setError(null);
    if (!placeMissing) {
      await save();
      return;
    }

    if (canCreatePlace && allowCreatePlaceOnProcedure) {
      const activeSites = sites.length > 0 ? sites : await reloadPlaces();
      if (activeSites.length > 0) {
        const confirmed = await confirmAction(
          "This procedure has no work location or asset in the organisation. Do you want to add them now?",
          {
            title: "Place missing",
            confirmLabel: "Add now",
            cancelLabel: "Save without place",
            intent: "warning",
          },
        );
        if (confirmed) {
          const saved = await save({ quiet: true });
          if (!saved) return;
          setPendingSiteId(activeSites[0]?.id ?? "");
          setPendingLocationId("");
          setPlaceDialogError(null);
          setPlaceDialog("workLocation");
          return;
        }
        await save();
        return;
      }
    }

    const continueWithoutPlace = await confirmAction(
      "This procedure has no work location or asset assigned. It will be saved as a draft without a place link. Publish will require a link later.",
      {
        title: "Place not assigned",
        confirmLabel: "Save without place",
        cancelLabel: "Cancel",
        intent: "warning",
      },
    );
    if (!continueWithoutPlace) return;
    await save();
  }

  async function leaveToTemplate() {
    if (!returnTemplate) return;
    if (detail?.status !== "published") {
      const ok = await confirmAction(
        "This procedure is not published. It cannot be added to the template until it is published. Return to the template?",
      );
      if (!ok) return;
    }
    const query = procedureId ? `?lototoProcedureId=${procedureId}` : "?lototoUnpublished=1";
    router.push(`/organisation/templates/${returnTemplate}/edit${query}`);
  }

  async function publish() {
    setError(null);
    if (!procedureId) {
      await saveDraft();
      return;
    }
    if (placeMissing) {
      setError("Link a work location or asset on this draft (Save draft can add one), then publish.");
      return;
    }
    setSaving(true);
    try {
      await updateLototoProcedure(procedureId, payloadOf(form));
      const published = await publishLototoProcedure(procedureId);
      setDetail(published);
      setForm(fromProcedure(published));
      toast("Procedure published");
      if (returnTemplate) {
        router.push(`/organisation/templates/${returnTemplate}/edit?lototoProcedureId=${published.id}`);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not publish.";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function submitPlaceDialog(values: {
    siteId: string;
    name: string;
    code: string;
    workLocationId?: string;
  }) {
    setPlaceDialogBusy(true);
    setPlaceDialogError(null);
    try {
      if (placeDialog === "workLocation") {
        const existingDefault =
          values.name.trim() === DEFAULT_WORK_LOCATION_NAME
            ? locations.find(
                (row) =>
                  row.siteId === values.siteId &&
                  row.status !== "archived" &&
                  (row.name === DEFAULT_WORK_LOCATION_NAME || row.code === DEFAULT_WORK_LOCATION_CODE),
              )
            : undefined;
        const location =
          existingDefault ??
          (await placeApi.createWorkLocation({
            siteId: values.siteId,
            code: values.code.trim(),
            name: values.name.trim(),
          }));
        await reloadPlaces();
        const linked: FormState = {
          ...form,
          workLocationId: location.id,
          assetId: "",
          machineryId: "",
        };
        setForm(linked);
        await save({ quiet: true, nextForm: linked });
        setPendingSiteId(values.siteId);
        setPendingLocationId(location.id);
        setPlaceDialog("asset");
        return;
      }

      if (placeDialog === "asset") {
        const workLocationId = values.workLocationId || pendingLocationId;
        if (!workLocationId) {
          setPlaceDialogError("Choose a work location for this asset.");
          return;
        }
        const asset = await placeApi.createAsset({
          code: values.code.trim(),
          name: values.name.trim(),
          workLocationId,
        });
        await reloadPlaces();
        const linked: FormState = {
          ...form,
          workLocationId,
          assetId: asset.id,
          machineryId: "",
        };
        closePlaceDialog();
        await save({ nextForm: linked });
      }
    } catch (err) {
      setPlaceDialogError(err instanceof ApiError ? err.message : "Could not save this record.");
    } finally {
      setPlaceDialogBusy(false);
    }
  }

  async function revise() {
    if (!procedureId) return;
    setSaving(true);
    setError(null);
    try {
      const next = await reviseLototoProcedure(procedureId);
      setDetail(next);
      setForm(fromProcedure(next));
      toast("Procedure revision created");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not create a revision.";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function deactivate() {
    if (!procedureId || !(await confirmAction("Deactivate this procedure? It will no longer be offered on new permits."))) return;
    setSaving(true);
    setError(null);
    try {
      const next = await deactivateLototoProcedure(procedureId);
      setDetail(next);
      setForm(fromProcedure(next));
      toast("Procedure deactivated");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not deactivate.";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function reactivate() {
    if (!procedureId) return;
    setSaving(true);
    setError(null);
    try {
      const next = await reactivateLototoProcedure(procedureId);
      setDetail(next);
      setForm(fromProcedure(next));
      toast("Procedure reactivated");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not reactivate.";
      setError(msg);
      toast(msg, "error");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!procedureId) return;
    try {
      const ok = await deleteWithAssignmentConfirm(form.title || "this procedure", (force) =>
        deleteLototoProcedure(procedureId, force).then(() => undefined),
      );
      if (!ok) return;
      toast("Procedure deleted");
      router.push("/lototo/procedures");
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Could not delete.";
      setError(msg);
      toast(msg, "error");
    }
  }

  if (loading) {
    return <p className="px-4 text-sm text-muted-foreground sm:px-8">Loading procedure…</p>;
  }

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 pb-8 sm:px-8">
      {placeDialog ? (
        <ProcedurePlaceCreateDialog
          kind={placeDialog}
          sites={sites}
          locations={locations}
          defaultSiteId={defaultSiteId}
          defaultName={placeDialog === "workLocation" ? suggestedLocationName : suggestedAssetName}
          defaultCode={placeDialog === "workLocation" ? suggestedLocationCode : suggestedAssetCode}
          workLocationId={placeDialog === "asset" ? pendingLocationId : undefined}
          busy={placeDialogBusy}
          error={placeDialogError}
          cancelLabel={placeDialog === "asset" ? "Skip asset — keep location" : "Cancel"}
          submitLabel={placeDialog === "asset" ? "Add and save draft" : "Add and continue"}
          onCancel={() => void cancelPlaceDialog()}
          onSubmit={(values) => void submitPlaceDialog(values)}
        />
      ) : null}
      <PageHeader
        title={procedureId ? form.title || "LOTOTO procedure" : "New LOTOTO procedure"}
        description="The method for one work location, or for one asset. Publishing freezes this version for jobs that use it."
        back={
          returnTemplate
            ? {
                href: `/organisation/templates/${returnTemplate}/edit`,
                label: "Template",
                onClick: (event) => {
                  event.preventDefault();
                  void leaveToTemplate();
                },
              }
            : { href: "/lototo/procedures", label: "LOTOTO procedures" }
        }
        actions={
          canWrite ? (
            <div className="flex flex-wrap gap-2">
              {detail?.status === "published" && locked ? (
                <Button type="button" onClick={() => void revise()} disabled={saving}>New revision</Button>
              ) : detail?.status !== "inactive" ? (
                <>
                  <Button type="button" variant="outline" onClick={() => void saveDraft()} disabled={saving}>Save draft</Button>
                  <Button type="button" onClick={() => void publish()} disabled={saving}>Publish</Button>
                </>
              ) : null}
              {locked && detail?.status === "published" ? (
                <Button type="button" variant="outline" onClick={() => void deactivate()} disabled={saving}>Deactivate</Button>
              ) : null}
              {detail?.status === "inactive" ? (
                <Button type="button" onClick={() => void reactivate()} disabled={saving}>Reactivate</Button>
              ) : null}
              {procedureId && (detail?.status === "draft" || detail?.status === "inactive") ? (
                <Button type="button" variant="outline" onClick={() => void remove()}>Delete</Button>
              ) : null}
            </div>
          ) : null
        }
      />

      {error ? <p role="alert" className="whitespace-pre-wrap text-sm text-destructive">{error}</p> : null}
      {reviewNotes || (placeMissing && !locked) ? (
        <section role="status" className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
          <p className="font-medium">Fix these on the draft</p>
          {placeMissing ? (
            <p className="mt-2">Work location or asset is not linked. Select one below, or add it when you save the draft.</p>
          ) : null}
          {reviewNotes ? <p className="mt-2 whitespace-pre-wrap">{reviewNotes}</p> : null}
        </section>
      ) : null}
      {detail?.publishedVersion ? (
        <p className="text-sm text-muted-foreground">
          Published v{detail.publishedVersion.versionNumber}
          {detail.draftVersion ? ` · editing draft v${detail.draftVersion.versionNumber}` : ""}
          {detail.reviewDueOn ? ` · review ${dateInput(detail.reviewDueOn)}` : ""}
        </p>
      ) : null}

      {canImport ? (
        <>
          <ProcedureExcelImport />
          <ProcedurePdfImport />
        </>
      ) : null}
      <section className="grid gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2">
        <h2 className="text-sm font-semibold sm:col-span-2">Procedure</h2>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Procedure ID</span>
          <input className={FIELD} value={form.code} disabled={readOnly} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="Procedure ID, e.g. A-1107-MXZ01" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Title</span>
          <input className={FIELD} value={form.title} disabled={readOnly} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Title of the procedure, e.g. Bucket elevator lockout" />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Work location</span>
          <AppSelect
            className={FIELD}
            value={form.workLocationId}
            disabled={readOnly}
            onChange={(e) => {
              const workLocationId = e.target.value;
              const stillThere = assets.some((item) => item.id === form.assetId && item.workLocationId === workLocationId);
              setForm({ ...form, workLocationId, assetId: stillThere ? form.assetId : "" });
            }}
          >
            <option value="">Select a work location</option>
            {locations.map((item) => (
              <option key={item.id} value={item.id}>{item.pathText || item.name}</option>
            ))}
          </AppSelect>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Asset</span>
          <AppSelect
            className={FIELD}
            value={form.assetId}
            disabled={readOnly || !form.workLocationId}
            onChange={(e) => setForm({ ...form, assetId: e.target.value })}
          >
            <option value="">{form.workLocationId ? "None — this procedure is for the location" : "Select a work location first"}</option>
            {locationAssets.map((item) => (
              <option key={item.id} value={item.id}>{item.code} — {item.name}</option>
            ))}
          </AppSelect>
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Review due</span>
          <input className={FIELD} type="date" value={form.reviewDueOn} disabled={readOnly} onChange={(e) => setForm({ ...form, reviewDueOn: e.target.value })} />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Facility</span>
          <input
            className={FIELD}
            disabled={readOnly}
            value={form.facility}
            onChange={(e) => setForm({ ...form, facility: e.target.value })}
            placeholder="Plant, site or process line, e.g. Packaging plant"
          />
        </label>
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Location text</span>
          <input
            className={FIELD}
            disabled={readOnly}
            value={form.locationText}
            onChange={(e) => setForm({ ...form, locationText: e.target.value })}
            placeholder="Where the work is, e.g. Production Tower 8th Floor"
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Description</span>
          <textarea
            className={`${FIELD} min-h-16`}
            disabled={readOnly}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
            placeholder="Equipment or isolation boundary, e.g. Bucket elevator drive and inlet"
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Purpose</span>
          <textarea
            className={`${FIELD} min-h-20`}
            disabled={readOnly}
            value={form.purpose}
            onChange={(e) => setForm({ ...form, purpose: e.target.value })}
            placeholder="Why this isolation exists, e.g. safe maintenance on this equipment"
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Scope</span>
          <textarea
            className={`${FIELD} min-h-20`}
            disabled={readOnly}
            value={form.scope}
            onChange={(e) => setForm({ ...form, scope: e.target.value })}
            placeholder="What this procedure covers and what it does not, e.g. drive motor and inlet chute"
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Authorization</span>
          <textarea
            className={`${FIELD} min-h-20`}
            disabled={readOnly}
            value={form.authorization}
            onChange={(e) => setForm({ ...form, authorization: e.target.value })}
            placeholder="Who may authorize and apply this isolation, e.g. authorised isolator"
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Enforcement</span>
          <textarea
            className={`${FIELD} min-h-16`}
            disabled={readOnly}
            value={form.enforcement}
            onChange={(e) => setForm({ ...form, enforcement: e.target.value })}
            placeholder="What happens if this procedure is not followed, e.g. work stops"
          />
        </label>
        <label className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Note</span>
          <textarea className={`${FIELD} min-h-20`} disabled={readOnly} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} placeholder={selectedAsset ? `Notes for ${selectedAsset.code} ${selectedAsset.name}` : "Prerequisites or warnings, e.g. confirm the line is depressurised"} />
        </label>
      </section>

      <section className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Isolation points</h2>
          {readOnly ? null : (
            <Button type="button" variant="outline" size="sm" onClick={() => setForm((current) => ({ ...current, lockoutPoints: [...current.lockoutPoints, emptyPoint(current.lockoutPoints.length + 1)] }))}>
              <Plus className="size-4" /> Add point
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">Each device is isolated and restored from this card. Leave restore order blank to restore in reverse.</p>
        {form.lockoutPoints.map((point, index) => {
          const proofs = proofsForEnergy(point.energyType);
          return (
            <div key={point.id ?? index} className="grid gap-3 rounded-lg border border-border p-3 sm:grid-cols-2">
              <div className="flex items-center justify-between sm:col-span-2">
                <span className="text-xs font-medium text-muted-foreground">Point {index + 1}</span>
                {readOnly ? null : (
                  <button type="button" className="text-muted-foreground" aria-label="Remove point" onClick={() => setForm((current) => ({ ...current, lockoutPoints: current.lockoutPoints.filter((_, i) => i !== index) }))}>
                    <Trash2 className="size-4" />
                  </button>
                )}
              </div>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Point code</span>
                <input className={FIELD} disabled={readOnly} value={point.pointCode} onChange={(e) => setPoint(index, { pointCode: e.target.value })} placeholder="Point code, e.g. E-1" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Device</span>
                <input className={FIELD} disabled={readOnly} value={point.device ?? ""} onChange={(e) => setPoint(index, { device: e.target.value })} placeholder="Device to isolate, e.g. breaker, valve, or flange" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Energy</span>
                <AppSelect className={FIELD} disabled={readOnly} value={point.energyType} onChange={(e) => setPoint(index, { energyType: e.target.value })}>
                  {energySourceChoices(energyOptions, point.energyType).map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </AppSelect>
              </label>
              {point.energyType === "other" ? (
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Other energy</span>
                  <input className={FIELD} disabled={readOnly} value={point.energyOtherText ?? ""} onChange={(e) => setPoint(index, { energyOtherText: e.target.value })} placeholder="Name of the other energy, e.g. Steam" />
                </label>
              ) : null}
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Energy level</span>
                <input className={FIELD} disabled={readOnly} value={point.magnitude ?? ""} placeholder={energyLevelHint(point.energyType)} onChange={(e) => setPoint(index, { magnitude: e.target.value })} />
              </label>
              <label className="grid gap-1 text-sm sm:col-span-2">
                <span className="font-medium">Place</span>
                <input className={FIELD} disabled={readOnly} value={point.locationText ?? ""} onChange={(e) => setPoint(index, { locationText: e.target.value })} placeholder="Where the device is, e.g. MCC-2, panel A" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Method</span>
                <AppSelect className={FIELD} disabled={readOnly} value={point.method ?? ""} onChange={(e) => setPoint(index, { method: e.target.value })}>
                  {ISOLATION_METHODS.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </AppSelect>
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Proof</span>
                <AppSelect className={FIELD} disabled={readOnly} value={point.proof ?? ""} onChange={(e) => setPoint(index, { proof: e.target.value })}>
                  {proofs.map((opt) => (
                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                  ))}
                </AppSelect>
              </label>
              <label className="grid gap-1 text-sm sm:col-span-2">
                <span className="font-medium">Verification method</span>
                <textarea
                  className={`${FIELD} min-h-16`}
                  disabled={readOnly}
                  value={point.verificationMethod ?? ""}
                  onChange={(e) => setPoint(index, { verificationMethod: e.target.value })}
                  placeholder="How to prove zero energy, e.g. meter Live-Dead-Live, then try-start"
                />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Normal position</span>
                <input className={FIELD} disabled={readOnly} value={point.normalPosition ?? ""} onChange={(e) => setPoint(index, { normalPosition: e.target.value })} placeholder="Position before isolation, e.g. On, open, or running" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Isolated position</span>
                <input className={FIELD} disabled={readOnly} value={point.isolatedPosition ?? ""} onChange={(e) => setPoint(index, { isolatedPosition: e.target.value })} placeholder="Position after isolation, e.g. Off, closed, or removed" />
              </label>
              <label className="grid gap-1 text-sm sm:col-span-2">
                <span className="font-medium">How to isolate</span>
                <textarea className={`${FIELD} min-h-16`} disabled={readOnly} value={point.action ?? ""} onChange={(e) => setPoint(index, { action: e.target.value })} placeholder="Steps to isolate, e.g. Open the breaker and apply lock" />
              </label>
              <label className="grid gap-1 text-sm sm:col-span-2">
                <span className="font-medium">How to restore</span>
                <textarea className={`${FIELD} min-h-16`} disabled={readOnly} value={point.restoreAction ?? ""} onChange={(e) => setPoint(index, { restoreAction: e.target.value })} placeholder="Steps to restore, e.g. Remove lock and close the breaker" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Drawing reference</span>
                <input className={FIELD} disabled={readOnly} value={point.drawingReference ?? ""} onChange={(e) => setPoint(index, { drawingReference: e.target.value })} placeholder="Drawing number, e.g. EL-204" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Restore order</span>
                <input
                  className={FIELD}
                  type="number"
                  min={1}
                  disabled={readOnly}
                  value={point.removeOrder ?? ""}
                  placeholder="Restore sequence number, e.g. 1. Blank restores in reverse"
                  onChange={(e) => setPoint(index, { removeOrder: e.target.value ? Number(e.target.value) : null })}
                />
              </label>
              <div className="grid gap-2 sm:col-span-2">
                <span className="text-xs text-muted-foreground">Info photo (optional)</span>
                {point.photo?.url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={point.photo.url} alt="" className="max-h-40 w-fit rounded-md border border-border object-contain" />
                ) : null}
                {readOnly ? null : point.id && procedureId ? (
                  <div className="flex flex-wrap gap-2">
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(event) => {
                        const file = event.target.files?.[0];
                        event.target.value = "";
                        if (!file) return;
                        void uploadLototoPointPhoto(procedureId, point.id!, file)
                          .then((saved) => {
                            setDetail(saved);
                            setForm(fromProcedure(saved));
                          })
                          .catch((err) => setError(err instanceof ApiError ? err.message : "Photo could not be saved."));
                      }}
                    />
                    {point.photo ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          void removeLototoPointPhoto(procedureId, point.id!)
                            .then((saved) => {
                              setDetail(saved);
                              setForm(fromProcedure(saved));
                            })
                            .catch((err) => setError(err instanceof ApiError ? err.message : "Photo could not be removed."))
                        }
                      >
                        Remove photo
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">Save the procedure first to attach a photo.</p>
                )}
              </div>
            </div>
          );
        })}
      </section>

      <section className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold">Sequence steps</h2>
            <p className="text-xs text-muted-foreground">
              Ordered apply and remove guidance shown on the isolation job. Recommended: at least one apply and one remove step.
            </p>
          </div>
          {readOnly ? null : (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    sequenceSteps: [
                      ...current.sequenceSteps,
                      emptyStep(
                        "apply",
                        current.sequenceSteps.filter((step) => step.phase === "apply").length + 1,
                      ),
                    ],
                  }))
                }
              >
                <Plus className="size-4" /> Apply step
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setForm((current) => ({
                    ...current,
                    sequenceSteps: [
                      ...current.sequenceSteps,
                      emptyStep(
                        "remove",
                        current.sequenceSteps.filter((step) => step.phase === "remove").length + 1,
                      ),
                    ],
                  }))
                }
              >
                <Plus className="size-4" /> Remove step
              </Button>
            </div>
          )}
        </div>
        {form.sequenceSteps.length === 0 ? (
          <p className="text-sm text-muted-foreground">No sequence steps yet. Points alone are enough; add steps when the crew needs ordered guidance.</p>
        ) : null}
        {form.sequenceSteps.map((step, index) => (
          <div key={`${step.phase}-${step.id ?? index}`} className="grid gap-3 rounded-lg border border-border p-4 sm:grid-cols-2">
            <div className="flex items-center justify-between gap-2 sm:col-span-2">
              <p className="text-sm font-medium">
                {step.phase === "apply" ? "Apply" : "Remove"} · step {step.sequenceOrder}
              </p>
              {readOnly ? null : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    setForm((current) => ({
                      ...current,
                      sequenceSteps: current.sequenceSteps.filter((_, i) => i !== index),
                    }))
                  }
                >
                  <Trash2 className="size-4" />
                </Button>
              )}
            </div>
            <label className="grid gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Title</span>
              <input className={FIELD} disabled={readOnly} value={step.title} onChange={(e) => setStep(index, { title: e.target.value })} placeholder="Title of this step, e.g. Apply personal lock" />
            </label>
            <label className="grid gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Info text</span>
              <textarea
                className={`${FIELD} min-h-16`}
                disabled={readOnly}
                value={step.infoText ?? ""}
                onChange={(e) => setStep(index, { infoText: e.target.value })}
                placeholder="What the crew should know at this step, e.g. confirm zero energy first"
              />
            </label>
            <label className="grid gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Action</span>
              <textarea className={`${FIELD} min-h-16`} disabled={readOnly} value={step.action ?? ""} onChange={(e) => setStep(index, { action: e.target.value })} placeholder="What the crew does, e.g. Apply lock and tag" />
            </label>
            <label className="grid gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Verification</span>
              <textarea
                className={`${FIELD} min-h-16`}
                disabled={readOnly}
                value={step.verification ?? ""}
                onChange={(e) => setStep(index, { verification: e.target.value })}
                placeholder="How the crew confirms this step is complete, e.g. try-start fails"
              />
            </label>
            <label className="grid gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Description</span>
              <textarea
                className={`${FIELD} min-h-16`}
                disabled={readOnly}
                value={step.description ?? ""}
                onChange={(e) => setStep(index, { description: e.target.value })}
                placeholder="Longer step description if needed, e.g. who stands by"
              />
            </label>
            <label className="grid gap-1 text-sm sm:col-span-2">
              <span className="font-medium">Note</span>
              <input className={FIELD} disabled={readOnly} value={step.note ?? ""} onChange={(e) => setStep(index, { note: e.target.value })} placeholder="Extra note for this step, e.g. spare lock in the cabinet" />
            </label>
            <div className="grid gap-2 sm:col-span-2">
              <span className="text-xs text-muted-foreground">Info photo (optional)</span>
              {step.photo?.url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={step.photo.url} alt="" className="max-h-40 w-fit rounded-md border border-border object-contain" />
              ) : null}
              {readOnly ? null : step.id && procedureId ? (
                <div className="flex flex-wrap gap-2">
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      event.target.value = "";
                      if (!file) return;
                      void uploadLototoStepPhoto(procedureId, step.id!, file)
                        .then((saved) => {
                          setDetail(saved);
                          setForm(fromProcedure(saved));
                        })
                        .catch((err) => setError(err instanceof ApiError ? err.message : "Photo could not be saved."));
                    }}
                  />
                  {step.photo ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        void removeLototoStepPhoto(procedureId, step.id!)
                          .then((saved) => {
                            setDetail(saved);
                            setForm(fromProcedure(saved));
                          })
                          .catch((err) => setError(err instanceof ApiError ? err.message : "Photo could not be removed."))
                      }
                    >
                      Remove photo
                    </Button>
                  ) : null}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">Save the procedure first to attach a photo.</p>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="grid gap-3 rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold">Who may do this</h2>
        <div className="flex flex-wrap gap-3">
          {ROLE_OPTIONS.map((opt) => (
            <label key={opt.value} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                disabled={readOnly}
                checked={form.authorizedRoles.includes(opt.value)}
                onChange={(e) =>
                  setForm((current) => ({
                    ...current,
                    authorizedRoles: e.target.checked
                      ? [...current.authorizedRoles, opt.value]
                      : current.authorizedRoles.filter((role) => role !== opt.value),
                  }))
                }
              />
              {opt.label}
            </label>
          ))}
        </div>
      </section>

      {procedureId && detail?.status === "published" ? (
        <ProcedureInspectionPanel
          procedureId={procedureId}
          reviewDueOn={detail.reviewDueOn}
          inspections={detail.inspections ?? []}
          canWrite={canWrite}
          onSaved={(saved) => {
            setDetail(saved);
            setForm(fromProcedure(saved));
          }}
          onError={setError}
        />
      ) : null}
    </main>
  );
}

function ProcedureInspectionPanel({
  procedureId,
  reviewDueOn,
  inspections,
  canWrite,
  onSaved,
  onError,
}: {
  procedureId: string;
  reviewDueOn?: string | null;
  inspections: NonNullable<LototoProcedure["inspections"]>;
  canWrite: boolean;
  onSaved: (saved: LototoProcedure) => void;
  onError: (message: string | null) => void;
}) {
  const [result, setResult] = useState<"pass" | "needs_revision">("pass");
  const [employeesObserved, setEmployeesObserved] = useState("");
  const [notes, setNotes] = useState("");
  const [nextDueOn, setNextDueOn] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <section className="grid gap-3 rounded-xl border border-border bg-card p-5">
      <div>
        <h2 className="text-sm font-semibold">Periodic inspection</h2>
        <p className="text-xs text-muted-foreground">
          OSHA-style annual check of this energy-control procedure.
          {reviewDueOn ? ` Review due ${reviewDueOn.slice(0, 10)}.` : ""}
        </p>
      </div>
      {inspections.length > 0 ? (
        <ul className="grid gap-1 text-sm">
          {inspections.slice(0, 5).map((row) => (
            <li key={row.id}>
              {row.inspectedAt.slice(0, 10)} · {row.result}
              {row.employeesObserved ? ` · ${row.employeesObserved}` : ""}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No inspections recorded yet.</p>
      )}
      {canWrite ? (
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            onError(null);
            void recordLototoProcedureInspection(procedureId, {
              result,
              employeesObserved: employeesObserved.trim() || undefined,
              notes: notes.trim() || undefined,
              nextDueOn: nextDueOn || undefined,
            })
              .then(onSaved)
              .catch((err) => onError(err instanceof ApiError ? err.message : "Inspection could not be saved."))
              .finally(() => setBusy(false));
          }}
        >
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Result</span>
            <select className={FIELD} value={result} onChange={(e) => setResult(e.target.value as "pass" | "needs_revision")}>
              <option value="pass">Pass / certify</option>
              <option value="needs_revision">Needs revision</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Next due</span>
            <input className={FIELD} type="date" value={nextDueOn} onChange={(e) => setNextDueOn(e.target.value)} />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            <span className="font-medium">Employees observed</span>
            <input className={FIELD} value={employeesObserved} onChange={(e) => setEmployeesObserved(e.target.value)} placeholder="Who was observed, e.g. night shift isolators" />
          </label>
          <label className="grid gap-1 text-sm sm:col-span-2">
            <span className="font-medium">Notes</span>
            <textarea className={`${FIELD} min-h-16`} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was seen during the review" />
          </label>
          <div className="sm:col-span-2">
            <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record inspection"}</Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
