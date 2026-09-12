import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  deriveCapitalKind,
  isPropPhase,
  resolveLineageId,
  type AccountDraft,
  type AccountStatus,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { isMarket, type Market } from "@/lib/trading/markets";
import { DEFAULT_CURRENCY, isCurrency, type Currency } from "@/lib/trading/money";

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
class MalformedAccountError extends Error {}

function toAccount(id: string, data: FirebaseFirestore.DocumentData): TradingAccount {
  const category = data.category === "cash" ? "cash" : "prop";
  const phase = isPropPhase(data.phase) ? data.phase : null;
  const markets: Market[] = Array.isArray(data.markets)
    ? data.markets.filter(isMarket)
    : [];
  const currency: Currency = isCurrency(data.currency)
    ? data.currency
    : DEFAULT_CURRENCY;

  let capitalKind;
  if (category === "cash") {
    capitalKind = deriveCapitalKind({ category: "cash" });
  } else {
    if (phase === null) {
      throw new MalformedAccountError(
        "prop account has no valid phase; refusing to infer its capital kind",
      );
    }
    capitalKind = deriveCapitalKind({ category: "prop", phase });
  }

  return {
    id,
    name: typeof data.name === "string" ? data.name : "Untitled account",
    category,
    markets,
    currency,
    capitalKind,
    status: data.status === "archived" ? "archived" : "active",
    broker: typeof data.broker === "string" ? data.broker : null,
    startingBalanceMinor:
      typeof data.startingBalanceMinor === "number" ? data.startingBalanceMinor : null,
    propFirm: typeof data.propFirm === "string" ? data.propFirm : null,
    accountSizeMinor:
      typeof data.accountSizeMinor === "number" ? data.accountSizeMinor : null,
    phase,
    lineageId: typeof data.lineageId === "string" ? data.lineageId : id,
    sourceAccountId:
      typeof data.sourceAccountId === "string" ? data.sourceAccountId : null,
    createdAt: typeof data.createdAt === "string" ? data.createdAt : "",
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : "",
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
      console.error(`[accounts] skipping malformed document ${doc.id}: ${error.message}`);
    }
  }

  return accounts.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function getAccount(
  uid: string,
  accountId: string,
): Promise<TradingAccount | null> {
  const doc = await accountsCollection(uid).doc(accountId).get();
  if (!doc.exists) return null;

  try {
    return toAccount(doc.id, doc.data() ?? {});
  } catch (error) {
    if (!(error instanceof MalformedAccountError)) throw error;
    console.error(`[accounts] malformed document ${doc.id}: ${error.message}`);
    return null;
  }
}

/**
 * Creates an account.
 *
 * The id is generated before the write so the account can name its own lineage when it
 * has no source — a standalone account is the first member of a lineage of one, and a
 * funded account inherits the lineage of the evaluation it came from.
 */
export async function createAccount(
  uid: string,
  draft: AccountDraft,
  source: TradingAccount | null,
): Promise<string> {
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
 * createdAt and lineageId are never written here. Lineage is the account's identity in
 * the trader's history, and an edit form is not the place it may quietly change.
 */
export async function updateAccount(
  uid: string,
  accountId: string,
  draft: AccountDraft,
  source: TradingAccount | null,
): Promise<void> {
  await accountsCollection(uid)
    .doc(accountId)
    .update({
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
      sourceAccountId: source?.id ?? null,
      updatedAt: new Date().toISOString(),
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
 *     Today that is always empty; when trades land beneath an account it becomes the
 *     thing that stops this function from silently destroying them.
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

  await ref.delete();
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
