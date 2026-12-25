"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, LockKeyhole } from "lucide-react";
import { PasswordInput } from "@/components/auth/password-input";
import { Button, buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { useAuthProfile } from "@/lib/auth/auth-profile-context";
import { getDefaultHomePath, hasAnyRole } from "@/lib/auth/rbac";
import { ORGANISATION_LOCK_ROLES } from "@/lib/auth/roles";
import { organisationLockApi, type OrganisationLockStatus } from "@/lib/organisation/api";

/** Pages reached from the Organisation hub, including the two that live outside `/organisation`. */
const ORGANISATION_AREA = ["/organisation", "/workforce/roles", "/lototo/procedures"];

/** Keep-alive while the area is open; the API ends the unlock 5 minutes after the last one. */
const KEEP_ALIVE_MS = 60_000;

function inOrganisationArea(pathname: string) {
  return ORGANISATION_AREA.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

/** Owner and Admin confirm their password on entering Organisation while the owner keeps it on. */
export function OrganisationLock({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { roles } = useAuthProfile();
  if (!hasAnyRole(roles, ORGANISATION_LOCK_ROLES) || !inOrganisationArea(pathname)) return children;
  return <OrganisationLockGate>{children}</OrganisationLockGate>;
}

function OrganisationLockGate({ children }: { children: React.ReactNode }) {
  const { profile, roles } = useAuthProfile();
  const [locked, setLocked] = useState<boolean | null>(null);
  // Once in, the page stays mounted while locked again, so entered data survives the prompt.
  const [entered, setEntered] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((status: OrganisationLockStatus) => {
    setError(null);
    setLocked(!status.unlocked);
    if (status.unlocked) setEntered(true);
  }, []);

  useEffect(() => {
    const check = () => {
      if (document.visibilityState !== "visible") return;
      organisationLockApi
        .status()
        .then(apply)
        .catch((err) => setError(err instanceof ApiError ? err.message : "Could not check Organisation access."));
    };
    check();
    const timer = window.setInterval(check, KEEP_ALIVE_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [apply]);

  async function unlock(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      apply(await organisationLockApi.unlock(password));
      setPassword("");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "We couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {locked === null && !entered ? (
        <p className={`p-8 text-center text-sm ${error ? "text-destructive" : "text-muted-foreground"}`}>
          {error ?? "Checking access…"}
        </p>
      ) : null}
      {locked ? (
        <section className="mx-auto flex w-full max-w-md flex-col gap-5 p-4 sm:p-8">
          <div className="flex items-start gap-3.5">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-(--status-warning-bg) text-(--status-warning)">
              <LockKeyhole className="size-5" aria-hidden />
            </span>
            <div className="min-w-0 pt-0.5">
              <h1 className="text-xl font-semibold">Confirm it&apos;s you</h1>
              <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                Organisation settings are protected. Enter your password to continue.
              </p>
            </div>
          </div>
          <form onSubmit={unlock} className="flex flex-col gap-4">
            {profile?.email ? (
              <p className="rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
                Signed in as <strong className="font-semibold">{profile.email}</strong>
              </p>
            ) : null}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="organisation-password" className="text-sm font-medium">
                Password
              </label>
              <PasswordInput
                id="organisation-password"
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                autoFocus
                invalid={Boolean(error)}
              />
            </div>
            {error ? (
              <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                {error}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Link href={getDefaultHomePath(roles)} className={buttonVariants({ variant: "outline" })}>
                Cancel
              </Link>
              <Button type="submit" disabled={busy}>
                {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
                {busy ? "Checking…" : "Confirm"}
              </Button>
            </div>
          </form>
        </section>
      ) : null}
      {entered ? <div className={locked ? "hidden" : "contents"}>{children}</div> : null}
    </>
  );
}
