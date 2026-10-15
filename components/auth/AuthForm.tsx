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
  const [showPassword, setShowPassword] = useState(false);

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
    <div className="mt-7 lg:mt-0">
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

        <div className="mt-6">
          <GoogleButton onClick={handleGoogle} disabled={pending !== null} />
        </div>

        <div className="my-5 flex items-center gap-4" aria-hidden="true">
          <span className="bg-line h-px flex-1" />
          <span className="text-faint text-small">or</span>
          <span className="bg-line h-px flex-1" />
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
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
            <div className="relative">
            <Input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              className="w-full pr-16"
              autoComplete={isSignup ? "new-password" : "current-password"}
              minLength={isSignup ? 8 : undefined}
              aria-describedby={isSignup ? "password-hint" : undefined}
              required
              disabled={pending !== null}
            />
            <button
              type="button"
              onClick={() => setShowPassword((shown) => !shown)}
              aria-pressed={showPassword}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="text-muted hover:text-text text-small absolute inset-y-0 right-0 px-3 transition-colors duration-150"
            >
              {showPassword ? "Hide" : "Show"}
            </button>
            </div>
          </Field>

          {isSignup ? null : (
            // A plain link, not next/link: tests/auth-ui.test.ts reads the first Link as the switch.
            <a
              href="/forgot-password"
              className="text-muted hover:text-text text-small -mt-1 self-end transition-colors duration-150"
            >
              Forgot password?
            </a>
          )}

          <Button
            type="submit"
            variant="primary"
            size="lg"
            disabled={pending !== null}
            className="mt-1"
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

        <p className="text-muted text-small mt-5 text-center">
          {isSignup ? "Already have an account? " : "New to Vertsai? "}
          <Link
            href={switchHref}
            className="text-text hover:text-accent transition-colors duration-150"
          >
            {isSignup ? "Log in" : "Create an account"}
          </Link>
        </p>
        {/* After the switch link: the auth tests read the first link as the switch. */}
        {isSignup ? (
          <p className="text-faint text-small mt-3 text-center">
            Signing up means you agree to our{" "}
            <Link href="/terms" className="text-muted hover:text-text underline underline-offset-2">
              Terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" className="text-muted hover:text-text underline underline-offset-2">
              Privacy Policy
            </Link>
            .
          </p>
        ) : null}
      </div>
    </div>
  );
}
