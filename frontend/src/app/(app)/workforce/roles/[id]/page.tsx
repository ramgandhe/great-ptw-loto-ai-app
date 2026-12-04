"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { inUse, OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { toast } from "@/components/ui/toast";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { formatRoleLabel } from "@/lib/auth/rbac";
import { deleteWithAssignmentConfirm } from "@/lib/confirm-delete";
import { rolesAssignableBy } from "@/lib/form-options";
import { sitesApi } from "@/lib/organisation/api";
import { placeApi } from "@/lib/place/api";
import {
  deactivateTenantUser,
  deleteTenantUser,
  listTenantUsers,
  reactivateTenantUser,
  resetTenantUserPassword,
} from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";
import { copyText } from "@/lib/utils";

function displayName(user: TenantUser) {
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username;
}

function coversAllSites(roles: string[]) {
  return roles.some((role) => role === "tenant-owner" || role === "tenant-admin" || role === "org-admin" || role === "platform-admin");
}

export default function WorkforceUserViewPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const id = params.id;
  const { profile, roles: actorRoles } = useAuthProfile();
  const [user, setUser] = useState<TenantUser | null>(null);
  const [sites, setSites] = useState<string[]>([]);
  const [workLocationName, setWorkLocationName] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  function applyUser(next: TenantUser) {
    setUser(next);
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      listTenantUsers(),
      sitesApi.list().then(async (rows) => {
        const groups = await Promise.all(
          rows.filter(inUse).map(async (site) => ({
            name: site.name,
            members: await placeApi.listMembers(site.id).catch(() => []),
            locations: await placeApi.listWorkLocations(site.id).catch(() => []),
          })),
        );
        const userSites = groups
          .filter((group) => group.members.some((member) => member.userId === id))
          .map((group) => group.name);
        const allLocations = groups.flatMap((group) => group.locations);
        return { userSites, allLocations };
      }),
    ])
      .then(([users, siteData]) => {
        if (cancelled) return;
        const found = users.find((row) => row.id === id) ?? null;
        setUser(found);
        const assignedLocId = found?.workLocationId ?? found?.departmentId;
        const locationMatch = siteData.allLocations.find((loc) => loc.id === assignedLocId);
        setWorkLocationName(locationMatch?.pathText || locationMatch?.name || "");
        setSites(siteData.userSites);
        if (!found) setError("This user was not found.");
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
  const password = user?.temporaryPassword ?? "";

  async function resetPassword() {
    if (!user) return;
    if (
      !(await confirmAction(
        `Email a set-password link to ${user.email ?? user.username}? The link works once for 24 hours. The temporary password copy will be cleared.`,
      ))
    ) {
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = await resetTenantUserPassword(user.id);
      applyUser({ ...next, temporaryPassword: null });
      setRevealed(false);
      toast(
        next.emailSent
          ? "Set-password email sent."
          : "Request saved, but the email could not be sent. Try again.",
        next.emailSent ? "success" : "error",
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to email set-password link");
    } finally {
      setBusy(false);
    }
  }

  async function setEnabled(enabled: boolean) {
    if (!user) return;
    const label = user.email ?? user.username;
    const confirmed = enabled
      ? await confirmAction(`Activate ${label}?`)
      : await confirmAction(`Deactivate ${label}? They will not be able to sign in until reactivated.`);
    if (!confirmed) return;
    setBusy(true);
    setError(null);
    try {
      const next = enabled ? await reactivateTenantUser(user.id) : await deactivateTenantUser(user.id);
      applyUser({ ...user, ...next, temporaryPassword: next.temporaryPassword ?? user.temporaryPassword });
      toast(`${label} ${enabled ? "activated" : "deactivated"}`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : enabled ? "Failed to reactivate user" : "Failed to deactivate user");
    } finally {
      setBusy(false);
    }
  }

  async function removeUser() {
    if (!user) return;
    const label = user.email ?? user.username;
    setBusy(true);
    setError(null);
    try {
      const ok = await deleteWithAssignmentConfirm(label, (force) => deleteTenantUser(user.id, force).then(() => undefined));
      if (!ok) return;
      toast(`${label} deleted`);
      router.push("/workforce/roles");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete user");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title={user ? displayName(user) : "User"}
        description="Roles, sites, temporary password (until they set their own), and email reset."
        back={{ href: "/workforce/roles", label: "Users and roles" }}
        action={
          manageable ? (
            <Button type="button" onClick={() => router.push(`/workforce/roles/${id}/edit`)}>
              Edit
            </Button>
          ) : null
        }
      />

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : !user ? null : (
        <>
          <section className="rounded-xl border border-border bg-card p-5">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd className="mt-1">{user.email ?? user.username}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Status</dt>
                <dd className="mt-1">
                  <OrgStatusBadge status={user.enabled ? "active" : "disabled"} />
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Roles</dt>
                <dd className="mt-1">{user.roles.map(formatRoleLabel).join(", ") || "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Work location</dt>
                <dd className="mt-1">{workLocationName || "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Sites</dt>
                <dd className="mt-1">{coversAllSites(user.roles) ? "All sites" : sites.join(", ") || "No sites"}</dd>
              </div>
            </dl>
            {manageable ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {user.enabled ? (
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void setEnabled(false)}>
                    Deactivate
                  </Button>
                ) : (
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void setEnabled(true)}>
                    Activate
                  </Button>
                )}
                <Button type="button" variant="destructive" disabled={busy} onClick={() => void removeUser()}>
                  Delete
                </Button>
              </div>
            ) : null}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-semibold">Password</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              A temporary password can be copied until this person sets their own. Reset sends an email
              link only (no new copy).
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm">{password ? (revealed ? password : "••••••••") : "None stored"}</span>
              {password ? (
                <>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setRevealed((current) => !current)}>
                    {revealed ? "Hide" : "Show"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => void copyText(password).then((ok) => toast(ok ? "Temporary password copied" : "Copy failed", ok ? "success" : "error"))}
                  >
                    Copy
                  </Button>
                </>
              ) : null}
              {manageable ? (
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void resetPassword()}>
                  Email set-password link
                </Button>
              ) : null}
            </div>
          </section>
        </>
      )}
    </AdminPage>
  );
}
