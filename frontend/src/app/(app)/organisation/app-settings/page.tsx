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
        <section className="grid max-w-3xl gap-3 rounded-xl border border-border bg-card p-4">
          <h2 className="text-sm font-semibold">LOTOTO Settings</h2>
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
                onChange={(event) => {
                  const next = { ...options, allowCreatePlaceOnProcedure: event.target.checked };
                  setOptions(next);
                  setBusy(true);
                  setError(null);
                  void saveLototoAppSettings({ allowCreatePlaceOnProcedure: event.target.checked })
                    .then(setOptions)
                    .catch((err) => {
                      setOptions(options);
                      setError(err instanceof ApiError ? err.message : "Could not save App Settings.");
                    })
                    .finally(() => setBusy(false));
                }}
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
      ) : null}
    </AdminPage>
  );
}
