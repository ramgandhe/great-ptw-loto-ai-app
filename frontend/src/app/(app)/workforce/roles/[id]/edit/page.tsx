"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AdminPage } from "@/components/layout/admin-page-header";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { UserAccountForm, userAccountDescription, type UserAccountValues } from "@/components/workforce/user-account-form";
import { assignedWorkLocationIds, loadWorkLocations, userSeesAllWorkLocations } from "@/components/workforce/work-location-assign";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { formatRoleLabel } from "@/lib/auth/rbac";
import { ASSIGNABLE_ROLES, rolesAssignableBy } from "@/lib/form-options";
import type { WorkLocationRecord } from "@/lib/place/api";
import { filledPhone, PHONE_COUNTRIES } from "@/lib/validation";
import { listTenantUsers, updateTenantUser, updateTenantUserRole } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";

function displayName(user: TenantUser) {
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username;
}

export default function WorkforceUserEditPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const { profile, roles: actorRoles } = useAuthProfile();
  const assignableRoles = ASSIGNABLE_ROLES.filter((option) => rolesAssignableBy(actorRoles).includes(option.value));
  const [user, setUser] = useState<TenantUser | null>(null);
  const [values, setValues] = useState<UserAccountValues | null>(null);
  const [workLocations, setWorkLocations] = useState<WorkLocationRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listTenantUsers(), loadWorkLocations()])
      .then(([users, locations]) => {
        if (cancelled) return;
        const found = users.find((row) => row.id === id) ?? null;
        setUser(found);
        setWorkLocations(locations);
        if (!found) {
          setError("This user was not found.");
          return;
        }
        setValues({
          name: displayName(found),
          email: found.email ?? found.username,
          phone: found.phone || `${PHONE_COUNTRIES[0].code} `,
          roles: found.roles,
          workLocationIds: assignedWorkLocationIds(found),
        });
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof ApiError ? err.message : "Failed to load user");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  const manageable = Boolean(
    user && profile?.id && user.id !== profile.id && user.roles.length > 0 && user.roles.every((role) => rolesAssignableBy(actorRoles).includes(role)),
  );
  const rolesLocked = !user?.enabled || !user.roles.every((role) => assignableRoles.some((option) => option.value === role));
  const back = { href: `/workforce/roles/${id}`, label: user ? displayName(user) : "User" };

  async function save(next: UserAccountValues) {
    if (!user) return;
    const rolesChanged = !rolesLocked && next.roles.slice().sort().join() !== user.roles.slice().sort().join();
    if (rolesChanged && !(await confirmAction(`Change this user's roles to ${next.roles.map(formatRoleLabel).join(", ")}?`))) {
      return;
    }
    const privileged = userSeesAllWorkLocations(next.roles);
    setSaving(true);
    setError(null);
    try {
      // Role first. Profile then stores the ticked areas against the new roles.
      // The other order treats an owner as still privileged and drops the ticks.
      if (rolesChanged) await updateTenantUserRole(user.id, next.roles);
      await updateTenantUser(user.id, {
        name: next.name.trim(),
        phone: filledPhone(next.phone),
        ...(privileged ? {} : { workLocationIds: next.workLocationIds }),
      });
      toast(`${next.name.trim()} updated`);
      router.push(back.href);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update user");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage>
      {loading ? <p className="text-sm text-muted-foreground">Loading…</p> : null}
      {!loading && error && !values ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {!loading && user && !manageable ? <p className="text-sm text-muted-foreground">You cannot edit this user.</p> : null}
      {!loading && values && manageable ? (
        <UserAccountForm
          title="Edit user"
          description={userAccountDescription}
          back={back}
          values={values}
          workLocations={workLocations}
          assignableRoles={assignableRoles}
          emailLocked
          rolesLocked={rolesLocked}
          saving={saving}
          submitLabel="Save user"
          error={error}
          onChange={setValues}
          onError={setError}
          onSubmit={save}
          onCancel={() => router.push(back.href)}
        />
      ) : null}
    </AdminPage>
  );
}
