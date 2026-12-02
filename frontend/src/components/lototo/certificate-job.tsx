"use client";

import { useEffect, useRef, useState } from "react";
import { FileText } from "lucide-react";
import { PageHeader } from "@/components/layout/page-header";
import { CertificateCustody } from "@/components/lototo/certificate-custody";
import { IsolationPrint, IsolationPrintButtons } from "@/components/lototo/certificate-print";
import { PersonalLocks } from "@/components/lototo/personal-locks";
import { PermitReportDialog, downloadPermitReport } from "@/components/permit/permit-report-dialog";
import { ErrorNote } from "@/components/safety/record-list";
import { Button } from "@/components/ui/button";
import { SegmentedToggle } from "@/components/ui/toggle-group";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import { ENERGY_SOURCE_OPTIONS } from "@/lib/lototo/form-options";
import { ISOLATION_METHODS, PROOF_LABELS } from "@/lib/lototo/point-fields";
import { permitReportOpenPlan } from "@/lib/permit/report-view";
import {
  CERTIFICATE_WRITE_ROLES,
  applyCertificatePoint,
  canGenerateIsolationCertificateReport,
  certificateStatusLabel,
  completeSimpleCertificatePoint,
  fetchIsolationCertificateReport,
  getIsolationCertificate,
  pointPassed,
  recordCertificateProof,
  restoreCertificatePoint,
  transitionIsolationCertificate,
  uploadCertificateEvidence,
  type IsolationCertificate,
  type IsolationCertificatePoint,
  type IsolationCertificateSequenceStep,
} from "@/lib/lototo/certificates";

const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

function energyLabel(value: string) {
  return ENERGY_SOURCE_OPTIONS.find((item) => item.value === value)?.label ?? value;
}

function methodLabel(value: string | null) {
  return ISOLATION_METHODS.find((item) => item.value === value)?.label ?? value ?? "";
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" className="mt-0.5" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

function PointFacts({ point }: { point: IsolationCertificatePoint }) {
  const energy = point.energyType === "other" && point.energyOtherText
    ? point.energyOtherText
    : energyLabel(point.energyType);
  return (
    <div className="grid gap-3">
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Energy</dt>
          <dd>{energy}{point.magnitude ? ` · ${point.magnitude}` : ""}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Method</dt>
          <dd>{methodLabel(point.method)} · {PROOF_LABELS[point.proof] ?? point.proof}</dd>
        </div>
        {point.locationText ? (
          <div>
            <dt className="text-muted-foreground">Where</dt>
            <dd>{point.locationText}</dd>
          </div>
        ) : null}
        {point.device ? (
          <div>
            <dt className="text-muted-foreground">Device</dt>
            <dd>{point.device}</dd>
          </div>
        ) : null}
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Isolate</dt>
          <dd>{point.action || "No instruction recorded"}</dd>
        </div>
        {point.restoreAction ? (
          <div className="sm:col-span-2">
            <dt className="text-muted-foreground">Restore</dt>
            <dd>{point.restoreAction}</dd>
          </div>
        ) : null}
        <div>
          <dt className="text-muted-foreground">Normal position</dt>
          <dd>{point.normalPosition || "—"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Isolated position</dt>
          <dd>{point.isolatedPosition || "—"}</dd>
        </div>
        {point.drawingReference ? (
          <div>
            <dt className="text-muted-foreground">Drawing</dt>
            <dd>{point.drawingReference}</dd>
          </div>
        ) : null}
      </dl>
      {point.infoPhoto?.url ? (
        <figure className="grid gap-1">
          <figcaption className="text-xs text-muted-foreground">Procedure info photo</figcaption>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={point.infoPhoto.url}
            alt={point.infoPhoto.fileName || `Info for ${point.pointCode}`}
            className="max-h-48 w-fit rounded-md border border-border object-contain"
          />
        </figure>
      ) : null}
      {(point.evidence?.length ?? 0) > 0 ? (
        <div className="grid gap-2">
          <p className="text-xs text-muted-foreground">Evidence photos</p>
          <div className="flex flex-wrap gap-2">
            {point.evidence!.map((item) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={item.id}
                src={item.url}
                alt={`${item.kind} evidence`}
                title={`${item.kind} · ${item.fileName}`}
                className="max-h-24 w-fit rounded-md border border-border object-contain"
              />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PointSummary({ points }: { points: IsolationCertificatePoint[] }) {
  return (
    <ol className="grid gap-3">
      {points.map((point, index) => {
        const passed = pointPassed(point);
        const latest = point.proofs[point.proofs.length - 1];
        return (
          <li key={point.id} className="rounded-xl border border-border bg-card p-4">
            <p className="font-medium">{index + 1}. {point.pointCode}</p>
            <p className="mt-1 text-sm">{passed ? "Passed" : latest?.result === "fail" ? "Last proof failed" : "Open"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {energyLabel(point.energyType)}
              {point.lockNumber ? ` · Lock ${point.lockNumber}` : ""}
              {point.tagNumber ? ` · Tag ${point.tagNumber}` : ""}
              {point.positionConfirmed ? ` · ${point.positionConfirmed}` : ""}
            </p>
          </li>
        );
      })}
    </ol>
  );
}

function SequenceGuidance({
  steps,
  phase,
}: {
  steps: IsolationCertificateSequenceStep[];
  phase: "apply" | "remove";
}) {
  const rows = steps
    .filter((step) => step.phase === phase)
    .sort((a, b) => a.sequenceOrder - b.sequenceOrder);
  if (rows.length === 0) return null;
  return (
    <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
      <h2 className="text-sm font-semibold">{phase === "apply" ? "Apply sequence (info)" : "Remove sequence (info)"}</h2>
      <ol className="grid gap-3">
        {rows.map((step) => (
          <li key={step.id} className="grid gap-2 text-sm">
            <p className="font-medium">
              {step.sequenceOrder}. {step.title}
            </p>
            {step.infoText ? <p className="text-muted-foreground">{step.infoText}</p> : null}
            {step.action ? <p>{step.action}</p> : null}
            {step.note ? <p className="text-muted-foreground">{step.note}</p> : null}
            {step.infoPhoto?.url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={step.infoPhoto.url}
                alt={step.infoPhoto.fileName || step.title}
                className="max-h-40 w-fit rounded-md border border-border object-contain"
              />
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}

function EvidenceField({
  required,
  file,
  onChange,
}: {
  required: boolean;
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  return (
    <label className="grid gap-1 text-sm">
      <span className="font-medium">Evidence photo{required ? "" : " (optional)"}</span>
      <input
        type="file"
        accept="image/jpeg,image/png,image/webp"
        required={required}
        onChange={(event) => onChange(event.target.files?.[0] ?? null)}
      />
      {file ? <span className="text-xs text-muted-foreground">{file.name}</span> : null}
    </label>
  );
}

function RestoreForm({
  busy,
  requireEvidence,
  simple,
  onRestore,
}: {
  busy: boolean;
  requireEvidence: boolean;
  simple?: boolean;
  onRestore: (payload: { evidence: File | null; confirmed?: boolean; comment?: string }) => void;
}) {
  const [evidence, setEvidence] = useState<File | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [comment, setComment] = useState("");
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (simple && !confirmed) return;
        onRestore({
          evidence,
          confirmed: simple ? confirmed : undefined,
          comment: comment.trim() || undefined,
        });
      }}
    >
      {simple ? (
        <>
          <Check label="This point is restored" checked={confirmed} onChange={setConfirmed} />
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Note (optional)</span>
            <textarea className={`${FIELD} min-h-16`} value={comment} onChange={(event) => setComment(event.target.value)} />
          </label>
        </>
      ) : null}
      <EvidenceField required={requireEvidence} file={evidence} onChange={setEvidence} />
      <div>
        <Button type="submit" disabled={busy || (simple && !confirmed)}>
          {busy ? "Saving…" : "Restore this point"}
        </Button>
      </div>
    </form>
  );
}

function SimpleCompleteForm({
  point,
  busy,
  requireEvidence,
  onComplete,
}: {
  point: IsolationCertificatePoint;
  busy: boolean;
  requireEvidence: boolean;
  onComplete: (payload: {
    confirmed: boolean;
    comment?: string;
    positionConfirmed?: string;
    lockNumber?: string;
    tagNumber?: string;
    evidence?: File | null;
  }) => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [comment, setComment] = useState("");
  const [positionConfirmed, setPositionConfirmed] = useState(point.isolatedPosition ?? "");
  const [lockNumber, setLockNumber] = useState("");
  const [tagNumber, setTagNumber] = useState("");
  const [evidence, setEvidence] = useState<File | null>(null);

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirmed) return;
        onComplete({
          confirmed,
          comment: comment.trim() || undefined,
          positionConfirmed: positionConfirmed.trim() || undefined,
          lockNumber: lockNumber.trim() || undefined,
          tagNumber: tagNumber.trim() || undefined,
          evidence,
        });
      }}
    >
      <Check label="This point is done" checked={confirmed} onChange={setConfirmed} />
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Note (optional)</span>
        <textarea className={`${FIELD} min-h-16`} value={comment} onChange={(event) => setComment(event.target.value)} />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Position confirmed (optional)</span>
        <input className={FIELD} value={positionConfirmed} onChange={(event) => setPositionConfirmed(event.target.value)} placeholder={point.isolatedPosition || "Isolated"} />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Lock number (optional)</span>
        <input className={FIELD} value={lockNumber} onChange={(event) => setLockNumber(event.target.value)} />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Tag number (optional)</span>
        <input className={FIELD} value={tagNumber} onChange={(event) => setTagNumber(event.target.value)} />
      </label>
      <EvidenceField required={requireEvidence} file={evidence} onChange={setEvidence} />
      <div>
        <Button type="submit" disabled={busy || !confirmed}>
          {busy ? "Saving…" : "Complete this point"}
        </Button>
      </div>
    </form>
  );
}

function ApplyForm({
  point,
  busy,
  requireEvidence,
  onApply,
}: {
  point: IsolationCertificatePoint;
  busy: boolean;
  requireEvidence: boolean;
  onApply: (payload: { positionConfirmed: string; lockNumber: string; tagNumber: string; evidence?: File | null }) => void;
}) {
  const [positionConfirmed, setPositionConfirmed] = useState(point.isolatedPosition ?? "");
  const [lockNumber, setLockNumber] = useState("");
  const [tagNumber, setTagNumber] = useState("");
  const [evidence, setEvidence] = useState<File | null>(null);
  const tagOnly = point.method === "tag_only";

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        onApply({
          positionConfirmed: positionConfirmed.trim(),
          lockNumber: lockNumber.trim(),
          tagNumber: tagNumber.trim(),
          evidence,
        });
      }}
    >
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Position confirmed</span>
        <input className={FIELD} value={positionConfirmed} onChange={(event) => setPositionConfirmed(event.target.value)} required />
      </label>
      {tagOnly ? (
        <p className="text-sm text-muted-foreground">Tag-only point. A lock number is not required.</p>
      ) : (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Lock number</span>
          <input className={FIELD} value={lockNumber} onChange={(event) => setLockNumber(event.target.value)} required />
        </label>
      )}
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Tag number</span>
        <input className={FIELD} value={tagNumber} onChange={(event) => setTagNumber(event.target.value)} required />
      </label>
      <EvidenceField required={requireEvidence} file={evidence} onChange={setEvidence} />
      <div>
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Apply this point"}</Button>
      </div>
    </form>
  );
}

function proofGap(proof: string, readings: Record<string, unknown>, instrument: string, serial: string, calibration: string) {
  if (proof === "meter") {
    if (!instrument.trim() || !serial.trim() || !calibration) return "A meter proof needs the instrument, its serial number, and its calibration date.";
    if (readings.meterProved !== true || readings.equipmentDead !== true || readings.meterProvedAgain !== true) {
      return "Electrical proof is live, dead, then live again.";
    }
  }
  if (proof === "gauge") {
    if (!String(readings.reading ?? "").trim() || readings.ventOpen !== true || readings.bleedOpen !== true) {
      return "Pressure proof needs a gauge reading, an open vent, and an open bleed.";
    }
  }
  if (proof === "pin" && (readings.noMovement !== true || readings.pinInserted !== true)) {
    return "This point is proved by no movement and the pin in place.";
  }
  if (proof === "no_movement" && readings.noMovement !== true) return "This point is proved by no movement.";
  if (proof === "try_start" && (readings.attempted !== true || readings.didNotRun !== true)) {
    return "Try-start is proved when the start is attempted and the equipment does not run.";
  }
  if (proof === "temperature" && !String(readings.reading ?? "").trim()) return "Temperature proof needs a reading.";
  if (!["meter", "gauge", "pin", "no_movement", "try_start", "temperature"].includes(proof) && readings.confirmed !== true) {
    return "Confirm this proof before it can pass.";
  }
  return null;
}

function ProofForm({
  point,
  busy,
  requireEvidence,
  onRecord,
}: {
  point: IsolationCertificatePoint;
  busy: boolean;
  requireEvidence: boolean;
  onRecord: (
    result: "pass" | "fail",
    body: {
      readings: Record<string, unknown>;
      instrumentMakeModel?: string;
      instrumentSerialNo?: string;
      calibrationExpiryDate?: string;
      comment?: string;
      evidence?: File | null;
    },
  ) => void;
}) {
  const [readings, setReadings] = useState<Record<string, unknown>>({});
  const [instrument, setInstrument] = useState("");
  const [serial, setSerial] = useState("");
  const [calibration, setCalibration] = useState("");
  const [comment, setComment] = useState("");
  const [evidence, setEvidence] = useState<File | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const flag = (key: string) => readings[key] === true;

  function body() {
    return {
      readings,
      instrumentMakeModel: instrument.trim() || undefined,
      instrumentSerialNo: serial.trim() || undefined,
      calibrationExpiryDate: calibration || undefined,
      comment: comment.trim() || undefined,
      evidence,
    };
  }

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const gap = proofGap(point.proof, readings, instrument, serial, calibration);
        if (gap) {
          setLocalError(gap);
          return;
        }
        if (requireEvidence && !evidence) {
          setLocalError("Upload an evidence photo before this proof can pass.");
          return;
        }
        setLocalError(null);
        onRecord("pass", body());
      }}
    >
      <ErrorNote message={localError} />
      {point.proof === "meter" ? (
        <>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Instrument</span>
            <input className={FIELD} value={instrument} onChange={(event) => setInstrument(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Serial number</span>
            <input className={FIELD} value={serial} onChange={(event) => setSerial(event.target.value)} />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Calibration date</span>
            <input className={FIELD} type="date" value={calibration} onChange={(event) => setCalibration(event.target.value)} />
          </label>
          <Check label="Proved the meter on a live source" checked={flag("meterProved")} onChange={(value) => setReadings({ ...readings, meterProved: value })} />
          <Check label="Equipment is dead" checked={flag("equipmentDead")} onChange={(value) => setReadings({ ...readings, equipmentDead: value })} />
          <Check label="Proved the meter again" checked={flag("meterProvedAgain")} onChange={(value) => setReadings({ ...readings, meterProvedAgain: value })} />
        </>
      ) : null}
      {point.proof === "gauge" ? (
        <>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Gauge reading</span>
            <input
              className={FIELD}
              value={String(readings.reading ?? "")}
              onChange={(event) => setReadings({ ...readings, reading: event.target.value })}
              placeholder="0 is valid when the vent and bleed are open"
            />
          </label>
          <Check label="Vent is open" checked={flag("ventOpen")} onChange={(value) => setReadings({ ...readings, ventOpen: value })} />
          <Check label="Bleed is open" checked={flag("bleedOpen")} onChange={(value) => setReadings({ ...readings, bleedOpen: value })} />
        </>
      ) : null}
      {point.proof === "temperature" ? (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Temperature reading</span>
          <input className={FIELD} value={String(readings.reading ?? "")} onChange={(event) => setReadings({ ...readings, reading: event.target.value })} />
        </label>
      ) : null}
      {point.proof === "no_movement" || point.proof === "pin" ? (
        <Check label="No movement" checked={flag("noMovement")} onChange={(value) => setReadings({ ...readings, noMovement: value })} />
      ) : null}
      {point.proof === "pin" ? (
        <Check label="Pin or block is in place" checked={flag("pinInserted")} onChange={(value) => setReadings({ ...readings, pinInserted: value })} />
      ) : null}
      {point.proof === "try_start" ? (
        <>
          <Check label="Start was attempted" checked={flag("attempted")} onChange={(value) => setReadings({ ...readings, attempted: value })} />
          <Check label="Equipment did not run" checked={flag("didNotRun")} onChange={(value) => setReadings({ ...readings, didNotRun: value })} />
        </>
      ) : null}
      {!["meter", "gauge", "temperature", "no_movement", "pin", "try_start"].includes(point.proof) ? (
        <Check label="Proof confirmed" checked={flag("confirmed")} onChange={(value) => setReadings({ ...readings, confirmed: value })} />
      ) : null}
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Comment</span>
        <input className={FIELD} value={comment} onChange={(event) => setComment(event.target.value)} />
      </label>
      <EvidenceField required={requireEvidence} file={evidence} onChange={setEvidence} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Pass"}</Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => onRecord("fail", body())}
        >
          Fail
        </Button>
      </div>
    </form>
  );
}

export function CertificateJob({ id }: { id: string }) {
  const { roles } = useAuthProfile();
  const canApply = hasAnyRole(roles, CERTIFICATE_WRITE_ROLES);
  const canProve = canApply || hasAnyRole(roles, ["safety-officer"]);
  const [certificate, setCertificate] = useState<IsolationCertificate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [secondApproverId, setSecondApproverId] = useState("");
  const [sectionTab, setSectionTab] = useState<"work" | "locks" | "handover" | "longTerm" | "test">("work");
  const [reportOpen, setReportOpen] = useState(false);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportFile, setReportFile] = useState<{ url: string; fileName: string } | null>(null);
  const reportBusy = useRef(false);
  const reportKey = useRef<string | null>(null);
  const reportUrl = useRef<string | null>(null);

  useEffect(() => {
    getIsolationCertificate(id)
      .then(setCertificate)
      .catch((err) => setError(err instanceof ApiError ? err.message : "This isolation could not be loaded."));
  }, [id]);

  useEffect(() => {
    return () => {
      if (reportUrl.current) URL.revokeObjectURL(reportUrl.current);
    };
  }, []);

  async function run(action: () => Promise<IsolationCertificate>) {
    setBusy(true);
    setError(null);
    try {
      setCertificate(await action());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That step could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function startIsolation() {
    if (!certificate) return;
    setBusy(true);
    setError(null);
    try {
      let status = certificate.status;
      if (status === "draft" || status === "pending_approval") {
        await transitionIsolationCertificate(id, "approved");
        status = "approved";
      }
      if (status === "approved") {
        const needSecond = certificate.options?.requireSecondApprovalBeforeIsolate;
        if (needSecond && !secondApproverId.trim()) {
          throw new ApiError("Enter the second approver user id before starting isolation.");
        }
        await transitionIsolationCertificate(id, "isolation_in_progress", {
          secondApproverId: needSecond ? secondApproverId.trim() : undefined,
        });
      }
      setCertificate(await getIsolationCertificate(id));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Isolation could not be started.");
    } finally {
      setBusy(false);
    }
  }

  async function openReport() {
    if (!certificate) return;
    const key = `${certificate.id}:${certificate.status}:${certificate.updatedAt ?? ""}`;
    const plan = permitReportOpenPlan({
      currentKey: reportKey.current,
      hasFile: Boolean(reportFile),
      nextKey: key,
      busy: reportBusy.current,
    });
    if (plan === "reuse") {
      setReportError(null);
      setReportOpen(true);
      return;
    }
    if (plan === "wait") return;
    reportBusy.current = true;
    if (reportFile) {
      URL.revokeObjectURL(reportFile.url);
      reportUrl.current = null;
      setReportFile(null);
    }
    setReportOpen(true);
    setReportLoading(true);
    setReportError(null);
    try {
      const file = await fetchIsolationCertificateReport(certificate.id);
      if (reportUrl.current) URL.revokeObjectURL(reportUrl.current);
      const url = URL.createObjectURL(file.blob);
      reportUrl.current = url;
      reportKey.current = key;
      setReportFile({ url, fileName: file.fileName });
    } catch (err) {
      setReportError(err instanceof ApiError ? err.message : "The isolation report could not be generated.");
    } finally {
      reportBusy.current = false;
      setReportLoading(false);
    }
  }

  if (!certificate) {
    return (
      <main className="flex flex-1 flex-col gap-6 px-4 pb-8 sm:px-8">
        <ErrorNote message={error} />
        {error ? null : <p className="text-sm text-muted-foreground">Loading isolation…</p>}
      </main>
    );
  }

  const points = [...certificate.points].sort((a, b) => a.sortOrder - b.sortOrder);
  const openIndex = points.findIndex((point) => !pointPassed(point));
  const current = openIndex >= 0 ? points[openIndex] : null;
  const isolating = certificate.status === "isolation_in_progress";
  const beforeStart = certificate.status === "draft" || certificate.status === "pending_approval" || certificate.status === "approved";
  const readyToRestore = certificate.status === "isolated_verified" || certificate.status === "sanction_for_test";
  const restoring = certificate.status === "restoration_in_progress";
  const restoreOrder = [...points].sort(
    (a, b) => (a.removeOrder ?? a.sortOrder) - (b.removeOrder ?? b.sortOrder) || a.sortOrder - b.sortOrder,
  );
  const nextRestore = restoreOrder.find((point) => !point.restoredAt);
  const place = certificate.asset?.name || certificate.workLocation?.pathText || certificate.workLocation?.name || "";
  const proved = points.filter(pointPassed).length;
  const latestFail = current?.proofs[current.proofs.length - 1]?.result === "fail";
  const requireEvidence = Boolean(certificate.options?.requireEvidencePhoto);
  // Frozen mode wins; before start use tenant default; mid-flight legacy (null) → standard.
  const simpleMode =
    certificate.executionMode === "simple" ||
    (!certificate.executionMode &&
      beforeStart &&
      certificate.options?.executionMode === "simple");
  const canReport = canGenerateIsolationCertificateReport(certificate.status);
  const isolated = readyToRestore;
  const custodyActive = certificate.status !== "draft" && certificate.status !== "pending_approval" && certificate.status !== "closed";
  const hasBlindPoints = points.some((point) => point.method === "blind");
  const homeLabel = restoring || readyToRestore ? "Restore" : isolating || beforeStart ? "Apply" : "Isolation";
  const sectionOptions: { value: "work" | "locks" | "handover" | "longTerm" | "test"; label: string }[] = [
    { value: "work", label: homeLabel },
  ];
  if (!beforeStart) sectionOptions.push({ value: "locks", label: "Personal locks" });
  if (custodyActive && !beforeStart) sectionOptions.push({ value: "handover", label: "Handover" });
  if (isolated) {
    sectionOptions.push({ value: "longTerm", label: "Long-term isolation" });
    sectionOptions.push({ value: "test", label: "Test" });
  }
  const activeSection = sectionOptions.some((option) => option.value === sectionTab) ? sectionTab : "work";

  return (
    <main className="flex flex-1 flex-col gap-6 px-4 pb-8 sm:px-8">
      <div className="flex flex-col gap-6 print:hidden">
      <PageHeader
        title={certificate.title}
        description={`${certificate.certificateNumber}${place ? ` · ${place}` : ""} · ${certificateStatusLabel(certificate.status)}${simpleMode ? " · Simple mode" : ""}`}
        back={{ href: "/lototo", label: "Isolations" }}
        actions={
          points.length > 0 || canReport ? (
            <>
              {canReport ? (
                <Button type="button" variant="outline" disabled={reportLoading} onClick={() => void openReport()}>
                  <FileText aria-hidden />
                  {reportLoading ? "Preparing report…" : "Generate report"}
                </Button>
              ) : null}
              {points.length > 0 ? <IsolationPrintButtons points={points} /> : null}
            </>
          ) : undefined
        }
      />
      <ErrorNote message={error} />
      {points.length === 0 ? (
        <p className="text-sm text-muted-foreground">This certificate has no isolation points. Publish a procedure that includes a proof on every point, then start again.</p>
      ) : null}
      {points.length > 0 ? (
        <div className="grid gap-4">
          <SegmentedToggle
            label="Isolation sections"
            value={activeSection}
            onChange={setSectionTab}
            options={sectionOptions}
          />
          {activeSection === "work" ? (
            <div role="tabpanel" aria-label={homeLabel} className="grid max-w-3xl gap-4">
              {beforeStart ? (
                <section className="grid gap-4">
                  <p className="text-sm text-muted-foreground">
                    {simpleMode
                      ? `${points.length} points copied from the procedure. Complete them one by one.`
                      : `${points.length} points copied from the procedure. Apply them in order, then prove each one.`}
                  </p>
                  <SequenceGuidance steps={certificate.sequenceSteps ?? []} phase="apply" />
                  <PointSummary points={points} />
                  {canProve && certificate.options?.requireSecondApprovalBeforeIsolate ? (
                    <label className="grid max-w-md gap-1 text-sm">
                      <span className="font-medium">Second approver (user id)</span>
                      <input
                        className={FIELD}
                        value={secondApproverId}
                        onChange={(event) => setSecondApproverId(event.target.value)}
                        placeholder="Required by site rule before isolation starts"
                      />
                    </label>
                  ) : null}
                  {canProve ? (
                    <div>
                      <Button type="button" disabled={busy} onClick={() => void startIsolation()}>
                        {busy ? "Starting…" : "Start isolation"}
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
              {isolating && current ? (
                <section className="grid gap-4">
                  <div>
                    <p className="text-lg font-semibold">Point {openIndex + 1} of {points.length}</p>
                    <p className="text-sm text-muted-foreground">{proved} proved · {current.pointCode}</p>
                  </div>
                  {latestFail ? <p className="text-sm">The last proof on this point failed. Record a passing proof to move on.</p> : null}
                  <SequenceGuidance steps={certificate.sequenceSteps ?? []} phase="apply" />
                  <div className="rounded-xl border border-border bg-card p-4">
                    <PointFacts point={current} />
                  </div>
                  {simpleMode ? (
                    canApply ? (
                      <SimpleCompleteForm
                        key={current.id}
                        point={current}
                        busy={busy}
                        requireEvidence={requireEvidence}
                        onComplete={(payload) =>
                          void run(async () => {
                            const { evidence, ...body } = payload;
                            if (evidence) await uploadCertificateEvidence(id, current.id, "apply", evidence);
                            return completeSimpleCertificatePoint(id, current.id, body);
                          })
                        }
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">Waiting for this point to be completed.</p>
                    )
                  ) : current.appliedAt ? (
                    canProve ? (
                      <ProofForm
                        key={current.id}
                        point={current}
                        busy={busy}
                        requireEvidence={requireEvidence}
                        onRecord={(result, body) =>
                          void run(async () => {
                            const { evidence, ...payload } = body;
                            if (evidence) await uploadCertificateEvidence(id, current.id, "proof", evidence);
                            return recordCertificateProof(id, current.id, { result, ...payload });
                          })
                        }
                      />
                    ) : (
                      <p className="text-sm text-muted-foreground">Applied. A prover records the result.</p>
                    )
                  ) : canApply ? (
                    <ApplyForm
                      key={current.id}
                      point={current}
                      busy={busy}
                      requireEvidence={requireEvidence}
                      onApply={(payload) =>
                        void run(async () => {
                          const { evidence, ...body } = payload;
                          if (evidence) await uploadCertificateEvidence(id, current.id, "apply", evidence);
                          return applyCertificatePoint(id, current.id, body);
                        })
                      }
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">Waiting for this point to be applied.</p>
                  )}
                </section>
              ) : null}
              {isolating && !current ? (
                <section className="grid gap-4">
                  <p className="text-sm">Every point has a passing proof.</p>
                  <PointSummary points={points} />
                  {canProve ? (
                    <div>
                      <Button type="button" disabled={busy} onClick={() => void run(() => transitionIsolationCertificate(id, "isolated_verified").then(() => getIsolationCertificate(id)))}>
                        {busy ? "Saving…" : "Mark isolated"}
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
              {readyToRestore ? (
                <section className="grid gap-4">
                  <p className="text-sm">Every point is proved. The plant stays isolated until restoration, and restoration waits until every attached permit has finished.</p>
                  <SequenceGuidance steps={certificate.sequenceSteps ?? []} phase="remove" />
                  <PointSummary points={points} />
                  {canApply ? (
                    <div>
                      <Button type="button" disabled={busy} onClick={() => void run(() => transitionIsolationCertificate(id, "restoration_in_progress").then(() => getIsolationCertificate(id)))}>
                        {busy ? "Starting…" : "Start restoration"}
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
              {restoring && nextRestore ? (
                <section className="grid gap-4">
                  <div>
                    <p className="text-lg font-semibold">Restore {nextRestore.pointCode}</p>
                    <p className="text-sm text-muted-foreground">{nextRestore.restoreAction || "Return this device to its normal position and remove the lock."}</p>
                  </div>
                  <SequenceGuidance steps={certificate.sequenceSteps ?? []} phase="remove" />
                  <div className="rounded-xl border border-border bg-card p-4">
                    <PointFacts point={nextRestore} />
                  </div>
                  {canApply ? (
                    <RestoreForm
                      busy={busy}
                      requireEvidence={requireEvidence}
                      simple={simpleMode}
                      onRestore={(payload) =>
                        void run(async () => {
                          if (payload.evidence) await uploadCertificateEvidence(id, nextRestore.id, "restore", payload.evidence);
                          return restoreCertificatePoint(id, nextRestore.id, {
                            confirmed: payload.confirmed,
                            comment: payload.comment,
                          });
                        })
                      }
                    />
                  ) : (
                    <p className="text-sm text-muted-foreground">Waiting for the isolation authority to restore this point.</p>
                  )}
                </section>
              ) : null}
              {restoring && !nextRestore ? (
                <section className="grid gap-4">
                  <p className="text-sm">Every point is back in its normal position.</p>
                  <PointSummary points={points} />
                  {canApply ? (
                    <div>
                      <Button type="button" disabled={busy} onClick={() => void run(() => transitionIsolationCertificate(id, "restored_verified").then(() => getIsolationCertificate(id)))}>
                        {busy ? "Saving…" : "Mark restored"}
                      </Button>
                    </div>
                  ) : null}
                </section>
              ) : null}
              {!beforeStart && !isolating && !readyToRestore && !restoring ? (
                <section className="grid gap-4">
                  <PointSummary points={points} />
                </section>
              ) : null}
              {hasBlindPoints ? (
                <CertificateCustody certificateId={id} status={certificate.status} points={points} canWrite={canApply} panel="blinds" />
              ) : null}
            </div>
          ) : null}
          {activeSection === "locks" ? (
            <div role="tabpanel" aria-label="Personal locks">
              <PersonalLocks certificateId={id} status={certificate.status} canOpen={canApply} showEmpty />
            </div>
          ) : null}
          {activeSection === "handover" ? (
            <div role="tabpanel" aria-label="Handover">
              <CertificateCustody certificateId={id} status={certificate.status} points={points} canWrite={canApply} panel="handover" />
            </div>
          ) : null}
          {activeSection === "longTerm" ? (
            <div role="tabpanel" aria-label="Long-term isolation">
              <CertificateCustody certificateId={id} status={certificate.status} points={points} canWrite={canApply} panel="longTerm" />
            </div>
          ) : null}
          {activeSection === "test" ? (
            <div role="tabpanel" aria-label="Test">
              <CertificateCustody certificateId={id} status={certificate.status} points={points} canWrite={canApply} panel="test" />
            </div>
          ) : null}
        </div>
      ) : null}
      </div>
      <IsolationPrint certificate={certificate} points={points} place={place} />
      <PermitReportDialog
        open={reportOpen}
        title="Isolation report"
        preparingLabel="Preparing the isolation report…"
        previewTitle="Isolation report preview"
        edition={certificateStatusLabel(certificate.status)}
        fileName={reportFile?.fileName ?? null}
        previewUrl={reportFile?.url ?? null}
        loading={reportLoading}
        error={reportError}
        onDownload={() => {
          if (reportFile) downloadPermitReport(reportFile.url, reportFile.fileName);
        }}
        onClose={() => setReportOpen(false)}
      />
    </main>
  );
}
