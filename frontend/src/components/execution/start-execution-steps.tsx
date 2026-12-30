"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EvidenceChooser } from "@/components/common/evidence-chooser";
import { PermitLototoExecution } from "@/components/permit/lototo-execution";
import { certificateStatusLabel } from "@/lib/lototo/certificates";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import { NAV_LOTOTO_ROLES } from "@/lib/auth/roles";
import type { PermitDetail } from "@/lib/permit/types";
import type { HazardRecord } from "@/lib/master-data/api";
import type { PermitFormState } from "@/lib/permit/types";
import { hazardControlKey, type ExecutionStartState } from "@/lib/execution/start";
import { permitControlLines } from "@/lib/permit/form";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";

const STEPS = [
  { id: "toolbox", label: "Toolbox talk" },
  { id: "location", label: "Location safety" },
  { id: "workers", label: "Worker readiness" },
  { id: "lototo", label: "Verify LOTOTO" },
  { id: "gas", label: "Verify gas testing" },
  { id: "work", label: "Work" },
] as const;

function toggle(list: string[], id: string, on: boolean) {
  return on ? [...new Set([...list, id])] : list.filter((item) => item !== id);
}

function gasReadingKey(row: { id: string; gasTestingCatalogueId: string | null }) {
  return row.gasTestingCatalogueId ?? row.id;
}

export interface StartExecutionEvidences {
  toolbox?: File | null;
  hazards?: Record<string, File | null>;
  hazardSection?: File | null;
  ppes?: Record<string, File | null>;
  ppeSection?: File | null;
  lototo?: File | null;
  gasTests?: Record<string, File | null>;
}

export function StartExecutionSteps({
  permitId,
  detail,
  form,
  hazards,
  ppeNames,
  lototoIsolated,
  start,
  isSubmitting,
  onChange,
  onSave,
  onBeginWork,
  onPostpone,
  onSuspend,
}: {
  permitId: string;
  detail: PermitDetail;
  form: PermitFormState;
  hazards: Map<string, HazardRecord>;
  ppeNames: Map<string, string>;
  lototoIsolated: boolean;
  start: ExecutionStartState;
  isSubmitting: boolean;
  onChange: (next: ExecutionStartState) => void;
  onSave: () => Promise<void>;
  onBeginWork: (evidences?: StartExecutionEvidences) => Promise<void>;
  onPostpone?: () => void;
  onSuspend?: () => void;
}) {
  const [step, setStep] = useState(0);
  const [toolboxEvidence, setToolboxEvidence] = useState<File | null>(null);
  const [hazardEvidences, setHazardEvidences] = useState<Record<string, File | null>>({});
  const [hazardSectionEvidence, setHazardSectionEvidence] = useState<File | null>(null);
  const [ppeEvidences, setPpeEvidences] = useState<Record<string, File | null>>({});
  const [ppeSectionEvidence, setPpeSectionEvidence] = useState<File | null>(null);
  const [gasEvidences, setGasEvidences] = useState<Record<string, File | null>>({});
  const [lototoEvidence, setLototoEvidence] = useState<File | null>(null);
  const { roles } = useAuthProfile();
  const canOpenIsolation = hasAnyRole(roles, NAV_LOTOTO_ROLES);
  const lototoRequired = Boolean(detail.permit.lototoRequired);
  const gasRequired = Boolean(detail.permit.gasTestingRequired);

  const locationHazards = useMemo(() => {
    return form.hazards.flatMap((row) => {
      const id = row.hazardCategoryId?.trim() || row.customKey?.trim() || "";
      if (!id) return [];
      const catalogue = row.hazardCategoryId ? hazards.get(row.hazardCategoryId) : undefined;
      const name = row.hazardCategoryId
        ? catalogue?.name || row.customName?.trim() || "Hazard"
        : row.customName?.trim() || "Hazard";
      const controls = permitControlLines(catalogue?.controls, row.extraControls, row.omittedControls);
      const keys =
        controls.length === 0
          ? [hazardControlKey(id)]
          : controls.map((control) => hazardControlKey(id, control));
      return [
        {
          id,
          name,
          keys,
          controls: controls.map((control) => ({
            key: hazardControlKey(id, control),
            label: control,
          })),
        },
      ];
    });
  }, [form.hazards, hazards]);

  const ppeItems = form.ppe.filter((row) => row.ppeCatalogueId);
  const locationDone = locationHazards.every((hazard) =>
    hazard.keys.every((key) => start.hazardControls.includes(key)),
  );
  const ppeDone = ppeItems.every((item) => start.ppeIds.includes(item.ppeCatalogueId));
  const certificates = detail.isolationCertificates ?? [];
  const certificatesDone = certificates.length > 0 && certificates.every((certificate) => certificate.status === "isolated_verified");
  const lototoDone = !lototoRequired || (certificates.length > 0 ? certificatesDone : lototoIsolated || start.lototoVerified);
  const gasItems = detail.gasTesting.filter((row) => !row.removedReason?.trim());
  function gasOutOfRange(row: (typeof gasItems)[number], value: number) {
    return (row.minimum != null && value < row.minimum) || (row.maximum != null && value > row.maximum);
  }
  const gasEntered =
    !gasRequired ||
    gasItems.every((row) => {
      const reading = start.gasReadings.find((item) => item.gasTestingCatalogueId === gasReadingKey(row));
      return Boolean(reading) && !Number.isNaN(reading?.value);
    });
  const gasUnfavourable =
    gasRequired &&
    gasItems.some((row) => {
      const reading = start.gasReadings.find((item) => item.gasTestingCatalogueId === gasReadingKey(row));
      return reading != null && !Number.isNaN(reading.value) && gasOutOfRange(row, reading.value);
    });
  const gasDone = gasEntered && !gasUnfavourable;

  const canAdvance = [
    start.toolboxTalk,
    locationDone,
    ppeDone,
    lototoDone,
    gasDone,
    gasDone,
  ][step];

  async function goNext() {
    try {
      await onSave();
      setStep((current) => Math.min(current + 1, STEPS.length - 1));
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Failed to save start state";
      toast(msg, "error");
    }
  }

  return (
    <section className="grid gap-4 rounded-xl border border-border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold">Start Permit Execution</h2>
        <ol className="mt-2 flex flex-wrap gap-2 text-xs">
          {STEPS.map((item, index) => (
            <li
              key={item.id}
              className={index === step ? "font-semibold text-foreground" : "text-muted-foreground"}
            >
              {index + 1}. {item.label}
            </li>
          ))}
        </ol>
      </div>

      {step === 0 ? (
        <div className="flex items-start justify-between gap-3">
          <label className="flex min-w-0 items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={start.toolboxTalk}
              onChange={(event) => onChange({ ...start, toolboxTalk: event.target.checked })}
            />
            <span>Toolbox talk completed with the crew</span>
          </label>
          <EvidenceChooser inputId="toolbox-evidence" file={toolboxEvidence} onFileChange={setToolboxEvidence} />
        </div>
      ) : null}

      {step === 1 ? (
        locationHazards.length === 0 ? (
          <p className="text-sm text-muted-foreground">No hazards on this permit. Continue.</p>
        ) : (
          <div className="grid gap-4">
            {locationHazards.map((hazard) => {
              const checked = hazard.keys.every((key) => start.hazardControls.includes(key));
              return (
                <div key={hazard.id} className="grid gap-2">
                  <div className="flex items-start justify-between gap-3">
                    <label className="flex min-w-0 items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(event) =>
                          onChange({
                            ...start,
                            hazardControls: event.target.checked
                              ? [...new Set([...start.hazardControls, ...hazard.keys])]
                              : start.hazardControls.filter((key) => !hazard.keys.includes(key)),
                          })
                        }
                      />
                      <span>{hazard.name}</span>
                    </label>
                    <EvidenceChooser
                      inputId={`hazard-evidence-${hazard.id}`}
                      file={hazardEvidences[hazard.id] ?? null}
                      onFileChange={(file) =>
                        setHazardEvidences((prev) => ({ ...prev, [hazard.id]: file }))
                      }
                    />
                  </div>
                  {hazard.controls.length > 0 ? (
                    <div className="grid gap-2 pl-6">
                      {hazard.controls.map((control) => (
                        <label key={control.key} className="flex items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={start.hazardControls.includes(control.key)}
                            onChange={(event) =>
                              onChange({
                                ...start,
                                hazardControls: toggle(start.hazardControls, control.key, event.target.checked),
                              })
                            }
                          />
                          {control.label}
                        </label>
                      ))}
                    </div>
                  ) : null}
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <span className="text-sm">Evidence for all hazards</span>
              <EvidenceChooser
                inputId="location-section-evidence"
                file={hazardSectionEvidence}
                onFileChange={setHazardSectionEvidence}
              />
            </div>
          </div>
        )
      ) : null}

      {step === 2 ? (
        ppeItems.length === 0 ? (
          <p className="text-sm text-muted-foreground">No assigned PPE. Continue.</p>
        ) : (
          <div className="grid gap-3">
            {ppeItems.map((item) => {
              const checked = start.ppeIds.includes(item.ppeCatalogueId);
              const ppeName = ppeNames.get(item.ppeCatalogueId) ?? "PPE";
              return (
                <div key={item.ppeCatalogueId} className="flex items-start justify-between gap-3">
                  <label className="flex min-w-0 items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(event) =>
                        onChange({ ...start, ppeIds: toggle(start.ppeIds, item.ppeCatalogueId, event.target.checked) })
                      }
                    />
                    <span>
                      {ppeName}
                      {item.quantity && item.quantity > 1 ? ` × ${item.quantity}` : ""}
                    </span>
                  </label>
                  <EvidenceChooser
                    inputId={`ppe-evidence-${item.ppeCatalogueId}`}
                    file={ppeEvidences[item.ppeCatalogueId] ?? null}
                    onFileChange={(file) =>
                      setPpeEvidences((prev) => ({ ...prev, [item.ppeCatalogueId]: file }))
                    }
                  />
                </div>
              );
            })}
            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <span className="text-sm">Evidence for all PPE</span>
              <EvidenceChooser
                inputId="ppe-section-evidence"
                file={ppeSectionEvidence}
                onFileChange={setPpeSectionEvidence}
              />
            </div>
          </div>
        )
      ) : null}

      {step === 3 ? (
        lototoRequired ? (
          certificates.length > 0 ? (
            <div className="grid gap-2 text-sm">
              <ul className="grid gap-1">
                {certificates.map((certificate) => (
                  <li key={certificate.id}>
                    {canOpenIsolation ? (
                      <Link href={`/lototo/certificates/${certificate.id}`} className="underline">
                        {certificate.certificateNumber}
                      </Link>
                    ) : (
                      <span>{certificate.certificateNumber}</span>
                    )}
                    {" · "}
                    {certificateStatusLabel(certificate.status)}
                  </li>
                ))}
              </ul>
              <p className="text-muted-foreground">
                {certificatesDone
                  ? "Every isolation is proved. Work can start."
                  : "Work starts when every isolation is Isolated."}
              </p>
              <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
                <span className="text-sm">LOTOTO verification evidence</span>
                <EvidenceChooser inputId="lototo-evidence" file={lototoEvidence} onFileChange={setLototoEvidence} />
              </div>
            </div>
          ) : (
          <div className="grid gap-2">
            <PermitLototoExecution
              permitId={permitId}
              onBoardChange={(board) => onChange({ ...start, lototoVerified: board.isolated })}
            />
            <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
              <span className="text-sm">LOTOTO verification evidence</span>
              <EvidenceChooser inputId="lototo-board-evidence" file={lototoEvidence} onFileChange={setLototoEvidence} />
            </div>
          </div>
          )
        ) : (
          <p className="text-sm text-muted-foreground">LOTOTO is not required for this permit (N/A).</p>
        )
      ) : null}

      {step === 4 ? (
        gasRequired ? (
          gasItems.length === 0 ? (
            <p className="text-sm text-muted-foreground">No gas tests on this permit. Continue.</p>
          ) : (
            <div className="grid gap-3">
              {gasItems.map((row) => {
                const key = gasReadingKey(row);
                const reading = start.gasReadings.find((item) => item.gasTestingCatalogueId === key);
                const range =
                  row.minimum != null && row.maximum != null
                    ? `${row.minimum}–${row.maximum}${row.unit ? ` ${row.unit}` : ""}`
                    : "";
                const name = `${row.parameter || "Gas test"}${row.unit ? ` (${row.unit})` : ""}${range ? `, ${range}` : ""}`;
                return (
                  <div key={key} className="grid gap-1">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 text-sm">{name}</span>
                      <EvidenceChooser
                        inputId={`gas-evidence-${key}`}
                        file={gasEvidences[key] ?? null}
                        onFileChange={(file) => setGasEvidences((prev) => ({ ...prev, [key]: file }))}
                      />
                    </div>
                    <input
                      type="number"
                      step="any"
                      aria-label={name}
                      placeholder={`Reading for ${name}, e.g. 20.9`}
                      value={reading?.value ?? ""}
                      onChange={(event) => {
                        const value = event.target.value === "" ? Number.NaN : Number(event.target.value);
                        onChange({
                          ...start,
                          gasReadings: [
                            ...start.gasReadings.filter((item) => item.gasTestingCatalogueId !== key),
                            { gasTestingCatalogueId: key, value },
                          ].filter((item) => !Number.isNaN(item.value)),
                        });
                      }}
                      className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                    />
                  </div>
                );
              })}
              {gasUnfavourable ? (
                <div role="status" className="grid gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-3 text-sm">
                  <p>Conditions are not favourable. Work cannot start until the readings are inside the range.</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      disabled={isSubmitting}
                      onClick={() =>
                        onChange({
                          ...start,
                          gasReadings: start.gasReadings.filter((item) => {
                            const row = gasItems.find((candidate) => gasReadingKey(candidate) === item.gasTestingCatalogueId);
                            return !row || !gasOutOfRange(row, item.value);
                          }),
                        })
                      }
                    >
                      Retest
                    </Button>
                    <Button type="button" variant="outline" disabled={isSubmitting} onClick={() => onPostpone?.()}>
                      Postpone
                    </Button>
                    <Button type="button" variant="destructive" disabled={isSubmitting} onClick={() => onSuspend?.()}>
                      Suspend
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          )
        ) : (
          <p className="text-sm text-muted-foreground">Gas testing is not required for this permit (N/A).</p>
        )
      ) : null}

      {step === 5 ? (
        <p className="text-sm">
          {detail.permit.workScope?.trim() || "Begin the work described on this permit and record progress."}
        </p>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {step > 0 ? (
          <Button type="button" variant="outline" onClick={() => setStep((current) => current - 1)} disabled={isSubmitting}>
            Back
          </Button>
        ) : null}
        {step < STEPS.length - 1 ? (
          <Button type="button" onClick={() => void goNext()} disabled={isSubmitting || !canAdvance}>
            Next
          </Button>
        ) : (
          <Button
            type="button"
            onClick={() =>
              void onBeginWork({
                toolbox: toolboxEvidence,
                hazards: hazardEvidences,
                hazardSection: hazardSectionEvidence,
                ppes: ppeEvidences,
                ppeSection: ppeSectionEvidence,
                lototo: lototoEvidence,
                gasTests: gasEvidences,
              })
            }
            disabled={isSubmitting || !canAdvance}
          >
            {isSubmitting ? "Starting..." : "Begin work"}
          </Button>
        )}
      </div>
    </section>
  );
}
