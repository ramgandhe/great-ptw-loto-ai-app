"use client";

import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { AppSelect } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { FIELD_CLASS } from "@/components/layout/admin-page-header";
import { HazardLinks } from "@/components/organisation/hazard-links";
import { LototoPlaceFields } from "@/components/organisation/lototo-place-fields";
import { userSeesAllWorkLocations } from "@/components/workforce/work-location-assign";
import { fitGeneratedCode } from "@/lib/lototo/place-code";
import type { NamedType, WorkLocationRecord } from "@/lib/place/api";
import type { TenantUser } from "@/lib/workforce/types";

export type WorkLocationDraft = {
  name: string;
  code: string;
  parentId: string;
  locationTypeId: string;
  description: string;
  hazardIds: string[];
  lototoRequired: boolean;
  lototoProcedureIds: string[];
};

export type LocationPersonDraft = {
  userId: string;
  isApprover: boolean;
  isSafetyOfficer: boolean;
};

export const emptyWorkLocationDraft = (): WorkLocationDraft => ({
  name: "",
  code: "",
  parentId: "",
  locationTypeId: "",
  description: "",
  hazardIds: [],
  lototoRequired: false,
  lototoProcedureIds: [],
});

export function personName(user: TenantUser): string {
  return user.name || [user.firstName, user.lastName].filter(Boolean).join(" ") || user.email || user.username;
}

export function locationAncestorChain<T extends { id: string; parentId: string | null }>(
  startId: string | null,
  locations: T[],
): T[] {
  const byId = new Map(locations.map((row) => [row.id, row]));
  const chain: T[] = [];
  let current: string | null = startId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    seen.add(current);
    const row = byId.get(current);
    if (!row) break;
    chain.push(row);
    current = row.parentId;
  }
  return chain;
}

export function locationCodeFromName(name: string): string {
  const slug = name
    .trim()
    .toUpperCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug || !/^[\p{L}\p{N}]/u.test(slug)) return "";
  return fitGeneratedCode(slug);
}

function hasRole(user: TenantUser, role: string): boolean {
  return user.roles.includes(role) || (role === "permit-approver" && user.roles.includes("hod"));
}

export function assignableLocationPeople(people: TenantUser[]): TenantUser[] {
  return people.filter((user) => user.enabled && !userSeesAllWorkLocations(user.roles));
}

export function defaultLocationPeople(people: TenantUser[]): LocationPersonDraft[] {
  return assignableLocationPeople(people).map((user) => ({
    userId: user.id,
    isApprover: hasRole(user, "permit-approver"),
    isSafetyOfficer: hasRole(user, "safety-officer"),
  }));
}

function personRow(userId: string, selection: LocationPersonDraft[]): LocationPersonDraft {
  return selection.find((row) => row.userId === userId) ?? { userId, isApprover: false, isSafetyOfficer: false };
}

function keepPersonRow(row: LocationPersonDraft, extraMemberIds: Set<string>): boolean {
  return row.isApprover || row.isSafetyOfficer || extraMemberIds.has(row.userId);
}

/** Fields shared by adding and editing a work location. */
export function WorkLocationFields({
  form,
  parents,
  types,
  onChange,
  codeLocked,
  onCodeLock,
}: {
  form: WorkLocationDraft;
  parents: WorkLocationRecord[];
  types: NamedType[];
  onChange: (next: WorkLocationDraft) => void;
  codeLocked?: boolean;
  onCodeLock?: () => void;
}) {
  return (
    <>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Name<span className="text-destructive"> *</span>
        </span>
        <input
          required
          className={FIELD_CLASS}
          value={form.name}
          onChange={(event) => {
            const name = event.target.value;
            onChange({
              ...form,
              name,
              code: codeLocked ? form.code : locationCodeFromName(name),
            });
          }} placeholder="Name of the location, e.g. Pump house" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Code<span className="text-destructive"> *</span>
        </span>
        <input
          required
          className={FIELD_CLASS}
          value={form.code}
          onChange={(event) => {
            onCodeLock?.();
            onChange({ ...form, code: event.target.value });
          }} placeholder="Short code, e.g. PUMP-HOUSE" />
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">
          Nest under<span className="font-normal text-muted-foreground"> (optional)</span>
        </span>
        <AppSelect className={FIELD_CLASS} value={form.parentId} onChange={(event) => onChange({ ...form, parentId: event.target.value })}>
          <option value="">None (top of the site)</option>
          {parents.map((row) => (
            <option key={row.id} value={row.id}>
              {row.pathText || row.name}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm">
        <span className="font-medium">Type</span>
        <AppSelect
          className={FIELD_CLASS}
          value={form.locationTypeId}
          onChange={(event) => onChange({ ...form, locationTypeId: event.target.value })}
        >
          <option value="">No type</option>
          {types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </AppSelect>
      </label>
      <label className="grid gap-1.5 text-sm sm:col-span-2">
        <span className="font-medium">Description</span>
        <textarea
          className={`${FIELD_CLASS} h-20 py-2`}
          value={form.description}
          onChange={(event) => onChange({ ...form, description: event.target.value })} placeholder="What this location is used for" />
      </label>
    </>
  );
}

export function ConfigurePanel({
  title,
  summary,
  open,
  onToggle,
  onFirstOpen,
  children,
}: {
  title: string;
  summary?: string;
  open: boolean;
  onToggle: () => void;
  onFirstOpen?: () => void;
  children: ReactNode;
}) {
  return (
    <div className="flex w-full flex-col gap-3 sm:col-span-2">
      <Button
        type="button"
        variant="outline"
        className="w-full justify-between"
        aria-expanded={open}
        onClick={() => {
          if (!open) onFirstOpen?.();
          onToggle();
        }}
      >
        <span>
          {title}
          {summary ? <span className="font-normal text-muted-foreground"> · {summary}</span> : null}
        </span>
        <ChevronDown
          aria-hidden
          className={`size-4 shrink-0 transition-transform motion-reduce:transition-none ${open ? "rotate-180" : ""}`}
        />
      </Button>
      {open ? children : null}
    </div>
  );
}

export function WorkLocationHazardFields({
  hazardIds,
  onChange,
}: {
  hazardIds: string[];
  onChange: (ids: string[]) => void;
}) {
  return <HazardLinks hazardIds={hazardIds} onChange={onChange} />;
}

function PersonTickList({
  title,
  hint,
  emptyText,
  users,
  isChecked,
  onToggle,
  onToggleAll,
}: {
  title: string;
  hint: string;
  emptyText: string;
  users: TenantUser[];
  isChecked: (userId: string) => boolean;
  onToggle: (user: TenantUser) => void;
  onToggleAll: (on: boolean) => void;
}) {
  const ticked = users.filter((user) => isChecked(user.id)).length;
  const all = users.length > 0 && ticked === users.length;
  const some = ticked > 0 && !all;

  return (
    <div className="grid gap-2">
      <label className="flex items-center gap-2 text-sm font-medium">
        <input
          type="checkbox"
          checked={all}
          ref={(element) => {
            if (element) element.indeterminate = some;
          }}
          disabled={users.length === 0}
          onChange={() => onToggleAll(!all)}
        />
        {title}
      </label>
      <p className="text-sm text-muted-foreground">{hint}</p>
      {users.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <div className="grid max-h-56 gap-2 overflow-y-auto rounded-md border border-border p-3">
          {users.map((user) => (
            <label key={user.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={isChecked(user.id)} onChange={() => onToggle(user)} />
              {personName(user)}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

export function WorkLocationPeopleFields({
  people,
  selection,
  onChange,
}: {
  people: TenantUser[];
  selection: LocationPersonDraft[];
  onChange: (next: LocationPersonDraft[]) => void;
}) {
  const assignable = assignableLocationPeople(people);
  const approvers = assignable.filter((user) => hasRole(user, "permit-approver"));
  const safetyOfficers = assignable.filter((user) => hasRole(user, "safety-officer"));
  const others = assignable.filter((user) => !hasRole(user, "permit-approver") && !hasRole(user, "safety-officer"));
  const otherIds = new Set(
    selection.filter((row) => !row.isApprover && !row.isSafetyOfficer).map((row) => row.userId),
  );

  function upsert(userId: string, patch: Partial<LocationPersonDraft>, keepAsOther: boolean) {
    const current = personRow(userId, selection);
    const nextRow = { ...current, ...patch };
    const without = selection.filter((row) => row.userId !== userId);
    const extra = new Set(otherIds);
    if (keepAsOther) extra.add(userId);
    else extra.delete(userId);
    onChange(keepPersonRow(nextRow, extra) ? [...without, nextRow] : without);
  }

  function setApprover(user: TenantUser, on: boolean) {
    upsert(user.id, { isApprover: on }, on ? otherIds.has(user.id) : true);
  }

  function setSafety(user: TenantUser, on: boolean) {
    upsert(user.id, { isSafetyOfficer: on }, on ? otherIds.has(user.id) : true);
  }

  function setOther(user: TenantUser, on: boolean) {
    upsert(user.id, {}, on);
  }

  function setApprovers(on: boolean) {
    const extra = new Set(otherIds);
    const byId = new Map(selection.map((row) => [row.userId, row]));
    for (const user of approvers) {
      const current = byId.get(user.id) ?? { userId: user.id, isApprover: false, isSafetyOfficer: false };
      byId.set(user.id, { ...current, isApprover: on });
      if (!on) extra.add(user.id);
    }
    onChange([...byId.values()].filter((row) => keepPersonRow(row, extra)));
  }

  function setSafetyOfficers(on: boolean) {
    const extra = new Set(otherIds);
    const byId = new Map(selection.map((row) => [row.userId, row]));
    for (const user of safetyOfficers) {
      const current = byId.get(user.id) ?? { userId: user.id, isApprover: false, isSafetyOfficer: false };
      byId.set(user.id, { ...current, isSafetyOfficer: on });
      if (!on) extra.add(user.id);
    }
    onChange([...byId.values()].filter((row) => keepPersonRow(row, extra)));
  }

  function setOthers(on: boolean) {
    if (on) {
      const byId = new Map(selection.map((row) => [row.userId, row]));
      for (const user of others) {
        if (!byId.has(user.id)) {
          byId.set(user.id, { userId: user.id, isApprover: false, isSafetyOfficer: false });
        }
      }
      onChange([...byId.values()]);
      return;
    }
    const drop = new Set(others.map((user) => user.id));
    onChange(selection.filter((row) => row.isApprover || row.isSafetyOfficer || !drop.has(row.userId)));
  }

  return (
    <fieldset className="grid gap-5">
      <legend className="font-medium">People</legend>
      <p className="text-sm text-muted-foreground">
        Tick who belongs on this location. Ticks add or remove only this location; other locations stay as they are.
      </p>
      {assignable.length === 0 ? (
        <p className="text-sm text-muted-foreground">No users are set up yet.</p>
      ) : (
        <>
          <PersonTickList
            title="Approvers"
            hint="Permit approvers for this location. A tick also gives them access here."
            emptyText="No permit approvers in this organisation."
            users={approvers}
            isChecked={(userId) => personRow(userId, selection).isApprover}
            onToggle={(user) => setApprover(user, !personRow(user.id, selection).isApprover)}
            onToggleAll={setApprovers}
          />
          <PersonTickList
            title="Safety officers"
            hint="Safety officers for this location. A tick also gives them access here."
            emptyText="No safety officers in this organisation."
            users={safetyOfficers}
            isChecked={(userId) => personRow(userId, selection).isSafetyOfficer}
            onToggle={(user) => setSafety(user, !personRow(user.id, selection).isSafetyOfficer)}
            onToggleAll={setSafetyOfficers}
          />
          <PersonTickList
            title="Other members"
            hint="Everyone else who works in this location."
            emptyText="No other users to assign."
            users={others}
            isChecked={(userId) => selection.some((row) => row.userId === userId)}
            onToggle={(user) => setOther(user, !selection.some((row) => row.userId === user.id))}
            onToggleAll={setOthers}
          />
        </>
      )}
    </fieldset>
  );
}

export function peoplePayload(selection: LocationPersonDraft[]) {
  return {
    memberUserIds: selection.map((row) => row.userId),
    approverUserIds: selection.filter((row) => row.isApprover).map((row) => row.userId),
    safetyOfficerUserIds: selection.filter((row) => row.isSafetyOfficer).map((row) => row.userId),
  };
}

export function WorkLocationLototoFields({
  form,
  onChange,
  locationId,
  ancestors,
}: {
  form: WorkLocationDraft;
  onChange: (next: WorkLocationDraft) => void;
  locationId?: string | null;
  ancestors?: Array<{ id: string; name: string }>;
}) {
  return (
    <LototoPlaceFields
      placeKind="work-location"
      placeId={locationId}
      ancestors={ancestors}
      value={{ lototoRequired: form.lototoRequired, lototoProcedureIds: form.lototoProcedureIds }}
      onChange={(lototo) => onChange({ ...form, ...lototo })}
      newProcedureHref={locationId ? `/lototo/procedures/new?workLocationId=${locationId}` : "/lototo/procedures/new"}
    />
  );
}
