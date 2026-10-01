import { parseUserDecimal } from "./decimal.ts";
import { parseAmountToMinor } from "./money.ts";

/**
 * How a received payout is split, and the per-account plan that proposes a split.
 *
 * An allocation is a statement about money already received, not a money movement: it
 * never enters a total. What it must do is reconcile exactly. Every line is an integer
 * number of minor units, the lines add up to the payout to the unit, and the
 * percentages add up to exactly 10,000 basis points. Nothing is rounded silently: in
 * percentage mode the leftover units from dividing are handed out by largest remainder,
 * so $1,000.01 at three equal thirds is 333.34 + 333.34 + 333.33, never 1,000.02 or 1,000.00.
 */

export const PRESET_CATEGORIES = [
  { key: "personal_income", label: "Personal income" },
  { key: "savings", label: "Savings" },
  { key: "taxes", label: "Taxes" },
  { key: "new_evaluations", label: "New evaluations" },
  { key: "trading_tools", label: "Trading tools" },
] as const;

export type PresetKey = (typeof PRESET_CATEGORIES)[number]["key"];

export const MAX_ALLOCATION_LINES = 12;
export const MAX_CATEGORY_LABEL = 40;
export const FULL_BPS = 10_000;

export interface AllocationLine {
  /** A preset key, or "custom:<slug>" for one the trader named. */
  key: string;
  label: string;
  custom: boolean;
  bps: number;
  amountMinor: number;
}

export interface PlanLine {
  key: string;
  label: string;
  custom: boolean;
  bps: number;
}

export type AllocationMode = "percent" | "amount";

/** One payout's allocation. Its id is the payout's id, so a payout has at most one. */
export interface PayoutAllocation {
  payoutId: string;
  currency: string;
  /** The payout amount the lines were reconciled against when saved. */
  payoutAmountMinor: number;
  mode: AllocationMode;
  lines: AllocationLine[];
  notes: string;
  allocatedAt: string;
  updatedAt: string;
  revision: number;
}

export interface AllocationPlan {
  lines: PlanLine[];
  updatedAt: string;
  revision: number;
}

export interface LineInput {
  key: string;
  label: string;
  /** Percent text, e.g. "40" or "12.5". Read in percent mode. */
  percent?: string;
  /** Amount text in the payout's currency. Read in amount mode. */
  amount?: string;
}

const PRESET_LABELS = new Map<string, string>(PRESET_CATEGORIES.map((c) => [c.key, c.label]));

export function isPresetKey(key: string): key is PresetKey {
  return PRESET_LABELS.has(key);
}

/** A stable key for a custom category, from its label. Case and spacing never make two. */
export function customKey(label: string): string {
  const slug = label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `custom:${slug || "category"}`;
}

const CUSTOM_KEY = /^custom:[a-z0-9-]{1,40}$/u;

/** "40" or "12.5" into basis points: two decimals at most, 0 to 100 inclusive. */
export function parsePercentBps(text: string): number | null {
  const value = parseUserDecimal(text);
  if (!value || value.scale > 2 || value.units < 0n) return null;
  const bps = Number(value.units * 10n ** BigInt(2 - value.scale));
  return Number.isSafeInteger(bps) && bps <= FULL_BPS ? bps : null;
}

export function formatBps(bps: number): string {
  const whole = Math.trunc(bps / 100);
  const fraction = bps % 100;
  if (fraction === 0) return `${whole}%`;
  return `${whole}.${String(fraction).padStart(2, "0").replace(/0$/, "")}%`;
}

/**
 * Splits `total` into integer parts proportional to `weights`, exactly.
 *
 * Floor every share, then give the units that are left over to the largest fractional
 * remainders, earlier lines first on a tie. BigInt throughout, so there is no float step
 * anywhere for a cent to fall through.
 */
export function largestRemainder(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const big = BigInt(total);
  const bigSum = BigInt(sum);
  const floors = weights.map((w) => (big * BigInt(w)) / bigSum);
  const remainders = weights.map((w, i) => ({ i, r: (big * BigInt(w)) % bigSum }));
  let left = big - floors.reduce((a, b) => a + b, 0n);
  remainders.sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (const { i } of remainders) {
    if (left <= 0n) break;
    floors[i] += 1n;
    left -= 1n;
  }
  return floors.map(Number);
}

type LineErrors = Record<number, string>;

/*
 * A row left blank is that category at zero, exactly as the editor previews it, and like any
 * zero line it is dropped rather than stored. Only text that is present and malformed is an
 * error; a blank is never a number in disguise, so it can neither push a total past 100% nor
 * make one balance.
 */
const isBlank = (text: string | undefined) => (text ?? "").trim() === "";
const percentOf = (text: string | undefined) => (isBlank(text) ? 0 : parsePercentBps(text!));

interface Resolved {
  key: string;
  label: string;
  custom: boolean;
}

/** Checks keys and labels shared by allocations and plans: no duplicates, no blanks. */
function resolveCategories(lines: readonly LineInput[]): { ok: true; resolved: Resolved[] } | { ok: false; lineErrors: LineErrors; message?: string } {
  const lineErrors: LineErrors = {};
  if (lines.length === 0) return { ok: false, lineErrors, message: "Add at least one category." };
  if (lines.length > MAX_ALLOCATION_LINES) {
    return { ok: false, lineErrors, message: `Use at most ${MAX_ALLOCATION_LINES} categories.` };
  }

  const seen = new Set<string>();
  const resolved: Resolved[] = [];
  lines.forEach((line, index) => {
    const preset = isPresetKey(line.key);
    const label = preset ? PRESET_LABELS.get(line.key)! : (line.label ?? "").trim().replace(/\s+/g, " ");
    if (!preset) {
      if (!label) lineErrors[index] = "Name this category.";
      else if (label.length > MAX_CATEGORY_LABEL) lineErrors[index] = `Keep names under ${MAX_CATEGORY_LABEL} characters.`;
      else if (line.key && !line.key.startsWith("custom:")) lineErrors[index] = "Unknown category.";
    }
    const key = preset ? line.key : customKey(label);
    if (!preset && !CUSTOM_KEY.test(key)) lineErrors[index] ??= "Use letters or numbers in the name.";
    // A custom label that matches a preset's name is the preset, twice.
    const identity = label.toLowerCase();
    if (seen.has(key) || seen.has(`label:${identity}`)) lineErrors[index] ??= "This category is already listed.";
    seen.add(key);
    seen.add(`label:${identity}`);
    resolved.push({ key, label, custom: !preset });
  });

  return Object.keys(lineErrors).length > 0 ? { ok: false, lineErrors } : { ok: true, resolved };
}

export type AllocationResult =
  | { ok: true; lines: AllocationLine[] }
  | { ok: false; message: string | null; lineErrors: LineErrors };

/**
 * Validates an allocation of one payout.
 *
 * Refuses: no lines, duplicates, blank or overlong custom names, a negative or malformed
 * value, a percentage over 100 or a total that is not exactly 100%, an amount with more
 * decimals than the currency has, and amounts that do not add up to the payout exactly.
 * Lines at zero, typed or left blank, are dropped rather than stored, since "0% to taxes" says nothing.
 */
export function validateAllocation(args: {
  payoutMinor: number;
  currency: string;
  mode: AllocationMode;
  lines: readonly LineInput[];
}): AllocationResult {
  const { payoutMinor, currency, mode } = args;
  if (!Number.isSafeInteger(payoutMinor) || payoutMinor <= 0) {
    return { ok: false, message: "This payout has no amount to allocate.", lineErrors: {} };
  }

  const categories = resolveCategories(args.lines);
  if (!categories.ok) return { ok: false, message: categories.message ?? null, lineErrors: categories.lineErrors };

  const lineErrors: LineErrors = {};

  if (mode === "percent") {
    const bps = args.lines.map((line, index) => {
      const value = percentOf(line.percent);
      if (value === null) lineErrors[index] = "Enter a percentage from 0 to 100, up to two decimals.";
      return value ?? 0;
    });
    if (Object.keys(lineErrors).length > 0) return { ok: false, message: null, lineErrors };
    const total = bps.reduce((a, b) => a + b, 0);
    if (total !== FULL_BPS) {
      return { ok: false, message: `The percentages add up to ${formatBps(total)}. They must total exactly 100%.`, lineErrors };
    }
    const amounts = largestRemainder(payoutMinor, bps);
    return {
      ok: true,
      lines: categories.resolved
        .map((c, i) => ({ ...c, bps: bps[i], amountMinor: amounts[i] }))
        .filter((line) => line.bps > 0),
    };
  }

  const amounts = args.lines.map((line, index) => {
    let value: number | null = null;
    try {
      value = isBlank(line.amount) ? 0 : parseAmountToMinor(line.amount!, currency);
    } catch {
      value = null;
    }
    if (value === null || value < 0) lineErrors[index] = "Enter an amount of zero or more, using this currency's decimals.";
    else if (value > payoutMinor) lineErrors[index] = "More than the whole payout.";
    return value ?? 0;
  });
  if (Object.keys(lineErrors).length > 0) return { ok: false, message: null, lineErrors };
  const total = amounts.reduce((a, b) => a + b, 0);
  if (!Number.isSafeInteger(total) || total !== payoutMinor) {
    return {
      ok: false,
      message: total > payoutMinor ? "The amounts add up to more than the payout." : "The amounts do not yet add up to the whole payout.",
      lineErrors,
    };
  }
  const bps = largestRemainder(FULL_BPS, amounts);
  return {
    ok: true,
    lines: categories.resolved
      .map((c, i) => ({ ...c, bps: bps[i], amountMinor: amounts[i] }))
      .filter((line) => line.amountMinor > 0),
  };
}

export type PlanResult =
  | { ok: true; lines: PlanLine[] }
  | { ok: false; message: string | null; lineErrors: LineErrors };

/** A default plan is percentages only and must total exactly 100%. */
export function validatePlan(lines: readonly LineInput[]): PlanResult {
  const categories = resolveCategories(lines);
  if (!categories.ok) return { ok: false, message: categories.message ?? null, lineErrors: categories.lineErrors };
  const lineErrors: LineErrors = {};
  const bps = lines.map((line, index) => {
    const value = percentOf(line.percent);
    if (value === null) lineErrors[index] = "Enter a percentage from 0 to 100, up to two decimals.";
    return value ?? 0;
  });
  if (Object.keys(lineErrors).length > 0) return { ok: false, message: null, lineErrors };
  const total = bps.reduce((a, b) => a + b, 0);
  if (total !== FULL_BPS) {
    return { ok: false, message: `The plan adds up to ${formatBps(total)}. It must total exactly 100%.`, lineErrors };
  }
  return {
    ok: true,
    lines: categories.resolved.map((c, i) => ({ ...c, bps: bps[i] })).filter((line) => line.bps > 0),
  };
}

/**
 * Re-checks a stored allocation against the payout it names.
 *
 * Stored documents are untrusted input: an allocation is only shown as reconciled if its
 * lines still sum to the payout it references, in the same currency. Anything else is
 * reported as needing attention rather than drawn as if it were fine.
 */
export function allocationReconciles(lines: readonly AllocationLine[], payoutMinor: number): boolean {
  if (lines.length === 0) return false;
  let amount = 0;
  let bps = 0;
  for (const line of lines) {
    if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor < 0) return false;
    if (!Number.isSafeInteger(line.bps) || line.bps < 0) return false;
    amount += line.amountMinor;
    bps += line.bps;
  }
  return amount === payoutMinor && bps === FULL_BPS;
}
