"use client";

import { useState } from "react";
import { EvidenceChooser } from "@/components/common/evidence-chooser";
import { ErrorNote } from "@/components/safety/record-list";
import { Button } from "@/components/ui/button";
import type { IsolationCertificatePoint } from "@/lib/lototo/certificates";

const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export function Check({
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

export function EvidenceField({
  required,
  file,
  onChange,
}: {
  required: boolean;
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="font-medium">Evidence photo{required ? "" : " (optional)"}</span>
      <EvidenceChooser file={file} onFileChange={onChange} />
    </div>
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

export function SimpleCompleteForm({
  point,
  busy,
  requireEvidence,
  onComplete,
  submitLabel = "Complete this point",
  confirmLabel = "This point is done",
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
  submitLabel?: string;
  confirmLabel?: string;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [comment, setComment] = useState("");
  const [positionConfirmed, setPositionConfirmed] = useState(point.isolatedPosition ?? "");
  const [lockNumber, setLockNumber] = useState("");
  const [tagNumber, setTagNumber] = useState("");
  const [evidence, setEvidence] = useState<File | null>(null);
  const [evidenceError, setEvidenceError] = useState<string | null>(null);

  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!confirmed) return;
        if (requireEvidence && !evidence) {
          setEvidenceError("An evidence photo is required.");
          return;
        }
        setEvidenceError(null);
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
      <Check label={confirmLabel} checked={confirmed} onChange={setConfirmed} />
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Note (optional)</span>
        <textarea className={`${FIELD} min-h-16`} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="Note for this point, e.g. lock applied at MCC-2" />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Position confirmed (optional)</span>
        <input className={FIELD} value={positionConfirmed} onChange={(event) => setPositionConfirmed(event.target.value)} placeholder={point.isolatedPosition ? `Confirmed position, e.g. ${point.isolatedPosition}` : "Confirmed position, e.g. Isolated"} />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Lock number (optional)</span>
        <input className={FIELD} value={lockNumber} onChange={(event) => setLockNumber(event.target.value)} placeholder="Lock number, e.g. L-104" />
      </label>
      <label className="grid gap-1 text-sm">
        <span className="font-medium">Tag number (optional)</span>
        <input className={FIELD} value={tagNumber} onChange={(event) => setTagNumber(event.target.value)} placeholder="Tag number, e.g. T-22" />
      </label>
      <EvidenceField required={requireEvidence} file={evidence} onChange={setEvidence} />
      {evidenceError ? <p role="alert" className="text-sm text-destructive">{evidenceError}</p> : null}
      <div>
        <Button type="submit" disabled={busy || !confirmed}>
          {busy ? "Saving…" : submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function ProofForm({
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
            <input className={FIELD} value={instrument} onChange={(event) => setInstrument(event.target.value)} placeholder="Instrument make or model, e.g. Fluke 117" />
          </label>
          <label className="grid gap-1 text-sm">
            <span className="font-medium">Serial number</span>
            <input className={FIELD} value={serial} onChange={(event) => setSerial(event.target.value)} placeholder="Instrument serial, e.g. SN-44821" />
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
              placeholder="Gauge reading, e.g. 0 when vent and bleed are open"
            />
          </label>
          <Check label="Vent is open" checked={flag("ventOpen")} onChange={(value) => setReadings({ ...readings, ventOpen: value })} />
          <Check label="Bleed is open" checked={flag("bleedOpen")} onChange={(value) => setReadings({ ...readings, bleedOpen: value })} />
        </>
      ) : null}
      {point.proof === "temperature" ? (
        <label className="grid gap-1 text-sm">
          <span className="font-medium">Temperature reading</span>
          <input className={FIELD} value={String(readings.reading ?? "")} onChange={(event) => setReadings({ ...readings, reading: event.target.value })} placeholder="Temperature reading, e.g. 32 °C" />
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
        <input className={FIELD} value={comment} onChange={(event) => setComment(event.target.value)} placeholder="What the proof showed, e.g. meter read dead" />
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
