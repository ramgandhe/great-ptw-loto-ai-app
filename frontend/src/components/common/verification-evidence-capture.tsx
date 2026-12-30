"use client";

import { Camera } from "lucide-react";
import { cn } from "@/lib/utils";
import { EvidenceChooser } from "@/components/common/evidence-chooser";

export interface VerificationEvidenceCaptureProps {
  visible: boolean;
  label?: string;
  hint?: string;
  file?: File | null;
  onFileChange: (file: File | null) => void;
  comment?: string;
  onCommentChange?: (comment: string) => void;
  showComment?: boolean;
  disabled?: boolean;
  className?: string;
}

export function VerificationEvidenceCapture({
  visible,
  label = "Attach verification evidence (photo, geo photo, or PDF)",
  hint = "Optional — photos, live/geo photos, or signed documents up to 10 MB",
  file = null,
  onFileChange,
  comment = "",
  onCommentChange,
  showComment = false,
  disabled = false,
  className,
}: VerificationEvidenceCaptureProps) {
  if (!visible) return null;

  return (
    <div
      className={cn(
        "mt-2.5 rounded-lg border border-dashed border-border/80 bg-muted/20 p-3 text-sm transition-all",
        className,
      )}
    >
      <div className="flex items-center gap-1.5 font-medium text-foreground text-xs text-muted-foreground uppercase tracking-wider mb-2">
        <Camera className="h-3.5 w-3.5" />
        <span>{label}</span>
        <span className="text-[10px] font-normal text-muted-foreground lowercase ml-1">(optional)</span>
      </div>

      <EvidenceChooser file={file} onFileChange={onFileChange} disabled={disabled} />
      {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}

      {showComment && onCommentChange && (
        <div className="mt-2">
          <input
            type="text"
            disabled={disabled}
            value={comment}
            onChange={(e) => onCommentChange(e.target.value)}
            placeholder="What this evidence shows, e.g. lock applied at MCC-2"
            className="w-full rounded-md border border-input bg-background px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
      )}
    </div>
  );
}
