"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { getAccount } from "@/lib/firestore/accounts";
import {
  MalformedTradeError,
  TradeConflictError,
  createTrade,
  deleteTrade,
  getTrade,
  updateTrade,
} from "@/lib/firestore/trades";
import {
  CAPITAL_KIND_LABELS,
  accountDisplayName,
} from "@/lib/trading/accounts";
import { INSTRUMENT_FIELDS, buildTradeEntry, type FillInput, type TradeEntryInput, type TradeFormState } from "@/lib/trading/trade-entry";
import { isMarket } from "@/lib/trading/markets";
import type { TradeInput } from "@/lib/trading/trades";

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
    accountId: text(formData, "accountId"),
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
function describeSaveFailure(error: unknown): string {
  if (error instanceof MalformedTradeError) {
    console.error(`[trades] ${error.message}`);
    return "This trade's stored record is inconsistent and was not changed. Nothing was saved.";
  }
  if (error instanceof Error && error.message) return error.message;
  return "The trade could not be saved.";
}

export async function createTradeAction(
  _previous: TradeFormState,
  formData: FormData,
): Promise<TradeFormState> {
  const uid = await requireUid();
  const raw = readTradeForm(formData);

  // The id in the body is re-resolved beneath this uid. Not trusted, only used.
  const account = await getAccount(uid, raw.accountId);
  if (!account) return NO_ACCOUNT;

  const result = buildTradeEntry(raw, account);
  if (!result.ok) return { errors: result.errors, message: result.message };

  let tradeId: string;
  try {
    tradeId = await createTrade(uid, result.input);
  } catch (error) {
    return { errors: {}, message: describeSaveFailure(error) };
  }

  revalidatePath("/app/trades");
  revalidatePath(`/app/accounts/${account.id}`);

  redirect(`/app/trades/${tradeId}?saved=1${result.notices.length > 0 ? "&dst=1" : ""}`);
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

  const result = buildTradeEntry(raw, account);
  if (!result.ok) return { errors: result.errors, message: result.message };

  /*
   * updateTrade rebuilds the whole document from this input, so anything the form does
   * not carry has to be carried here. Without it, editing the price of an imported
   * trade would relabel it as manually entered and empty its journal.
   */
  const input: TradeInput = {
    ...result.input,
    journal: { ...existing.journal, ...result.input.journal },
    source: existing.source,
    importId: existing.importId,
    grouping: existing.grouping,
    reportedNetPnlMinor: existing.reportedNetPnlMinor,
  };

  try {
    await updateTrade(uid, tradeId, input, revision);
  } catch (error) {
    if (error instanceof TradeConflictError) {
      return { errors: {}, message: error.message, conflict: true };
    }
    return { errors: {}, message: describeSaveFailure(error) };
  }

  revalidatePath("/app/trades");
  revalidatePath(`/app/trades/${tradeId}`);
  revalidatePath(`/app/accounts/${account.id}`);
  if (moving) revalidatePath(`/app/accounts/${existing.accountId}`);

  redirect(`/app/trades/${tradeId}?saved=1${result.notices.length > 0 ? "&dst=1" : ""}`);
}

/**
 * Permanently deletes one trade.
 *
 * The repository's deleteTrade is the only deletion path in the product — there is no
 * second one here, and nothing cascades. It resolves the document beneath this uid,
 * re-validates it against its owning account and removes exactly that one document.
 */
export async function deleteTradeAction(
  _previous: { message: string | null },
  formData: FormData,
): Promise<{ message: string | null }> {
  const uid = await requireUid();
  const tradeId = text(formData, "tradeId");
  if (!tradeId) return { message: "That trade no longer exists." };

  const existing = await getTrade(uid, tradeId).catch((error) => {
    if (error instanceof MalformedTradeError) return null;
    throw error;
  });
  if (!existing) return { message: "That trade no longer exists." };

  if (text(formData, "confirm") !== "delete") {
    return { message: "Confirm the deletion to remove this trade." };
  }

  try {
    await deleteTrade(uid, tradeId);
  } catch (error) {
    return { message: describeSaveFailure(error) };
  }

  revalidatePath("/app/trades");
  revalidatePath(`/app/accounts/${existing.accountId}`);

  redirect("/app/trades?deleted=1");
}
