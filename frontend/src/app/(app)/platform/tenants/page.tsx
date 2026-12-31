"use client";
import { AppSelect } from "@/components/ui/select";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";
import {
  AdminPage,
  AdminPageHeader,
  FIELD_CLASS,
} from "@/components/layout/admin-page-header";
import { toast } from "@/components/ui/toast";
import { RowActions } from "@/components/ui/row-actions";
import { SegmentedToggle } from "@/components/ui/toggle-group";
import { OrgStatusBadge } from "@/components/organisation/org-status-badge";
import { NAME_HINT, NAME_PATTERN } from "@/lib/validation";
import { ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import {
  accessRequestsApi,
  industriesApi,
  platformTenantsApi,
  postalLookupApi,
  type AccessRequest,
  type CreatedTenant,
  type Industry,
  type PlatformTenant,
} from "@/lib/platform/api";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm-dialog";
import { copyText } from "@/lib/utils";

type TenantForm = {
  organisationName: string;
  ownerEmail: string;
  ownerFirstName: string;
  ownerLastName: string;
  about: string;
  industryId: string;
  addressLine1: string;
  addressLine2: string;
  state: string;
  country: string;
  pin: string;
  sendInvitation: boolean;
};

const EMPTY_FORM: TenantForm = {
  organisationName: "",
  ownerEmail: "",
  ownerFirstName: "",
  ownerLastName: "",
  about: "",
  industryId: "",
  addressLine1: "",
  addressLine2: "",
  state: "",
  country: "",
  pin: "",
  sendInvitation: true,
};

function profileOf(form: TenantForm) {
  return {
    organisationName: form.organisationName.trim(),
    about: form.about.trim() || undefined,
    industryId: form.industryId,
    addressLine1: form.addressLine1.trim(),
    addressLine2: form.addressLine2.trim() || undefined,
    state: form.state.trim(),
    country: form.country.trim(),
    pin: form.pin.trim(),
  };
}

export default function PlatformTenantsPage() {
  const router = useRouter();
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [industries, setIndustries] = useState<Industry[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formOpen, setFormOpen] = useState(false);
  const [created, setCreated] = useState<
    (CreatedTenant & { invitationSkipped?: boolean }) | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [actingId, setActingId] = useState<string | null>(null);
  const [view, setView] = useState<"organisations" | "requests">(
    "organisations",
  );
  const [query, setQuery] = useState("");
  const [pinLookupLoading, setPinLookupLoading] = useState(false);
  const [pinLookupError, setPinLookupError] = useState<string | null>(null);
  const [purgeTarget, setPurgeTarget] = useState<PlatformTenant | null>(null);
  const [purgeName, setPurgeName] = useState("");
  const [purgeError, setPurgeError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const purgeDialogRef = useRef<HTMLDialogElement>(null);

  function loadTenants() {
    return platformTenantsApi
      .list()
      .then(setTenants)
      .catch((err) =>
        setError(
          err instanceof ApiError ? err.message : "Failed to load tenants",
        ),
      );
  }

  useEffect(() => {
    const loadRequests = accessRequestsApi
      .list()
      .then(setRequests)
      .catch((err) =>
        setError(
          err instanceof ApiError
            ? err.message
            : "Failed to load access requests",
        ),
      );
    const loadIndustries = industriesApi
      .list()
      .then(setIndustries)
      .catch((err) =>
        setError(
          err instanceof ApiError ? err.message : "Failed to load industries",
        ),
      );
    Promise.all([loadTenants(), loadRequests, loadIndustries]).finally(() =>
      setLoading(false),
    );
  }, []);

  const deletingTenant = useMemo(
    () => tenants.find((tenant) => tenant.status === "deleting") ?? null,
    [tenants],
  );
  const deletingRef = useRef<{ id: string; name: string } | null>(null);

  useEffect(() => {
    if (deletingTenant) {
      deletingRef.current = {
        id: deletingTenant.id,
        name: deletingTenant.name,
      };
      return;
    }
    const previous = deletingRef.current;
    if (!previous) return;
    deletingRef.current = null;
    const row = tenants.find((tenant) => tenant.id === previous.id);
    if (!row) {
      toast(`${previous.name} deleted`);
      return;
    }
    if (row.status === "delete_failed") {
      toast(`${previous.name} delete failed`);
    }
  }, [deletingTenant, tenants]);

  useEffect(() => {
    if (!deletingTenant) return;
    const timer = window.setInterval(() => {
      void loadTenants();
    }, 2000);
    return () => window.clearInterval(timer);
  }, [deletingTenant?.id]);

  useEffect(() => {
    const dialog = purgeDialogRef.current;
    if (!dialog) return;
    if (purgeTarget && !dialog.open) {
      dialog.showModal();
      return;
    }
    if (!purgeTarget && dialog.open) {
      dialog.close();
    }
  }, [purgeTarget]);

  const visibleTenants = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q
      ? tenants.filter((t) =>
          [t.name, t.ownerEmail, t.industryName].some((v) =>
            v?.toLowerCase().includes(q),
          ),
        )
      : tenants;
  }, [tenants, query]);

  function openForm(prefill = EMPTY_FORM) {
    setForm(prefill);
    setCreated(null);
    setFormOpen(true);
    requestAnimationFrame(() =>
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }),
    );
  }

  function closeForm() {
    setForm(EMPTY_FORM);
    setFormOpen(false);
  }

  function inviteFromRequest(request: AccessRequest) {
    const [firstName, ...rest] = request.fullName.split(" ");
    openForm({
      ...EMPTY_FORM,
      organisationName: request.companyName,
      ownerEmail: request.workEmail,
      ownerFirstName: firstName ?? "",
      ownerLastName: rest.join(" "),
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    const profile = profileOf(form);
    try {
      const result = await platformTenantsApi.create({
        ...profile,
        ownerEmail: form.ownerEmail.trim(),
        ownerFirstName: form.ownerFirstName.trim() || undefined,
        ownerLastName: form.ownerLastName.trim() || undefined,
        sendInvitation: form.sendInvitation,
      });
      toast(
        form.sendInvitation
          ? `${profile.organisationName} invited`
          : `${profile.organisationName} added`,
      );
      closeForm();
      setCreated({ ...result, invitationSkipped: !form.sendInvitation });
      setView("organisations");
      await loadTenants();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Failed to create tenant",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handlePinLookup(pinValue: string) {
    const trimmed = pinValue.trim();
    if (!trimmed) {
      setPinLookupError(null);
      return;
    }
    setPinLookupLoading(true);
    setPinLookupError(null);
    try {
      const geo = await postalLookupApi.lookup(trimmed);
      if (geo) {
        setForm((prev) => {
          // If the user modified the PIN while the request was in flight, discard stale response
          if (prev.pin.trim() !== trimmed) return prev;
          return {
            ...prev,
            state: geo.state || prev.state,
            country: geo.country || prev.country,
            addressLine2: prev.addressLine2
              ? prev.addressLine2
              : geo.area || prev.addressLine2,
          };
        });
      }
    } catch {
      setPinLookupError(
        "PIN not found. You can enter State and Country manually.",
      );
    } finally {
      setPinLookupLoading(false);
    }
  }

  async function act(
    tenant: PlatformTenant,
    run: () => Promise<unknown>,
    done: string,
    failed: string,
  ) {
    setActingId(tenant.id);
    setError(null);
    try {
      await run();
      toast(`${tenant.name} ${done}`);
      await loadTenants();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : failed);
    } finally {
      setActingId(null);
    }
  }

  async function handleDeactivate(tenant: PlatformTenant) {
    if (
      !(await confirmAction(
        `Deactivate ${tenant.name}? Its people cannot sign in until it is activated.`,
      ))
    )
      return;
    void act(
      tenant,
      () => platformTenantsApi.disable(tenant.id),
      "deactivated",
      "Deactivate failed",
    );
  }

  async function openPurge(tenant: PlatformTenant) {
    const retry = tenant.status === "delete_failed";
    if (
      !(await confirmAction(
        retry
          ? `Retry permanent delete of ${tenant.name}? This wipes all tenant data and cannot be undone.`
          : `Permanently delete ${tenant.name}? This wipes users, permits, LOTOTO, incidents, files and history. This cannot be undone.`,
      ))
    ) {
      return;
    }
    setPurgeTarget(tenant);
    setPurgeName("");
    setPurgeError(null);
  }

  async function confirmPurge() {
    if (!purgeTarget) return;
    const expected = purgeTarget.name.trim();
    if (purgeName.trim() !== expected) {
      setPurgeError("Type the exact organisation name to continue.");
      return;
    }
    const tenant = purgeTarget;
    setPurgeTarget(null);
    setPurgeName("");
    setPurgeError(null);
    setActingId(tenant.id);
    setError(null);
    try {
      await platformTenantsApi.purge(tenant.id, expected);
      toast(`${tenant.name} purge started`);
      await loadTenants();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Delete failed");
      await loadTenants();
    } finally {
      setActingId(null);
    }
  }

  return (
    <AdminPage>
      <AdminPageHeader
        title="Tenants"
        description="Invite an organisation owner. They get the organisation-admin role and choose their own password on first sign-in."
        action={
          !formOpen ? (
            <Button type="button" size="lg" onClick={() => openForm()}>
              <Plus aria-hidden />
              Invite organisation
            </Button>
          ) : null
        }
      >
        <div className="flex flex-wrap items-center gap-3">
          <SegmentedToggle
            label="Show"
            value={view}
            onChange={setView}
            options={[
              {
                value: "organisations",
                label: "Organisations",
                count: tenants.length,
              },
              {
                value: "requests",
                label: "Access requests",
                count: requests.length,
              },
            ]}
          />
          {view === "organisations" && tenants.length > 5 ? (
            <label className="relative flex h-10 items-center sm:w-80">
              <Search
                className="pointer-events-none absolute left-3 size-4 text-muted-foreground"
                aria-hidden
              />
              <span className="sr-only">Search organisations</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={`Search ${tenants.length} organisations`}
                className="h-10 w-full rounded-lg border border-border bg-card pl-9 pr-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </label>
          ) : null}
        </div>
      </AdminPageHeader>

      {created ? (
        <div
          role="status"
          className={`reveal-in rounded-xl border bg-card p-5 text-sm ${
            created.emailSent || created.invitationSkipped
              ? "border-(--status-success)/40"
              : "border-destructive/30"
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="font-semibold">
                {created.emailSent
                  ? `${created.ownerEmail} invited`
                  : created.invitationSkipped
                    ? `${created.ownerEmail} added`
                    : `${created.ownerEmail} invited, but the email could not be sent`}
              </p>
              <p className="mt-1 text-muted-foreground">{created.signInHint}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCreated(null)}
            >
              Dismiss
            </Button>
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {created.temporaryPassword ? (
              <div>
                <dt className="text-muted-foreground">Temporary password</dt>
                <dd className="mt-0.5 flex items-center gap-2 font-mono">
                  <span>{created.temporaryPassword}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      void copyText(created.temporaryPassword ?? "").then(
                        (ok) =>
                          toast(
                            ok ? "Temporary password copied" : "Copy failed",
                            ok ? "success" : "error",
                          ),
                      )
                    }
                  >
                    Copy
                  </Button>
                </dd>
              </div>
            ) : null}
            <div>
              <dt className="text-muted-foreground">Join link</dt>
              <dd className="mt-0.5 break-all">{created.joinUrl}</dd>
            </div>
          </dl>
        </div>
      ) : null}

      {formOpen ? (
        <form
          ref={formRef}
          onSubmit={handleSubmit}
          className="reveal-in grid scroll-mt-[calc(4.5rem+var(--page-head-h,0px))] gap-4 rounded-xl border border-border bg-card p-5 sm:grid-cols-2"
        >
          <h2 className="font-semibold sm:col-span-2">
            Invite organisation owner
          </h2>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Organisation name</span>
            <input
              required
              autoFocus
              pattern={NAME_PATTERN}
              title={NAME_HINT}
              maxLength={255}
              value={form.organisationName}
              className={FIELD_CLASS}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  organisationName: e.target.value,
                }))
              }
              placeholder="Organisation name, e.g. North Plant"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">Owner email</span>
            <input
              required
              type="email"
              value={form.ownerEmail}
              className={FIELD_CLASS}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, ownerEmail: e.target.value }))
              }
              placeholder="Owner work email, e.g. owner@company.com"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">
              Owner first name
              <span className="font-normal text-muted-foreground">
                {" "}
                (optional)
              </span>
            </span>
            <input
              pattern={NAME_PATTERN}
              title={NAME_HINT}
              maxLength={255}
              value={form.ownerFirstName}
              className={FIELD_CLASS}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, ownerFirstName: e.target.value }))
              }
              placeholder="Owner first name, e.g. John"
            />
          </label>
          <label className="grid gap-1.5 text-sm">
            <span className="font-medium">
              Owner last name
              <span className="font-normal text-muted-foreground">
                {" "}
                (optional)
              </span>
            </span>
            <input
              pattern={NAME_PATTERN}
              title={NAME_HINT}
              maxLength={255}
              value={form.ownerLastName}
              className={FIELD_CLASS}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, ownerLastName: e.target.value }))
              }
              placeholder="Owner last name, e.g. Shah"
            />
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium">
              About
              <span className="font-normal text-muted-foreground">
                {" "}
                (optional)
              </span>
            </span>
            <textarea
              maxLength={2000}
              value={form.about}
              className="min-h-24 rounded-lg border border-border bg-background px-3 py-2 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              onChange={(e) =>
                setForm((prev) => ({ ...prev, about: e.target.value }))
              }
              placeholder="What the organisation does, e.g. packaging plant"
            />
          </label>
          <label className="grid gap-1.5 text-sm sm:col-span-2">
            <span className="font-medium">Industry</span>
            <AppSelect
              required
              value={form.industryId}
              className={FIELD_CLASS}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, industryId: e.target.value }))
              }
            >
              <option value="">Please select an industry..</option>
              {industries.map((industry) => (
                <option key={industry.id} value={industry.id}>
                  {industry.name}
                </option>
              ))}
            </AppSelect>
          </label>
          <div className="grid gap-4 sm:col-span-2 sm:grid-cols-2">
            <h3 className="font-medium sm:col-span-2">Address</h3>
            <label className="grid gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium">Address line 1</span>
              <input
                required
                pattern={NAME_PATTERN}
                title={NAME_HINT}
                maxLength={255}
                value={form.addressLine1}
                className={FIELD_CLASS}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, addressLine1: e.target.value }))
                }
                placeholder="Street and building, e.g. 12 Industrial Estate"
              />
            </label>
            <label className="grid gap-1.5 text-sm sm:col-span-2">
              <span className="font-medium">
                Address line 2
                <span className="font-normal text-muted-foreground">
                  {" "}
                  (optional)
                </span>
              </span>
              <input
                pattern={NAME_PATTERN}
                title={NAME_HINT}
                maxLength={255}
                value={form.addressLine2}
                className={FIELD_CLASS}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, addressLine2: e.target.value }))
                }
                placeholder="Area or landmark, e.g. Near Gate 2"
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">State</span>
              <input
                required
                pattern={NAME_PATTERN}
                title={NAME_HINT}
                maxLength={128}
                value={form.state}
                className={FIELD_CLASS}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, state: e.target.value }))
                }
                placeholder="State, e.g. Maharashtra"
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">Country</span>
              <input
                required
                pattern={NAME_PATTERN}
                title={NAME_HINT}
                maxLength={128}
                value={form.country}
                className={FIELD_CLASS}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, country: e.target.value }))
                }
                placeholder="Country, e.g. India"
              />
            </label>
            <label className="grid gap-1.5 text-sm">
              <span className="font-medium">
                PIN{" "}
                {pinLookupLoading ? (
                  <span className="text-xs text-muted-foreground font-normal">
                    (Looking up…)
                  </span>
                ) : null}
              </span>
              <input
                required
                maxLength={32}
                value={form.pin}
                className={FIELD_CLASS}
                onChange={(e) => {
                  const val = e.target.value;
                  setForm((prev) => ({ ...prev, pin: val }));
                  if (val.replace(/[\s-]/g, "").length === 6) {
                    handlePinLookup(val);
                  }
                }}
                onBlur={() => handlePinLookup(form.pin)}
                placeholder="Postal PIN, e.g. 400001"
              />
              {pinLookupError ? (
                <span className="text-xs text-destructive">
                  {pinLookupError}
                </span>
              ) : null}
            </label>
            <label className="flex items-center gap-2 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={form.sendInvitation}
                disabled={saving}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    sendInvitation: e.target.checked,
                  }))
                }
              />
              Send invitation
            </label>
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : "Invite organisation"}
            </Button>
            <Button type="button" variant="ghost" onClick={closeForm}>
              Cancel
            </Button>
          </div>
        </form>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {error}
        </div>
      ) : null}

      {loading ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : view === "requests" ? (
        requests.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
            <p className="font-medium">No access requests yet</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Requests sent from the public Request access page appear here.
            </p>
          </div>
        ) : (
          <div className="table-box">
            <table className="min-w-full text-sm">
              <thead className="table-tone text-left text-xs">
                <tr className="border-b border-border">
                  <th className="px-4 py-2.5 font-medium">Company</th>
                  <th className="px-4 py-2.5 font-medium">Contact</th>
                  <th className="px-4 py-2.5 font-medium">Sites</th>
                  <th className="px-4 py-2.5 font-medium">Message</th>
                  <th className="px-4 py-2.5 font-medium">Received</th>
                  <th className="px-4 py-2.5 text-right font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {requests.map((request) => (
                  <tr
                    key={request.id}
                    className="row-hover border-t border-border align-top first:border-t-0"
                  >
                    <td className="px-4 py-3 font-medium">
                      {request.companyName}
                    </td>
                    <td className="px-4 py-3">
                      <div>
                        {request.fullName}
                        {request.jobTitle ? `, ${request.jobTitle}` : ""}
                      </div>
                      <div className="text-muted-foreground">
                        {request.workEmail}
                      </div>
                      {request.phone ? (
                        <div className="text-muted-foreground">
                          {request.phone}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {request.siteCount ?? ""}
                    </td>
                    <td className="max-w-xs px-4 py-3 text-muted-foreground">
                      {request.message ?? ""}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">
                      {formatDateTime(request.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <RowActions
                        actions={[
                          {
                            label: "Invite",
                            onClick: () => inviteFromRequest(request),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      ) : tenants.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border px-5 py-10 text-center">
          <p className="font-medium">No organisations yet</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Invite the first organisation owner to get them started.
          </p>
        </div>
      ) : visibleTenants.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Nothing matches &ldquo;{query}&rdquo;.
        </p>
      ) : (
        <div className="table-box">
          <table className="min-w-full text-sm">
            <thead className="table-tone text-left text-xs">
              <tr className="border-b border-border">
                <th className="px-4 py-2.5 font-medium">Name</th>
                <th className="px-4 py-2.5 font-medium">Industry</th>
                <th className="px-4 py-2.5 font-medium">Owner email</th>
                <th className="px-4 py-2.5 font-medium">Invite</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleTenants.map((tenant) => (
                <tr
                  key={tenant.id}
                  className="row-hover border-t border-border first:border-t-0"
                >
                  <td className="px-4 py-3 font-medium">{tenant.name}</td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {tenant.industryName}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {tenant.ownerEmail ?? ""}
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">
                    {tenant.inviteStatus ?? ""}
                  </td>
                  <td className="px-4 py-3">
                    <div className="space-y-1">
                      <OrgStatusBadge
                        status={
                          tenant.status === "active" ? "active" : tenant.status
                        }
                      />
                      {tenant.status === "deleting" && tenant.purgeProgress ? (
                        <p className="text-xs text-muted-foreground">
                          {tenant.purgeProgress.label}
                          {tenant.purgeProgress.stepCount > 0
                            ? ` (${Math.min(tenant.purgeProgress.stepIndex, tenant.purgeProgress.stepCount)}/${tenant.purgeProgress.stepCount})`
                            : ""}
                        </p>
                      ) : null}
                      {tenant.status === "delete_failed" &&
                      tenant.purgeProgress?.error ? (
                        <p className="text-xs text-(--status-danger)">
                          {tenant.purgeProgress.error}
                        </p>
                      ) : null}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <RowActions
                      actions={[
                        {
                          label: "View",
                          disabled:
                            actingId === tenant.id ||
                            tenant.status === "deleting",
                          onClick: () =>
                            router.push(`/platform/tenants/${tenant.id}`),
                        },
                        tenant.status === "deleting"
                          ? null
                          : tenant.status === "delete_failed"
                            ? {
                                label: "Retry delete",
                                danger: true,
                                disabled: actingId === tenant.id,
                                onClick: () => void openPurge(tenant),
                              }
                            : tenant.status === "disabled"
                              ? {
                                  label: "Activate",
                                  disabled: actingId === tenant.id,
                                  onClick: () =>
                                    void act(
                                      tenant,
                                      () =>
                                        platformTenantsApi.enable(tenant.id),
                                      "activated",
                                      "Activate failed",
                                    ),
                                }
                              : {
                                  label: "Deactivate",
                                  disabled: actingId === tenant.id,
                                  onClick: () => handleDeactivate(tenant),
                                },
                        tenant.status === "disabled"
                          ? {
                              label: "Delete",
                              danger: true,
                              disabled: actingId === tenant.id,
                              onClick: () => void openPurge(tenant),
                            }
                          : null,
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <dialog
        ref={purgeDialogRef}
        aria-labelledby="purge-tenant-title"
        className="w-[min(28rem,calc(100vw-2rem))] max-w-none overflow-hidden p-0"
        onCancel={(event) => {
          event.preventDefault();
          setPurgeTarget(null);
          setPurgeName("");
          setPurgeError(null);
        }}
      >
        {purgeTarget ? (
          <div className="p-5 sm:p-6">
            <h2 id="purge-tenant-title" className="text-base font-semibold">
              Type organisation name to delete
            </h2>
            <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
              This permanently erases{" "}
              <span className="font-medium text-foreground">
                {purgeTarget.name}
              </span>{" "}
              and all of its data. Type the organisation name exactly to
              continue.
            </p>
            <label className="mt-4 block text-sm">
              <span className="font-medium">Organisation name</span>
              <input
                className={`${FIELD_CLASS} mt-1.5`}
                value={purgeName}
                autoFocus
                autoComplete="off"
                onChange={(event) => {
                  setPurgeName(event.target.value);
                  setPurgeError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void confirmPurge();
                  }
                }}
                placeholder="Type the organisation name exactly"
              />
            </label>
            {purgeError ? (
              <p className="mt-2 text-sm text-(--status-danger)">
                {purgeError}
              </p>
            ) : null}
            <div className="mt-6 flex flex-wrap justify-end gap-2 border-t border-border pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setPurgeTarget(null);
                  setPurgeName("");
                  setPurgeError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void confirmPurge()}
              >
                Delete permanently
              </Button>
            </div>
          </div>
        ) : null}
      </dialog>
    </AdminPage>
  );
}
