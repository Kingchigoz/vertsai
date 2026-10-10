import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { checkAccountEdit, describeEditRefusal, type AccountUsage } from "@/lib/trading/account-lifecycle";
import {
  countTradesForAccount,
  marketsUsedByAccount,
} from "@/lib/firestore/trades";
import {
  deriveCapitalKind,
  isPropPhase,
  resolveLineageId,
  type AccountDraft,
  type AccountStatus,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { isMarket, type Market } from "@/lib/trading/markets";
import { isCurrency } from "@/lib/trading/money";
import {
  isExternalAccountId,
  type ExternalAccountId,
} from "@/lib/trading/external-ids";
import type { EvaluationRules } from "@/lib/trading/evaluation-rules";
import {
  isDayBoundaryMinutes,
  isTimezone,
} from "@/lib/trading/timezone";

/**
 * Account storage.
 *
 * Every function takes the owner's uid as its first argument and builds its path from
 * it. There is no query in this file that is not rooted at users/{uid}, which means
 * there is no code path — correct or buggy — that can read across traders. The uid
 * itself is never accepted from a request: callers in the action layer take it from
 * getSessionUser(), which reads the verified HTTP-only session cookie.
 *
 * A trader has a handful of accounts, not thousands, so the whole collection is read
 * and sorted in memory rather than with a `where` + `orderBy` pair. That keeps
 * firestore.indexes.json empty and avoids a deploy-time dependency on composite
 * indexes for a list that will never need one.
 */
function accountsCollection(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("accounts");
}

/**
 * Rebuilds a typed account from an untyped document.
 *
 * Stored documents are treated as untrusted input too: a field written by an older
 * version of this code, or absent entirely, must not produce a half-built object. In
 * particular capitalKind is recomputed from category and phase rather than read, so a
 * stale or tampered stored value can never cause evaluation money to be counted as cash.
 *
 * A prop document with no valid phase throws rather than being assigned a kind. The
 * application cannot write one — validation refuses it — so such a record means the
 * data was edited outside the app or corrupted by a future migration. The one thing
 * that must not happen is Vertsai quietly deciding for itself whether that account's
 * money was real; failing loudly in a log is the honest alternative.
 */
export class MalformedAccountError extends Error {}

function toAccount(id: string, data: FirebaseFirestore.DocumentData): TradingAccount {
  if (data.category !== "cash" && data.category !== "prop") {
    throw new MalformedAccountError("account has invalid or missing category");
  }
  const category = data.category;
  const phase = isPropPhase(data.phase) ? data.phase : null;
  if (
    !Array.isArray(data.markets) ||
    data.markets.length === 0 ||
    !data.markets.every(isMarket) ||
    new Set(data.markets).size !== data.markets.length
  ) {
    throw new MalformedAccountError("account has invalid or missing markets");
  }
  const markets: Market[] = data.markets;
  if (!isCurrency(data.currency) || data.currency !== data.currency.toUpperCase()) {
    throw new MalformedAccountError("account has invalid or missing currency");
  }
  const currency = data.currency;
  if (!isTimezone(data.timezone)) {
    throw new MalformedAccountError("account has invalid or missing timezone");
  }
  if (!isDayBoundaryMinutes(data.dayBoundaryMinutes)) {
    throw new MalformedAccountError("account has invalid or missing dayBoundaryMinutes");
  }
  if (data.status !== "active" && data.status !== "archived") {
    throw new MalformedAccountError("account has invalid or missing status");
  }

  let capitalKind;
  if (category === "cash") {
    if (data.phase !== null && data.phase !== undefined) {
      throw new MalformedAccountError("cash account cannot have a prop phase");
    }
    capitalKind = deriveCapitalKind({ category: "cash" });
  } else {
    if (phase === null) {
      throw new MalformedAccountError(
        "prop account has no valid phase; refusing to infer its capital kind",
      );
    }
    capitalKind = deriveCapitalKind({ category: "prop", phase });
  }

  const externalIds: ExternalAccountId[] = Array.isArray(data.externalIds)
    ? data.externalIds.filter(isExternalAccountId)
    : [];

  return {
    id,
    name: typeof data.name === "string" ? data.name : "Untitled account",
    category,
    markets,
    currency,
    capitalKind,
    status: data.status,
    broker: typeof data.broker === "string" ? data.broker : null,
    startingBalanceMinor: optionalSafeInteger(data.startingBalanceMinor, "startingBalanceMinor"),
    propFirm: typeof data.propFirm === "string" ? data.propFirm : null,
    accountSizeMinor: optionalSafeInteger(data.accountSizeMinor, "accountSizeMinor"),
    phase,
    lineageId: typeof data.lineageId === "string" ? data.lineageId : id,
    sourceAccountId:
      typeof data.sourceAccountId === "string" ? data.sourceAccountId : null,
    timezone: data.timezone,
    dayBoundaryMinutes: data.dayBoundaryMinutes,
    rules: readRules(data.rules),
    dayRollupGeneration: readDayRollupGeneration(data.dayRollupGeneration),
    externalIds,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
  };
}

function optionalSafeInteger(value: unknown, field: string): number | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new MalformedAccountError(`account has invalid ${field}`);
  }
  return value as number;
}

const DAY_ROLLUP_GENERATION = /^[A-Za-z0-9_-]{1,80}$/u;

function readDayRollupGeneration(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !DAY_ROLLUP_GENERATION.test(value)) return null;
  return value;
}

/** Rules are optional and every field within them is optional, so read defensively. */
function readRules(raw: unknown): EvaluationRules | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    throw new MalformedAccountError("account has invalid rules");
  }
  const data = raw as Record<string, unknown>;

  const amount = (key: string) => optionalSafeInteger(data[key], `rules.${key}`);

  // Legacy drawdownType is intentionally ignored. It is no longer an active rule, but
  // its presence must not make an otherwise valid historical Account unreadable.
  return {
    profitTargetMinor: amount("profitTargetMinor"),
    maxLossMinor: amount("maxLossMinor"),
    dailyLossLimitMinor: amount("dailyLossLimitMinor"),
    minTradingDays: amount("minTradingDays"),
  };
}

export async function listAccounts(uid: string): Promise<TradingAccount[]> {
  const snapshot = await accountsCollection(uid).get();
  const accounts: TradingAccount[] = [];

  for (const doc of snapshot.docs) {
    try {
      accounts.push(toAccount(doc.id, doc.data()));
    } catch (error) {
      if (!(error instanceof MalformedAccountError)) throw error;
      // Document id only — never account contents, and never the uid.
      console.error(`[accounts] malformed document ${doc.id}: ${error.message}`);
      throw error;
    }
  }

  return accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * The trader's accounts that name `sourceAccountId` as the evaluation they came from.
 *
 * A narrow read for the screens that only need those (an evaluation's funded count, a
 * funded account's break-even sharing), instead of reading every account to filter them.
 * Scoped beneath the uid like every other account read.
 */
export async function listAccountsLinkedTo(uid: string, sourceAccountId: string): Promise<TradingAccount[]> {
  const snapshot = await accountsCollection(uid).where("sourceAccountId", "==", sourceAccountId).get();
  return snapshot.docs
    .map((doc) => toAccount(doc.id, doc.data()))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getAccount(
  uid: string,
  accountId: string,
  transaction?: FirebaseFirestore.Transaction,
): Promise<TradingAccount | null> {
  const ref = accountsCollection(uid).doc(accountId);
  const doc = transaction ? await transaction.get(ref) : await ref.get();
  if (!doc.exists) return null;

  try {
    return toAccount(doc.id, doc.data() ?? {});
  } catch (error) {
    if (!(error instanceof MalformedAccountError)) throw error;
    console.error(`[accounts] malformed document ${doc.id}: ${error.message}`);
    throw error;
  }
}

/**
 * Creates an account.
 *
 * The id is generated before the write so the account can name its own lineage when it
 * has no source — a standalone account is the first member of a lineage of one, and a
 * funded account inherits the lineage of the evaluation it came from.
 */
/**
 * The persistence boundary's own copy of the rule.
 *
 * validateAccountInput already refuses a draft without a starting balance, and every
 * form path goes through it. This is here for the paths that do not: a script, an
 * import, a future action that builds a draft by hand. A requirement that only one
 * caller checks is a convention, not a requirement.
 *
 * Deliberately not applied on read. Accounts written before this was asked for can have
 * no balance; they still open and still work. New writes require a positive, exact
 * minor-unit amount.
 */
function requireStartingBalance(draft: AccountDraft): void {
  if (
    !Number.isSafeInteger(draft.startingBalanceMinor) ||
    draft.startingBalanceMinor <= 0
  ) {
    throw new MalformedAccountError("account needs a valid positive starting balance");
  }
}

/** Persist only the four rules the current product supports. */
function writableRules(rules: AccountDraft["rules"]): EvaluationRules | null {
  if (!rules) return null;
  return {
    profitTargetMinor: rules.profitTargetMinor,
    maxLossMinor: rules.maxLossMinor,
    dailyLossLimitMinor: rules.dailyLossLimitMinor,
    minTradingDays: rules.minTradingDays,
  };
}

export async function createAccount(
  uid: string,
  draft: AccountDraft,
  source: TradingAccount | null,
): Promise<string> {
  requireStartingBalance(draft);

  const ref = accountsCollection(uid).doc();
  const now = new Date().toISOString();

  await ref.set({
    name: draft.name,
    category: draft.category,
    markets: draft.markets,
    currency: draft.currency,
    capitalKind: draft.capitalKind,
    status: "active" satisfies AccountStatus,
    broker: draft.broker,
    startingBalanceMinor: draft.startingBalanceMinor,
    propFirm: draft.propFirm,
    accountSizeMinor: draft.accountSizeMinor,
    phase: draft.phase,
    timezone: draft.timezone,
    dayBoundaryMinutes: draft.dayBoundaryMinutes,
    rules: writableRules(draft.rules),
    // A new Account has a complete empty rollup. Legacy Accounts have no generation
    // until their historical Trades are rebuilt from source.
    dayRollupGeneration: "initial-v1",
    externalIds: draft.externalIds,
    lineageId: resolveLineageId(ref.id, source),
    sourceAccountId: source?.id ?? null,
    createdAt: now,
    updatedAt: now,
  });

  return ref.id;
}

/**
 * Updates an account in place.
 *
 * Usage is checked inside the same transaction as the edit. Trade mutations also
 * write the Account coordination token, so an empty usage result cannot go stale
 * without forcing a retry. Action-layer checks are helpful feedback, not the guard.
 *
 * createdAt and lineageId are never written here. Lineage is the account's identity in
 * the trader's history, and an edit form is not the place it may quietly change.
 */
export async function updateAccount(
  uid: string,
  accountId: string,
  draft: AccountDraft,
  source: TradingAccount | null,
): Promise<void> {
  requireStartingBalance(draft);

  await getAdminDb().runTransaction(async (transaction) => {
    const existing = await getAccount(uid, accountId, transaction);
    if (!existing) throw new Error("Account not found.");
    const usage = await getAccountUsage(uid, accountId, transaction);
    const check = checkAccountEdit(existing, draft, usage);
    if (!check.ok) throw new Error(check.refusals.map(describeEditRefusal).join(" "));
    transaction.update(accountsCollection(uid).doc(accountId), {
      name: draft.name,
      category: draft.category,
      markets: draft.markets,
      currency: draft.currency,
      capitalKind: draft.capitalKind,
      broker: draft.broker,
      startingBalanceMinor: draft.startingBalanceMinor,
      propFirm: draft.propFirm,
      accountSizeMinor: draft.accountSizeMinor,
      phase: draft.phase,
      timezone: draft.timezone,
      dayBoundaryMinutes: draft.dayBoundaryMinutes,
      rules: writableRules(draft.rules),
      externalIds: draft.externalIds,
      sourceAccountId: source?.id ?? null,
      updatedAt: new Date().toISOString(),
    });
  });
}

/**
 * Archives or restores.
 *
 * Nothing is deleted. An archived account keeps its trades, its stats and its capital
 * kind — a retired evaluation is still an evaluation, and its history is exactly what a
 * question like "what did my failed evaluations have in common?" is made of.
 */
/**
 * Permanently removes one account document.
 *
 * Two guarantees, both deliberate:
 *
 *   · It does not cascade. Firestore does not delete subcollections with a document, so
 *     a naive delete would leave orphaned descendants alive but unreachable. Rather than
 *     recursively deleting — which is how a trader loses a year of trades to one
 *     click — this asks the document what it owns and refuses if it owns anything.
 *     Flat Trade ownership is checked transactionally as well; the Account's shared
 *     coordination token prevents a stale empty-usage decision from committing.
 *
 *   · It does not check lineage. That is the caller's job, because the answer depends
 *     on the trader's other accounts, which this function has deliberately not read.
 *
 * The lineage guard lives in checkDeletable() and runs in the action before this is
 * ever called.
 */
export class AccountHasDescendantsError extends Error {}

export async function deleteAccount(uid: string, accountId: string): Promise<void> {
  const ref = accountsCollection(uid).doc(accountId);

  const subcollections = await ref.listCollections();
  if (subcollections.length > 0) {
    throw new AccountHasDescendantsError(
      `account ${accountId} owns ${subcollections.length} subcollection(s); refusing to delete`,
    );
  }

  await getAdminDb().runTransaction(async (transaction) => {
    const existing = await getAccount(uid, accountId, transaction);
    if (!existing) return;
    // Reservations read this same Account in their creation transaction. Deletion
    // and reservation creation therefore cannot commit an orphaned review session.
    const sessions = await transaction.get(
      getAdminDb().collection("users").doc(uid).collection("importSessions").where("accountId", "==", accountId).limit(1),
    );
    if (!sessions.empty) {
      throw new AccountHasDescendantsError("Account owns import sessions; remove them before deleting the account.");
    }
    if (await countTradesForAccount(uid, accountId, transaction) > 0) {
      throw new AccountHasDescendantsError("Account owns trades; refusing to delete.");
    }
    transaction.delete(ref);
  });
}

/**
 * What an account has actually been used for.
 *
 * The single source of truth for the question three protections depend on:
 *
 *   · permanent deletion refuses while tradeCount > 0
 *   · category, currency, timezone and dayBoundaryMinutes freeze once tradeCount > 0
 *   · a market cannot be removed while it appears in marketsInUse
 *
 * Phase 1.5 shipped this returning zeros, because there was nothing to count, guarded
 * by a tripwire test that would fail the build the moment Trade persistence appeared.
 * It has appeared, so this now reads it: one count aggregation for the total and six
 * bounded index probes for the markets, all against users/{uid}/trades. Every one of
 * those protections is live from here on.
 */
export async function getAccountUsage(
  uid: string,
  accountId: string,
  transaction?: FirebaseFirestore.Transaction,
): Promise<AccountUsage> {
  const [tradeCount, marketsInUse, financeRecordCount] = await Promise.all([
    countTradesForAccount(uid, accountId, transaction),
    marketsUsedByAccount(uid, accountId, transaction),
    countFinanceRecords(uid, accountId, transaction),
  ]);

  return { tradeCount, marketsInUse, financeRecordCount };
}

/**
 * Finance ledger entries plus evaluations beneath this account. Counted here rather than
 * through the Finance repository so the account layer does not depend on it; the paths
 * are the ones lib/firestore/finance.ts writes.
 */
async function countFinanceRecords(
  uid: string,
  accountId: string,
  transaction?: FirebaseFirestore.Transaction,
): Promise<number> {
  const account = accountsCollection(uid).doc(accountId);
  const queries = [account.collection("financeEntries").count(), account.collection("financeEvaluations").count()];
  const snapshots = await Promise.all(
    queries.map((query) => (transaction ? transaction.get(query) : query.get())),
  );
  return snapshots.reduce((sum, snapshot) => sum + snapshot.data().count, 0);
}

export async function setAccountStatus(
  uid: string,
  accountId: string,
  status: AccountStatus,
): Promise<void> {
  await accountsCollection(uid).doc(accountId).update({
    status,
    updatedAt: new Date().toISOString(),
  });
}
