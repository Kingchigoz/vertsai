/**
 * The one switch for billing (King, 2026-10-14: ship the rest first, billing later).
 *
 * Off unless BILLING_ENABLED is exactly "true". While off, nothing about billing runs: the
 * Stripe routes answer 404, getBillingState reads and writes nothing and reports open access,
 * and no trial start or trial ledger entry is ever recorded. That matters because the first
 * billing read fixes a trader's trial start for good (from the account's creation date unless
 * BILLING_TRIAL_FLOOR is set), so it must not run in production before launch.
 */
type Env = Record<string, string | undefined>;

const ISO_FLOOR = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?(?:Z|[+-](\d{2}):(\d{2})))?$/u;

/* Every field in range before Date.parse, which would otherwise roll 02-30, 04-31 or 24:00 into another day. */
function fieldsValid(m: RegExpExecArray): boolean {
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1) return false;
  if (d > new Date(Date.UTC(y, mo, 0)).getUTCDate()) return false;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59)) return false;
  if (m[6] !== undefined && Number(m[6]) > 59) return false;
  if (m[7] !== undefined && (Number(m[7]) > 23 || Number(m[8]) > 59)) return false;
  return true;
}

/**
 * BILLING_TRIAL_FLOOR as epoch ms, or null when it is missing or is not a real ISO date
 * (YYYY-MM-DD, or a full timestamp with Z or an offset). Impossible days like 2026-02-30 are null.
 */
export function trialFloorMs(env: Env = process.env): number | null {
  const raw = env.BILLING_TRIAL_FLOOR?.trim();
  if (!raw) return null;
  const m = ISO_FLOOR.exec(raw);
  if (!m || !fieldsValid(m)) return null;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : null;
}

let refusalLogged = false;

/*
 * Startup check (Kai's finding, approved by Whisky 2026-10-16): the first billing read fixes each
 * trader's trial start for good, from the account's creation date when there is no floor. So
 * BILLING_ENABLED=true is refused (billing stays off) unless BILLING_TRIAL_FLOOR parses.
 */
export function billingEnabled(env: Env = process.env): boolean {
  if (env.BILLING_ENABLED !== "true") return false;
  if (trialFloorMs(env) === null) {
    if (!refusalLogged) {
      refusalLogged = true;
      console.error("Billing refused: BILLING_ENABLED is true but BILLING_TRIAL_FLOOR is missing or not an ISO date. Billing stays off.");
    }
    return false;
  }
  return true;
}
