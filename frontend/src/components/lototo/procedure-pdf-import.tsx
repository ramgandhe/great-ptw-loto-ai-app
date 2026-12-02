"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { FileText, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { ApiError } from "@/lib/api";
import {
  cancelLototoPdfImport,
  confirmLototoPdfImport,
  getLototoPdfImportJob,
  startLototoPdfImport,
  type LototoPdfImportJob,
} from "@/lib/lototo/api";

const STAGE_LABEL: Record<string, string> = {
  queued: "Uploading",
  extracting: "Extracting document",
  interpreting: "Interpreting procedures",
  creating_draft: "Creating draft",
  awaiting_override: "Waiting for confirmation",
  completed: "Done",
  failed: "Failed",
  cancelled: "Cancelled",
};

function warningText(warnings: unknown) {
  if (!Array.isArray(warnings)) return "";
  return warnings
    .map((item) => {
      if (item && typeof item === "object" && "message" in item) return String((item as { message?: string }).message ?? "");
      return "";
    })
    .filter(Boolean)
    .join("\n");
}

export function ProcedurePdfImport() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [stage, setStage] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!busy) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    cancelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
    };
  }, [busy]);

  async function poll(id: string): Promise<LototoPdfImportJob> {
    for (;;) {
      const job = await getLototoPdfImportJob(id);
      setStage(STAGE_LABEL[job.status] ?? job.status);
      if (job.status === "awaiting_override") return job;
      if (job.status === "completed" || job.status === "failed" || job.status === "cancelled") return job;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
  }

  async function handleCancel() {
    if (!jobId || cancelling) return;
    setCancelling(true);
    try {
      await cancelLototoPdfImport(jobId);
      setError("Import cancelled.");
      setStage(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not cancel the import.");
    } finally {
      setCancelling(false);
      setBusy(false);
      setJobId(null);
      setFileName(null);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function runImport(file: File) {
    setBusy(true);
    setCancelling(false);
    setError(null);
    setFileName(file.name);
    setStage("Uploading");
    try {
      const started = await startLototoPdfImport(file);
      setJobId(started.jobId);
      let job = await poll(started.jobId);
      if (job.status === "awaiting_override") {
        const detail = Array.isArray(job.warnings)
          ? (job.warnings[0] as { code?: string; title?: string; status?: string; hasDraft?: boolean })
          : undefined;
        const ok = await confirmAction(
          detail?.code
            ? `Procedure ${detail.code} (${detail.title ?? ""}) already exists as ${detail.status}${detail.hasDraft ? " with a draft" : ""}. Replace the draft from this PDF?`
            : "A procedure with this code already exists. Replace the draft from this PDF?",
          { title: "Replace existing procedure draft?", confirmLabel: "Replace draft", intent: "warning" },
        );
        if (!ok) {
          await cancelLototoPdfImport(job.jobId);
          setError("Import cancelled.");
          setStage(null);
          return;
        }
        await confirmLototoPdfImport(job.jobId);
        job = await poll(job.jobId);
      }
      if (job.status === "completed" && job.procedureId) {
        const notes = warningText(job.warnings);
        if (notes) sessionStorage.setItem(`lototo-pdf-warnings:${job.procedureId}`, notes);
        router.push(`/lototo/procedures/${job.procedureId}`);
        return;
      }
      if (job.status === "cancelled") {
        setError("Import cancelled.");
        setStage(null);
        return;
      }
      setError(warningText(job.errors) || "PDF import failed.");
      setStage(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "PDF import failed.");
      setStage(null);
    } finally {
      setBusy(false);
      setJobId(null);
      setFileName(null);
      setCancelling(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const overlay =
    busy && mounted
      ? createPortal(
          <div
            className="fixed inset-0 z-50 grid place-items-center bg-(--bg-overlay) p-4"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="lototo-pdf-import-title"
            aria-describedby="lototo-pdf-import-stage"
          >
            <div className="w-[min(28rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-6 shadow-lg">
              <div className="flex items-start gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
                  <LoaderCircle className="size-5 animate-spin" aria-hidden />
                </span>
                <div className="min-w-0">
                  <h2 id="lototo-pdf-import-title" className="text-base font-semibold">
                    Importing PDF
                  </h2>
                  {fileName ? <p className="mt-1 truncate text-sm text-muted-foreground">{fileName}</p> : null}
                  <p id="lototo-pdf-import-stage" className="mt-2 text-sm font-medium">
                    {stage ?? "Starting…"}
                  </p>
                </div>
              </div>
              <div className="mt-5 flex justify-end border-t border-border pt-4">
                <Button
                  ref={cancelRef}
                  type="button"
                  variant="outline"
                  disabled={!jobId || cancelling}
                  onClick={() => void handleCancel()}
                >
                  {cancelling ? "Cancelling…" : "Cancel import"}
                </Button>
              </div>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      {overlay}
      <div className="rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Import from PDF</p>
            <p className="text-sm text-muted-foreground">
              Upload one procedure PDF. It is read into a draft, then discarded.
            </p>
          </div>
          <div className="flex gap-2">
            <input
              ref={inputRef}
              type="file"
              accept=".pdf,application/pdf"
              className="sr-only"
              disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void runImport(file);
              }}
            />
            <Button type="button" variant="outline" disabled={busy} onClick={() => inputRef.current?.click()}>
              <FileText aria-hidden />
              Upload PDF
            </Button>
          </div>
        </div>
        {error ? (
          <pre className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg bg-destructive/10 p-3 text-xs text-destructive">
            {error}
          </pre>
        ) : null}
      </div>
    </>
  );
}
