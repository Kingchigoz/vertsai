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
 * They were evaluation-only at first, on the reasoning that a funded account runs under
 * different terms — drawdown usually continues, a profit target usually does not — and
 * that one structure describing both would encode a falsehood. That reasoning was about
 * which fields a firm *typically* uses, which is not Vertsai's to decide: every field
 * here is already optional, so a funded trader who has no profit target simply leaves it
 * empty, exactly as an evaluation trader with no minimum trading days does.
 *
 * What the earlier shape actually did was leave funded traders with nowhere to record
 * the drawdown limit they are being held to, which is the rule most likely to end their
 * account. The naming is contextual — "Evaluation rules" or "Funded rules" — and the
 * structure is one.
 */
export const DRAWDOWN_TYPES = ["static", "trailing", "eod-trailing"] as const;
export type DrawdownType = (typeof DRAWDOWN_TYPES)[number];

export const DRAWDOWN_LABELS: Record<DrawdownType, string> = {
  static: "Static — measured from the starting balance",
  trailing: "Trailing — follows your highest equity",
  "eod-trailing": "End-of-day trailing — follows your highest closing balance",
};

export interface EvaluationRules {
  profitTargetMinor: number | null;
  maxLossMinor: number | null;
  dailyLossLimitMinor: number | null;
  minTradingDays: number | null;
  drawdownType: DrawdownType | null;
}

export const EMPTY_RULES: EvaluationRules = {
  profitTargetMinor: null,
  maxLossMinor: null,
  dailyLossLimitMinor: null,
  minTradingDays: null,
  drawdownType: null,
};

export function isDrawdownType(value: unknown): value is DrawdownType {
  return (
    typeof value === "string" && (DRAWDOWN_TYPES as readonly string[]).includes(value)
  );
}

export function hasAnyRule(rules: EvaluationRules | null): boolean {
  if (!rules) return false;
  return (
    rules.profitTargetMinor !== null ||
    rules.maxLossMinor !== null ||
    rules.dailyLossLimitMinor !== null ||
    rules.minTradingDays !== null ||
    rules.drawdownType !== null
  );
}

export interface RulesInput {
  profitTarget?: string;
  maxLoss?: string;
  dailyLossLimit?: string;
  minTradingDays?: string;
  drawdownType?: string;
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

  const drawdownType = isDrawdownType(input.drawdownType) ? input.drawdownType : null;
  if (input.drawdownType && !drawdownType) {
    errors.drawdownType = "Choose a drawdown type.";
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
      drawdownType,
    },
  };
}

/**
 * What this account's rule set is called.
 *
 * The same five fields either way. Only the heading changes, because a trader in a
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
        "Progress against these is not calculated yet — it needs the same running totals Performance is waiting on. Vertsai will use those totals to track progress and flag possible breaches; your firm's status is always the one that counts.",
      emptyDescription:
        "Add your firm's targets and limits under Advanced settings and they will appear here. Vertsai will use them to track progress and flag possible breaches once account-level running totals exist — your firm's status is always the one that counts.",
    };
  }

  return {
    title: "Evaluation progress",
    configuredDescription:
      "Progress against these is not calculated yet — it needs the same running totals Performance is waiting on. Vertsai will flag a target that looks reached or a limit that looks breached; you confirm the outcome with your firm either way.",
    emptyDescription:
      "Add your firm's profit target and limits under Advanced settings and they will appear here. Vertsai will flag a target that looks reached or a limit that looks breached — you confirm the outcome with your firm.",
  };
}

export interface RuleDetailRow {
  term: string;
  value: string;
}

/** Formats configured rules for display without deriving progress that does not exist. */
export function ruleDetailRows(
  rules: EvaluationRules | null,
  currency: string,
): RuleDetailRow[] {
  if (!rules) return [];

  const rows: RuleDetailRow[] = [];
  const amount = (term: string, minor: number | null) => {
    if (minor == null) return;
    rows.push({ term, value: formatMoney({ minor, currency }) });
  };

  amount("Profit target", rules.profitTargetMinor);
  amount("Maximum loss", rules.maxLossMinor);
  amount("Daily loss limit", rules.dailyLossLimitMinor);

  if (rules.minTradingDays != null) {
    rows.push({ term: "Minimum trading days", value: String(rules.minTradingDays) });
  }
  if (rules.drawdownType) {
    rows.push({ term: "Drawdown", value: DRAWDOWN_LABELS[rules.drawdownType] });
  }

  return rows;
}
