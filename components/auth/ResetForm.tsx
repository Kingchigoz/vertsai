"use client";

import { useState } from "react";
import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { requestPasswordReset, toResetMessage } from "@/lib/auth/client";

/**
 * Forgot password: one field, then the same confirmation whether or not the address has
 * an account, so the form cannot be used to find out who has signed up. Firebase sends
 * the email and hosts the page where the new password is chosen.
 */
export function ResetForm() {
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const email = String(new FormData(event.currentTarget).get("email") ?? "").trim();
    setError(null);
    setPending(true);
    try {
      await requestPasswordReset(email);
      setSentTo(email);
    } catch (caught) {
      setError(toResetMessage(caught));
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <div className="mt-7 lg:mt-0" role="status" aria-live="polite">
        <h1 className="text-title">Check your email</h1>
        <p className="text-muted text-small mt-3">
          If an account uses <span className="text-text break-all">{sentTo}</span>, a link to
          choose a new password is on its way. It can take a few minutes; check your spam
          folder too.
        </p>
        <div className="mt-8 flex flex-col gap-3">
          <Button variant="primary" size="lg" onClick={() => setSentTo(null)}>
            Send it again
          </Button>
        </div>
        <p className="text-muted text-small mt-6 text-center">
          Remembered it?{" "}
          <Link href="/login" className="text-text hover:text-accent transition-colors duration-150">
            Log in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="mt-7 lg:mt-0">
      <h1 className="text-title">Reset your password</h1>
      <p className="text-muted text-small mt-3">
        Enter the email you sign in with and we will send you a link to choose a new password.
      </p>

      <form onSubmit={handleSubmit} className="mt-8 flex flex-col gap-4">
        <Field id="email" label="Email">
          <Input id="email" name="email" type="email" autoComplete="email" required disabled={pending} />
        </Field>

        <Button type="submit" variant="primary" size="lg" disabled={pending} className="mt-1">
          {pending ? "Sending…" : "Send reset link"}
        </Button>

        <p role="alert" aria-live="polite" className="text-loss text-small min-h-5 text-center">
          {error}
        </p>
      </form>

      <p className="text-muted text-small mt-5 text-center">
        Remembered it?{" "}
        <Link href="/login" className="text-text hover:text-accent transition-colors duration-150">
          Log in
        </Link>
      </p>
    </div>
  );
}
