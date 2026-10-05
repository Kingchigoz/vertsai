import "server-only";

import { cache } from "react";

import { listAccounts } from "@/lib/firestore/accounts";
import { listConversations } from "@/lib/firestore/coach-conversations";
import { hasFinanceRecords } from "@/lib/firestore/finance";
import { getScopePreference, getThemePreference } from "@/lib/firestore/preferences";

/*
 * Reads that more than one part of a single server render asks for, made once per render.
 *
 * When Finance is entered, its layout and the page inside it render in the same request and
 * both need the trader's accounts, their scope and (without a theme cookie) their theme; the
 * layout also asks whether Finance has started at all, which an empty account's Overview asks
 * again. These answer each question once for that request. They are React's per-request
 * cache — the same mechanism as getRequestSessionUser and getRequestCoachProfile — so nothing
 * outlives the request, nothing is shared between requests or traders, and every navigation
 * reads Firestore afresh. They change how many times a render asks, never what it sees.
 */

export const getRequestAccounts = cache(listAccounts);

/* Coach's conversation history: the room's rail and the page inside it may both ask. */
export const getRequestConversations = cache(listConversations);

export const getRequestScopePreference = cache(getScopePreference);

export const getRequestThemePreference = cache(getThemePreference);

/* One slot per trader per render: whichever of Finance's layout and page asks first fills it. */
const startedThisRender = cache((uid: string): { uid: string; all: Promise<boolean> | null } => ({ uid, all: null }));

/** Whether the trader has a Finance record on any account, once per render. */
export function getRequestFinanceStarted(uid: string): Promise<boolean> {
  const slot = startedThisRender(uid);
  slot.all ??= getRequestAccounts(uid).then((accounts) => hasFinanceRecords(uid, accounts.map((a) => a.id)));
  return slot.all;
}

/**
 * Whether an account other than `accountId` has a record, asked by Overview only once it has
 * read `accountId`'s own ledger and found it empty — which makes it the same question as
 * getRequestFinanceStarted. So the layout's answer is reused when this render has one; a tab
 * change, which renders the page alone, counts the other accounts only, as it always has.
 */
export function financeStartedElsewhere(uid: string, accountId: string): Promise<boolean> {
  const answered = startedThisRender(uid).all;
  if (answered) return answered;
  return getRequestAccounts(uid).then((accounts) =>
    hasFinanceRecords(uid, accounts.filter((a) => a.id !== accountId).map((a) => a.id)),
  );
}
