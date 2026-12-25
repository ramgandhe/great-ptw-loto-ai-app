"use client";

import { useEffect, useState } from "react";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { FeatureAccessToggles } from "@/components/organisation/feature-access-toggles";
import { SegmentedToggle } from "@/components/ui/toggle-group";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { hasAnyRole } from "@/lib/auth/rbac";
import { APP_SETTINGS_ROLES } from "@/lib/auth/roles";
import {
  getLototoOptions,
  saveLototoAppSettings,
  type LototoExecutionMode,
  type LototoTenantOptions,
  type SiteSafetyEditMode,
} from "@/lib/lototo/certificates";
import { organisationLockApi, type OrganisationLockStatus } from "@/lib/organisation/api";
import type { OwnerAdminFeatureAccess, OwnerAdminFeatureKey } from "@/lib/organisation/feature-access";
import {
  getOwnerAdminFeatureSettings,
  saveOwnerAdminFeatureSettings,
  type OwnerAdminFeatureSettings,
} from "@/lib/organisation/feature-access-api";
import { useFeatureAccess } from "@/lib/organisation/feature-access-context";

type SettingsTab = "permit" | "lototo" | "features" | "security";

const TABS: { value: SettingsTab; label: string }[] = [
  { value: "permit", label: "Permit Settings" },
  { value: "lototo", label: "LOTOTO Settings" },
  { value: "features", label: "Feature Access Settings" },
  { value: "security", label: "Security Settings" },
];

const SITE_SAFETY_MODES: { value: SiteSafetyEditMode; label: string; help: string }[] = [
  {
    value: "none",
    label: "No restriction",
    help: "Normal draft permissions apply. Assigned editors can change Site Safety as today.",
  },
  {
    value: "partial",
    label: "Partial restriction",
    help: "Configured place/type/asset Site Safety cannot be removed or weakened. Operators can still add hazards, PPE, LOTOTO, and gas tests.",
  },
  {
    value: "full",
    label: "Full restriction",
    help: "Site Safety stays as configured. Isolation name, crew, verifiers, and PPE quantity stay editable. Only Owner and Admin can change locked fields.",
  },
];

export default function OrganisationAppSettingsPage() {
  const { roles } = useAuthProfile();
  const canManage = hasAnyRole(roles, APP_SETTINGS_ROLES);
  const { refresh: refreshFeatures } = useFeatureAccess();
  const [tab, setTab] = useState<SettingsTab>("permit");
  const [options, setOptions] = useState<LototoTenantOptions | null>(null);
  const [featureSettings, setFeatureSettings] = useState<OwnerAdminFeatureSettings | null>(null);
  const [lockStatus, setLockStatus] = useState<OrganisationLockStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!canManage) return;
    getLototoOptions()
      .then(setOptions)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load app settings."));
    organisationLockApi
      .status()
      .then(setLockStatus)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load Security Settings."));
  }, [canManage]);

  useEffect(() => {
    if (!canManage || tab !== "features") return;
    let cancelled = false;
    getOwnerAdminFeatureSettings()
      .then((settings) => {
        if (!cancelled) setFeatureSettings(settings);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof ApiError ? err.message : "Could not load Feature Access Settings.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, [canManage, tab]);

  /** Shows the change at once and puts the previous value back if saving fails. */
  function save<T>(
    previous: T,
    next: T,
    setValue: (value: T) => void,
    request: () => Promise<T>,
    failMessage: string,
    onSaved?: () => void,
  ) {
    setValue(next);
    setBusy(true);
    setError(null);
    void request()
      .then((saved) => {
        setValue(saved);
        onSaved?.();
      })
      .catch((err) => {
        setValue(previous);
        setError(err instanceof ApiError ? err.message : failMessage);
      })
      .finally(() => setBusy(false));
  }

  function patch(nextPatch: Partial<LototoTenantOptions>) {
    if (!options) return;
    save(options, { ...options, ...nextPatch }, setOptions, () => saveLototoAppSettings(nextPatch), "Could not save App Settings.");
  }

  function patchFeature(key: OwnerAdminFeatureKey, value: boolean) {
    if (!featureSettings) return;
    const nextOwnerAdmin = { ...featureSettings.ownerAdmin, [key]: value } as OwnerAdminFeatureAccess;
    save(
      featureSettings,
      { ...featureSettings, ownerAdmin: nextOwnerAdmin },
      setFeatureSettings,
      () => saveOwnerAdminFeatureSettings({ [key]: value }),
      "Could not save Feature Access Settings.",
      () => void refreshFeatures(),
    );
  }

  function patchPasswordRequired(passwordRequired: boolean) {
    if (!lockStatus) return;
    save(
      lockStatus,
      { ...lockStatus, passwordRequired },
      setLockStatus,
      () => organisationLockApi.saveSettings(passwordRequired),
      "Could not save Security Settings.",
    );
  }

  if (!canManage) {
    return (
      <AdminPage>
        <AdminPageHeader
          title="App Settings"
          description="Only the tenant owner can view and change these settings."
        />
        <p className="text-sm text-muted-foreground">You do not have access to App Settings.</p>
      </AdminPage>
    );
  }

  const mode: LototoExecutionMode = options?.executionMode === "simple" ? "simple" : "standard";

  return (
    <AdminPage>
      <AdminPageHeader
        title="App Settings"
        description="Tenant-wide preferences. Only the tenant owner can change these."
      >
        <SegmentedToggle
          label="App Settings tabs"
          options={TABS}
          value={tab}
          onChange={setTab}
        />
      </AdminPageHeader>

      {error ? <p className="text-sm text-destructive">{error}</p> : null}

      {tab === "permit" ? (
        <div className="grid max-w-3xl gap-4">
          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Site Safety edit restriction</h2>
            <p className="text-sm text-muted-foreground">
              Controls whether draft Site Safety (hazards, PPE, LOTOTO attach, gas testing) can be changed
              away from work location / asset / permit-type configuration. Applies on web and mobile drafts.
              Owner and Admin can always edit. Default is no restriction.
            </p>
            {options ? (
              <div className="grid gap-2">
                {SITE_SAFETY_MODES.map((item) => (
                  <label key={item.value} className="flex items-start gap-2 text-sm">
                    <input
                      type="radio"
                      className="mt-1"
                      name="siteSafetyEditMode"
                      checked={(options.siteSafetyEditMode ?? "none") === item.value}
                      disabled={busy}
                      onChange={() => patch({ siteSafetyEditMode: item.value })}
                    />
                    <span>
                      {item.label}
                      <span className="mt-1 block text-muted-foreground">{item.help}</span>
                    </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>
          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Safety officer</h2>
            <p className="text-sm text-muted-foreground">
              Off until you turn it on. When it is on, a permit cannot be submitted until at least one
              safety officer is chosen. A draft can still be saved without one.
            </p>
            {options ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={options.safetyOfficerRequired === true}
                  disabled={busy}
                  onChange={(event) => patch({ safetyOfficerRequired: event.target.checked })}
                />
                <span>Require a safety officer on every permit</span>
              </label>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>
        </div>
      ) : null}

      {tab === "lototo" ? (
        <div className="grid max-w-3xl gap-4">
          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Isolation execution mode</h2>
            <p className="text-sm text-muted-foreground">
              Applies to new isolations when they start. Open isolations keep the mode frozen at start.
            </p>
            {options ? (
              <div className="grid gap-2">
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    className="mt-1"
                    name="executionMode"
                    checked={mode === "standard"}
                    disabled={busy}
                    onChange={() => patch({ executionMode: "standard" })}
                  />
                  <span>
                    Standard (industry)
                    <span className="mt-1 block text-muted-foreground">
                      Apply each point, then prove with energy-matched fields (meter LDL, instrument, etc.).
                    </span>
                  </span>
                </label>
                <label className="flex items-start gap-2 text-sm">
                  <input
                    type="radio"
                    className="mt-1"
                    name="executionMode"
                    checked={mode === "simple"}
                    disabled={busy}
                    onChange={() => patch({ executionMode: "simple" })}
                  />
                  <span>
                    Simple (practical)
                    <span className="mt-1 block text-muted-foreground">
                      One action per point: confirm done, optional note, optional lock/tag, evidence when required.
                    </span>
                  </span>
                </label>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>

          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Site LOTOTO rules</h2>
            <p className="text-sm text-muted-foreground">
              All switches default off. Turn on only when the site rule requires it.
            </p>
            {options ? (
              <>
                {(
                  [
                    ["requireEvidencePhoto", "Require evidence photo on apply, pass proof, and restore"],
                    ["requireSecondApprovalBeforeIsolate", "Second authorised approval before isolation starts"],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={options[key]}
                      disabled={busy}
                      onChange={(event) => patch({ [key]: event.target.checked })}
                    />
                    <span>{label}</span>
                  </label>
                ))}
                {mode === "standard" ? (
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={options.requireDistinctProver}
                      disabled={busy}
                      onChange={(event) => patch({ requireDistinctProver: event.target.checked })}
                    />
                    <span>
                      Prover must differ from the person who applied the lock
                      <span className="mt-1 block text-muted-foreground">
                        Standard mode only. Ignored for simple-mode isolations.
                      </span>
                    </span>
                  </label>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Distinct prover is hidden in Simple mode (one action per point).
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>

          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Procedure library</h2>
            <p className="text-sm text-muted-foreground">
              Controls how procedures behave when a work location or asset is missing from the organisation.
            </p>
            {options ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={options.allowCreatePlaceOnProcedure}
                  disabled={busy}
                  onChange={(event) => patch({ allowCreatePlaceOnProcedure: event.target.checked })}
                />
                <span>
                  Allow Work Location / Asset creation if not present when creating procedures
                  <span className="mt-1 block text-muted-foreground">
                    When on, Save draft can offer to add a missing work location or asset. When off, Save draft
                    warns that the place is not assigned and keeps the draft unlinked.
                  </span>
                </span>
              </label>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>
        </div>
      ) : null}

      {tab === "features" ? (
        <div className="grid max-w-3xl gap-4">
          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Feature Access Settings</h2>
            <p className="text-sm text-muted-foreground">
              Choose which areas Tenant Admins can see. Items turned off by the platform are not listed
              here. Defaults are all on until you change them.
            </p>
            {featureSettings ? (
              featureSettings.editableKeys.length > 0 ? (
                <FeatureAccessToggles
                  values={featureSettings.ownerAdmin}
                  visibleKeys={featureSettings.editableKeys}
                  disabled={busy}
                  onChange={patchFeature}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  No configurable features are available for this organisation right now.
                </p>
              )
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>
        </div>
      ) : null}

      {tab === "security" ? (
        <div className="grid max-w-3xl gap-4">
          <section className="grid gap-3 rounded-xl border border-border bg-card p-4">
            <h2 className="text-sm font-semibold">Organisation password</h2>
            <p className="text-sm text-muted-foreground">
              On by default. When it is on, the tenant owner and tenant admins enter their own password when
              they open Organisation. It is asked again after 5 minutes away from Organisation.
            </p>
            {lockStatus ? (
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={lockStatus.passwordRequired}
                  disabled={busy}
                  onChange={(event) => patchPasswordRequired(event.target.checked)}
                />
                <span>Ask for password when entering Organisation</span>
              </label>
            ) : (
              <p className="text-sm text-muted-foreground">Loading…</p>
            )}
          </section>
        </div>
      ) : null}
    </AdminPage>
  );
}
