/**
 * SUPPORT_ADMIN_EMAILS (SUP-001): comma-separated addresses with the support admin role, the same
 * pattern as BILLING_EXEMPT_EMAILS (lib/billing/exempt). Trimmed, case-insensitive, and only a
 * verified address counts. Unset or empty means nobody is an admin (the dashboard is closed).
 * Real addresses live only in the deployment's environment, never in code, tests or docs.
 * Checked on the server for every admin page and action (lib/support/admin-gate).
 */
type Env = Record<string, string | undefined>;

export function supportAdminEmails(env: Env = process.env): Set<string> {
  return new Set(
    (env.SUPPORT_ADMIN_EMAILS ?? "")
      .split(",")
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length > 0),
  );
}

export function isSupportAdmin(email: string | null | undefined, emailVerified: boolean | null | undefined, env: Env = process.env): boolean {
  if (emailVerified !== true || !email) return false;
  return supportAdminEmails(env).has(email.trim().toLowerCase());
}

/**
 * SUPPORT_PRIVACY_OFFICER (CR-012): the support admin who holds the Privacy Officer role, as one of
 * the SUPPORT_ADMIN_EMAILS entries. Requests for the Privacy Officer are routed to them. Unset,
 * empty, or not a configured admin means those requests stay in the unassigned queue.
 */
export function privacyOfficer(env: Env = process.env): string | null {
  const value = env.SUPPORT_PRIVACY_OFFICER?.trim().toLowerCase();
  if (!value) return null;
  return supportAdminEmails(env).has(value) ? value : null;
}
