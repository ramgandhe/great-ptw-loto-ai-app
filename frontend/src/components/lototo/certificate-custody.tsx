"use client";

import { useEffect, useState } from "react";
import { ProofForm, SimpleCompleteForm } from "@/components/lototo/certificate-point-forms";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import {
  acceptHandover,
  createBlind,
  finishTest,
  getCustody,
  installBlind,
  listBlinds,
  markLongTerm,
  recordWalk,
  removeBlind,
  startTest,
  type IsolationBlind,
  type IsolationCustody,
} from "@/lib/lototo/custody";
import {
  completeSimpleCertificatePoint,
  recordCertificateProof,
  uploadCertificateEvidence,
  type IsolationCertificate,
  type IsolationCertificatePoint,
} from "@/lib/lototo/certificates";

const FIELD =
  "w-full rounded-lg border border-border bg-background px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50";

export type CustodyPanel = "blinds" | "test" | "handover" | "longTerm";

function needsReprove(point: IsolationCertificatePoint, startedAt: string | null | undefined) {
  const started = startedAt ? new Date(startedAt).getTime() : 0;
  return !point.proofs.some(
    (proof) => proof.result === "pass" && new Date(proof.verifiedAt).getTime() >= started,
  );
}

export function CertificateCustody({
  certificateId,
  status,
  points,
  canWrite,
  canProve = canWrite,
  simpleMode = false,
  requireEvidence = false,
  panel,
  onCertificateUpdated,
}: {
  certificateId: string;
  status: string;
  points: IsolationCertificatePoint[];
  canWrite: boolean;
  canProve?: boolean;
  simpleMode?: boolean;
  requireEvidence?: boolean;
  /** When set, only that custody block is shown (for tabbed isolation jobs). */
  panel?: CustodyPanel;
  onCertificateUpdated?: (certificate: IsolationCertificate) => void;
}) {
  const show = (key: CustodyPanel) => !panel || panel === key;
  const { profile } = useAuthProfile();
  const blindPoints = points.filter((point) => point.method === "blind");
  const isolated = status === "isolated_verified" || status === "sanction_for_test";
  const [custody, setCustody] = useState<IsolationCustody | null>(null);
  const [blinds, setBlinds] = useState<IsolationBlind[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [blindTag, setBlindTag] = useState("");
  const [lineTag, setLineTag] = useState("");
  const [pointId, setPointId] = useState(blindPoints[0]?.id ?? "");
  const [reason, setReason] = useState("");
  const [opened, setOpened] = useState<string[]>([]);
  const [provedAgain, setProvedAgain] = useState(false);
  const [inspected, setInspected] = useState(false);
  const [notes, setNotes] = useState("");
  const [longTerm, setLongTerm] = useState(false);
  const [ltiReason, setLtiReason] = useState("");
  const [interval, setInterval] = useState("30");
  const [walkNotes, setWalkNotes] = useState("");
  const [loaded, setLoaded] = useState(false);

  const needsCustody = show("test") || show("handover") || show("longTerm");
  const needsBlinds = show("blinds") && blindPoints.length > 0;

  function load() {
    const jobs: Array<Promise<unknown>> = [];
    if (needsCustody) {
      jobs.push(
        getCustody(certificateId).then((next) => {
          setCustody(next);
          setLongTerm(next.isLongTerm);
          setLtiReason(next.ltiReason ?? "");
          setInterval(String(next.ltiAuditIntervalDays || 30));
        }),
      );
    }
    if (needsBlinds) jobs.push(listBlinds(certificateId).then(setBlinds));
    return Promise.all(jobs);
  }

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    load()
      .then(() => {
        if (!cancelled) setLoaded(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setLoaded(true);
          setError(err instanceof ApiError ? err.message : "Isolation details could not be loaded.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [certificateId, blindPoints.length, needsCustody, needsBlinds]);

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "That step could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  const openTest = custody?.tests.find((test) => test.status === "in_test");
  const active = status !== "draft" && status !== "pending_approval" && status !== "closed";
  const panelWaiting = Boolean(panel) && !loaded && !error;
  const panelEmpty =
    Boolean(panel) &&
    loaded &&
    !error &&
    ((panel === "blinds" && blindPoints.length === 0) ||
      (panel === "test" && !isolated) ||
      (panel === "handover" && !(active && custody)) ||
      (panel === "longTerm" && !(active && custody)));

  return (
    <div className="grid max-w-3xl gap-4">
      {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
      {panelWaiting ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {panelEmpty ? <p className="text-sm text-muted-foreground">Nothing to show for this section yet.</p> : null}
      {show("blinds") && blindPoints.length > 0 ? (
        <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
          {panel ? null : <h2 className="text-sm font-semibold">Blinds</h2>}
          <p className="text-sm text-muted-foreground">Restoration stays blocked while a blind is installed.</p>
          <ul className="grid gap-1 text-sm">
            {blinds.map((blind) => (
              <li key={blind.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{blind.blindTagNumber} · {blind.lineTagNumber} · {blind.status === "installed_torqued" ? "Installed" : blind.status === "removal_verified" ? "Removed" : "Planned"}</span>
                {canWrite && blind.status === "planned" ? (
                  <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => installBlind(blind.id))}>Installed</Button>
                ) : null}
                {canWrite && blind.status === "installed_torqued" ? (
                  <Button type="button" size="sm" disabled={busy} onClick={() => void run(() => removeBlind(blind.id))}>Removed</Button>
                ) : null}
              </li>
            ))}
          </ul>
          {canWrite ? (
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => createBlind(certificateId, {
                  blindTagNumber: blindTag.trim(),
                  lineTagNumber: lineTag.trim(),
                  pointId: pointId || undefined,
                  blindType: "slip_blind",
                }));
              }}
            >
              {blindPoints.length > 1 ? (
                <label className="grid gap-1 text-sm">
                  <span className="font-medium">Point</span>
                  <select className={FIELD} value={pointId} onChange={(event) => setPointId(event.target.value)}>
                    {blindPoints.map((point) => (
                      <option key={point.id} value={point.id}>{point.pointCode}</option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Blind tag</span>
                <input className={FIELD} value={blindTag} onChange={(event) => setBlindTag(event.target.value)} required placeholder="Blind tag number, e.g. B-12" />
              </label>
              <label className="grid gap-1 text-sm">
                <span className="font-medium">Line</span>
                <input className={FIELD} value={lineTag} onChange={(event) => setLineTag(event.target.value)} required placeholder="Line tag, e.g. CW-101" />
              </label>
              <div>
                <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Record blind"}</Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}
      {show("test") && isolated ? (
        <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
          {panel ? null : <h2 className="text-sm font-semibold">Test</h2>}
          <p className="text-sm text-muted-foreground">The isolation stays Isolated while a test is open.</p>
          {openTest ? (
            (() => {
              const openedIds = openTest.pointsTemporarilyDeisolated ?? [];
              const waiting = points.filter(
                (point) => openedIds.includes(point.id) && needsReprove(point, openTest.startedAt),
              );
              const nextReprove = waiting[0] ?? null;
              const allReproved = waiting.length === 0;

              return canWrite || canProve ? (
                <div className="grid gap-3 text-sm">
                  <p>{openTest.testReason}</p>
                  {waiting.length > 0 ? (
                    <p>
                      Re-prove each opened point before finishing:{" "}
                      {waiting.map((point) => point.pointCode).join(", ")}.
                    </p>
                  ) : (
                    <p className="text-muted-foreground">Opened points have a new passing proof.</p>
                  )}
                  {canProve && nextReprove ? (
                    <div className="grid gap-3 rounded-lg border border-border p-3">
                      <p className="font-medium">Re-prove {nextReprove.pointCode}</p>
                      {simpleMode ? (
                        <SimpleCompleteForm
                          key={`reprove-${nextReprove.id}`}
                          point={nextReprove}
                          busy={busy}
                          requireEvidence={requireEvidence}
                          confirmLabel="Zero energy is proved again on this point"
                          submitLabel="Re-prove this point"
                          onComplete={(payload) =>
                            void run(async () => {
                              const { evidence, ...body } = payload;
                              if (evidence) await uploadCertificateEvidence(certificateId, nextReprove.id, "proof", evidence);
                              const updated = await completeSimpleCertificatePoint(certificateId, nextReprove.id, body);
                              onCertificateUpdated?.(updated);
                            })
                          }
                        />
                      ) : (
                        <ProofForm
                          key={`reprove-${nextReprove.id}`}
                          point={nextReprove}
                          busy={busy}
                          requireEvidence={requireEvidence}
                          onRecord={(result, body) =>
                            void run(async () => {
                              const { evidence, ...payload } = body;
                              if (evidence) await uploadCertificateEvidence(certificateId, nextReprove.id, "proof", evidence);
                              const updated = await recordCertificateProof(certificateId, nextReprove.id, {
                                result,
                                ...payload,
                              });
                              onCertificateUpdated?.(updated);
                            })
                          }
                        />
                      )}
                    </div>
                  ) : null}
                  {canWrite ? (
                    <form
                      className="grid gap-3"
                      onSubmit={(event) => {
                        event.preventDefault();
                        void run(async () => {
                          await finishTest(certificateId, openTest.id);
                          setProvedAgain(false);
                          setOpened([]);
                          setReason("");
                        });
                      }}
                    >
                      <label className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          className="mt-1"
                          checked={provedAgain}
                          onChange={(event) => setProvedAgain(event.target.checked)}
                        />
                        <span>Zero energy is proved again on the opened points</span>
                      </label>
                      <div>
                        <Button type="submit" disabled={busy || !provedAgain || !allReproved}>
                          {busy ? "Saving…" : "Finish the test"}
                        </Button>
                      </div>
                    </form>
                  ) : null}
                </div>
              ) : (
                <p className="text-sm">A test is open. {openTest.testReason}</p>
              );
            })()
          ) : canWrite ? (
            <form
              className="grid gap-3 text-sm"
              onSubmit={(event) => {
                event.preventDefault();
                void run(async () => {
                  setProvedAgain(false);
                  await startTest(certificateId, { testReason: reason.trim(), pointIds: opened });
                });
              }}
            >
              <label className="grid gap-1">
                <span className="font-medium">Reason</span>
                <input className={FIELD} value={reason} onChange={(event) => setReason(event.target.value)} required placeholder="Why this change is needed, e.g. lock damaged" />
              </label>
              <div className="grid gap-1">
                {points.map((point) => (
                  <label key={point.id} className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={opened.includes(point.id)}
                      onChange={(event) => setOpened((current) => event.target.checked ? [...current, point.id] : current.filter((id) => id !== point.id))}
                    />
                    <span>{point.pointCode}</span>
                  </label>
                ))}
              </div>
              <div>
                <Button type="submit" disabled={busy || opened.length === 0}>{busy ? "Saving…" : "Start a test"}</Button>
              </div>
            </form>
          ) : null}
        </section>
      ) : null}
      {show("handover") && active && custody ? (
        <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
          {panel ? null : <h2 className="text-sm font-semibold">Handover</h2>}
          {custody.authorityId === profile?.id ? (
            <p className="text-sm text-muted-foreground">Someone else accepts this isolation after the joint inspection.</p>
          ) : canWrite ? (
            <form
              className="grid gap-3 text-sm"
              onSubmit={(event) => {
                event.preventDefault();
                void run(() => acceptHandover(certificateId, notes.trim()));
              }}
            >
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={inspected} onChange={(event) => setInspected(event.target.checked)} />
                <span>The points, locks and keys were inspected together</span>
              </label>
              <label className="grid gap-1">
                <span className="font-medium">Notes</span>
                <input className={FIELD} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Notes for this custody step" />
              </label>
              <div>
                <Button type="submit" disabled={busy || !inspected}>{busy ? "Saving…" : "Accept this isolation"}</Button>
              </div>
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">Waiting for the next authority to accept this isolation.</p>
          )}
        </section>
      ) : null}
      {show("longTerm") && active && custody ? (
        <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
          {panel ? null : <h2 className="text-sm font-semibold">Long-term isolation</h2>}
          <p className="text-sm text-muted-foreground">
            {custody.isLongTerm
              ? `Walk every ${custody.ltiAuditIntervalDays} days.${custody.nextAuditDueDate ? ` Next walk ${custody.nextAuditDueDate.slice(0, 10)}.` : ""} A missed reminder leaves the status unchanged.`
              : "Mark this isolation when it will stay on for weeks."}
          </p>
          {custody.walks.length > 0 ? (
            <ul className="grid gap-1 text-sm">
              {custody.walks.map((walk) => (
                <li key={walk.id}>{walk.walkedAt.slice(0, 10)}{walk.notes ? ` · ${walk.notes}` : ""}</li>
              ))}
            </ul>
          ) : null}
          {canWrite ? (
            <>
              <form
                className="grid gap-3 text-sm"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(() => markLongTerm(certificateId, {
                    isLongTerm: longTerm,
                    ltiReason: ltiReason.trim() || undefined,
                    ltiAuditIntervalDays: Number(interval) || 30,
                  }));
                }}
              >
                <label className="flex items-start gap-2">
                  <input type="checkbox" className="mt-1" checked={longTerm} onChange={(event) => setLongTerm(event.target.checked)} />
                  <span>This isolation is long-term</span>
                </label>
                <label className="grid gap-1">
                  <span className="font-medium">Reason</span>
                  <input className={FIELD} value={ltiReason} onChange={(event) => setLtiReason(event.target.value)} placeholder="Why this change is needed, e.g. lock damaged" />
                </label>
                <label className="grid gap-1">
                  <span className="font-medium">Walk interval in days</span>
                  <input className={FIELD} inputMode="numeric" value={interval} onChange={(event) => setInterval(event.target.value)} placeholder="Days between walks, e.g. 7" />
                </label>
                <div>
                  <Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
                </div>
              </form>
              {custody.isLongTerm ? (
                <form
                  className="grid gap-3 text-sm"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void run(() => recordWalk(certificateId, walkNotes.trim()));
                  }}
                >
                  <label className="grid gap-1">
                    <span className="font-medium">This walk</span>
                    <input className={FIELD} value={walkNotes} onChange={(event) => setWalkNotes(event.target.value)} placeholder="Notes from this walk" />
                  </label>
                  <div>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => void run(() => recordWalk(certificateId, walkNotes.trim()))}>
                      {busy ? "Saving…" : "Record this walk"}
                    </Button>
                  </div>
                </form>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
