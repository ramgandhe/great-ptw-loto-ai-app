"use client";

import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

const ACCEPT = "image/*,application/pdf";

export function EvidenceChooser({
  file,
  onFileChange,
  inputId,
  disabled = false,
}: {
  file: File | null;
  onFileChange: (file: File | null) => void;
  inputId?: string;
  disabled?: boolean;
}) {
  const generatedId = useId();
  const id = inputId ?? generatedId;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const [shot, setShot] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || shot) return;
    let stream: MediaStream | null = null;
    let cancelled = false;
    setCameraError(null);
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((next) => {
        if (cancelled) {
          next.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = next;
        if (videoRef.current) {
          videoRef.current.srcObject = next;
          void videoRef.current.play();
        }
      })
      .catch(() => {
        if (!cancelled) setCameraError("The camera could not be opened. Choose a file instead.");
      });
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [open, shot]);

  function closeCamera() {
    setOpen(false);
    setShot(null);
    setCameraError(null);
  }

  function capture() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    setShot(canvas.toDataURL("image/jpeg", 0.9));
  }

  async function usePhoto() {
    if (!shot) return;
    const response = await fetch(shot);
    const blob = await response.blob();
    onFileChange(new File([blob], `evidence-${Date.now()}.jpg`, { type: "image/jpeg" }));
    closeCamera();
  }

  if (file) {
    return (
      <span className="flex min-w-0 max-w-64 items-center gap-1 text-xs text-muted-foreground">
        <span className="truncate">{file.name}</span>
        <button
          type="button"
          className="shrink-0 rounded p-1 hover:bg-muted"
          aria-label={`Remove ${file.name}`}
          disabled={disabled}
          onClick={() => onFileChange(null)}
        >
          <X className="size-3.5" />
        </button>
      </span>
    );
  }

  return (
    <>
      <span className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1">
        <button
          type="button"
          className="text-sm text-primary disabled:opacity-50"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          Take photo
        </button>
        <label htmlFor={id} className={disabled ? "text-sm text-primary opacity-50" : "cursor-pointer text-sm text-primary"}>
          Choose file
          <input
            id={id}
            type="file"
            accept={ACCEPT}
            disabled={disabled}
            className="sr-only"
            onChange={(event) => {
              onFileChange(event.target.files?.[0] ?? null);
              event.target.value = "";
            }}
          />
        </label>
      </span>
      {open ? (
        <div className="fixed inset-0 z-50 grid content-center gap-3 bg-background/95 p-4" role="dialog" aria-modal="true" aria-label="Take photo">
          {shot ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shot} alt="Captured evidence" className="mx-auto max-h-[60vh] w-full object-contain" />
          ) : (
            <video ref={videoRef} className="mx-auto max-h-[60vh] w-full bg-muted object-contain" playsInline muted />
          )}
          {cameraError ? (
            <p role="alert" className="text-sm text-destructive">
              {cameraError}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-center gap-2">
            {shot ? (
              <>
                <Button type="button" onClick={() => void usePhoto()}>
                  Use photo
                </Button>
                <Button type="button" variant="outline" onClick={() => setShot(null)}>
                  Recapture
                </Button>
              </>
            ) : (
              <Button type="button" onClick={capture} disabled={Boolean(cameraError)}>
                Capture
              </Button>
            )}
            <Button type="button" variant="ghost" onClick={closeCamera}>
              Cancel
            </Button>
          </div>
        </div>
      ) : null}
    </>
  );
}
