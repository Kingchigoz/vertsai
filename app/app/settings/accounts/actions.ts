"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import {
  createAccount,
  getAccount,
  listAccounts,
  setAccountStatus,
  updateAccount,
} from "@/lib/firestore/accounts";
import { setScopePreference } from "@/lib/firestore/preferences";
import {
  checkLineage,
  LINEAGE_MESSAGES,
  validateAccountInput,
  type AccountCategory,
  type AccountFormState,
} from "@/lib/trading/accounts";
import { parseScope } from "@/lib/trading/scope";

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
  if (!user) redirect("/login?next=%2Fapp%2Fsettings%2Faccounts");
  return user.uid;
}

function readForm(formData: FormData) {
  const value = (key: string) => {
    const raw = formData.get(key);
    return typeof raw === "string" ? raw : "";
  };

  return {
    name: value("name"),
    category: (value("category") === "cash" ? "cash" : "prop") as AccountCategory,
    markets: formData.getAll("markets").filter((m): m is string => typeof m === "string"),
    currency: value("currency"),
    broker: value("broker"),
    startingBalance: value("startingBalance"),
    propFirm: value("propFirm"),
    accountSize: value("accountSize"),
    phase: value("phase"),
    sourceAccountId: value("sourceAccountId"),
  };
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

  const result = validateAccountInput(readForm(formData));
  if (!result.ok) {
    return { errors: result.errors, message: "Check the highlighted fields." };
  }

  const { source, error } = await resolveSource(uid, result.draft.sourceAccountId, {
    category: result.draft.category,
    phase: result.draft.phase,
    propFirm: result.draft.propFirm,
  });

  if (error) return { errors: { sourceAccountId: error }, message: error };

  await createAccount(uid, result.draft, source);

  revalidatePath("/app/settings/accounts");
  redirect("/app/settings/accounts");
}

export async function updateAccountAction(
  accountId: string,
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const uid = await requireUid();

  // Confirms the account is the caller's before anything is written to it.
  const existing = await getAccount(uid, accountId);
  if (!existing) return { errors: {}, message: "That account no longer exists." };

  const result = validateAccountInput(readForm(formData));
  if (!result.ok) {
    return { errors: result.errors, message: "Check the highlighted fields." };
  }

  const { source, error } = await resolveSource(uid, result.draft.sourceAccountId, {
    id: accountId,
    category: result.draft.category,
    phase: result.draft.phase,
    propFirm: result.draft.propFirm,
  });

  if (error) return { errors: { sourceAccountId: error }, message: error };

  await updateAccount(uid, accountId, result.draft, source);

  revalidatePath("/app/settings/accounts");
  revalidatePath(`/app/settings/accounts/${accountId}`);
  redirect("/app/settings/accounts");
}

export async function archiveAccountAction(formData: FormData) {
  const uid = await requireUid();
  const accountId = String(formData.get("accountId") ?? "");
  const next = formData.get("status") === "active" ? "active" : "archived";

  // Ownership: the document lives beneath this uid, so a foreign id is simply absent.
  if (!accountId || !(await getAccount(uid, accountId))) return;

  await setAccountStatus(uid, accountId, next);

  revalidatePath("/app/settings/accounts");
  revalidatePath(`/app/settings/accounts/${accountId}`);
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
  revalidatePath("/app/settings/accounts");
}
