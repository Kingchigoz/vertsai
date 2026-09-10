import Link from "next/link";

import { Button } from "@/components/ui/Button";
import { Field, Input } from "@/components/ui/Field";

/**
 * The real sign-in and sign-up forms — proper labels, autocomplete and input types,
 * so the markup is correct the day authentication is wired up.
 *
 * Submission is intentionally inert. There is no backend yet, and a form that
 * appeared to work would be a lie about the product's state.
 */
export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const isSignup = mode === "signup";

  return (
    <div className="mt-12">
      <h1 className="text-title">
        {isSignup ? "Create your account" : "Welcome back"}
      </h1>
      <p className="text-muted text-small mt-3">
        {isSignup
          ? "Your trading data is private performance information. It stays yours."
          : "Continue developing the trader behind the trade."}
      </p>

      <form className="mt-10 flex flex-col gap-5">
        {isSignup ? (
          <Field id="name" label="Name">
            <Input
              id="name"
              name="name"
              type="text"
              autoComplete="name"
              required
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
          />
        </Field>

        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled
          aria-describedby="auth-status"
          className="mt-2"
        >
          {isSignup ? "Create account" : "Log in"}
        </Button>

        <p id="auth-status" className="text-faint text-small text-center">
          Authentication isn&rsquo;t connected yet.
        </p>
      </form>

      <p className="text-muted text-small mt-10 text-center">
        {isSignup ? "Already have an account? " : "New to Vertsai? "}
        <Link
          href={isSignup ? "/login" : "/signup"}
          className="text-text hover:text-accent transition-colors duration-150"
        >
          {isSignup ? "Log in" : "Create an account"}
        </Link>
      </p>
    </div>
  );
}
