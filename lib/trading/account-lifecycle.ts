import {
  deriveCapitalKind,
  PROP_PHASES,
  type AccountDraft,
  type CapitalKind,
  type PropPhase,
  type TradingAccount,
} from "./accounts.ts";
import { MARKET_SPECS, type Market } from "./markets.ts";

/**
 * What an account has actually been used for.
 *
 * Everything in this module turns on one question — does this account own trades? —
 * because that is the moment its identity stops being a preference and becomes the
 * meaning of historical data.
 *
 * Trades do not exist yet, so the repository returns zeros. The shape is defined now so
 * that when Phase 2 fills it in, every rule below starts enforcing on its own, with no
 * call site changing. Nothing here fabricates a trade or assumes a collection path.
 */
export interface AccountUsage {
  tradeCount: number;
  /** Markets that historical trades actually used. */
  marketsInUse: readonly Market[];
  /**
   * Finance records (ledger entries and evaluations) stored beneath the account.
   *
   * Optional so a usage built before Finance existed still reads as "none". Finance
   * records are denominated in the account's currency and mean what they mean because of
   * the account's type — a payout exists only on a funded account — so both freeze once
   * there is any, exactly as they do once there is a trade.
   */
  financeRecordCount?: number;
}

export const UNUSED: AccountUsage = { tradeCount: 0, marketsInUse: [] };

export function hasTrades(usage: AccountUsage): boolean {
  return usage.tradeCount > 0;
}

export function hasFinanceRecords(usage: AccountUsage): boolean {
  return (usage.financeRecordCount ?? 0) > 0;
}

/* ────────────────────────────────────────────────── phase transitions ───── */

/**
 * A phase may move within its capital kind and never across it.
 *
 * Evaluation → Passed is a fact about the same account. Evaluation → Funded is a
 * different account: different capital, different rules, a different economic
 * relationship with the firm. Allowing the edit would silently reinterpret every trade
 * the evaluation ever held as real money, which is the one thing the whole capitalKind
 * design exists to prevent — and it would do so through an ordinary-looking dropdown.
 *
 * The funded account is created through the lineage flow instead, which keeps both
 * histories intact and separately attributable.
 */
export function capitalKindForPhase(phase: PropPhase): CapitalKind {
  return deriveCapitalKind({ category: "prop", phase });
}

export function isAllowedPhaseTransition(from: PropPhase, to: PropPhase): boolean {
  return capitalKindForPhase(from) === capitalKindForPhase(to);
}

export function allowedPhasesFrom(from: PropPhase): PropPhase[] {
  return PROP_PHASES.filter((phase) => isAllowedPhaseTransition(from, phase));
}

export const PHASE_TRANSITION_MESSAGE =
  "An evaluation cannot become a funded account by editing it. Create a funded account from the evaluation instead — both keep their own trades and their own history.";

/* ──────────────────────────────────────────────── immutable identity ───── */

/**
 * Fields that stop being editable once the account owns a trade.
 *
 * Each one is something a stored trade has already been interpreted against:
 *
 *   category, currency   a trade's P&L is denominated and classified by these
 *   timezone, boundary   these decide which day a trade fell on
 *
 * Changing any of them later does not update history — it silently reinterprets it.
 * A timezone edit would move trades between days, breaking daily loss limits and the
 * calendar retroactively, with nothing on screen to say so.
 *
 * They are deliberately *not* frozen before the first trade, so an account created
 * wrongly can simply be corrected. After that the honest options are a new account, or
 * an explicit migration that recalculates history — which we have not built and should
 * not pretend to.
 */
export const FROZEN_AFTER_FIRST_TRADE = [
  "category",
  "currency",
  "timezone",
  "dayBoundaryMinutes",
] as const;

export type FrozenField = (typeof FROZEN_AFTER_FIRST_TRADE)[number];

export const FROZEN_FIELD_LABELS: Record<FrozenField, string> = {
  category: "Account type",
  currency: "Currency",
  timezone: "Timezone",
  dayBoundaryMinutes: "Trading-day start",
};

export const FROZEN_FIELD_REASONS: Record<FrozenField, string> = {
  category:
    "Changing the account type would reclassify what kind of money its existing trades represent.",
  currency:
    "Existing trades are denominated in this currency; changing it would redenominate them without converting anything.",
  timezone:
    "The timezone decides which trading day each existing trade fell on. Changing it would move them between days.",
  dayBoundaryMinutes:
    "The trading-day start decides which session each existing trade belongs to. Changing it would move them between days.",
};

/** The fields Finance records freeze, and why. A subset of the trade freeze. */
export const FROZEN_BY_FINANCE = ["category", "currency"] as const satisfies readonly FrozenField[];
type FinanceFrozenField = (typeof FROZEN_BY_FINANCE)[number];

export const FINANCE_FROZEN_REASONS: Record<FinanceFrozenField, string> = {
  category:
    "Its payouts, evaluations and costs were recorded for this type of account; changing it would change what they mean.",
  currency:
    "Its Finance records are denominated in this currency; changing it would redenominate them without converting anything.",
};

export type EditRefusal =
  | { kind: "frozen-field"; field: FrozenField; basis?: "finance" }
  | { kind: "phase-crosses-capital-kind"; from: PropPhase; to: PropPhase }
  | { kind: "market-in-use"; market: Market; tradeCount: number };

export interface EditCheck {
  ok: boolean;
  refusals: EditRefusal[];
}

/**
 * Whether an edit may be applied to an existing account.
 *
 * Returns every refusal rather than the first, so a trader fixing a form sees all of it
 * at once instead of discovering problems one save at a time.
 */
export function checkAccountEdit(
  existing: TradingAccount,
  draft: AccountDraft,
  usage: AccountUsage,
): EditCheck {
  const refusals: EditRefusal[] = [];

  // Crossing capital kinds is refused whether or not trades exist: before any trade it
  // is still the wrong mental model, and the lineage flow is the right one.
  if (existing.phase && draft.phase && existing.phase !== draft.phase) {
    if (!isAllowedPhaseTransition(existing.phase, draft.phase)) {
      refusals.push({
        kind: "phase-crosses-capital-kind",
        from: existing.phase,
        to: draft.phase,
      });
    }
  }

  if (hasTrades(usage)) {
    if (existing.category !== draft.category) {
      refusals.push({ kind: "frozen-field", field: "category" });
    }
    if (existing.currency !== draft.currency) {
      refusals.push({ kind: "frozen-field", field: "currency" });
    }
    if (existing.timezone !== draft.timezone) {
      refusals.push({ kind: "frozen-field", field: "timezone" });
    }
    if (existing.dayBoundaryMinutes !== draft.dayBoundaryMinutes) {
      refusals.push({ kind: "frozen-field", field: "dayBoundaryMinutes" });
    }

    // A market cannot be removed while trades still use it — those trades would be left
    // describing an instrument class the account claims not to trade.
    for (const market of usage.marketsInUse) {
      if (!draft.markets.includes(market)) {
        refusals.push({
          kind: "market-in-use",
          market,
          tradeCount: usage.tradeCount,
        });
      }
    }
  }

  // Finance records freeze the two fields their meaning depends on, trades or not.
  if (hasFinanceRecords(usage) && !hasTrades(usage)) {
    if (existing.category !== draft.category) {
      refusals.push({ kind: "frozen-field", field: "category", basis: "finance" });
    }
    if (existing.currency !== draft.currency) {
      refusals.push({ kind: "frozen-field", field: "currency", basis: "finance" });
    }
  }

  return { ok: refusals.length === 0, refusals };
}

export function describeEditRefusal(refusal: EditRefusal): string {
  switch (refusal.kind) {
    case "frozen-field":
      if (refusal.basis === "finance") {
        return `${FROZEN_FIELD_LABELS[refusal.field]} cannot be changed once this account has Finance records. ${FINANCE_FROZEN_REASONS[refusal.field as FinanceFrozenField]}`;
      }
      return `${FROZEN_FIELD_LABELS[refusal.field]} cannot be changed once this account has trades. ${FROZEN_FIELD_REASONS[refusal.field]}`;
    case "phase-crosses-capital-kind":
      return PHASE_TRANSITION_MESSAGE;
    case "market-in-use":
      return `${MARKET_SPECS[refusal.market].label} cannot be removed because this account has trades that use it.`;
  }
}

/** Adding a market is always allowed; only removal is constrained. */
export function marketsRemovable(usage: AccountUsage, markets: readonly Market[]): Market[] {
  return markets.filter((market) => !usage.marketsInUse.includes(market));
}

/**
 * Which accounts carry a rule set.
 *
 * Every prop account, evaluation and funded alike. Not a cash account: nobody imposes
 * firm rules on a trader's own capital, so offering the fields there
 * would be inventing a relationship that does not exist.
 */
export function acceptsAccountRules(account: {
  category: string;
  phase: PropPhase | null;
}): boolean {
  return account.category === "prop" && account.phase !== null;
}
