"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { ApiError } from "@/lib/api";
import { loadSiteNamesByUser, userSeesAllWorkLocations } from "@/components/workforce/work-location-assign";
import { listTenantUsers } from "@/lib/workforce/api";
import type { TenantUser } from "@/lib/workforce/types";
import { formatRoleLabel } from "@/lib/auth/rbac";
import { Button } from "@/components/ui/button";
import { RowActions } from "@/components/ui/row-actions";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { AdminPage, AdminPageHeader } from "@/components/layout/admin-page-header";

export default function UserRolesPage() {
  const router = useRouter();
  const [users, setUsers] = useState<TenantUser[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [sitesByUser, setSitesByUser] = useState<Record<string, string[]>>({});
  const [sitesError, setSitesError] = useState<string | null>(null);

  useEffect(() => {
    listTenantUsers()
      .then(setUsers)
      .catch((err) => setError(err instanceof ApiError ? err.message : "Failed to load users"))
      .finally(() => setLoading(false));
    loadSiteNamesByUser()
      .then(setSitesByUser)
      .catch((err) => setSitesError(err instanceof ApiError ? err.message : "Failed to load sites"));
  }, []);

  return (
    <AdminPage>
      <AdminPageHeader
        title="Users and roles"
        description="People who can sign in, with a login role. They get a set-password email; you can copy the temporary password until they set their own."
        action={
          <Button type="button" size="lg" onClick={() => router.push("/workforce/roles/new")}>
            <Plus aria-hidden />
            Add user
          </Button>
        }
      />

      {error ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}
      {sitesError ? (
        <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {sitesError}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : users.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No users yet</p>
          <p className="mt-1 text-sm text-muted-foreground">Add the first user so they can sign in.</p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Roles</th>
                <th className="px-4 py-2.5">Sites</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id} className="row-hover border-t border-border first:border-t-0">
                  <td className="px-4 py-3">
                    <span className="block font-medium">
                      {user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.username}
                    </span>
                    <span className="block text-xs text-muted-foreground">{user.email ?? user.username}</span>
                  </td>
                  <td className="px-4 py-3">{user.roles.map(formatRoleLabel).join(", ")}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {userSeesAllWorkLocations(user.roles)
                      ? "All sites"
                      : sitesError
                        ? "—"
                        : sitesByUser[user.id]?.join(", ") || "No sites"}
                  </td>
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={user.enabled ? "active" : "disabled"} />
                  </td>
                  <td className="px-4 py-3">
                    <RowActions actions={[{ label: "View", onClick: () => router.push(`/workforce/roles/${user.id}`) }]} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AdminPage>
  );
}
