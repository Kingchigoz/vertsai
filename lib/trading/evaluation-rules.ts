import { parseAmountToMinor } from "./money.ts";

/**
 * Prop-firm evaluation rules — configuration only.
 *
 * A firm sets a target and some limits, and a trader wants to see how close they are.
 * This is where those numbers live. Nothing in Phase 1.5 evaluates them: there is no
 * rule engine, no progress calculation and no automatic status change, because progress
 * needs trades and trades do not exist yet.
 *
 * When the engine does arrive it will produce *signals*, never verdicts:
 *
 *     Target appears reached   +$2,640 / $3,000   → [ Mark as passed ]
 *     Possible breach          daily −$1,040      → [ Mark as failed ]
 *
 * The trader confirms; Vertsai never sets the phase itself. A firm has rules we cannot
 * see — news restrictions, consistency requirements, minimum hold times — so the firm's
 * status is authoritative and ours is arithmetic offered as a prompt.
 *
 * Every field is optional. Plenty of traders will not want Vertsai tracking a challenge
 * at all, and a half-filled rule set is more useful than one that demanded everything.
 *
 * These belong to *evaluation* accounts. A funded account operates under different
 * terms — drawdown often continues but a profit target usually does not — so pretending
 * one structure describes both would encode a falsehood. Funded rules, if they are ever
 * wanted, get their own shape.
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
 * Validates rule input for an evaluation account.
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

    const minor = parseAmountToMinor(text, currency);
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
