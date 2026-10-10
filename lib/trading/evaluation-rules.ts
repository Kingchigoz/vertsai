import { formatMoney, parseAmountToMinor } from "./money.ts";

/**
 * Prop-firm account rules — configuration only.
 *
 * A firm sets a target and some limits, and a trader wants to see how close they are.
 * This is where those numbers live. Nothing in Phase 1.5 evaluates them: there is no
 * rule engine, no progress calculation and no automatic status change, because progress
 * needs trades and trades do not exist yet.
 *
 * For an evaluation, when the engine does arrive it will produce *signals*, never
 * verdicts:
 *
 *     Target appears reached   +$2,640 / $3,000   → [ Mark as passed ]
 *     Possible breach          daily −$1,040      → [ Mark as failed ]
 *
 * The trader confirms an evaluation outcome; Vertsai never sets the phase itself. A
 * funded account has no pass/fail outcome, but the same principle applies to its status
 * and possible breach signals. A firm has rules we cannot see — news restrictions,
 * consistency requirements, minimum hold times — so the firm's status is authoritative
 * and ours is arithmetic offered as a prompt.
 *
 * Every field is optional. Plenty of traders will not want Vertsai tracking a challenge
 * at all, and a half-filled rule set is more useful than one that demanded everything.
 *
 * These belong to prop accounts, evaluation and funded alike.
 *
 * Evaluation and Funded accounts share this structure. The naming is contextual —
 * "Evaluation rules" or "Funded rules" — while each rule remains optional.
 */
export interface EvaluationRules {
  profitTargetMinor: number | null;
  maxLossMinor: number | null;
  dailyLossLimitMinor: number | null;
  minTradingDays: number | null;
}

export const EMPTY_RULES: EvaluationRules = {
  profitTargetMinor: null,
  maxLossMinor: null,
  dailyLossLimitMinor: null,
  minTradingDays: null,
};

export function hasAnyRule(rules: EvaluationRules | null): boolean {
  if (!rules) return false;
  return (
    rules.profitTargetMinor !== null ||
    rules.maxLossMinor !== null ||
    rules.dailyLossLimitMinor !== null ||
    rules.minTradingDays !== null
  );
}

export interface RulesInput {
  profitTarget?: string;
  maxLoss?: string;
  dailyLossLimit?: string;
  minTradingDays?: string;
}

export type RulesFieldErrors = Partial<Record<keyof RulesInput, string>>;

export type RulesValidation =
  | { ok: true; rules: EvaluationRules }
  | { ok: false; errors: RulesFieldErrors };

const RULE_AMOUNT_LABELS = {
  profitTarget: "profit target",
  maxLoss: "maximum loss",
  dailyLossLimit: "daily loss limit",
} as const;

type RuleAmountField = keyof typeof RULE_AMOUNT_LABELS;

/**
 * Validates rule input for an Evaluation or Funded account.
 *
 * Amounts are magnitudes, not signed figures: a maximum loss of "2000" means two
 * thousand of drawdown, not negative two thousand. Accepting a minus sign here would
 * make the eventual comparison ambiguous, so it is refused with an explanation rather
 * than normalised behind the trader's back.
 */
export function validateRulesInput(
  input: RulesInput,
  currency: string,
): RulesValidation {
  const errors: RulesFieldErrors = {};

  const amount = (
    raw: string | undefined,
    field: RuleAmountField,
  ): number | null => {
    const text = raw?.trim();
    if (!text) return null;

    if (text.startsWith("-")) {
      errors[field] = `Enter the ${RULE_AMOUNT_LABELS[field]} as a positive number.`;
      return null;
    }

    let minor: number | null = null;
    try {
      minor = parseAmountToMinor(text, currency);
    } catch {
      // User-entered values beyond the safe minor-unit range are invalid field input.
      minor = null;
    }
    if (minor === null || minor <= 0) {
      errors[field] = `Enter a valid ${RULE_AMOUNT_LABELS[field]}.`;
      return null;
    }
    return minor;
  };

  const profitTargetMinor = amount(input.profitTarget, "profitTarget");
  const maxLossMinor = amount(input.maxLoss, "maxLoss");
  const dailyLossLimitMinor = amount(input.dailyLossLimit, "dailyLossLimit");

  let minTradingDays: number | null = null;
  const daysText = input.minTradingDays?.trim();
  if (daysText) {
    const parsed = Number(daysText);
    if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 365) {
      errors.minTradingDays = "Enter a whole number of days.";
    } else {
      minTradingDays = parsed;
    }
  }

  // A daily limit larger than the overall limit can never bind, which is almost always
  // a typo rather than an intention.
  if (
    dailyLossLimitMinor !== null &&
    maxLossMinor !== null &&
    dailyLossLimitMinor > maxLossMinor
  ) {
    errors.dailyLossLimit =
      "The daily limit is larger than the maximum loss, so it could never be reached first.";
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    rules: {
      profitTargetMinor,
      maxLossMinor,
      dailyLossLimitMinor,
      minTradingDays,
    },
  };
}

/**
 * What this account's rule set is called.
 *
 * The same four fields either way. Only the heading changes, because a trader in a
 * funded account is not in an evaluation and should not be told they are.
 */
export type RulesCapitalKind = "funded" | "evaluation";

export function rulesLabel(capitalKind: RulesCapitalKind): string {
  return capitalKind === "funded" ? "Funded rules" : "Evaluation rules";
}

/** The same, lowercased, for use inside a sentence. */
export function rulesPhrase(capitalKind: RulesCapitalKind): string {
  return rulesLabel(capitalKind).toLowerCase();
}

/** Explains what Vertsai does with the rules without misnaming the account's phase. */
export function rulesDescription(
  capitalKind: RulesCapitalKind,
): string {
  return capitalKind === "funded"
    ? "Your firm's targets and limits. Vertsai will use them to track progress and flag possible breaches — your firm's status is always the one that counts."
    : "Your firm's targets and limits. Vertsai will use them to show progress and flag a possible breach — it will never mark the evaluation passed or failed for you, because your firm's status is the one that counts.";
}

export interface RulesDetailPresentation {
  title: string;
  configuredDescription: string;
  emptyDescription: string;
}

/**
 * Account Detail presents the same stored rule structure in the context of the account
 * that owns it. Cash has no firm rules. Evaluation keeps its existing progress language;
 * Funded describes ongoing terms without implying that another evaluation is underway.
 */
export function rulesDetailPresentation(
  capitalKind: "cash" | "funded" | "evaluation",
): RulesDetailPresentation | null {
  if (capitalKind === "cash") return null;

  if (capitalKind === "funded") {
    return {
      title: "Funded rules",
      configuredDescription:
        "Progress shown here uses recorded, realised account results. Daily-loss and historical breach interpretation still depend on your firm's records, and your firm's status is always the one that counts.",
      emptyDescription:
        "Add your firm's targets and limits under Advanced settings. Vertsai will compare what it can prove from recorded, realised results; your firm's status is always the one that counts.",
    };
  }

  return {
    title: "Evaluation progress",
    configuredDescription:
      "Progress shown here uses recorded, realised account results. Daily-loss and historical breach interpretation still depend on your firm's records. You confirm the outcome with your firm.",
    emptyDescription:
      "Add your firm's profit target and limits under Advanced settings. Vertsai will compare what it can prove from recorded, realised results; you confirm the outcome with your firm.",
  };
}

export interface RuleDetailRow {
  term: string;
  value: string;
  /** Where the account stands against this rule, when that can be said exactly. */
  progress?: string;
  /**
   * Set where the rule is configured but tracking it needs data Vertsai does not keep.
   *
   * Deliberately a short phrase rather than an apology. The trader configured the rule
   * and their firm still enforces it; what is missing is Vertsai's ability to follow it,
   * which is worth stating once, quietly, beside the rule it concerns.
   */
  pending?: string;
}

/** What the account has actually done, for rules that can be measured against it. */
export interface RuleStanding {
  /** Realised net P&L across the account. Null when the totals could not be read. */
  netPnlMinor: number | null;
  startingBalanceMinor: number | null;
  /** Days with at least one trade, from the day rollup. Null when not yet built. */
  tradingDays: number | null;
  /**
   * The most recent trading day the rollup holds, for the daily limit.
   *
   * Absent when no day has been counted, which is not the same as a day that made nothing —
   * so the rule says nothing at all rather than reporting nought used.
   */
  latestDay?: { tradingDay: string; netPnlMinor: number | null } | null;
}

/** Said once, wherever a rule needs an equity curve Vertsai does not keep. */
export const TRACKING_NEEDS_BALANCE_HISTORY = "Tracking requires balance history";

/**
 * Configured rules, with progress only where progress is knowable.
 *
 * Every rule stays optional and unconfigured ones are simply absent, exactly as before.
 * `standing` is optional too, so a caller with nothing to measure against gets the plain
 * list it always got.
 *
 * ─── What can be said, and what cannot ─────────────────────────────────────────────
 *
 * A profit target and maximum loss can be compared with realised account performance,
 * which Vertsai has exactly. Minimum trading days is a count of days traded, which the
 * day rollup has exactly. These are present-state measurements, not proof about an
 * account's intraday or historical equity.
 *
 * A daily loss limit is a different problem — a firm may measure
 * the equity swing within the day, including positions still open, while a trade's
 * result is booked whole on the day it closed.
 *
 * Those rules are shown as configured, with a short note, and no progress is guessed.
 *
 */
export function ruleDetailRows(
  rules: EvaluationRules | null,
  currency: string,
  standing?: RuleStanding,
): RuleDetailRow[] {
  if (!rules) return [];

  const rows: RuleDetailRow[] = [];
  const money = (minor: number) => formatMoney({ minor, currency });

  /*
   * Optional keys are omitted rather than set to undefined. A row without progress and a
   * row whose progress is undefined are the same thing to a reader and different things
   * to a deep comparison, and these rows are compared.
   */
  const row = (
    term: string,
    value: string,
    extra: { progress?: string; pending?: string } = {},
  ): RuleDetailRow => ({
    term,
    value,
    ...(extra.progress === undefined ? {} : { progress: extra.progress }),
    ...(extra.pending === undefined ? {} : { pending: extra.pending }),
  });

  if (rules.profitTargetMinor != null) {
    const target = rules.profitTargetMinor;
    const net = standing?.netPnlMinor ?? null;

    rows.push(
      row("Profit target", money(target), {
        progress:
          net === null
            ? undefined
            : net >= target
              ? `Reached — ${money(net)}`
              : `${money(net)} of ${money(target)}`,
      }),
    );
  }

  if (rules.maxLossMinor != null) {
    const maxLoss = rules.maxLossMinor;
    const net = standing?.netPnlMinor ?? null;
    const candidate = net === null ? null : maxLoss + net;
    const headroom = candidate !== null && Number.isSafeInteger(candidate) ? candidate : null;

    rows.push(
      row("Maximum loss", money(maxLoss), {
        progress:
          headroom === null
            ? undefined
            : headroom >= 0
              ? `${money(headroom)} realised-balance cushion remaining`
              : `${money(Math.abs(headroom))} beyond the configured maximum loss`,
      }),
    );
  }

  if (rules.dailyLossLimitMinor != null) {
    /*
     * The one rule Vertsai cannot fully see.
     *
     * A firm measures it against equity through the day — open positions and the low the
     * account touched — and Vertsai keeps neither, so what it says here can only ever be a
     * floor: this much was realised and closed, and there may have been more. It is
     * therefore phrased as what was realised on a named day, never as headroom remaining,
     * because a trader reading "X left" would be reading a number that cannot support it.
     *
     * With no day counted it falls back to saying the tracking is not there, which is what
     * it said before any of this and is still true.
     */
    const latest = standing?.latestDay ?? null;
    const dailyKnown = latest !== null && latest.netPnlMinor !== null;
    const realisedLoss = dailyKnown && latest.netPnlMinor! < 0 ? -latest.netPnlMinor! : 0;

    rows.push(
      row("Daily loss limit", money(rules.dailyLossLimitMinor), {
        progress: dailyKnown ? `${money(realisedLoss)} realised on ${latest.tradingDay}` : undefined,
        pending: latest && !dailyKnown ? "Daily financial result unavailable" : latest ? undefined : TRACKING_NEEDS_BALANCE_HISTORY,
      }),
    );
  }

  if (rules.minTradingDays != null) {
    const required = rules.minTradingDays;
    const traded = standing?.tradingDays ?? null;

    rows.push(
      row("Minimum trading days", String(required), {
        progress:
          traded === null
            ? undefined
            : traded >= required
              ? `Met — ${traded} of ${required}`
              : `${traded} of ${required} trading days`,
        pending: traded === null ? "Trading-day count unavailable" : undefined,
      }),
    );
  }

  return rows;
}
