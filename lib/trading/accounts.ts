import { normaliseMarkets, type Market } from "./markets.ts";
import { isCurrency, parseAmountToMinor, type Currency } from "./money.ts";

/**
 * Trading accounts — the spine of the whole journal.
 *
 * A trader runs several accounts at once, and they are not interchangeable. Money made
 * in a prop-firm evaluation is not money. Money made in a funded account is real but is
 * subject to a profit split. Money made in a personal cash account is simply theirs.
 * Presenting one total across those three would be the single most dishonest number
 * this product could show, so the type system is arranged so that no function can
 * produce it.
 *
 * Everything in this file is pure and has no Firestore, Next or React import. That is
 * deliberate: the rules that protect the trader are the rules most worth testing, and
 * they are tested directly in tests/accounts.test.ts.
 */

export const ACCOUNT_CATEGORIES = ["cash", "prop"] as const;
export type AccountCategory = (typeof ACCOUNT_CATEGORIES)[number];

/**
 * Prop-firm phases.
 *
 * Note what is absent: "archived". Archiving is a *status*, not a phase, and the
 * distinction matters more than it looks. If archiving overwrote the phase, the account
 * would lose the only evidence of whether its history was an evaluation or a funded
 * run — and with it the ability to keep that history out of a real-money total. A
 * retired evaluation is still an evaluation forever.
 */
export const PROP_PHASES = [
  "evaluation_active",
  "evaluation_passed",
  "evaluation_failed",
  "funded_active",
  "funded_closed",
] as const;
export type PropPhase = (typeof PROP_PHASES)[number];

/**
 * The phases an account can legitimately *begin* in.
 *
 * Passed, Failed and Closed are outcomes — they describe something that has happened to
 * an account that already existed, so they are reached by editing an account through
 * its lifecycle rather than chosen at the moment of creation.
 */
export const PROP_STARTING_PHASES = ["evaluation_active", "funded_active"] as const;

export const PROP_PHASE_LABELS: Record<PropPhase, string> = {
  evaluation_active: "Evaluation — Active",
  evaluation_passed: "Evaluation — Passed",
  evaluation_failed: "Evaluation — Failed",
  funded_active: "Funded — Active",
  funded_closed: "Funded — Closed",
};

/**
 * What the money in this account actually is.
 *
 * Three kinds, not two. Funded prop profit is a real economic outcome, but it is not
 * the trader's own capital and is not the same thing as a cash-account gain; evaluation
 * profit is not earnings at all. Collapsing any two of these loses information a trader
 * needs to make decisions.
 */
export const CAPITAL_KINDS = ["cash", "funded", "evaluation"] as const;
export type CapitalKind = (typeof CAPITAL_KINDS)[number];

export const CAPITAL_KIND_LABELS: Record<CapitalKind, string> = {
  cash: "Cash",
  funded: "Funded",
  evaluation: "Evaluation",
};

export const CAPITAL_KIND_MEANING: Record<CapitalKind, string> = {
  cash: "Your own capital. Profit is money you have made.",
  funded: "A firm's capital. Profit is real, and subject to your split with them.",
  evaluation: "Simulated capital. Profit is qualification progress, not earnings.",
};

export type AccountStatus = "active" | "archived";

export interface TradingAccount {
  id: string;
  name: string;
  category: AccountCategory;
  markets: Market[];
  currency: Currency;
  /** Derived from category + phase. Denormalised so a filter never needs a join. */
  capitalKind: CapitalKind;
  status: AccountStatus;

  /* Cash only. */
  broker: string | null;
  startingBalanceMinor: number | null;

  /* Prop only. */
  propFirm: string | null;
  accountSizeMinor: number | null;
  phase: PropPhase | null;

  /* Lineage. */
  lineageId: string;
  sourceAccountId: string | null;

  createdAt: string;
  updatedAt: string;
}

/* ────────────────────────────────────────────────────────── capital kind ───── */

/**
 * The single place capitalKind is decided. Nothing else may assign it.
 *
 * There is no fallback branch, and the input type is the reason: a prop account must
 * supply a phase, so this function *cannot be called* without one. Vertsai does not
 * guess whether an account holds real money — an earlier version defaulted a phaseless
 * prop account to `evaluation` on the grounds that understating is safer than
 * overstating, and that was still a guess about a trader's financial state. Missing
 * input is now a validation failure the trader is asked to resolve, not a value the
 * system invents.
 */
export type CapitalKindInput =
  | { category: "cash" }
  | { category: "prop"; phase: PropPhase };

export function deriveCapitalKind(input: CapitalKindInput): CapitalKind {
  if (input.category === "cash") return "cash";

  switch (input.phase) {
    case "funded_active":
    case "funded_closed":
      return "funded";
    case "evaluation_active":
    case "evaluation_passed":
    case "evaluation_failed":
      return "evaluation";
    default: {
      /*
       * Unreachable through the type, but not through a cast or a JavaScript caller.
       * Without this the switch would fall through and return undefined, which would
       * then be used as a key into the totals object — a silent guess by another name.
       * The `never` binding keeps the compile-time exhaustiveness check intact.
       */
      const unexpected: never = input.phase;
      throw new Error(`Refusing to derive a capital kind from phase: ${String(unexpected)}`);
    }
  }
}

export function isPropPhase(value: unknown): value is PropPhase {
  return typeof value === "string" && (PROP_PHASES as readonly string[]).includes(value);
}

export function isEvaluationPhase(phase: PropPhase): boolean {
  return phase.startsWith("evaluation_");
}

export function isFundedPhase(phase: PropPhase): boolean {
  return phase.startsWith("funded_");
}

/* ───────────────────────────────────────────── the anti-mixing machinery ───── */

/**
 * Whether two amounts may be added together.
 *
 * Both halves matter. Different capital kinds are different *meanings* of money;
 * different currencies are different units. Either one makes a sum meaningless.
 */
export function canCombineFinancially(
  a: { capitalKind: CapitalKind; currency: string },
  b: { capitalKind: CapitalKind; currency: string },
): boolean {
  return a.capitalKind === b.capitalKind && a.currency === b.currency;
}

/**
 * Financial totals, segmented — and deliberately missing a `total` field.
 *
 * This is the load-bearing type of the whole product. Later phases will compute
 * Calendar figures, Home figures and analytics into this shape, and because there is no
 * member on it capable of holding a combined number, no view can render one by
 * accident. Preventing the mistake in the type is worth more than a rule in a document
 * that a future change might not read.
 */
export interface FinancialTotals {
  cash: number | null;
  funded: number | null;
  evaluation: number | null;
  currency: string;
}

export function emptyTotals(currency: string): FinancialTotals {
  return { cash: null, funded: null, evaluation: null, currency };
}

/**
 * Adds one amount into the segment it belongs to, and nowhere else.
 *
 * Returns a new object rather than mutating, and refuses a currency it was not opened
 * with — a cross-currency mix is as wrong as a cross-kind one.
 */
export function addToTotals(
  totals: FinancialTotals,
  entry: { capitalKind: CapitalKind; currency: string; minor: number },
): FinancialTotals {
  if (entry.currency !== totals.currency) {
    throw new Error(
      `Refusing to add ${entry.currency} into ${totals.currency} totals.`,
    );
  }
  const current = totals[entry.capitalKind] ?? 0;
  return { ...totals, [entry.capitalKind]: current + entry.minor };
}

/** Which segments actually carry a figure, for rendering. */
export function populatedSegments(totals: FinancialTotals): CapitalKind[] {
  return CAPITAL_KINDS.filter((kind) => totals[kind] !== null);
}

/**
 * Behavioural metrics are unitless — an execution grade or a rule-adherence rate means
 * the same thing in an evaluation as in a cash account. They are therefore the one
 * thing that *may* be compared across every account and phase, which is what makes
 * "how does my execution change after I get funded?" answerable without ever putting
 * evaluation money next to real money.
 */
export function canCompareBehaviourally(): true {
  return true;
}

export function groupByCapitalKind(
  accounts: readonly TradingAccount[],
): Record<CapitalKind, TradingAccount[]> {
  const grouped: Record<CapitalKind, TradingAccount[]> = {
    cash: [],
    funded: [],
    evaluation: [],
  };
  for (const account of accounts) grouped[account.capitalKind].push(account);
  return grouped;
}

/* ───────────────────────────────────────────────────────────── lineage ───── */

export interface LineageCheck {
  ok: boolean;
  reason?:
    | "source-not-found"
    | "source-not-prop"
    | "source-not-passed-evaluation"
    | "target-not-funded"
    | "different-firm"
    | "self-link";
}

/**
 * Whether a funded account may declare an evaluation as the one it came from.
 *
 * The link is an edge, never a move. Nothing about the evaluation's trades, stats or
 * identity changes when this is set — the evaluation keeps its own id, its own history
 * and its own `evaluation` capitalKind forever. That is the whole point: a trader must
 * still be able to ask what their failed evaluations had in common, years later.
 *
 * Several funded accounts may legitimately name the same evaluation as their source,
 * and a trader may hold many evaluations and many funded accounts at once, so nothing
 * here enforces uniqueness in either direction.
 */
export function checkLineage(
  source: TradingAccount | null,
  target: { id?: string; category: AccountCategory; phase: PropPhase | null; propFirm: string | null },
): LineageCheck {
  if (!source) return { ok: false, reason: "source-not-found" };
  if (target.id && source.id === target.id) return { ok: false, reason: "self-link" };
  if (source.category !== "prop") return { ok: false, reason: "source-not-prop" };

  if (source.phase !== "evaluation_passed") {
    return { ok: false, reason: "source-not-passed-evaluation" };
  }

  if (target.category !== "prop" || !target.phase || !isFundedPhase(target.phase)) {
    return { ok: false, reason: "target-not-funded" };
  }

  if (
    source.propFirm &&
    target.propFirm &&
    source.propFirm.trim().toLowerCase() !== target.propFirm.trim().toLowerCase()
  ) {
    return { ok: false, reason: "different-firm" };
  }

  return { ok: true };
}

export const LINEAGE_MESSAGES: Record<NonNullable<LineageCheck["reason"]>, string> = {
  "source-not-found": "That evaluation could not be found.",
  "source-not-prop": "Only a prop-firm account can lead to a funded account.",
  "source-not-passed-evaluation":
    "Mark the evaluation as passed before linking a funded account to it.",
  "target-not-funded": "Only a funded account can be linked back to an evaluation.",
  "different-firm": "The evaluation and the funded account are from different firms.",
  "self-link": "An account cannot be its own source.",
};

/** A funded account joins its evaluation's lineage; anything else starts its own. */
export function resolveLineageId(
  ownId: string,
  source: TradingAccount | null,
): string {
  return source?.lineageId ?? ownId;
}

/** Every account sharing a lineage, in the order the trader lived them. */
export function accountsInLineage(
  accounts: readonly TradingAccount[],
  lineageId: string,
): TradingAccount[] {
  return accounts
    .filter((account) => account.lineageId === lineageId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/* ──────────────────────────────────────────── seeding a funded account ───── */

/**
 * Whether an account can be the starting point for a funded account.
 *
 * Only a passed evaluation. An active evaluation has not earned anything yet, a failed
 * one never will, a funded account is already the destination, and a cash account was
 * never in the running. The same predicate drives the button on the overview and the
 * prefill on the create form, so the two can never disagree about who qualifies.
 *
 * This is a *convenience* check, not a security boundary. Nothing it returns is
 * trusted: the authority is checkLineage(), run server-side against the caller's own
 * accounts when the form is submitted.
 */
export function canSeedFundedFrom(account: TradingAccount): boolean {
  return account.category === "prop" && account.phase === "evaluation_passed";
}

/**
 * What a funded account inherits from the evaluation it came from.
 *
 * Every field here is a *default*, not a constraint. A real funded account often
 * differs from the evaluation that earned it — a different size, an added market, a
 * different name — so all of it stays editable. The one thing that matters is that the
 * source evaluation arrives already chosen, because that is the step a trader is most
 * likely to skip and the hardest to notice missing.
 */
export interface FundedAccountSeed {
  sourceAccountId: string;
  sourceLabel: string;
  category: "prop";
  propFirm: string | null;
  accountSizeMinor: number | null;
  currency: Currency;
  markets: Market[];
  phase: PropPhase;
  suggestedName: string;
}

/**
 * The next number in a funded series, given what the evaluation has already led to.
 *
 * Two signals, and the larger wins:
 *
 *   · How many funded accounts already came from this evaluation. This is what makes a
 *     descendant the trader named by hand — "Live account", with no number at all —
 *     still advance the sequence, because it is still one of the accounts this
 *     evaluation produced.
 *   · The highest number actually used in those names. If a trader has #1 and #5, the
 *     next suggestion is #6 rather than #3, so a suggestion never lands on a name they
 *     are already using.
 *
 * Names are not unique keys and nothing enforces the result — this exists so the field
 * is usually right, not so it is always obeyed.
 */
export function nextFundedSequence(descendants: readonly TradingAccount[]): number {
  let highestUsed = 0;

  for (const descendant of descendants) {
    const match = /#\s*(\d+)\s*$/.exec(descendant.name.trim());
    if (match) highestUsed = Math.max(highestUsed, Number(match[1]));
  }

  return Math.max(descendants.length, highestUsed) + 1;
}

/** "50K Evaluation #1" becomes "50K Funded #2" when #1 already exists. Editable. */
export function suggestFundedName(
  evaluationName: string,
  sequence: number,
): string {
  const swapped = evaluationName.replace(/evaluation/i, "Funded");
  const base = (swapped === evaluationName ? `${evaluationName} — Funded` : swapped)
    // The evaluation's own number says nothing about the funded series.
    .replace(/\s*#\s*\d+\s*$/, "")
    .trim();

  return `${base} #${sequence}`;
}

/**
 * Builds the defaults for a funded account, given the evaluation and everything that
 * evaluation has already led to. The descendants are passed in rather than fetched so
 * this stays pure and directly testable.
 */
export function seedFundedFrom(
  evaluation: TradingAccount,
  descendants: readonly TradingAccount[] = [],
): FundedAccountSeed | null {
  if (!canSeedFundedFrom(evaluation)) return null;

  return {
    sourceAccountId: evaluation.id,
    sourceLabel: accountDisplayName(evaluation),
    category: "prop",
    propFirm: evaluation.propFirm,
    accountSizeMinor: evaluation.accountSizeMinor,
    currency: evaluation.currency,
    markets: [...evaluation.markets],
    // The only phase a funded account can begin in.
    phase: "funded_active",
    suggestedName: suggestFundedName(
      evaluation.name,
      nextFundedSequence(descendants),
    ),
  };
}

/* ─────────────────────────────────────────────────────────── deletion ───── */

/**
 * Everything that must be examined before an account can be removed.
 *
 * It is a struct rather than two arguments so later phases can add a field — a trade
 * count, an import history, an attachment count — without touching a single call site.
 * The check below is written to refuse on any populated dependency, so a new field is
 * protective by default: forgetting to handle it blocks a deletion rather than
 * silently orphaning records.
 */
export interface DeletionDependencies {
  /** Accounts naming this one through sourceAccountId. */
  dependentAccounts: readonly TradingAccount[];
  /**
   * Records stored beneath the account. Zero in Phase 1 because trades do not exist
   * yet; the field is here so the guard is already in place when they do.
   */
  ownedRecordCount: number;
}

export type DeletionCheck =
  | { ok: true }
  | { ok: false; reason: "lineage-referenced"; dependents: readonly TradingAccount[] }
  | { ok: false; reason: "has-records"; count: number };

/**
 * Whether an account may be permanently deleted.
 *
 * Deleting a passed evaluation that funded accounts point back to would leave those
 * accounts holding a sourceAccountId that resolves to nothing — the lineage would not
 * break loudly, it would quietly stop existing, and the trader would lose the record of
 * how they got funded. That is refused, with the blocking accounts named so the refusal
 * is actionable rather than mysterious.
 *
 * Nothing here cascades. A deletion that would take other records with it is refused,
 * never widened.
 */
export function checkDeletable(deps: DeletionDependencies): DeletionCheck {
  if (deps.dependentAccounts.length > 0) {
    return {
      ok: false,
      reason: "lineage-referenced",
      dependents: deps.dependentAccounts,
    };
  }

  if (deps.ownedRecordCount > 0) {
    return { ok: false, reason: "has-records", count: deps.ownedRecordCount };
  }

  return { ok: true };
}

export function describeDeletionRefusal(check: DeletionCheck): string | null {
  if (check.ok) return null;

  if (check.reason === "lineage-referenced") {
    const names = check.dependents.map((a) => a.name).join(", ");
    return `This account cannot be deleted because ${check.dependents.length === 1 ? "an account was" : "accounts were"} created from it: ${names}. Delete ${check.dependents.length === 1 ? "it" : "those"} first, or archive this account instead to keep the history.`;
  }

  return `This account cannot be deleted because it still holds ${check.count} record${check.count === 1 ? "" : "s"}. Archive it instead to keep the history.`;
}

/** Accounts that name this one as the evaluation they came from. */
export function accountsDerivedFrom(
  accounts: readonly TradingAccount[],
  accountId: string,
): TradingAccount[] {
  return accounts
    .filter((account) => account.sourceAccountId === accountId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** The evaluation this account came from, if it declares one. */
export function sourceAccountOf(
  accounts: readonly TradingAccount[],
  account: TradingAccount,
): TradingAccount | null {
  if (!account.sourceAccountId) return null;
  return accounts.find((a) => a.id === account.sourceAccountId) ?? null;
}

/* ────────────────────────────────────────────────────────── validation ───── */

export interface AccountInput {
  name: string;
  category: AccountCategory;
  markets: readonly string[];
  currency: string;
  broker?: string;
  startingBalance?: string;
  propFirm?: string;
  accountSize?: string;
  phase?: string;
  sourceAccountId?: string;
}

export interface AccountDraft {
  name: string;
  category: AccountCategory;
  markets: Market[];
  currency: Currency;
  broker: string | null;
  startingBalanceMinor: number | null;
  propFirm: string | null;
  accountSizeMinor: number | null;
  phase: PropPhase | null;
  sourceAccountId: string | null;
  capitalKind: CapitalKind;
}

export type FieldErrors = Partial<Record<keyof AccountInput, string>>;

/**
 * What a Server Action hands back to the form.
 *
 * It lives here rather than beside the actions because a "use server" module may only
 * export async functions — a constant or an interface in one is a build error, which is
 * a blunt but effective way of keeping a server entry point free of anything that is
 * not an entry point.
 */
export interface AccountFormState {
  errors: FieldErrors;
  message: string | null;
}

/** What the delete form gets back when a deletion is refused. */
export interface AccountDeleteState {
  message: string | null;
}

export type ValidationResult =
  | { ok: true; draft: AccountDraft }
  | { ok: false; errors: FieldErrors };

export const MAX_NAME_LENGTH = 80;

/**
 * Validates untrusted form input into a draft.
 *
 * Server Actions are a public POST endpoint — the framework checks the origin, but the
 * body is whatever the caller sent. Nothing reaches Firestore without passing through
 * here, and capitalKind is computed rather than accepted, so a hand-crafted request
 * cannot label an evaluation as cash.
 */
export function validateAccountInput(input: AccountInput): ValidationResult {
  const errors: FieldErrors = {};

  const name = input.name.trim();
  if (name.length === 0) errors.name = "Give the account a name.";
  else if (name.length > MAX_NAME_LENGTH) {
    errors.name = `Keep the name under ${MAX_NAME_LENGTH} characters.`;
  }

  if (input.category !== "cash" && input.category !== "prop") {
    errors.category = "Choose an account type.";
  }

  const markets = normaliseMarkets(input.markets);
  if (markets.length === 0) errors.markets = "Choose at least one market.";

  const currency = (input.currency ?? "").toUpperCase();
  if (!isCurrency(currency)) {
    errors.currency = "Choose a valid three-letter currency code.";
  }

  let startingBalanceMinor: number | null = null;
  let accountSizeMinor: number | null = null;
  let phase: PropPhase | null = null;
  let propFirm: string | null = null;
  let broker: string | null = null;

  if (input.category === "cash") {
    broker = input.broker?.trim() || null;

    if (input.startingBalance?.trim()) {
      startingBalanceMinor = parseAmountToMinor(input.startingBalance);
      if (startingBalanceMinor === null) {
        errors.startingBalance = "Enter an amount like 25000 or 25000.00.";
      }
    }
  } else {
    propFirm = input.propFirm?.trim() || null;
    if (!propFirm) errors.propFirm = "Name the prop firm.";

    const size = input.accountSize?.trim();
    if (!size) errors.accountSize = "Enter the account size.";
    else {
      accountSizeMinor = parseAmountToMinor(size);
      if (accountSizeMinor === null || accountSizeMinor <= 0) {
        errors.accountSize = "Enter an amount like 25000.";
        accountSizeMinor = null;
      }
    }

    if (!input.phase || !(PROP_PHASES as readonly string[]).includes(input.phase)) {
      errors.phase = "Choose the current phase.";
    } else {
      phase = input.phase as PropPhase;
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const category = input.category;

  /*
   * The second branch is unreachable in practice — the phase check above already
   * refuses a prop account without one. It is written as a real branch rather than a
   * cast so the absence of a guess is enforced by the compiler, not by a comment.
   */
  let capitalKind: CapitalKind;
  if (category === "cash") {
    capitalKind = deriveCapitalKind({ category: "cash" });
  } else {
    if (phase === null) {
      return { ok: false, errors: { phase: "Choose the current phase." } };
    }
    capitalKind = deriveCapitalKind({ category: "prop", phase });
  }

  return {
    ok: true,
    draft: {
      name,
      category,
      markets,
      currency: currency as Currency,
      broker,
      startingBalanceMinor,
      propFirm,
      accountSizeMinor,
      phase,
      sourceAccountId: input.sourceAccountId?.trim() || null,
      capitalKind,
    },
  };
}

/** The label a trader recognises: "Trade The Pool — 25K Evaluation #1". */
export function accountDisplayName(account: TradingAccount): string {
  if (account.category === "prop" && account.propFirm) {
    return `${account.propFirm} — ${account.name}`;
  }
  return account.name;
}
