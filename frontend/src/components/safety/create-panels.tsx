"use client";
import { VerificationEvidenceCapture } from "@/components/common/verification-evidence-capture";
import { AppSelect } from "@/components/ui/select";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SegmentedToggle } from "@/components/ui/toggle-group";
import { ApiError } from "@/lib/api";
import { INCIDENT_TYPES, PRIORITIES } from "@/lib/analytics/labels";
import { createIncident, uploadIncidentEvidence } from "@/lib/incidents/api";
import type { Incident, IncidentPriority, IncidentType } from "@/lib/incidents/types";
import {
  validateIncidentReport,
  type IncidentReportFieldErrors,
  type IncidentReportFormValues,
} from "@/lib/incidents/validation";
import { createLototoPlan } from "@/lib/lototo/api";
import { sitesApi } from "@/lib/organisation/api";
import type { OrgRecord } from "@/lib/organisation/types";
import { placeApi, type AssetRecord, type WorkLocationRecord } from "@/lib/place/api";
import { listPermits } from "@/lib/permit/api";
import type { PermitRecord } from "@/lib/permit/types";

/** Same field look as the organisation "Add" forms. */
const FIELD =
  "w-full min-w-0 rounded-lg border border-border bg-background px-3 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive";

function Field({
  label,
  htmlFor,
  optional,
  wide,
  error,
  children,
}: {
  label: string;
  htmlFor?: string;
  optional?: boolean;
  wide?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  const errorId = htmlFor ? `${htmlFor}-error` : undefined;
  return (
    <div className={`grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1.5 text-sm ${wide ? "sm:col-span-2" : ""}`}>
      <label htmlFor={htmlFor} className="font-medium">
        {label}
        {optional ? <span className="font-normal text-muted-foreground"> (optional)</span> : <span className="text-destructive"> *</span>}
      </label>
      {children}
      {error ? (
        <p id={errorId} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function Panel({ title, error, onSubmit, children }: { title: string; error: string | null; onSubmit: (e: React.FormEvent) => void; children: React.ReactNode }) {
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, []);
  return (
    <form ref={ref} onSubmit={onSubmit} noValidate className="reveal-in grid scroll-mt-48 grid-cols-[minmax(0,1fr)] gap-4 rounded-xl border border-border bg-card p-5 shadow-(--shadow-lg) sm:grid-cols-2">
      <h2 className="font-heading text-lg font-semibold sm:col-span-2">{title}</h2>
      {error ? (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive sm:col-span-2">
          {error}
        </p>
      ) : null}
      {children}
    </form>
  );
}

/** "New LOTOTO plan" opened in place on the LOTOTO page. After creating, the plan opens so its steps can be added. */
export function LototoPlanCreatePanel({ initialMachineryId, onClose }: { initialMachineryId?: string; onClose: () => void }) {
  const router = useRouter();
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [siteId, setSiteId] = useState("");
  const [workLocationId, setWorkLocationId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assetId, setAssetId] = useState(initialMachineryId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    sitesApi.list().then((rows) => setSites(rows.filter((row) => row.status !== "archived"))).catch((err) => setError(err instanceof ApiError ? err.message : "Sites could not be loaded."));
  }, []);

  useEffect(() => {
    if (!siteId) {
      setLocations([]);
      setAssets([]);
      return;
    }
    Promise.all([
      placeApi.listWorkLocations(siteId),
      placeApi.listAssets(siteId, workLocationId || undefined),
    ]).then(([locationRows, assetRows]) => {
      setLocations(locationRows);
      setAssets(assetRows);
    }).catch(() => {
      setLocations([]);
      setAssets([]);
    });
  }, [siteId, workLocationId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const plan = await createLototoPlan({
        assetId,
        title: title.trim(),
        description: description.trim() || undefined,
      });
      router.push(`/lototo/plans/${plan.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The plan could not be created. Try again.");
      setSubmitting(false);
    }
  }

  return (
    <Panel title="New LOTOTO plan" error={error} onSubmit={submit}>
      <Field label="Title" wide>
        <input required autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Title of the plan, e.g. Compressor isolation plan" className={`h-10 ${FIELD}`} />
      </Field>
      <Field label="Site">
        <AppSelect required value={siteId} onChange={(e) => { setSiteId(e.target.value); setWorkLocationId(""); setAssetId(""); }} className={`h-10 ${FIELD}`}>
          <option value="">Select site</option>
          {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
        </AppSelect>
      </Field>
      <Field label="Work location" optional>
        <AppSelect value={workLocationId} onChange={(e) => { setWorkLocationId(e.target.value); setAssetId(""); }} className={`h-10 ${FIELD}`}>
          <option value="">Whole site</option>
          {locations.map((row) => <option key={row.id} value={row.id}>{row.pathText || row.name}</option>)}
        </AppSelect>
      </Field>
      <Field label="Asset" wide>
        <AppSelect required value={assetId} onChange={(e) => setAssetId(e.target.value)} className={`h-10 ${FIELD}`}>
          <option value="">{assets.length === 0 ? "No assets here yet" : "Select asset"}</option>
          {assets.map((asset) => <option key={asset.id} value={asset.id}>{asset.code} — {asset.name}</option>)}
        </AppSelect>
      </Field>
      <Field label="Description" optional wide>
        <textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} className={`py-2 ${FIELD}`} placeholder="What this plan covers" />
      </Field>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={submitting}>
          {submitting ? "Creating…" : "Create plan and add steps"}
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Panel>
  );
}

/** "Report incident" opened in place on the Incidents page. The new report appears in the list below. */
export function IncidentReportPanel({ initialPermitId, onCreated, onClose }: { initialPermitId?: string; onCreated: (incident: Incident, submitted: boolean) => void; onClose: () => void }) {
  const [permits, setPermits] = useState<PermitRecord[]>([]);
  const [incidentType, setIncidentType] = useState<IncidentType>("near_miss");
  const [priority, setPriority] = useState<IncidentPriority>("medium");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [locationDescription, setLocationDescription] = useState("");
  const [sites, setSites] = useState<OrgRecord[]>([]);
  const [locations, setLocations] = useState<WorkLocationRecord[]>([]);
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [siteId, setSiteId] = useState("");
  const [workLocationId, setWorkLocationId] = useState("");
  const [assetIds, setAssetIds] = useState<string[]>([]);
  // Local wall-clock time for the datetime-local input.
  const [occurredAt, setOccurredAt] = useState(() => {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  });
  const [permitId, setPermitId] = useState(initialPermitId ?? "");
  const [incidentEvidence, setIncidentEvidence] = useState<File | null>(null);
  const [createdIncident, setCreatedIncident] = useState<Incident | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<IncidentReportFieldErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const asDraft = useRef(false);

  function clearFieldError(field: keyof IncidentReportFormValues) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  useEffect(() => {
    listPermits().then(setPermits, () => setPermits([]));
    sitesApi.list().then((rows) => setSites(rows.filter((row) => row.status !== "archived"))).catch(() => setSites([]));
  }, []);

  useEffect(() => {
    if (!siteId) {
      setLocations([]);
      setAssets([]);
      return;
    }
    Promise.all([
      placeApi.listWorkLocations(siteId),
      placeApi.listAssets(siteId, workLocationId || undefined),
    ]).then(([locationRows, assetRows]) => {
      setLocations(locationRows);
      setAssets(assetRows);
    }).catch(() => {
      setLocations([]);
      setAssets([]);
    });
  }, [siteId, workLocationId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const submit = !asDraft.current;
    setError(null);

    const validationErrors = validateIncidentReport(
      {
        title,
        description,
        siteId,
        workLocationId,
        occurredAt,
      },
      submit,
    );

    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    try {
      const incident =
        createdIncident ??
        (await createIncident({
          incidentType,
          priority,
          title: title.trim(),
          description: description.trim(),
          locationDescription: locationDescription.trim() || undefined,
          siteId: siteId || undefined,
          workLocationId: workLocationId || undefined,
          assetIds: assetIds.length ? assetIds : undefined,
          occurredAt: new Date(occurredAt).toISOString(),
          permitIds: permitId ? [permitId] : undefined,
          submit,
        }));
      setCreatedIncident(incident);

      if (incidentEvidence) {
        try {
          await uploadIncidentEvidence(incident.id, incidentEvidence, "Initial incident evidence");
          setIncidentEvidence(null);
        } catch (uploadErr) {
          const msg = uploadErr instanceof ApiError ? uploadErr.message : "Failed to upload incident evidence";
          setError(msg);
          setSubmitting(false);
          return;
        }
      }
      onCreated(incident, submit);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The report could not be saved. Try again.");
      setSubmitting(false);
    }
  }

  return (
    <Panel title="Report an incident" error={error} onSubmit={submit}>
      <div className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">What happened</span>
        <SegmentedToggle
          label="Incident type"
          value={incidentType}
          onChange={setIncidentType}
          options={(Object.keys(INCIDENT_TYPES) as IncidentType[]).map((key) => ({ value: key, label: INCIDENT_TYPES[key].label }))}
          className="max-w-full self-start overflow-x-auto"
        />
      </div>
      <div className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">Severity</span>
        <SegmentedToggle
          label="Severity"
          value={priority}
          onChange={setPriority}
          options={PRIORITIES.map((p) => ({ value: p.key as IncidentPriority, label: p.label }))}
          className="max-w-full self-start overflow-x-auto"
        />
      </div>
      <Field label="Title" htmlFor="incident-title" wide error={fieldErrors.title}>
        <input
          id="incident-title"
          required
          autoFocus
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            clearFieldError("title");
          }}
          placeholder="Title of the incident, e.g. Dropped tool from scaffold"
          aria-invalid={Boolean(fieldErrors.title)}
          aria-describedby={fieldErrors.title ? "incident-title-error" : undefined}
          className={`h-10 ${FIELD}`}
        />
      </Field>
      <Field label="Description" htmlFor="incident-description" wide error={fieldErrors.description}>
        <textarea
          id="incident-description"
          required
          rows={4}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            clearFieldError("description");
          }}
          aria-invalid={Boolean(fieldErrors.description)}
          aria-describedby={fieldErrors.description ? "incident-description-error" : undefined}
          placeholder="What happened, where, and who was involved"
          className={`py-2 ${FIELD}`}
        />
      </Field>
      <Field label="Site" htmlFor="incident-site" error={fieldErrors.siteId}>
        <AppSelect
          id="incident-site"
          required
          value={siteId}
          onChange={(e) => {
            setSiteId(e.target.value);
            setWorkLocationId("");
            setAssetIds([]);
            clearFieldError("siteId");
          }}
          aria-invalid={Boolean(fieldErrors.siteId)}
          aria-describedby={fieldErrors.siteId ? "incident-site-error" : undefined}
          className={`h-10 ${FIELD}`}
        >
          <option value="">Select site</option>
          {sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
        </AppSelect>
      </Field>
      <Field label="Work location" htmlFor="incident-work-location" error={fieldErrors.workLocationId}>
        <AppSelect
          id="incident-work-location"
          required
          value={workLocationId}
          onChange={(e) => {
            setWorkLocationId(e.target.value);
            setAssetIds([]);
            clearFieldError("workLocationId");
          }}
          aria-invalid={Boolean(fieldErrors.workLocationId)}
          aria-describedby={fieldErrors.workLocationId ? "incident-work-location-error" : undefined}
          className={`h-10 ${FIELD}`}
        >
          <option value="">Select work location</option>
          {locations.map((row) => <option key={row.id} value={row.id}>{row.pathText || row.name}</option>)}
        </AppSelect>
      </Field>
      <Field label="Exact spot" optional wide>
        <input value={locationDescription} onChange={(e) => setLocationDescription(e.target.value)} placeholder="Where it happened, e.g. North walkway" className={`h-10 ${FIELD}`} />
      </Field>
      {assets.length ? (
        <div className="grid gap-1 text-sm sm:col-span-2">
          <span className="font-medium">Assets <span className="font-normal text-muted-foreground">(optional)</span></span>
          {assets.map((asset) => (
            <label key={asset.id} className="flex min-h-10 items-center gap-2">
              <input
                type="checkbox"
                checked={assetIds.includes(asset.id)}
                onChange={() => setAssetIds((current) => current.includes(asset.id) ? current.filter((id) => id !== asset.id) : [...current, asset.id])}
              />
              {asset.code} — {asset.name}
            </label>
          ))}
        </div>
      ) : null}
      <Field label="When" htmlFor="incident-occurred-at" error={fieldErrors.occurredAt}>
        <input
          id="incident-occurred-at"
          required
          type="datetime-local"
          value={occurredAt}
          onChange={(e) => {
            setOccurredAt(e.target.value);
            clearFieldError("occurredAt");
          }}
          aria-invalid={Boolean(fieldErrors.occurredAt)}
          aria-describedby={fieldErrors.occurredAt ? "incident-occurred-at-error" : undefined}
          className={`h-10 ${FIELD}`}
        />
      </Field>
      <Field label="Linked permit" optional wide>
        <AppSelect value={permitId} onChange={(e) => setPermitId(e.target.value)} className={`h-10 ${FIELD}`}>
          <option value="">None</option>
          {permits.map((permit) => (
            <option key={permit.id} value={permit.id}>
              {permit.reference ? `${permit.reference}  ` : ""}
              {permit.title}
            </option>
          ))}
        </AppSelect>
      </Field>
      <div className="sm:col-span-2">
        <VerificationEvidenceCapture
          visible={true}
          label="Initial incident evidence (photo / report)"
          file={incidentEvidence}
          onFileChange={setIncidentEvidence}
          disabled={submitting}
        />
      </div>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button type="submit" disabled={submitting} onClick={() => (asDraft.current = false)}>
          {submitting ? "Saving…" : "Submit report"}
        </Button>
        <Button type="submit" variant="outline" disabled={submitting} onClick={() => (asDraft.current = true)}>
          Save as draft
        </Button>
        <Button type="button" variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </Panel>
  );
}
