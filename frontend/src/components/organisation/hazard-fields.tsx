"use client";

import { AppSelect } from "@/components/ui/select";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { StringListField } from "@/components/organisation/string-list-field";
import { NAME_HINT, NAME_PATTERN } from "@/lib/validation";

export const HAZARD_CATEGORY_OTHERS = "Others";

const SEVERITIES = [
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "critical", label: "Critical" },
];

export type HazardDraft = {
  name: string;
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
    category: HAZARD_CATEGORY_OTHERS,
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
  categories,
  autoFocus = false,
}: {
  value: HazardDraft;
  onChange: (next: HazardDraft) => void;
  permitTypes: NamedOption[];
  ppe: NamedOption[];
  categories: string[];
  autoFocus?: boolean;
}) {
  const types = permitTypes.filter((type) => type.code?.trim());
  const categoryOptions = [...new Set([value.category, ...categories].map((name) => name.trim()).filter(Boolean))].sort((a, b) =>
    a.localeCompare(b),
  );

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
          onChange={(event) => onChange({ ...value, name: event.target.value })} placeholder="Hazard name, e.g. Oxygen deficiency" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Category</span>
        <AppSelect
          required
          className={FIELD_CLASS}
          value={value.category}
          onChange={(event) => onChange({ ...value, category: event.target.value })}
        >
          {categoryOptions.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </AppSelect>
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
          onChange={(event) => onChange({ ...value, description: event.target.value })} placeholder="What the hazard is and how it arises" />
      </label>
      <div className="sm:col-span-2">
        <StringListField fullWidth label="Risks" values={value.risks} addLabel="Add risk" onChange={(risks) => onChange({ ...value, risks })} />
      </div>
      <div className="sm:col-span-2">
        <StringListField
          label="Potential consequences"
          values={value.consequences}
          fullWidth
          addLabel="Add consequence"
          onChange={(consequences) => onChange({ ...value, consequences })}
        />
      </div>
      <div className="sm:col-span-2">
        <StringListField fullWidth label="Controls" values={value.controls} addLabel="Add control" onChange={(controls) => onChange({ ...value, controls })} />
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
