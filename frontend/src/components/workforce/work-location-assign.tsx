"use client";

import { inUse } from "@/components/organisation/org-status-badge";
import { sitesApi } from "@/lib/organisation/api";
import { placeApi, type WorkLocationRecord } from "@/lib/place/api";

export function userSeesAllWorkLocations(roles: readonly string[]) {
  return roles.some(
    (role) =>
      role === "tenant-owner" || role === "tenant-admin" || role === "org-admin" || role === "platform-admin",
  );
}

export async function loadWorkLocations(): Promise<WorkLocationRecord[]> {
  const sites = await sitesApi.list();
  const groups = await Promise.all(
    sites.filter(inUse).map((site) => placeApi.listWorkLocations(site.id, { includeInactive: true })),
  );
  return groups.flat();
}

/** Site names keyed by user id. A failed site fails the load; it is not shown as "no sites". */
export async function loadSiteNamesByUser(): Promise<Record<string, string[]>> {
  const sites = await sitesApi.list();
  const groups = await Promise.all(
    sites.filter(inUse).map(async (site) => ({
      name: site.name,
      members: await placeApi.listMembers(site.id),
    })),
  );
  const names: Record<string, string[]> = {};
  for (const group of groups) {
    for (const member of group.members) {
      (names[member.userId] ??= []).push(group.name);
    }
  }
  return names;
}

/** Membership rows are the areas. An empty list means no areas, not the old single column. */
export function assignedWorkLocationIds(user: {
  workLocationIds?: string[] | null;
  workLocationId?: string | null;
}): string[] {
  if (Array.isArray(user.workLocationIds)) return user.workLocationIds;
  return user.workLocationId ? [user.workLocationId] : [];
}

export function WorkLocationAssignField({
  locations,
  selectedIds,
  onChange,
}: {
  locations: WorkLocationRecord[];
  selectedIds: string[];
  onChange: (next: string[]) => void;
}) {
  const selected = new Set(selectedIds);
  const visible = locations.filter((row) => inUse(row) || selected.has(row.id));
  const visibleIds = visible.map((row) => row.id);
  const ticked = visible.filter((row) => selected.has(row.id)).length;
  const all = visible.length > 0 && ticked === visible.length;
  const some = ticked > 0 && !all;

  function toggle(id: string) {
    onChange(selected.has(id) ? selectedIds.filter((entry) => entry !== id) : [...selectedIds, id]);
  }

  function toggleAll() {
    onChange(all ? selectedIds.filter((id) => !visibleIds.includes(id)) : [...new Set([...selectedIds, ...visibleIds])]);
  }

  return (
    <fieldset className="grid gap-2 sm:col-span-2">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={all}
          ref={(element) => {
            if (element) element.indeterminate = some;
          }}
          disabled={visible.length === 0}
          onChange={toggleAll}
        />
        Work locations
        <span className="font-normal text-muted-foreground">(optional)</span>
      </label>
      <p className="text-sm text-muted-foreground">
        Tick the areas this person works in. A parent includes the locations under it. None means they cannot work in any area.
      </p>
      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No work locations yet.</p>
      ) : (
        <div className="grid max-h-64 gap-2 overflow-y-auto rounded-md border border-border p-3">
          {visible.map((location) => (
            <label key={location.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={selected.has(location.id)} onChange={() => toggle(location.id)} />
              <span>
                {location.pathText || location.name}
                {location.status === "inactive" ? (
                  <span className="ml-2 text-xs text-muted-foreground">(inactive)</span>
                ) : null}
              </span>
            </label>
          ))}
        </div>
      )}
    </fieldset>
  );
}

export async function confirmEmptyLocationAssignment(
  selectedIds: string[],
  confirmAction: (message: string) => Promise<boolean>,
  roles: readonly string[] = [],
): Promise<boolean> {
  if (userSeesAllWorkLocations(roles) || selectedIds.length > 0) return true;
  return confirmAction(
    "No work locations selected. This person will have no areas until you tick some. Continue?",
  );
}
