"use client";

import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { LoaderCircle } from "lucide-react";
import { AUTH_LINK, PasswordInput } from "@/components/auth/password-input";
import { BackLink } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { completePasswordReset, passwordResetStatus } from "@/lib/auth/session";
import { PASSWORD_HINT, validatePassword } from "@/lib/validation";

function ResetContent() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkState, setLinkState] = useState<"checking" | "ready" | "expired">("checking");

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    passwordResetStatus(token)
      .then((status) => {
        if (!cancelled) setLinkState(status.valid ? "ready" : "expired");
      })
      .catch(() => {
        if (!cancelled) setLinkState("ready");
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    const passErr = validatePassword(password);
    if (passErr) {
      setError(passErr);
      return;
    }
    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const { email } = await completePasswordReset(token, password);
      const login = `/login?email=${encodeURIComponent(email)}&passwordSet=1`;
      router.replace(login);
    } catch (err) {
      const message = err instanceof ApiError ? err.message : "We couldn't reach the server. Check your connection and try again.";
      if (/expired|already used/i.test(message)) {
        setLinkState("expired");
      }
      setError(message);
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="flex flex-col gap-4">
        <BackLink href="/login" label="Sign in" />
        <h1 className="font-heading text-3xl font-bold tracking-tight">This link is incomplete</h1>
        <p className="text-muted-foreground">Open the link from your email again, or ask for a new one.</p>
        <Link href="/forgot-password" className={AUTH_LINK}>
          Send me a new link
        </Link>
      </div>
    );
  }

  if (linkState === "checking") {
    return <p className="text-sm text-muted-foreground">Checking this link…</p>;
  }

  if (linkState === "expired") {
    return (
      <div className="flex flex-col gap-4">
        <BackLink href="/login" label="Sign in" />
        <h1 className="font-heading text-3xl font-bold tracking-tight">This link has expired</h1>
        <p className="text-muted-foreground">This link has expired or was already used. Ask for a new one.</p>
        <Link href="/forgot-password" className={AUTH_LINK}>
          Send me a new link
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-7">
      <div>
        <BackLink href="/login" label="Sign in" />
        <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight">Choose a new password</h1>
        <p className="mt-1.5 text-muted-foreground">After you save it, you will sign in with your email and new password.</p>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="new-password" className="text-sm font-medium">
            New password
          </label>
          <PasswordInput id="new-password" value={password} onChange={setPassword} autoComplete="new-password" placeholder="New password, at least 8 characters" />
          <p className="text-xs text-muted-foreground">{PASSWORD_HINT}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="confirm-password" className="text-sm font-medium">
            Type it again
          </label>
          <PasswordInput
            id="confirm-password"
            value={confirm}
            onChange={setConfirm}
            autoComplete="new-password"
            placeholder="Type the new password again"
            invalid={confirm.length > 0 && confirm !== password}
          />
        </div>
        {error ? (
          <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="submit" size="lg" disabled={busy} className="mt-1 h-11 w-full text-base">
          {busy ? <LoaderCircle className="animate-spin" aria-hidden /> : null}
          {busy ? "Saving…" : "Save password and continue"}
        </Button>
      </form>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<p className="text-sm text-muted-foreground">Loading…</p>}>
      <ResetContent />
    </Suspense>
  );
}
