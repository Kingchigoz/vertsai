/**
 * BILLING_EXEMPT_EMAILS (King, 2026-10-16, BILL-EXEMPT-001): comma-separated addresses that
 * always have full access, whatever their trial or subscription. Entries are trimmed and
 * matched case-insensitively, and only a verified address counts, so nobody can claim an
 * exemption by signing up with someone else's address. Unset or empty means nobody is exempt.
 * Real addresses live only in the Vercel env, never in code, tests or docs.
 */
type Env = Record<string, string | undefined>;

export function exemptEmails(env: Env = process.env): Set<string> {
  return new Set(
    (env.BILLING_EXEMPT_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 0),
  );
}

export function isBillingExempt(
  email: string | null | undefined,
  emailVerified: boolean | null | undefined,
  env: Env = process.env,
): boolean {
  if (emailVerified !== true || !email) return false;
  const list = exemptEmails(env);
  return list.size > 0 && list.has(email.trim().toLowerCase());
}
