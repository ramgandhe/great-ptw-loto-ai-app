"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminPage } from "@/components/layout/admin-page-header";
import { toast } from "@/components/ui/toast";
import { UserAccountForm, userAccountDescription, type UserAccountValues } from "@/components/workforce/user-account-form";
import { loadWorkLocations, userSeesAllWorkLocations } from "@/components/workforce/work-location-assign";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { formatRoleLabel } from "@/lib/auth/rbac";
import { ASSIGNABLE_ROLES, rolesAssignableBy } from "@/lib/form-options";
import { inUse } from "@/components/organisation/org-status-badge";
import type { WorkLocationRecord } from "@/lib/place/api";
import { filledPhone, PHONE_COUNTRIES } from "@/lib/validation";
import { createTenantUser } from "@/lib/workforce/api";

export default function NewUserPage() {
  const router = useRouter();
  const { roles: actorRoles } = useAuthProfile();
  const assignableRoles = ASSIGNABLE_ROLES.filter((option) => rolesAssignableBy(actorRoles).includes(option.value));
  const [values, setValues] = useState<UserAccountValues>({
    name: "",
    email: "",
    phone: `${PHONE_COUNTRIES[0].code} `,
    roles: [],
    workLocationIds: [],
    sendInvitation: true,
  });
  const [workLocations, setWorkLocations] = useState<WorkLocationRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadWorkLocations()
      .then((locations) => {
        if (cancelled) return;
        setWorkLocations(locations);
        setValues((current) => ({ ...current, workLocationIds: locations.filter(inUse).map((row) => row.id) }));
        setReady(true);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Failed to load work locations");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  async function save(next: UserAccountValues) {
    const phone = filledPhone(next.phone);
    const privileged = userSeesAllWorkLocations(next.roles);
    setSaving(true);
    setError(null);
    try {
      const result = await createTenantUser({
        name: next.name.trim(),
        email: next.email.trim(),
        roles: next.roles,
        ...(privileged ? {} : { workLocationIds: next.workLocationIds }),
        ...(phone ? { phone } : {}),
        sendInvitation: next.sendInvitation !== false,
      });
      toast(
        next.sendInvitation === false || result.emailSent
          ? `${result.name} added as ${(result.roles ?? [result.role]).map(formatRoleLabel).join(", ")}`
          : "User created, but the email could not be sent",
        next.sendInvitation === false || result.emailSent ? "success" : "error",
      );
      router.push(`/workforce/roles/${result.id}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create user");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage>
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {!loading && !ready && error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {ready ? (
        <UserAccountForm
          title="Add user"
          description={userAccountDescription}
          back={{ href: "/workforce/roles", label: "Users and roles" }}
          values={values}
          workLocations={workLocations}
          assignableRoles={assignableRoles}
          saving={saving}
          showInvitation
          submitLabel="Add user"
          error={error}
          onChange={setValues}
          onError={setError}
          onSubmit={save}
          onCancel={() => router.push("/workforce/roles")}
        />
      ) : null}
    </AdminPage>
  );
}
