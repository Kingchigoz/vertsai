"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";

import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";
import { GoogleButton } from "@/components/auth/GoogleButton";
import {
  completeGoogleRedirect,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
  toAuthMessage,
} from "@/lib/auth/client";
import { safeNext } from "@/lib/auth/safe-next";

/**
 * Sign-in and sign-up.
 *
 * Google completion stays visible until the server session is ready and navigation
 * replaces this page. Email/password retains its inline pending state.
 */
export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";
  const router = useRouter();
  const searchParams = useSearchParams();
  const destination = safeNext(searchParams.get("next"));

  const [pending, setPending] = useState<
    "email" | "google" | "session" | "redirect" | null
  >("redirect");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void completeGoogleRedirect().then(
      (completed) => {
        if (!active) return;
        if (completed) {
          setPending("session");
          router.replace(destination);
          router.refresh();
        } else {
          setPending(null);
        }
      },
      (caught) => {
        if (!active) return;
        setError(toAuthMessage(caught));
        setPending(null);
      },
    );
    return () => {
      active = false;
    };
  }, [destination, router]);

  function finish() {
    // replace(), not push(): the auth page should not sit in the back stack.
    router.replace(destination);
    router.refresh();
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;

    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();

    setError(null);
    setPending("email");
    try {
      if (isSignup) {
        await signUpWithEmail(name, email, password);
      } else {
        await signInWithEmail(email, password);
      }
      finish();
    } catch (caught) {
      setError(toAuthMessage(caught));
      setPending(null);
    }
  }

  async function handleGoogle() {
    if (pending) return;
    setError(null);
    setPending("google");
    try {
      await signInWithGoogle(() => setPending("session"));
      finish();
    } catch (caught) {
      setError(toAuthMessage(caught));
      setPending(null);
    }
  }

  const googlePending = pending !== null && pending !== "email";
  const switchHref = `${isSignup ? "/login" : "/signup"}?${new URLSearchParams({ next: destination })}`;

  return (
    <div className="mt-12">
      <div role="status" aria-live="polite" aria-atomic="true">
        {googlePending ? (
          <div className="min-h-[420px]">
            <h1 className="text-title">
              {pending === "google"
                ? "Continue in the Google window."
                : pending === "redirect"
                  ? "Checking sign-in…"
                  : "Completing sign-in…"}
            </h1>
            <p className="text-muted text-small mt-3">
              {pending === "google"
                ? "This page will continue when you finish with Google."
                : "Please wait while we check your sign-in and start your secure session."}
            </p>
          </div>
        ) : null}
      </div>
      <div hidden={googlePending}>
        <h1 className="text-title">
          {isSignup ? "Create your account" : "Welcome back"}
        </h1>
        <p className="text-muted text-small mt-3">
          {isSignup
            ? "Your trading data is private performance information. It stays yours."
            : "Continue developing the trader behind the trade."}
        </p>

        <div className="mt-10">
          <GoogleButton onClick={handleGoogle} disabled={pending !== null} />
        </div>

        <div className="my-7 flex items-center gap-4" aria-hidden="true">
          <span className="bg-line h-px flex-1" />
          <span className="text-faint text-small">or</span>
          <span className="bg-line h-px flex-1" />
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-5">
          {isSignup ? (
            <Field id="name" label="Name">
              <Input
                id="name"
                name="name"
                type="text"
                autoComplete="name"
                required
                disabled={pending !== null}
              />
            </Field>
          ) : null}

          <Field id="email" label="Email">
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              disabled={pending !== null}
            />
          </Field>

          <Field
            id="password"
            label="Password"
            hint={isSignup ? "At least 8 characters." : undefined}
          >
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={isSignup ? "new-password" : "current-password"}
              minLength={isSignup ? 8 : undefined}
              aria-describedby={isSignup ? "password-hint" : undefined}
              required
              disabled={pending !== null}
            />
          </Field>

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={pending !== null}
            className="mt-2"
          >
            {pending === "email"
              ? isSignup
                ? "Creating account…"
                : "Logging in…"
              : isSignup
                ? "Create account"
                : "Log in"}
          </Button>

          {/* Announced to assistive tech without stealing focus mid-typing. */}
          <p
            role="alert"
            aria-live="polite"
            className="text-loss text-small min-h-5 text-center"
          >
            {error}
          </p>
        </form>

        <p className="text-muted text-small mt-8 text-center">
          {isSignup ? "Already have an account? " : "New to Vertsai? "}
          <Link
            href={switchHref}
            className="text-text hover:text-accent transition-colors duration-150"
          >
            {isSignup ? "Log in" : "Create an account"}
          </Link>
        </p>
      </div>
    </div>
  );
}
