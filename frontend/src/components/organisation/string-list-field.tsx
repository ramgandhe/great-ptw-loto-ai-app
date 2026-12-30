"use client";

import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";

function listPlaceholder(label: string): string {
  const key = label.toLowerCase();
  if (key.includes("risk")) return "One risk, e.g. Oxygen below 19.5%";
  if (key.includes("consequence")) return "One consequence, e.g. Unconsciousness";
  if (key.includes("control")) return "One control, e.g. Continuous gas monitoring";
  return `One ${label.toLowerCase()} item`;
}

export function StringListField({
  label,
  values,
  disabled,
  onChange,
  addLabel,
  fullWidth = false,
}: {
  label: string;
  values: string[];
  disabled?: boolean;
  onChange: (next: string[]) => void;
  addLabel: string;
  /** The line fills the row. The add button stays only as wide as its label. */
  fullWidth?: boolean;
}) {
  const rows = values.length ? values : [""];
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">{label}</p>
      {rows.map((value, index) => (
        <div key={index} className="flex gap-2">
          <input
            className={fullWidth ? `${FIELD_CLASS} min-w-0 flex-1` : FIELD_CLASS}
            value={value}
            disabled={disabled}
            placeholder={listPlaceholder(label)}
            onChange={(event) => {
              const next = [...rows];
              next[index] = event.target.value;
              onChange(next);
            }}
          />
          {disabled ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Remove"
              onClick={() => onChange(rows.filter((_, i) => i !== index))}
            >
              <Trash2 className="size-4" />
            </Button>
          )}
        </div>
      ))}
      {disabled ? null : (
        <Button type="button" variant="outline" size="sm" className={fullWidth ? "w-fit" : undefined} onClick={() => onChange([...rows, ""])}>
          <Plus className="size-4" /> {addLabel}
        </Button>
      )}
    </div>
  );
}
