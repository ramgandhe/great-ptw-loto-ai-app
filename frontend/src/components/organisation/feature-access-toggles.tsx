"use client";

import {
  FEATURE_LABELS,
  ORG_FEATURE_KEYS,
  PLATFORM_FEATURE_KEYS,
  WORKFORCE_SECTION_KEYS,
  type OwnerAdminFeatureKey,
  type PlatformFeatureKey,
} from "@/lib/organisation/feature-access";

type ToggleMap = Partial<Record<OwnerAdminFeatureKey, boolean>>;

export function FeatureAccessToggles({
  values,
  visibleKeys,
  disabled,
  onChange,
  hideWorkforceChildrenWhenOff = true,
}: {
  values: ToggleMap;
  visibleKeys: readonly OwnerAdminFeatureKey[];
  disabled?: boolean;
  onChange: (key: OwnerAdminFeatureKey, value: boolean) => void;
  hideWorkforceChildrenWhenOff?: boolean;
}) {
  const visible = new Set(visibleKeys);
  const workforceOn = values.workforce !== false;
  const showWorkforceSections =
    !hideWorkforceChildrenWhenOff || (visible.has("workforce") && workforceOn);

  const mainKeys = (["permitProcess", "workforce"] as const).filter((key) => visible.has(key));
  const workforceKeys = WORKFORCE_SECTION_KEYS.filter(
    (key) => visible.has(key) && showWorkforceSections,
  );
  const orgKeys = ORG_FEATURE_KEYS.filter((key) => visible.has(key));

  return (
    <div className="grid gap-6">
      {mainKeys.length > 0 ? (
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">Main navigation</h3>
          {mainKeys.map((key) => (
            <ToggleRow
              key={key}
              label={FEATURE_LABELS[key]}
              checked={values[key] !== false}
              disabled={disabled}
              onChange={(next) => onChange(key, next)}
            />
          ))}
        </section>
      ) : null}

      {workforceKeys.length > 0 ? (
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">Workforce sections</h3>
          <p className="text-sm text-muted-foreground">
            Shown under Workforce when the Workforce tab is on. Employees always remain available.
          </p>
          {workforceKeys.map((key) => (
            <ToggleRow
              key={key}
              label={FEATURE_LABELS[key]}
              checked={values[key] !== false}
              disabled={disabled}
              onChange={(next) => onChange(key, next)}
            />
          ))}
        </section>
      ) : null}

      {orgKeys.length > 0 ? (
        <section className="grid gap-2">
          <h3 className="text-sm font-semibold">Organisation</h3>
          {orgKeys.map((key) => (
            <ToggleRow
              key={key}
              label={FEATURE_LABELS[key]}
              checked={values[key] !== false}
              disabled={disabled}
              onChange={(next) => onChange(key, next)}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}

function ToggleRow({
  label,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  );
}

export const ALL_PLATFORM_TOGGLE_KEYS: PlatformFeatureKey[] = [...PLATFORM_FEATURE_KEYS];
