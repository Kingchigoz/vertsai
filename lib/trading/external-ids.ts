/**
 * Broker and prop-firm account identifiers.
 *
 * A CSV export usually carries the broker's own account number. Storing those here lets
 * a future import route each row to the right Vertsai account automatically, which is
 * the most reliable defence against trades landing in the wrong account — far better
 * than asking a trader to pick correctly from a list at 2am.
 *
 * Structured rather than a bare string. "123456" alone is meaningless: the same number
 * can exist at two firms, and a future importer needs to know which file format it came
 * from. A provider slug plus a value is the smallest thing that answers both.
 *
 * The provider is a validated slug rather than a closed enum, because the set of brokers
 * is open and adding one should never require a schema change.
 *
 * These are metadata, never a security boundary. Ownership is always established by
 * resolving the account beneath the signed-in uid; an identifier only ever suggests
 * which of the caller's own accounts a row belongs to.
 */
export interface ExternalAccountId {
  /** Lowercase slug: "trade-the-pool", "interactive-brokers". */
  provider: string;
  /** The broker's identifier: "123456", "U123456". */
  value: string;
}

/**
 * Suggestions only — never a closed set.
 *
 * A trader should be able to type "Trade The Pool" rather than guess a slug, so these
 * are offered as a datalist and normalised on the way in. Any firm not on the list still
 * works: the value is slugified the same way, and a broker that does not exist yet must
 * never be a reason an account cannot be described.
 */
export const COMMON_PROVIDERS = [
  "Trade The Pool",
  "FTMO",
  "Topstep",
  "Apex Trader Funding",
  "MyForexFunds",
  "The Funded Trader",
  "Interactive Brokers",
  "Charles Schwab",
  "TradeStation",
  "Tradovate",
  "NinjaTrader",
  "Binance",
  "Coinbase",
] as const;

const PROVIDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const VALUE = /^[A-Za-z0-9._-]+$/;

export const MAX_PROVIDER_LENGTH = 40;
export const MAX_VALUE_LENGTH = 64;
export const MAX_EXTERNAL_IDS = 10;

export function isExternalAccountId(value: unknown): value is ExternalAccountId {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as Partial<ExternalAccountId>;
  return (
    typeof candidate.provider === "string" &&
    typeof candidate.value === "string" &&
    PROVIDER.test(candidate.provider) &&
    candidate.provider.length <= MAX_PROVIDER_LENGTH &&
    VALUE.test(candidate.value) &&
    candidate.value.length <= MAX_VALUE_LENGTH
  );
}

/** "Trade The Pool" becomes "trade-the-pool". */
export function slugifyProvider(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, MAX_PROVIDER_LENGTH);
}

export function externalIdKey(id: ExternalAccountId): string {
  return `${id.provider}:${id.value.toLowerCase()}`;
}

export type ExternalIdIssue =
  | { kind: "invalid"; index: number }
  | { kind: "duplicate-within-account"; key: string }
  | { kind: "claimed-by-other-account"; key: string; accountName: string };

/**
 * Validates a set of identifiers against the trader's other accounts.
 *
 * The same provider and value cannot appear on two accounts, because a future import
 * reading that identifier would have no way to choose between them — and choosing wrong
 * is exactly the failure this field exists to prevent. Refusing here is much cheaper
 * than discovering it during an import of six months of history.
 */
export function validateExternalIds(
  candidates: readonly unknown[],
  others: readonly { id: string; name: string; externalIds: readonly ExternalAccountId[] }[],
): { ok: true; ids: ExternalAccountId[] } | { ok: false; issues: ExternalIdIssue[] } {
  const issues: ExternalIdIssue[] = [];
  const ids: ExternalAccountId[] = [];
  const seen = new Set<string>();

  const claimed = new Map<string, string>();
  for (const account of others) {
    for (const id of account.externalIds) claimed.set(externalIdKey(id), account.name);
  }

  candidates.forEach((candidate, index) => {
    if (!isExternalAccountId(candidate)) {
      issues.push({ kind: "invalid", index });
      return;
    }

    const key = externalIdKey(candidate);

    if (seen.has(key)) {
      issues.push({ kind: "duplicate-within-account", key });
      return;
    }

    const owner = claimed.get(key);
    if (owner !== undefined) {
      issues.push({ kind: "claimed-by-other-account", key, accountName: owner });
      return;
    }

    seen.add(key);
    ids.push(candidate);
  });

  return issues.length > 0 ? { ok: false, issues } : { ok: true, ids };
}

export function describeExternalIdIssue(issue: ExternalIdIssue): string {
  switch (issue.kind) {
    case "invalid":
      return `Identifier ${issue.index + 1} is not valid. Use a provider slug such as "trade-the-pool" and an account number.`;
    case "duplicate-within-account":
      return `${issue.key} is listed twice on this account.`;
    case "claimed-by-other-account":
      return `${issue.key} is already on "${issue.accountName}". An identifier can only belong to one account, otherwise an import cannot tell them apart.`;
  }
}
