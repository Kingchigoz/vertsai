/**
 * When a conversation needs Vertsai Finance, and for which account: decided by Vertsai, never
 * by the language model.
 *
 * Finance is read only when the trader's own words make it relevant (financeRelevant), and only
 * for one account, the one Vertsai can tell they mean (resolveFinanceAccount). When it can't
 * tell, nothing is read and the coach asks which account. Both are deterministic text checks
 * over what the trader wrote: no model call decides either, and nothing the model writes can
 * cause a read.
 *
 * Pure: the caller reads the conversation and accounts and acts on the answer
 * (lib/firestore/coach-finance financeForReply).
 */

import type { CapitalKind } from "./trading/accounts.ts";

/*
 * What a trader says when they are asking about, or talking about, the money Finance keeps:
 * payouts, withdrawals, deposits, allocations and the costs of their accounts. Whole words only,
 * so "reset" matches but "preset" doesn't. Trading results ("how much did I make") are not
 * here: those are trading evidence, not Finance.
 */
const FINANCE_PATTERNS: readonly RegExp[] = [
  /\bpay ?outs?\b/iu,
  /\bpaid (?:me )?out\b/iu,
  /\b(?:got|get|getting|been|was) paid\b/iu,
  /\bwithdr[ae]w(?:als?|n|ing|s)?\b/iu,
  /\bwithdrew\b/iu,
  /\b(?:took|take|taking|takes|pulled|pull|pulling) (?:some |the |my )?(?:money|cash|profits?) out\b/iu,
  /\bcash(?:ed|ing)? out\b/iu,
  /\bdeposit(?:s|ed|ing)?\b/iu,
  /\ballocat(?:e|ed|es|ing|ion|ions)\b/iu,
  /\bprofit split\b/iu,
  /\bsplit (?:my|the|that|this) (?:payout|withdrawal)\b/iu,
  /\bfinances?\b/iu,
  /\b(?:evaluation|eval|challenge|activation|reset|data|platform) fees?\b/iu,
  /* "Reset" alone is too often a trader resetting themselves ("reset my head"): only an account's resets. */
  /\bresets? (?:on|of|for) (?:my |the |this |that )?(?:account|evaluation|eval|challenge)\b/iu,
  /\b(?:paid|paying|pay|bought|buying|buy) (?:for )?(?:a |another |the )?resets?\b/iu,
  /\b(?:costs?|spent|spending|expenses?) (?:on|of|for) (?:my |the |this |that )?(?:account|evaluation|eval|challenge|prop)\b/iu,
];

/** Whether what the trader wrote makes Finance relevant. Deterministic: their words, nothing else. */
export function financeRelevant(text: string): boolean {
  return FINANCE_PATTERNS.some((pattern) => pattern.test(text));
}

export interface ResolvableAccount {
  id: string;
  name: string;
  capitalKind: CapitalKind;
  archived: boolean;
}

const normalise = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/* Words that name one kind of account, for "my funded account" when the trader has exactly one. */
const KIND_WORDS: Record<CapitalKind, RegExp> = {
  funded: /\bfunded\b/iu,
  evaluation: /\b(?:evaluation|eval|challenge)\b/iu,
  cash: /\b(?:personal|cash|brokerage|own money)\b/iu,
};

/**
 * The accounts a piece of text names: by full name, or by kind when only one account is that kind.
 * Shared with trading memory (lib/coach-memory-intent), which resolves accounts the same way.
 */
export function accountsNamedIn(text: string, accounts: readonly ResolvableAccount[]): ResolvableAccount[] {
  const haystack = normalise(text);
  const byName = accounts.filter((account) => {
    const name = normalise(account.name);
    return name.trim().length > 0 && haystack.includes(name);
  });
  if (byName.length) return byName;
  const active = accounts.filter((account) => !account.archived);
  const kinds = (Object.keys(KIND_WORDS) as CapitalKind[]).filter((kind) => KIND_WORDS[kind].test(text));
  if (kinds.length !== 1) return [];
  const ofKind = active.filter((account) => account.capitalKind === kinds[0]);
  return ofKind.length === 1 ? ofKind : [];
}

export type AccountResolution = { kind: "account"; accountId: string } | { kind: "ambiguous" };

/**
 * Which account the trader means, from their own messages, newest first: the latest message
 * decides if it names exactly one account; if it names none, the conversation so far does
 * (the most recent message that names exactly one). Two accounts named in the same message, or
 * none named anywhere, is ambiguous: the coach asks.
 */
export function resolveFinanceAccount(traderMessagesNewestFirst: readonly string[], accounts: readonly ResolvableAccount[]): AccountResolution {
  if (accounts.length === 1) return { kind: "account", accountId: accounts[0].id };
  for (const text of traderMessagesNewestFirst.slice(0, RESOLUTION_LOOKBACK)) {
    const named = accountsNamedIn(text, accounts);
    if (named.length === 1) return { kind: "account", accountId: named[0].id };
    if (named.length > 1) return { kind: "ambiguous" };
  }
  return { kind: "ambiguous" };
}

/** How many of the trader's recent messages may establish which account they mean. */
export const RESOLUTION_LOOKBACK = 10;
