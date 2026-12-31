"use client";
import { AppSelect } from "@/components/ui/select";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Plus, Search } from "lucide-react";
import { ApiError } from "@/lib/api";
import { deleteWithAssignmentConfirm } from "@/lib/confirm-delete";
import {
  agenciesApi,
  competenciesApi,
  contractorsApi,
  employeesApi,
  listTenantUserNames,
} from "@/lib/workforce/api";
import type {
  CompetencyRecord,
  EntityField,
  TenantUser,
  WorkforceRecord,
} from "@/lib/workforce/types";
import {
  loadEntitySelectOptions,
  type EntitySelectResource,
} from "@/lib/form-options";
import {
  OrgStatusBadge,
  stateOf,
} from "@/components/organisation/org-status-badge";
import { Button } from "@/components/ui/button";
import { RowActions } from "@/components/ui/row-actions";
import { toast } from "@/components/ui/toast";
import {
  AdminPage,
  AdminPageHeader,
} from "@/components/layout/admin-page-header";
import { PhoneInput } from "@/components/workforce/phone-input";
import {
  NAME_HINT,
  NAME_PATTERN,
  PHONE_COUNTRIES,
  splitPhone,
} from "@/lib/validation";
import { copyText } from "@/lib/utils";
import { formatDate } from "@/lib/format";
import { useLeaveGuard } from "@/lib/leave-guard";
import { confirmAction } from "@/components/ui/confirm-dialog";

const workforceApis = {
  employees: employeesApi,
  contractors: contractorsApi,
  agencies: agenciesApi,
  competencies: competenciesApi,
  certifications: competenciesApi,
} as const;

export type WorkforceEntityResource = keyof typeof workforceApis;

/** Set by a page that embeds this list (People): open the add form for this resource straight away. */
export const WorkforceOpenAddContext =
  createContext<WorkforceEntityResource | null>(null);
/** The person chosen in People's Everyone view: their list opens with them in the edit form. */
export const WorkforceOpenEditContext = createContext<string | null>(null);

type WorkforceItem = WorkforceRecord | CompetencyRecord;

function emptyForm(fields: EntityField[]) {
  return Object.fromEntries(
    fields.map((f) => [
      f.key,
      f.key === "phone" ? `${PHONE_COUNTRIES[0].code} ` : "",
    ]),
  );
}

const INPUT_CLASS =
  "h-11 rounded-lg border border-border bg-background px-3 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 user-invalid:border-destructive";
const isDate = (key: string) => key.endsWith("Date");

function workforcePlaceholder(
  field: EntityField,
  resource: WorkforceEntityResource,
): string {
  if (field.key === "name") {
    if (resource === "agencies") return "Agency name, e.g. Apex Contractors";
    if (resource === "contractors") return "Contractor name, e.g. Ravi Kumar";
    if (resource === "competencies")
      return "Competency name, e.g. Confined space";
    if (resource === "certifications")
      return "Certification name, e.g. Working at height";
    return "Full name, e.g. John Doe";
  }
  if (field.key === "email") return "Work email, e.g. john@company.com";
  if (field.key === "gstin") return "GSTIN, e.g. 27AAAAA0000A1Z5";
  if (field.key === "address") return "Street, area and city";
  if (field.key === "certificationName")
    return "Certificate name, e.g. First aid";
  if (field.key === "description")
    return field.label === "Notes"
      ? "Notes about this certificate"
      : "What this record covers";
  return field.label;
}

export function WorkforceCrudPage({
  title,
  description,
  resource,
  fields,
}: {
  title: string;
  description: string;
  resource: WorkforceEntityResource;
  fields: EntityField[];
}) {
  const api = workforceApis[resource];
  const [items, setItems] = useState<WorkforceItem[]>([]);
  const [form, setForm] = useState(() => emptyForm(fields));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formOpen, setFormOpen] = useState(
    useContext(WorkforceOpenAddContext) === resource,
  );
  // An open form whose values changed since it opened asks before the page is left.
  const [openedWith, setOpenedWith] = useState("");
  if (formOpen && !openedWith) setOpenedWith(JSON.stringify(form));
  if (!formOpen && openedWith) setOpenedWith("");
  useLeaveGuard(
    formOpen && Boolean(openedWith) && JSON.stringify(form) !== openedWith,
  );
  const [query, setQuery] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const openEditId = useContext(WorkforceOpenEditContext);
  const openedEditFor = useRef<string | null>(null);
  // Sign-in accounts of this organisation, so an existing account is reused instead of retyped.
  const [accounts, setAccounts] = useState<TenantUser[]>([]);
  const singular = title
    .replace(/ management$/i, "")
    .replace(/ies$/, "y")
    .replace(/s$/, "")
    .toLowerCase();
  const parentField = fields.find((field) => field.select);
  const [sendInvitation, setSendInvitation] = useState(true);
  const [createdLogin, setCreatedLogin] = useState<{
    temporaryPassword?: string | null;
    loginCreated?: boolean;
    emailSent?: boolean;
    invitationSkipped?: boolean;
    email?: string;
  } | null>(null);
  const selectResources = fields
    .map((field) => field.select)
    .filter((resource): resource is EntitySelectResource => Boolean(resource));
  const [selectOptions, setSelectOptions] = useState<
    Partial<Record<EntitySelectResource, { value: string; label: string }[]>>
  >({});

  const load = useCallback(() => {
    setLoading(true);
    api
      .list()
      .then(setItems)
      .catch((err) =>
        setError(err instanceof ApiError ? err.message : "Failed to load"),
      )
      .finally(() => setLoading(false));
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (resource !== "employees" && resource !== "contractors") return;
    // Only people allowed to list the organisation's accounts get the choice; others just type.
    listTenantUserNames().then(setAccounts, () => setAccounts([]));
  }, [resource]);

  useEffect(() => {
    if (selectResources.length === 0) {
      return;
    }
    loadEntitySelectOptions(selectResources)
      .then(setSelectOptions)
      .catch(() => setSelectOptions({}));
  }, [selectResources.join(",")]);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    // Empty optional fields: left out on create, cleared (null) on edit. A phone with no number is empty.
    const value = (key: string) => {
      const v = form[key]?.trim() ?? "";
      return key === "phone" && !splitPhone(v).number ? "" : v;
    };
    const payload = Object.fromEntries(
      fields.flatMap((f): [string, string | null][] =>
        value(f.key)
          ? [[f.key, value(f.key)]]
          : editingId
            ? [[f.key, null]]
            : [],
      ),
    );
    try {
      if (editingId) {
        await api.update(editingId, payload);
        setCreatedLogin(null);
        toast(`${form.name || singular} updated`);
      } else {
        const created = await api.create(
          resource === "employees" ||
            resource === "contractors" ||
            resource === "agencies"
            ? { ...payload, sendInvitation }
            : payload,
        );
        setCreatedLogin({
          temporaryPassword: (created as { temporaryPassword?: string | null })
            .temporaryPassword,
          loginCreated: (created as { loginCreated?: boolean }).loginCreated,
          emailSent: (created as { emailSent?: boolean }).emailSent,
          invitationSkipped: !sendInvitation,
          email: payload.email ?? undefined,
        });
        setSendInvitation(true);
        toast(`${form.name} added`);
      }
      setForm(emptyForm(fields));
      setEditingId(null);
      setFormOpen(false);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Save failed");
    } finally {
      setSubmitting(false);
    }
  }

  const parentLabels = useMemo(
    () =>
      new Map(
        (parentField?.select
          ? (selectOptions[parentField.select] ?? [])
          : []
        ).map((o) => [o.value, o.label]),
      ),
    [parentField, selectOptions],
  );
  // People have logins to switch off; certificates and competencies are plain records.
  const hasLogin =
    resource === "employees" ||
    resource === "contractors" ||
    resource === "agencies";
  const columns = fields.filter(
    (f) => f.key !== "name" && f.key !== "description",
  );
  const cell = (item: WorkforceItem, field: EntityField) => {
    const raw = String((item as Record<string, unknown>)[field.key] ?? "");
    if (!raw) return "";
    if (field.select)
      return (
        (selectOptions[field.select] ?? []).find((o) => o.value === raw)
          ?.label ?? ""
      );
    if (isDate(field.key)) return formatDate(raw);
    return raw;
  };
  const parentOf = (item: WorkforceItem) =>
    parentField
      ? parentLabels.get(
          String((item as Record<string, unknown>)[parentField.key] ?? ""),
        )
      : undefined;

  const visibleItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) =>
      [
        item.name,
        "email" in item ? item.email : null,
        "role" in item ? item.role : null,
        parentOf(item),
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q)),
    );
    // parentOf only reads parentLabels
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, query, parentLabels]);

  // The same person added twice is the usual duplicate; an exact email match is a reliable sign.
  const typedEmail = form.email?.trim().toLowerCase();
  const duplicate = typedEmail
    ? items.find(
        (item) =>
          item.id !== editingId &&
          "email" in item &&
          item.email?.toLowerCase() === typedEmail,
      )
    : undefined;

  // Opened from People's Everyone view with a person chosen: open that person, once.
  useEffect(() => {
    if (!openEditId || openedEditFor.current === openEditId) return;
    const item = items.find((candidate) => candidate.id === openEditId);
    if (!item) return;
    openedEditFor.current = openEditId;
    startEdit(item);
    // startEdit only sets state from the item.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openEditId, items]);

  const onList = new Set(
    items
      .map((item) => ("email" in item ? item.email?.toLowerCase() : undefined))
      .filter(Boolean),
  );
  const accountName = (account: TenantUser) =>
    account.name ||
    [account.firstName, account.lastName].filter(Boolean).join(" ") ||
    account.email ||
    account.username;
  const reusable = accounts.filter(
    (account) => account.email && !onList.has(account.email.toLowerCase()),
  );
  const existingAccount = typedEmail
    ? accounts.find((account) => account.email?.toLowerCase() === typedEmail)
    : undefined;

  function startEdit(item: WorkforceItem) {
    setEditingId(item.id);
    setCreatedLogin(null);
    setForm(
      Object.fromEntries(
        fields.map((field) => [
          field.key,
          String((item as Record<string, unknown>)[field.key] ?? ""),
        ]),
      ),
    );
    setFormOpen(true);
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
    );
  }

  /** Row actions: confirm, call the API, confirm with a toast, reload. */
  async function act(
    item: WorkforceItem,
    action: "deactivate" | "activate" | "delete",
  ) {
    const people = api as typeof employeesApi;
    if (action === "delete") {
      void deleteWithAssignmentConfirm(item.name, (force) =>
        api.archive(item.id, force),
      )
        .then((ok) => {
          if (!ok) return;
          toast(`${item.name} deleted`);
          load();
        })
        .catch((err) =>
          setError(err instanceof ApiError ? err.message : "Delete failed"),
        );
      return;
    }
    const question = {
      deactivate: hasLogin
        ? `Deactivate ${item.name}? They stay on this list but cannot sign in.`
        : `Deactivate ${item.name}? It stays on this list but is not counted as valid.`,
      activate: `Activate ${item.name}?`,
    }[action];
    if (!(await confirmAction(question))) return;
    const call = hasLogin
      ? action === "deactivate"
        ? people.deactivate(item.id)
        : people.reactivate(item.id)
      : api.update(item.id, {
          status: action === "deactivate" ? "inactive" : "active",
        });
    void call
      .then(() => {
        toast(`${item.name} ${action}d`);
        load();
      })
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.message
            : `${action[0].toUpperCase()}${action.slice(1)} failed`,
        ),
      );
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title={title}
        description={description}
        action={
          !formOpen ? (
            <Button
              type="button"
              size="lg"
              onClick={() => {
                setEditingId(null);
                setForm(emptyForm(fields));
                setCreatedLogin(null);
                setFormOpen(true);
              }}
            >
              <Plus aria-hidden />
              Add {singular}
            </Button>
          ) : null
        }
      >
        {items.length > 5 ? (
          <label className="relative flex h-10 items-center sm:w-80">
            <Search
              className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
              aria-hidden
            />
            <span className="sr-only">Search {title.toLowerCase()}</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={`Search ${items.length} by name, email or ${parentField?.label.toLowerCase() ?? "role"}`}
              className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
            />
          </label>
        ) : null}
      </AdminPageHeader>
      {formOpen ? (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="reveal-in grid scroll-mt-[calc(4.5rem+var(--page-head-h,0px))] gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2"
        >
          <h2 className="font-semibold sm:col-span-2">
            {editingId ? `Edit ${form.name || singular}` : `New ${singular}`}
          </h2>
          {duplicate ? (
            <p
              role="status"
              className="rounded-lg bg-(--status-warning-bg) px-3 py-2 text-sm sm:col-span-2"
            >
              {duplicate.name} already has this email on this list. Edit that
              record instead of adding the same person twice.
            </p>
          ) : null}
          {!editingId && reusable.length > 0 ? (
            <label className="grid gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium">
                Existing sign-in account{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </span>
              <AppSelect
                value={existingAccount?.id ?? ""}
                onChange={(e) => {
                  const account = reusable.find((a) => a.id === e.target.value);
                  if (account)
                    setForm((p) => ({
                      ...p,
                      name: p.name || accountName(account),
                      email: account.email ?? "",
                    }));
                }}
                className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm"
              >
                <option value="">
                  Someone new: type their name and email below
                </option>
                {reusable.map((account) => (
                  <option key={account.id} value={account.id}>
                    {accountName(account)} ({account.email})
                  </option>
                ))}
              </AppSelect>
            </label>
          ) : null}
          {!editingId && existingAccount && !duplicate ? (
            <p
              role="status"
              className="rounded-lg bg-muted px-3 py-2 text-sm sm:col-span-2"
            >
              {accountName(existingAccount)} already signs in with this email.
              They keep that sign-in; no new login or password is created.
            </p>
          ) : null}
          {fields.map((field) => (
            <label key={field.key} className="grid gap-1.5 text-sm">
              <span className="font-medium">
                {field.label}
                {field.required ? (
                  <span className="text-destructive"> *</span>
                ) : (
                  <span className="font-normal text-muted-foreground">
                    {" "}
                    (optional)
                  </span>
                )}
              </span>
              {field.select ? (
                <AppSelect
                  required={field.required}
                  value={form[field.key] ?? ""}
                  className={INPUT_CLASS}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, [field.key]: e.target.value }))
                  }
                >
                  <option value="">Select {field.label.toLowerCase()}</option>
                  {(selectOptions[field.select] ?? []).map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </AppSelect>
              ) : field.key === "phone" ? (
                <PhoneInput
                  className={INPUT_CLASS}
                  value={form.phone ?? ""}
                  onChange={(phone) => setForm((p) => ({ ...p, phone }))}
                />
              ) : (
                <input
                  required={field.required}
                  type={
                    field.key === "email"
                      ? "email"
                      : isDate(field.key)
                        ? "date"
                        : "text"
                  }
                  value={form[field.key] ?? ""}
                  {...(field.key === "name"
                    ? {
                        pattern: NAME_PATTERN,
                        title: NAME_HINT,
                        maxLength: 255,
                      }
                    : {})}
                  {...(field.key === "expiryDate" && form.startDate
                    ? { min: form.startDate }
                    : {})}
                  placeholder={
                    isDate(field.key)
                      ? undefined
                      : workforcePlaceholder(field, resource)
                  }
                  className={INPUT_CLASS}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, [field.key]: e.target.value }))
                  }
                />
              )}
            </label>
          ))}
          {!editingId &&
          (resource === "employees" ||
            resource === "contractors" ||
            resource === "agencies") ? (
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={sendInvitation}
                disabled={submitting}
                onChange={(event) => setSendInvitation(event.target.checked)}
              />
              Send invitation
            </label>
          ) : null}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" className="min-h-11" disabled={submitting}>
              {submitting
                ? "Saving…"
                : editingId
                  ? "Save changes"
                  : `Add ${singular}`}
            </Button>
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
                setForm(emptyForm(fields));
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : null}
      {createdLogin?.loginCreated ? (
        <div
          className={`rounded-lg border bg-card p-4 text-sm ${
            createdLogin.emailSent || createdLogin.invitationSkipped
              ? "border-border"
              : "border-destructive/30"
          }`}
        >
          <p className="font-medium">
            {createdLogin.emailSent || createdLogin.invitationSkipped
              ? `Login created for ${createdLogin.email}`
              : `Login created for ${createdLogin.email}, but the email could not be sent`}
          </p>
          <p className="mt-1 text-muted-foreground">
            {createdLogin.invitationSkipped
              ? "Copy the temporary password until they set their own."
              : createdLogin.emailSent
                ? "A set-password email was sent. You can also copy the temporary password until they set their own."
                : "Copy the temporary password, or open Users and roles and use Email set-password link to retry."}
          </p>
          {createdLogin.temporaryPassword ? (
            <p className="mt-2 flex items-center gap-2">
              <span className="font-mono">
                {createdLogin.temporaryPassword}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  void copyText(createdLogin.temporaryPassword ?? "").then(
                    (ok) =>
                      toast(
                        ok
                          ? "Temporary password copied"
                          : "Copy failed: select the password and copy it",
                        ok ? "success" : "error",
                      ),
                  )
                }
              >
                Copy
              </Button>
            </p>
          ) : null}
        </div>
      ) : createdLogin?.loginCreated === false ? (
        <p className="text-sm text-muted-foreground">
          This email already has a platform login. They were added to the
          workforce
          {createdLogin.invitationSkipped
            ? ""
            : createdLogin.emailSent === false
              ? ", but the notification email could not be sent"
              : " and emailed"}
          .
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No {title.toLowerCase()} yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Add the first {singular} so they can be assigned to permits.
          </p>
        </div>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5">Name</th>
                {columns.map((field) => (
                  <th key={field.key} className="px-4 py-2.5">
                    {field.label}
                  </th>
                ))}
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleItems.map((item) => (
                <tr
                  key={item.id}
                  className="row-hover border-t border-border first:border-t-0"
                >
                  <td className="px-4 py-3 font-medium">{item.name}</td>
                  {columns.map((field) => (
                    <td
                      key={field.key}
                      className="px-4 py-3 whitespace-nowrap text-muted-foreground"
                    >
                      {cell(item, field) || (
                        <span className="text-muted-foreground/60">
                          Not set
                        </span>
                      )}
                    </td>
                  ))}
                  <td className="px-4 py-3">
                    <OrgStatusBadge status={stateOf(item)} />
                  </td>
                  <td className="px-4 py-3">
                    <RowActions
                      actions={[
                        { label: "Edit", onClick: () => startEdit(item) },
                        stateOf(item) === "active"
                          ? {
                              label: "Deactivate",
                              onClick: () => act(item, "deactivate"),
                            }
                          : {
                              label: "Activate",
                              onClick: () => act(item, "activate"),
                            },
                        {
                          label: "Delete",
                          danger: true,
                          onClick: () => act(item, "delete"),
                        },
                      ]}
                    />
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
