"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import {
  MalformedReviewError,
  ReviewConflictError,
  ReviewTradeMissingError,
  saveReview,
} from "@/lib/firestore/reviews";
import {
  validateReviewInput,
  type ReviewFieldErrors,
  type ReviewInput,
} from "@/lib/trading/review";
import { getAccount } from "@/lib/firestore/accounts";
import {
  MalformedTradeError,
  TradeConflictError,
  TradeSetupError,
  createTrade,
  deleteTrade,
  getTrade,
  getTradeForCreateRequest,
  updateTrade,
} from "@/lib/firestore/trades";
import {
  ScreenshotStorageError,
  abandonScreenshotUpload,
  deleteScreenshot,
  finalizeScreenshotUpload,
  purgeTradeScreenshots,
  reserveScreenshotUpload,
  signScreenshot,
} from "@/lib/firestore/screenshots";
import { describeRefusal } from "@/lib/trading/screenshots";
import { checkNote } from "@/lib/trading/trade-notes";
import {
  CAPITAL_KIND_LABELS,
  accountDisplayName,
} from "@/lib/trading/accounts";
import { INSTRUMENT_FIELDS, buildFinancialTradeEditEntry, buildTradeEntry, type FillInput, type TradeEntryInput, type TradeFormState } from "@/lib/trading/trade-entry";
import { isMarket } from "@/lib/trading/markets";
import { isTradeCreateRequestId } from "@/lib/trading/trade-request";
import type { TradeUpdateInput } from "@/lib/trading/trades";

/**
 * Trade mutations.
 *
 * A Server Action is a public POST endpoint. Next checks the request origin against the
 * host and encrypts the action id, but the body is whatever the caller chose to send —
 * so identity is never taken from it. Every function here begins at getSessionUser(),
 * the verified HTTP-only session cookie, and no function accepts a uid.
 *
 * That uid is then the only thing the repository is given. An account id in the body is
 * a convenience, never an authorisation: it is re-resolved with getAccount(uid, id), so
 * an id belonging to another trader does not resolve and the mutation stops. The trade
 * id is treated identically.
 *
 * What a caller may assert about a trade is deliberately small. capitalKind, currency,
 * direction, status, quantity, the averages and every P&L figure are absent from the
 * form and from TradeInput; they are copied from the account or derived from the fills
 * inside the same transaction that writes the document. A hand-written POST cannot
 * label an evaluation trade as funded, or claim a profit it did not make.
 */
async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Ftrades");
  return user.uid;
}

function text(formData: FormData, key: string): string {
  const raw = formData.get(key);
  return typeof raw === "string" ? raw : "";
}

/** Fills arrive as parallel arrays from repeatable rows; blank rows are dropped later. */
function readFills(formData: FormData): FillInput[] {
  const column = (key: string) =>
    formData.getAll(key).map((value) => (typeof value === "string" ? value : ""));

  const sides = column("fill.side");
  const quantities = column("fill.quantity");
  const prices = column("fill.price");
  const dates = column("fill.date");
  const times = column("fill.time");
  const fees = column("fill.fee");

  const rows: FillInput[] = [];
  const length = Math.max(
    sides.length,
    quantities.length,
    prices.length,
    dates.length,
    times.length,
    fees.length,
  );

  for (let i = 0; i < length; i += 1) {
    rows.push({
      side: sides[i] ?? "",
      quantity: quantities[i] ?? "",
      price: prices[i] ?? "",
      date: dates[i] ?? "",
      time: times[i] ?? "",
      fee: fees[i] ?? "",
    });
  }

  return rows;
}

function readTradeForm(formData: FormData): TradeEntryInput {
  const market = text(formData, "market");
  const mode = text(formData, "mode");

  const instrument: Record<string, string> = {};
  if (isMarket(market)) {
    for (const field of INSTRUMENT_FIELDS[market]) {
      instrument[field.name] = text(formData, `instrument.${field.name}`);
    }
  }

  return {
    ...(text(formData,"financialMode")==="preserve-unavailable"?{financialMode:"preserve-unavailable" as const}:{}),
    accountId: text(formData, "accountId"),
    // Untrusted, like everything else here. Resolved beneath the uid in the transaction.
    setupId: text(formData, "setupId"),
    market,
    symbol: text(formData, "symbol"),
    direction: text(formData, "direction"),
    // Preserve an untrusted value so buildTradeEntry can reject it. Coercing an
    // unknown mode to simple could reinterpret a crafted fills submission.
    mode: mode as TradeEntryInput["mode"],

    entryDate: text(formData, "entryDate"),
    entryTime: text(formData, "entryTime"),
    entryPrice: text(formData, "entryPrice"),
    quantity: text(formData, "quantity"),
    stillOpen: formData.get("stillOpen") === "on",
    exitDate: text(formData, "exitDate"),
    exitTime: text(formData, "exitTime"),
    exitPrice: text(formData, "exitPrice"),

    fills: readFills(formData),

    fees: text(formData, "fees"),
    instrument,
    notes: text(formData, "notes"),
  };
}

const NO_ACCOUNT: TradeFormState = {
  errors: { accountId: "Choose one of your accounts." },
  message: "That account is not available.",
};

/**
 * Turns a repository refusal into something a trader can act on.
 *
 * MalformedTradeError means a stored document disagrees with itself; it is a bug or a
 * corruption, not a typo, so it is logged with its field name and reported as exactly
 * that rather than blamed on the form.
 */
/**
 * A refusal that belongs on the Setup field rather than on the trade as a whole.
 *
 * An unknown, archived, or someone else's setup is a correctable choice, not a broken
 * trade — so it is reported where the choice was made, with everything the trader typed
 * still in front of them.
 */
function setupRefusal(error: unknown): TradeFormState | null {
  if (!(error instanceof TradeSetupError)) return null;
  return { errors: { setupId: error.message }, message: error.message };
}

function describeSaveFailure(error: unknown): string {
  if (error instanceof MalformedTradeError) {
    console.error(`[trades] ${error.message}`);
    return "This trade's stored record is inconsistent and was not changed. Nothing was saved.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "The trade could not be saved. Your entries are still here; try again.";
}

export async function createTradeAction(
  _previous: TradeFormState,
  formData: FormData,
): Promise<TradeFormState> {
  const uid = await requireUid();
  const requestId = text(formData, "createRequestId");

  if (!isTradeCreateRequestId(requestId)) {
    return {
      errors: {},
      message: "This save attempt is no longer valid. Nothing was saved; open Add Trade again and retry.",
    };
  }

  /*
   * A prior request may have committed while its browser response was lost. Resolve
   * that first, before validating the now-stale form or Account, and finish the same
   * navigation instead of creating a second Trade.
   */
  let prior;
  try {
    prior = await getTradeForCreateRequest(uid, requestId);
  } catch (error) {
    return { errors: {}, message: describeSaveFailure(error) };
  }
  if (prior) {
    revalidatePath("/app/trades");
    revalidatePath(`/app/accounts/${prior.accountId}`);
    if (prior.setup) revalidatePath(`/app/playbook/${prior.setup.setupId}`);
    redirect(`/app/trades/${prior.id}?saved=1&attempt=${requestId}`);
  }

  const raw = readTradeForm(formData);

  // The id in the body is re-resolved beneath this uid. Not trusted, only used.
  let account;
  try {
    account = await getAccount(uid, raw.accountId);
  } catch (error) {
    return { errors: {}, message: describeSaveFailure(error) };
  }
  if (!account) return NO_ACCOUNT;

  const result = buildTradeEntry(raw, account);
  if (!result.ok) return { errors: result.errors, message: result.message };

  let tradeId: string;
  try {
    tradeId = await createTrade(uid, result.input, requestId);
  } catch (error) {
    return setupRefusal(error) ?? { errors: {}, message: describeSaveFailure(error) };
  }

  revalidatePath("/app/trades");
  revalidatePath(`/app/accounts/${account.id}`);
  if (result.input.setupId) revalidatePath(`/app/playbook/${result.input.setupId}`);

  redirect(
    `/app/trades/${tradeId}?saved=1&attempt=${requestId}${result.notices.length > 0 ? "&dst=1" : ""}`,
  );
}

export async function updateTradeAction(
  tradeId: string,
  _previous: TradeFormState,
  formData: FormData,
): Promise<TradeFormState> {
  const uid = await requireUid();

  // Beneath this uid, so a trade id belonging to somebody else is simply not found.
  const existing = await getTrade(uid, tradeId).catch((error) => {
    if (error instanceof MalformedTradeError) return null;
    throw error;
  });
  if (!existing) {
    return { errors: {}, message: "That trade no longer exists, or its record is unreadable." };
  }

  const revision = Number(text(formData, "revision"));
  if (!Number.isSafeInteger(revision) || revision < 1) {
    return { errors: {}, message: "Reload this trade before saving.", conflict: true };
  }

  const raw = readTradeForm(formData);
  const account = await getAccount(uid, raw.accountId);
  if (!account) return NO_ACCOUNT;

  const moving = account.id !== existing.accountId;

  if (moving) {
    /*
     * Reassignment is a move, not a conversion. Every money figure on this trade is an
     * integer count of the old account's minor units, so moving it into an account with
     * a different currency would silently reinterpret each one — 1,250 US cents becoming
     * 1,250 yen. Refused outright; there is no conversion layer to do it honestly.
     */
    if (account.currency !== existing.currency) {
      const message = `${accountDisplayName(account)} is denominated in ${account.currency} and this trade is in ${existing.currency}. Vertsai does not convert currencies, so it cannot be moved there.`;
      return { errors: { accountId: message }, message };
    }

    /*
     * Changing capital kind changes what the trade's P&L means — evaluation money is
     * explicitly not earnings. The form warns before submitting; this is the same
     * refusal on the server, because the warning is a checkbox and a checkbox is part
     * of the request body.
     */
    if (account.capitalKind !== existing.capitalKind && formData.get("acknowledgeCapitalKind") !== "on") {
      const message = `This would move the trade from ${CAPITAL_KIND_LABELS[existing.capitalKind]} to ${CAPITAL_KIND_LABELS[account.capitalKind]} money. Confirm you mean to before saving.`;
      return { errors: { accountId: message }, message };
    }
  }

  const result = existing.financial?buildFinancialTradeEditEntry(raw,account):buildTradeEntry(raw,account);
  if (!result.ok) return { errors: result.errors, message: result.message };

  /*
   * updateTrade rebuilds the whole document from this input, so anything the form does
   * not carry has to be carried here. Without it, editing the price of an imported
   * trade would relabel it as manually entered and empty its journal.
   */
  const input: TradeUpdateInput = {
    ...result.input,
    journal: { ...existing.journal, ...result.input.journal },
    source: existing.source,
    importId: existing.importId,
    grouping: existing.grouping,
    reportedNetPnlMinor: existing.financial?null:existing.reportedNetPnlMinor,
    ...(existing.financial&&formData.get("financialEditAcknowledgment")==="on"?{financialEditAcknowledgment:true as const}:{}),
  };

  try {
    await updateTrade(uid, tradeId, input, revision);
  } catch (error) {
    if (error instanceof TradeConflictError) {
      return { errors: {}, message: error.message, conflict: true };
    }
    return setupRefusal(error) ?? { errors: {}, message: describeSaveFailure(error) };
  }

  revalidatePath("/app/trades");
  revalidatePath(`/app/trades/${tradeId}`);
  revalidatePath(`/app/accounts/${account.id}`);
  if (moving) revalidatePath(`/app/accounts/${existing.accountId}`);
  for (const setupId of new Set(
    [existing.setup?.setupId, input.setupId].filter((value): value is string => !!value),
  )) {
    revalidatePath(`/app/playbook/${setupId}`);
  }

  redirect(`/app/trades/${tradeId}?saved=1${result.notices.length > 0 ? "&dst=1" : ""}`);
}

/**
 * Permanently deletes one trade.
 *
 * The repository's deleteTrade is the only deletion path in the product — there is no
 * second one here, and nothing cascades. It resolves the document beneath this uid,
 * re-validates it against its owning account and removes exactly that one document.
 */
/**
 * Removes one trade and everything that belonged to it.
 *
 * The single deletion routine in the product. Both entry points — the button on a
 * trade's own page and the bulk action on the list — call this, so there is no shorter
 * path that skips a check, and the list cannot become a weaker way to destroy history.
 *
 * Ownership first: the trade is read beneath the caller's own uid, so an id belonging
 * to somebody else is simply not found and nothing happens.
 *
 * ─── Why the cascade runs here, and in this order ──────────────────────────────────
 *
 * Trade deletion is permanent and has no recovery window, so the screenshots that
 * explained it are permanent too — leaving them would be evidence for a trade nobody
 * can open, and bytes nobody is ever going to reclaim.
 *
 * It is not inside deleteTrade() because Firestore does not remove a document's
 * subcollections and object storage cannot join the transaction that removes the trade.
 * The trade goes first: deleting the evidence first would risk destroying it for a
 * trade that then failed to delete. A bucket that is briefly unreachable must not stop
 * a trader deleting their own trade, so a failed cleanup is logged as an orphan rather
 * than silently swallowed or allowed to block the deletion.
 */
async function removeOwnedTrade(
  uid: string,
  tradeId: string,
): Promise<
  | { ok: true; accountId: string; symbol: string; setupId: string | null }
  | { ok: false; message: string }
> {
  if (!isSafeTradeId(tradeId)) return { ok: false, message: "That trade no longer exists." };

  const existing = await getTrade(uid, tradeId).catch((error) => {
    if (error instanceof MalformedTradeError) return null;
    throw error;
  });
  if (!existing) return { ok: false, message: "That trade no longer exists." };

  try {
    await deleteTrade(uid, tradeId);
  } catch (error) {
    return { ok: false, message: describeSaveFailure(error) };
  }

  try {
    const cleanup = await purgeTradeScreenshots(uid, tradeId);
    if (cleanup.orphanedPrefix) {
      console.error(
        `[trades] trade ${tradeId} deleted but its screenshot files remain at ${cleanup.orphanedPrefix}`,
      );
    }
  } catch (error) {
    console.error(
      `[trades] screenshot cleanup failed for deleted trade ${tradeId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }

  return {
    ok: true,
    accountId: existing.accountId,
    symbol: existing.symbol,
    setupId: existing.setup?.setupId ?? null,
  };
}

/** Server-generated ids only; nothing shaped otherwise is looked up at all. */
function isSafeTradeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

export async function deleteTradeAction(
  _previous: { message: string | null },
  formData: FormData,
): Promise<{ message: string | null }> {
  const uid = await requireUid();
  const tradeId = text(formData, "tradeId");
  if (!tradeId) return { message: "That trade no longer exists." };

  if (text(formData, "confirm") !== "delete") {
    return { message: "Confirm the deletion to remove this trade." };
  }

  const result = await removeOwnedTrade(uid, tradeId);
  if (!result.ok) return { message: result.message };

  revalidatePath("/app/trades");
  revalidatePath(`/app/accounts/${result.accountId}`);
  if (result.setupId) revalidatePath(`/app/playbook/${result.setupId}`);

  redirect("/app/trades?deleted=1");
}

/**
 * The most trades one confirmation may destroy.
 *
 * A page holds twenty-five, and select-all covers the page a trader is looking at. The
 * cap exists so a hand-written request cannot ask the server to walk a whole history in
 * one call, not to constrain anything a person can actually do on screen.
 */
const MAX_BULK_DELETE = 50;

export interface BulkDeleteResult {
  deleted: string[];
  failed: { id: string; message: string }[];
}

/**
 * Removes several trades, deliberately and one at a time.
 *
 * Sequential rather than parallel, and on the server rather than fanned out from the
 * browser. Twenty-five concurrent transactions plus twenty-five bucket prefix deletes
 * is a way to discover rate limits, and a browser firing them cannot report coherently
 * on what survived.
 *
 * Each trade goes through removeOwnedTrade, so each one is ownership-checked, deleted
 * and cascaded exactly as it would be from its own page. One failure does not stop the
 * rest: every id is attempted and the outcome of each is returned, because a caller
 * that is told "some of this failed" without being told which cannot do anything about
 * it.
 */
export async function deleteTradesAction(tradeIds: string[]): Promise<BulkDeleteResult> {
  const uid = await requireUid();

  const ids = Array.from(new Set(Array.isArray(tradeIds) ? tradeIds : []))
    .filter(isSafeTradeId)
    .slice(0, MAX_BULK_DELETE);

  const deleted: string[] = [];
  const failed: { id: string; message: string }[] = [];
  const accounts = new Set<string>();
  const setups = new Set<string>();

  for (const id of ids) {
    const result = await removeOwnedTrade(uid, id);
    if (result.ok) {
      deleted.push(id);
      accounts.add(result.accountId);
      if (result.setupId) setups.add(result.setupId);
    } else {
      failed.push({ id, message: result.message });
    }
  }

  if (deleted.length > 0) {
    revalidatePath("/app/trades");
    for (const accountId of accounts) revalidatePath(`/app/accounts/${accountId}`);
    for (const setupId of setups) revalidatePath(`/app/playbook/${setupId}`);
  }

  return { deleted, failed };
}

/* ─────────────────────────────────────────────────────────────── notes ───── */

/**
 * Writes the note on a trade, and nothing else.
 *
 * A note edit is an ordinary trade edit, so it goes through the same updateTrade the
 * full form uses: the same transaction, the same re-derivation from the same fills, the
 * same revision bump, the same updatedAt. Nothing about how this trade is interpreted
 * changes — the executions are the ones already stored, so every derived figure
 * recomputes to exactly what it was.
 *
 * What the caller supplies is the note. Everything else in the rebuilt input is read
 * from the stored trade beneath this uid, so a hand-written request cannot smuggle a
 * price, an account or a fee in through the notes field.
 *
 * Emptying the box is a deliberate instruction, not a mistake: a blank note is stored
 * as no note, which is how a trader removes one.
 */
export async function updateTradeNoteAction(
  tradeId: string,
  note: string,
): Promise<{ ok: true } | { ok: false; message: string; conflict?: boolean }> {
  const uid = await requireUid();

  if (!isSafeTradeId(tradeId)) return { ok: false, message: "That trade no longer exists." };

  // The same rule the textarea applies, applied again where it cannot be bypassed.
  const checked = checkNote(note);
  if (!checked.ok) return { ok: false, message: checked.message };

  // Read beneath this uid, so a trade belonging to somebody else is simply not found.
  const existing = await getTrade(uid, tradeId).catch((error) => {
    if (error instanceof MalformedTradeError) return null;
    throw error;
  });
  if (!existing) {
    return { ok: false, message: "That trade no longer exists, or its record is unreadable." };
  }

  /*
   * Rebuilt from the stored trade, not from the request. The only field this action is
   * allowed to move is the note.
   */
  const input: TradeUpdateInput = {
    ...(existing.financial?{financialMode:"preserve-unavailable" as const}:{}),
    accountId: existing.accountId,
    // Carried, not re-chosen. updateTrade rebuilds the whole document from this input,
    // so omitting it would unfile the trade from its setup for the sake of a note — and
    // naming the same setup again resolves to "unchanged", which keeps the revision the
    // trade was actually taken against.
    setupId: existing.setup?.setupId ?? null,
    market: existing.market,
    symbol: existing.symbol,
    instrument: existing.instrument,
    ...(existing.financial?{executions:existing.executions,otherFeesMinor:existing.otherFeesMinor,financialMode:"preserve-unavailable" as const}:{executions:existing.executions,otherFeesMinor:existing.otherFeesMinor}),
    reportedNetPnlMinor: existing.reportedNetPnlMinor,
    journal: { ...existing.journal, notes: checked.note },
    source: existing.source,
    importId: existing.importId,
    grouping: existing.grouping,
    pnlMethod: existing.pnlMethod,
  };

  try {
    await updateTrade(uid, tradeId, input, existing.revision);
  } catch (error) {
    if (error instanceof TradeConflictError) {
      return { ok: false, message: error.message, conflict: true };
    }
    return { ok: false, message: describeSaveFailure(error) };
  }

  revalidatePath(`/app/trades/${tradeId}`);
  return { ok: true };
}

/* ──────────────────────────────────────────────────────── screenshots ───── */

/**
 * Screenshot actions.
 *
 * Same rules as every other action in this file: the uid comes from the verified
 * session and never from the body, and the trade id is re-resolved beneath it — so a
 * trade belonging to somebody else is simply not found, at every one of these entry
 * points. None of them reads or writes a trade document, so none of them can move a
 * P&L figure, an account, a capital kind or a revision.
 */
/* ─────────────────────────────────────────────────────────────── review ───── */

export interface ReviewFormState {
  ok: boolean;
  errors: ReviewFieldErrors;
  message: string | null;
  /** Set when the review moved underneath this form; the browser reloads rather than overwrite. */
  conflict?: boolean;
}

/**
 * Saves the trader's review of a trade they already own.
 *
 * Deliberately not part of creating or editing the trade. It writes a different document
 * entirely, so there is no path from here to a fill, a P&L figure, a screenshot or the
 * playbook link — not by care, but because this action never touches the record they
 * live in.
 *
 * Ownership is the path: users/{uid}/reviews/{tradeId} beneath the verified session uid,
 * with the trade re-read inside the write transaction. A trade id belonging to somebody
 * else is not at that path, so there is nothing to check and nothing to forget.
 */
export async function saveTradeReviewAction(
  tradeId: string,
  input: ReviewInput,
  expectedRevision: number | null,
): Promise<ReviewFormState> {
  const uid = await requireUid();

  if (!isSafeTradeId(tradeId)) {
    return { ok: false, errors: {}, message: "That trade no longer exists." };
  }

  // The same rules the form applies, applied again where they cannot be bypassed.
  const checked = validateReviewInput(input);
  if (!checked.ok) return { ok: false, errors: checked.errors, message: checked.message };

  try {
    await saveReview(uid, tradeId, checked.draft, expectedRevision);
  } catch (error) {
    if (error instanceof ReviewConflictError) {
      return { ok: false, errors: {}, message: error.message, conflict: true };
    }
    if (error instanceof ReviewTradeMissingError) {
      return { ok: false, errors: {}, message: error.message };
    }
    if (error instanceof MalformedReviewError) {
      console.error(`[reviews] ${error.message}`);
      return {
        ok: false,
        errors: {},
        message: "This review's stored record is inconsistent and was not changed.",
      };
    }
    return {
      ok: false,
      errors: {},
      message: "That review could not be saved. Your answers are still here; try again.",
    };
  }

  revalidatePath(`/app/trades/${tradeId}`);
  return { ok: true, errors: {}, message: null };
}

export async function reserveScreenshotAction(
  tradeId: string,
  input: { declaredType: string; byteSize: number; filename: string | null },
): Promise<
  | { ok: true; screenshotId: string; uploadUrl: string; headers: Record<string, string> }
  | { ok: false; message: string }
> {
  const uid = await requireUid();

  try {
    const result = await reserveScreenshotUpload(uid, tradeId, input);
    return result.ok ? result : { ok: false, message: describeRefusal(result.refusal) };
  } catch (error) {
    return { ok: false, message: describeScreenshotFailure(error) };
  }
}

export async function finalizeScreenshotAction(
  tradeId: string,
  screenshotId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const uid = await requireUid();

  try {
    const result = await finalizeScreenshotUpload(uid, tradeId, screenshotId);
    if (!result.ok) return { ok: false, message: describeRefusal(result.refusal) };
  } catch (error) {
    return { ok: false, message: describeScreenshotFailure(error) };
  }

  revalidatePath(`/app/trades/${tradeId}`);
  return { ok: true };
}

/** Frees a slot whose upload failed in the browser, rather than waiting for the sweep. */
export async function abandonScreenshotAction(
  tradeId: string,
  screenshotId: string,
): Promise<void> {
  const uid = await requireUid();
  try {
    await abandonScreenshotUpload(uid, tradeId, screenshotId);
  } catch (error) {
    console.error(
      `[screenshots] abandon failed for ${screenshotId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }
}

export async function deleteScreenshotAction(
  tradeId: string,
  screenshotId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const uid = await requireUid();

  try {
    await deleteScreenshot(uid, tradeId, screenshotId);
  } catch (error) {
    return { ok: false, message: describeScreenshotFailure(error) };
  }

  revalidatePath(`/app/trades/${tradeId}`);
  return { ok: true };
}

/**
 * A fresh, short-lived URL for the full-resolution original.
 *
 * Minted only when a trader opens a screenshot, because signing twenty originals for a
 * page nobody has clicked into would be both slow and pointless.
 */
export async function signScreenshotOriginalAction(
  tradeId: string,
  screenshotId: string,
): Promise<string | null> {
  const uid = await requireUid();
  try {
    return await signScreenshot(uid, tradeId, screenshotId, "original");
  } catch (error) {
    console.error(
      `[screenshots] could not sign original ${screenshotId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return null;
  }
}

function describeScreenshotFailure(error: unknown): string {
  if (error instanceof ScreenshotStorageError) return error.message;
  if (error instanceof Error && /not found/i.test(error.message)) {
    return "That trade or screenshot no longer exists.";
  }
  console.error(
    `[screenshots] ${error instanceof Error ? error.message : "unknown error"}`,
  );
  return "Something went wrong with that screenshot. Nothing was changed.";
}
