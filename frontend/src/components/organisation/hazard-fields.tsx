"use client";

import { AppSelect } from "@/components/ui/select";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { StringListField } from "@/components/organisation/string-list-field";
import { CODE_HINT, CODE_PATTERN, NAME_HINT, NAME_PATTERN } from "@/lib/validation";

const SEVERITIES = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
];

export type HazardDraft = {
  name: string;
  code: string;
  category: string;
  description: string;
  severity: string;
  risks: string[];
  consequences: string[];
  controls: string[];
  permitTypeCodes: string[];
  ppeIds: string[];
};

export function emptyHazardDraft(): HazardDraft {
  return {
    name: "",
    code: "",
    category: "",
    description: "",
    severity: "medium",
    risks: [""],
    consequences: [""],
    controls: [""],
    permitTypeCodes: [],
    ppeIds: [],
  };
}

type NamedOption = { id: string; name: string; code?: string | null };

/** Shared hazard fields. Each screen keeps its own save. */
export function HazardFields({
  value,
  onChange,
  permitTypes,
  ppe,
  autoFocus = false,
}: {
  value: HazardDraft;
  onChange: (next: HazardDraft) => void;
  permitTypes: NamedOption[];
  ppe: NamedOption[];
  autoFocus?: boolean;
}) {
  const types = permitTypes.filter((type) => type.code?.trim());

  return (
    <>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Name</span>
        <input
          required
          autoFocus={autoFocus}
          pattern={NAME_PATTERN}
          title={NAME_HINT}
          maxLength={255}
          className={FIELD_CLASS}
          value={value.name}
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Code</span>
        <input
          required
          pattern={CODE_PATTERN}
          title={CODE_HINT}
          maxLength={64}
          className={`${FIELD_CLASS} font-mono`}
          value={value.code}
          onChange={(event) => onChange({ ...value, code: event.target.value })}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Category</span>
        <input
          required
          pattern={NAME_PATTERN}
          title={NAME_HINT}
          maxLength={255}
          className={FIELD_CLASS}
          value={value.category}
          onChange={(event) => onChange({ ...value, category: event.target.value })}
        />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Risk / severity</span>
        <AppSelect className={FIELD_CLASS} value={value.severity} onChange={(event) => onChange({ ...value, severity: event.target.value })}>
          {SEVERITIES.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">
          Description <span className="font-normal text-muted-foreground">(optional)</span>
        </span>
        <textarea
          rows={3}
          className="rounded-lg border border-border bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          value={value.description}
          onChange={(event) => onChange({ ...value, description: event.target.value })}
        />
      </label>
      <div className="sm:col-span-2">
        <StringListField label="Risks" values={value.risks} addLabel="Add risk" onChange={(risks) => onChange({ ...value, risks })} />
      </div>
      <div className="sm:col-span-2">
        <StringListField
          label="Potential consequences"
          values={value.consequences}
          addLabel="Add consequence"
          onChange={(consequences) => onChange({ ...value, consequences })}
        />
      </div>
      <div className="sm:col-span-2">
        <StringListField label="Controls" values={value.controls} addLabel="Add control" onChange={(controls) => onChange({ ...value, controls })} />
      </div>
      <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="text-sm font-medium">Associated permit types</legend>
        <p className="text-xs text-muted-foreground">Shown when this hazard is offered on a permit of that type.</p>
        {types.length === 0 ? (
          <p className="text-sm text-muted-foreground">No permit types yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {types.map((type) => {
              const code = type.code ?? "";
              const checked = value.permitTypeCodes.includes(code);
              return (
                <label key={type.id} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      onChange({
                        ...value,
                        permitTypeCodes: checked
                          ? value.permitTypeCodes.filter((item) => item !== code)
                          : [...value.permitTypeCodes, code],
                      })
                    }
                  />
                  {type.name}
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
      <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="text-sm font-medium">Associated PPE</legend>
        <p className="text-xs text-muted-foreground">Optional. The link stays if the PPE name or code is later changed.</p>
        {ppe.length === 0 ? (
          <p className="text-sm text-muted-foreground">No PPE items yet.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {ppe.map((item) => {
              const checked = value.ppeIds.includes(item.id);
              return (
                <label key={item.id} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() =>
                      onChange({
                        ...value,
                        ppeIds: checked ? value.ppeIds.filter((id) => id !== item.id) : [...value.ppeIds, item.id],
                      })
                    }
                  />
                  {item.name}
                  {item.code ? <span className="text-muted-foreground">{item.code}</span> : null}
                </label>
              );
            })}
          </div>
        )}
      </fieldset>
    </>
  );
}
