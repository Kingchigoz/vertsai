"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal } from "@/lib/billing/access";
import { markPresence } from "@/lib/presence-server";
import {
  AccountHasDescendantsError,
  createAccount,
  deleteAccount,
  getAccount,
  getAccountUsage,
  listAccounts,
  setAccountStatus,
  updateAccount,
} from "@/lib/firestore/accounts";
import { rebuildAccountDays } from "@/lib/firestore/account-days";
import { getScopePreference, setScopePreference } from "@/lib/firestore/preferences";
import {
  accountsDerivedFrom,
  checkDeletable,
  checkLineage,
  describeDeletionRefusal,
  LINEAGE_MESSAGES,
  validateAccountInput,
  type AccountCategory,
  type AccountDeleteState,
  type AccountFormState,
} from "@/lib/trading/accounts";
import {
  checkAccountEdit,
  describeEditRefusal,
} from "@/lib/trading/account-lifecycle";
import {
  describeExternalIdIssue,
  slugifyProvider,
  validateExternalIds,
} from "@/lib/trading/external-ids";
import { DEFAULT_SCOPE, parseScope } from "@/lib/trading/scope";
import { accountCreatedReturn, isTradeIntent } from "@/lib/trading/onboarding";

/**
 * Account mutations.
 *
 * A Server Action is a public POST endpoint against the page that declares it. Next
 * checks the request origin against the host and encrypts the action id, but the body
 * is whatever the caller chose to send, so every function here does the same two things
 * before touching data:
 *
 *   1. Establishes identity itself, from getSessionUser() — the verified HTTP-only
 *      session cookie. No action takes a uid parameter, so a caller cannot name a
 *      victim, and rendering a form on an authenticated page is never treated as the
 *      security boundary.
 *   2. Validates the body through validateAccountInput(), which computes capitalKind
 *      rather than accepting it. A hand-written POST cannot label an evaluation as cash.
 *
 * Reads of another account — the lineage source — are made through listAccounts(uid),
 * so an id belonging to somebody else simply does not resolve.
 */
async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Faccounts");
  return user.uid;
}

function isSafeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

function readForm(formData: FormData) {
  const value = (key: string) => {
    const raw = formData.get(key);
    return typeof raw === "string" ? raw : "";
  };

  return {
    name: value("name"),
    category: value("category") as AccountCategory,
    markets: formData.getAll("markets").filter((m): m is string => typeof m === "string"),
    currency: value("currency"),
    broker: value("broker"),
    startingBalance: value("startingBalance"),
    propFirm: value("propFirm"),
    accountSize: value("accountSize"),
    phase: value("phase"),
    sourceAccountId: value("sourceAccountId"),
    timezone: value("timezone"),
    dayBoundary: value("dayBoundary"),
    externalIds: readExternalIds(formData),
    rules: {
      profitTarget: value("rules.profitTarget"),
      maxLoss: value("rules.maxLoss"),
      dailyLossLimit: value("rules.dailyLossLimit"),
      minTradingDays: value("rules.minTradingDays"),
    },
  };
}

/**
 * Identifiers arrive as parallel arrays from repeatable form rows. Rows where both
 * halves are blank are dropped rather than reported as errors — an empty row is a row
 * the trader did not fill in, not a mistake.
 */
function readExternalIds(formData: FormData) {
  const providers = formData.getAll("externalIdProvider");
  const values = formData.getAll("externalIdValue");
  const rows: { provider: string; value: string }[] = [];

  for (let i = 0; i < Math.max(providers.length, values.length); i += 1) {
    const provider = typeof providers[i] === "string" ? (providers[i] as string).trim() : "";
    const value = typeof values[i] === "string" ? (values[i] as string).trim() : "";
    if (provider === "" && value === "") continue;
    rows.push({ provider: slugifyProvider(provider), value });
  }

  return rows;
}

/**
 * Resolves the declared lineage source against the caller's own accounts and checks the
 * link is legal. Returns an error message, or the source (which may be null when none
 * was declared).
 */
async function resolveSource(
  uid: string,
  sourceAccountId: string | null,
  target: { id?: string; category: AccountCategory; phase: string | null; propFirm: string | null },
) {
  if (!sourceAccountId) return { source: null, error: null as string | null };

  const accounts = await listAccounts(uid);
  const source = accounts.find((account) => account.id === sourceAccountId) ?? null;

  const check = checkLineage(source, {
    id: target.id,
    category: target.category,
    phase: target.phase as never,
    propFirm: target.propFirm,
  });

  if (!check.ok) {
    return { source: null, error: LINEAGE_MESSAGES[check.reason ?? "source-not-found"] };
  }

  return { source, error: null };
}

export async function createAccountAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { errors: {}, message: refusal };

  const result = validateAccountInput(readForm(formData));
  if (!result.ok) {
    return { errors: result.errors, message: "Check the highlighted fields." };
  }

  const accounts = await listAccounts(uid);

  const ids = validateExternalIds(result.draft.externalIds, accounts);
  if (!ids.ok) {
    const message = describeExternalIdIssue(ids.issues[0]);
    return { errors: { externalIds: message }, message };
  }

  const { source, error } = await resolveSource(uid, result.draft.sourceAccountId, {
    category: result.draft.category,
    phase: result.draft.phase,
    propFirm: result.draft.propFirm,
  });

  if (error) return { errors: { sourceAccountId: error }, message: error };

  const accountId = await createAccount(uid, result.draft, source);
  /* What Finance's loading screen may now assume: this trader has an account (lib/presence). */
  await markPresence(uid, { accounts: true });

  revalidatePath("/app/accounts");

  /*
   * Continue the journey the trader was actually on. The intent is a single literal
   * compared here, never a path taken from the request — so this cannot be pointed at
   * an arbitrary destination, inside the app or outside it. Anything that is not the
   * one recognised word falls through to the ordinary behaviour.
   */
  if (isTradeIntent(formData.get("intent"))) {
    revalidatePath("/app/trades");
    redirect(accountCreatedReturn(accountId));
  }

  redirect("/app/accounts");
}

export async function updateAccountAction(
  accountId: string,
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const uid = await requireUid();
  if (!isSafeId(accountId)) return { errors: {}, message: "That account no longer exists." };

  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { errors: {}, message: refusal };

  // Confirms the account is the caller's before anything is written to it.
  const existing = await getAccount(uid, accountId);
  if (!existing) return { errors: {}, message: "That account no longer exists." };

  const result = validateAccountInput(readForm(formData));
  if (!result.ok) {
    return { errors: result.errors, message: "Check the highlighted fields." };
  }

  /*
   * What this account has been used for decides what may still change about it: once it
   * owns a trade, the fields that decide how that trade is interpreted are frozen and a
   * market it has traded cannot be removed.
   */
  const usage = await getAccountUsage(uid, accountId);
  const edit = checkAccountEdit(existing, result.draft, usage);

  if (!edit.ok) {
    const message = describeEditRefusal(edit.refusals[0]);
    return { errors: {}, message };
  }

  const accounts = await listAccounts(uid);
  const ids = validateExternalIds(
    result.draft.externalIds,
    accounts.filter((account) => account.id !== accountId),
  );
  if (!ids.ok) {
    const message = describeExternalIdIssue(ids.issues[0]);
    return { errors: { externalIds: message }, message };
  }

  const { source, error } = await resolveSource(uid, result.draft.sourceAccountId, {
    id: accountId,
    category: result.draft.category,
    phase: result.draft.phase,
    propFirm: result.draft.propFirm,
  });

  if (error) return { errors: { sourceAccountId: error }, message: error };

  await updateAccount(uid, accountId, result.draft, source);

  revalidatePath("/app/accounts");
  revalidatePath(`/app/accounts/${accountId}`);
  revalidatePath(`/app/accounts/${accountId}/edit`);
  redirect(`/app/accounts/${accountId}`);
}

/**
 * Recomputes an account's day rollup from its trades.
 *
 * The rollup is maintained inside every trade transaction, so it does not drift on its
 * own. What it cannot do is exist for trades recorded before it did — so an account with
 * history from before this arrived shows no days traded until this has run once.
 *
 * Safe to run at any time and safe to run twice: it recomputes every day from the trades
 * and removes the days they no longer support, so running it on a correct rollup leaves
 * it exactly as it was. The trades are the truth; this only ever restates them.
 *
 * Ownership is the path — the account is re-read beneath the verified uid, so an id that
 * is not this trader's is simply not found.
 */
export async function rebuildAccountDaysAction(
  formData: FormData,
): Promise<void> {
  const uid = await requireUid();
  const accountId = String(formData.get("accountId") ?? "");

  if (!accountId || !(await getAccount(uid, accountId))) return;

  await rebuildAccountDays(uid, accountId);

  revalidatePath(`/app/accounts/${accountId}`);
}

export async function archiveAccountAction(formData: FormData) {
  const uid = await requireUid();
  if (await paidAccessRefusal(uid)) return;
  const accountId = String(formData.get("accountId") ?? "");
  const next = formData.get("status") === "active" ? "active" : "archived";

  // Ownership: the document lives beneath this uid, so a foreign id is simply absent.
  if (!accountId || !(await getAccount(uid, accountId))) return;

  await setAccountStatus(uid, accountId, next);

  revalidatePath("/app/accounts");
  revalidatePath(`/app/accounts/${accountId}`);
  revalidatePath(`/app/accounts/${accountId}/edit`);
}

/**
 * Permanently deletes an account.
 *
 * Four gates, in order, before anything is removed:
 *
 *   1. The account must be the caller's own — it is looked up in their own collection,
 *      so a foreign id simply is not found.
 *   2. The typed confirmation must match the account name exactly. A single button is
 *      not a decision; retyping the name is.
 *   3. checkDeletable() must pass. A passed evaluation that funded accounts point back
 *      to cannot be deleted, because that would leave their sourceAccountId resolving
 *      to nothing and quietly erase the record of how the trader got funded.
 *   4. The repository refuses if the document owns any subcollection. That is inert
 *      today and becomes the guard that stops this deleting a year of trades once
 *      trades exist.
 *
 * Nothing cascades at any point. A deletion that would take other records with it is
 * refused, never widened.
 */
export async function deleteAccountAction(
  _previous: AccountDeleteState,
  formData: FormData,
): Promise<AccountDeleteState> {
  const uid = await requireUid();

  const accountId = String(formData.get("accountId") ?? "");
  const confirmName = String(formData.get("confirmName") ?? "").trim();

  const accounts = await listAccounts(uid);
  const account = accounts.find((candidate) => candidate.id === accountId);

  if (!account) return { message: "That account no longer exists." };

  if (confirmName !== account.name.trim()) {
    return {
      message: "The name did not match. Type the account name exactly to confirm.",
    };
  }

  // Reads users/{uid}/trades. An account that owns trades cannot be deleted.
  const usage = await getAccountUsage(uid, account.id);

  const check = checkDeletable({
    dependentAccounts: accountsDerivedFrom(accounts, account.id),
    ownedRecordCount: usage.tradeCount,
  });

  if (!check.ok) return { message: describeDeletionRefusal(check) };

  if ((usage.financeRecordCount ?? 0) > 0) {
    return {
      message: "This account still holds records (Finance records), so it cannot be deleted. Archive it instead.",
    };
  }

  try {
    await deleteAccount(uid, account.id);
    /* That may have been the last account: not known until a page reads again (lib/presence). */
    await markPresence(uid, { accounts: null, finance: null, financeWrite: true });
  } catch (error) {
    if (error instanceof AccountHasDescendantsError) {
      console.error(`[accounts] ${error.message}`);
      return {
        message:
          "This account still holds records and cannot be deleted. Archive it instead.",
      };
    }
    throw error;
  }

  // A scope pointing at the deleted account would resolve to nothing on every page.
  const scope = await getScopePreference(uid);
  if (scope.kind === "account" && scope.accountId === account.id) {
    await setScopePreference(uid, DEFAULT_SCOPE);
  }

  revalidatePath("/app/accounts");
  redirect("/app/accounts");
}

export async function setScopeAction(formData: FormData) {
  const uid = await requireUid();
  const scope = parseScope(formData.get("scope"));

  // An account scope is only stored if it names one of this trader's own accounts.
  if (scope.kind === "account") {
    const accounts = await listAccounts(uid);
    if (!accounts.some((account) => account.id === scope.accountId)) return;
  }

  await setScopePreference(uid, scope);
  revalidatePath("/app/accounts");
}
