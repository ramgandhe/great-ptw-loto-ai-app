"use client";

import {
  AdminPageHeader,
  FIELD_CLASS,
} from "@/components/layout/admin-page-header";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { PhoneInput } from "@/components/workforce/phone-input";
import {
  WorkLocationAssignField,
  confirmEmptyLocationAssignment,
  userSeesAllWorkLocations,
} from "@/components/workforce/work-location-assign";
import { inUse } from "@/components/organisation/org-status-badge";
import type { WorkLocationRecord } from "@/lib/place/api";
import {
  filledPhone,
  NAME_HINT,
  NAME_PATTERN,
  validatePhone,
} from "@/lib/validation";

export const userAccountDescription =
  "Name, email, optional phone, roles, and work locations.";

export type UserAccountValues = {
  name: string;
  email: string;
  phone: string;
  roles: string[];
  workLocationIds: string[];
  sendInvitation?: boolean;
};

export function UserAccountForm({
  title,
  description,
  back,
  values,
  workLocations,
  assignableRoles,
  emailLocked,
  showInvitation,
  rolesLocked,
  saving,
  submitLabel,
  error,
  onChange,
  onError,
  onSubmit,
  onCancel,
}: {
  title: string;
  description: string;
  back: { href: string; label: string };
  values: UserAccountValues;
  workLocations: WorkLocationRecord[];
  assignableRoles: Array<{ value: string; label: string }>;
  emailLocked?: boolean;
  showInvitation?: boolean;
  rolesLocked?: boolean;
  saving: boolean;
  submitLabel: string;
  error: string | null;
  onChange: (next: UserAccountValues) => void;
  onError: (message: string | null) => void;
  onSubmit: (values: UserAccountValues) => Promise<void>;
  onCancel: () => void;
}) {
  function toggleRole(role: string) {
    const roles = values.roles.includes(role)
      ? values.roles.filter((entry) => entry !== role)
      : [...values.roles, role];
    const leavingAllAreas =
      userSeesAllWorkLocations(values.roles) &&
      !userSeesAllWorkLocations(roles);
    onChange({
      ...values,
      roles,
      workLocationIds:
        leavingAllAreas && values.workLocationIds.length === 0
          ? workLocations.filter(inUse).map((row) => row.id)
          : values.workLocationIds,
    });
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (values.roles.length === 0) {
      onError("Select at least one role");
      return;
    }
    const phoneError = validatePhone(filledPhone(values.phone));
    if (phoneError) {
      onError(phoneError);
      return;
    }
    onError(null);
    if (
      !(await confirmEmptyLocationAssignment(
        values.workLocationIds,
        confirmAction,
        values.roles,
      ))
    )
      return;
    await onSubmit(values);
  }

  return (
    <>
      <AdminPageHeader title={title} description={description} back={back} />
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}
      <form
        onSubmit={(event) => void save(event)}
        className="grid max-w-3xl gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2"
      >
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">
            Name<span className="text-destructive"> *</span>
          </span>
          <input
            required
            autoFocus
            pattern={NAME_PATTERN}
            title={NAME_HINT}
            maxLength={255}
            value={values.name}
            className={FIELD_CLASS}
            onChange={(event) =>
              onChange({ ...values, name: event.target.value })
            }
            placeholder="Full name, e.g. John Doe"
          />
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-medium">
            Email<span className="text-destructive"> *</span>
          </span>
          <input
            required
            type="email"
            disabled={emailLocked}
            value={values.email}
            className={FIELD_CLASS}
            onChange={(event) =>
              onChange({ ...values, email: event.target.value })
            }
            placeholder="Work email, e.g. john@company.com"
          />
        </label>
        <label className="grid gap-1.5 text-sm sm:col-span-2">
          <span className="font-medium">
            Phone
            <span className="font-normal text-muted-foreground">
              {" "}
              (optional)
            </span>
          </span>
          <PhoneInput
            value={values.phone}
            onChange={(phone) => onChange({ ...values, phone })}
          />
        </label>
        <fieldset className="grid gap-1.5 text-sm sm:col-span-2">
          <legend className="font-medium">Roles</legend>
          <p className="text-muted-foreground">
            A person can hold more than one role, for example Permit receiver
            and Permit operator.
          </p>
          <div className="flex flex-wrap gap-3">
            {assignableRoles.map((option) => (
              <label key={option.value} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  disabled={rolesLocked || saving}
                  checked={values.roles.includes(option.value)}
                  onChange={() => toggleRole(option.value)}
                />
                {option.label}
              </label>
            ))}
          </div>
        </fieldset>
        {userSeesAllWorkLocations(values.roles) ? (
          <p className="text-sm text-muted-foreground sm:col-span-2">
            Owner and admin always see every work location. Area ticks are not
            used for them.
          </p>
        ) : (
          <WorkLocationAssignField
            locations={workLocations}
            selectedIds={values.workLocationIds}
            onChange={(workLocationIds) =>
              onChange({ ...values, workLocationIds })
            }
          />
        )}
        {showInvitation ? (
          <label className="flex items-center gap-2 text-sm sm:col-span-2">
            <input
              type="checkbox"
              checked={values.sendInvitation !== false}
              disabled={saving}
              onChange={(event) =>
                onChange({ ...values, sendInvitation: event.target.checked })
              }
            />
            Send invitation
          </label>
        ) : null}
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <Button type="submit" disabled={saving || values.roles.length === 0}>
            {saving ? "Saving…" : submitLabel}
          </Button>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </>
  );
}
