"use client";

import { useEffect, useState } from "react";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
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
} from "@/lib/lototo/certificates";

type SettingsTab = "lototo";

const TABS: { value: SettingsTab; label: string }[] = [
  { value: "lototo", label: "LOTOTO Settings" },
];

export default function OrganisationAppSettingsPage() {
  const { roles } = useAuthProfile();
  const canManage = hasAnyRole(roles, APP_SETTINGS_ROLES);
  const [tab, setTab] = useState<SettingsTab>("lototo");
  const [options, setOptions] = useState<LototoTenantOptions | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!canManage) return;
    getLototoOptions()
      .then(setOptions)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Could not load app settings."));
  }, [canManage]);

  function patch(nextPatch: Partial<LototoTenantOptions>) {
    if (!options) return;
    const previous = options;
    const next = { ...options, ...nextPatch };
    setOptions(next);
    setBusy(true);
    setError(null);
    void saveLototoAppSettings(nextPatch)
      .then(setOptions)
      .catch((err) => {
        setOptions(previous);
        setError(err instanceof ApiError ? err.message : "Could not save App Settings.");
      })
      .finally(() => setBusy(false));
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
    </AdminPage>
  );
}
