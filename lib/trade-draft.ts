import type { TradeEntryInput } from "@/lib/trading/trade-entry";
import { isTradeCreateRequestId } from "./trading/trade-request.ts";

/**
 * An unfinished trade, held across one detour.
 *
 * A trader halfway through Add Trade who realises the account does not exist yet has
 * to go and make one. Losing everything they typed on the way is the kind of small
 * cruelty that teaches people to distrust a form, so the draft is kept for the length
 * of that round trip and no longer.
 *
 * ─── Where it is kept, and why not elsewhere ───────────────────────────────────────
 *
 * sessionStorage. Not Firestore: a trade that has not been submitted has not been
 * derived, validated or checked against an account, and writing one would put a record
 * in a trader's history that the engine never agreed to. Half-trades are exactly the
 * thing the whole repository refuses to hold.
 *
 * Not the URL either. A query string is logged by proxies, kept in history and shared
 * when a link is copied, and this carries what somebody traded and at what price.
 * sessionStorage is scoped to one tab, dies with it, and never leaves the browser.
 *
 * It is read once and destroyed. A draft that survived its restore would come back
 * days later over a form the trader had deliberately started fresh.
 *
 * Reading and destroying are separate calls because the form renders from the draft
 * before it discards it, and a read that mutated the store mid-render would be a side
 * effect in a place React is entitled to run twice.
 */
const KEY = "vertsai:trade-draft";
const SUBMISSION_KEY_PREFIX = "vertsai:trade-submission:";
const ACTIVE_SUBMISSION_KEY = `${SUBMISSION_KEY_PREFIX}active`;

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

/** Absent in a server render, and throws outright when a browser blocks site data. */
function session(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function saveTradeDraft(draft: TradeEntryInput, storage: Storage | null = session()): void {
  if (!storage) return;
  try {
    storage.setItem(KEY, serializeTradeDraft(draft));
  } catch {
    // A full or disabled store is not worth failing a navigation over.
  }
}

export function clearTradeDraft(storage: Storage | null = session()): void {
  try {
    storage?.removeItem(KEY);
  } catch {
    /* nothing to clear */
  }
}

/**
 * A submitted Add Trade draft is separate from the account-creation detour above.
 *
 * React Server Actions may reload the page when the browser and deployment disagree
 * about an action id. Keeping the values under the save attempt's id lets that exact
 * form recover after such a reload. An active pointer lets a fresh Add Trade visit in
 * the same tab resume that unfinished request even though the route received a new id;
 * the pointer is removed only by Cancel or the confirmed Trade detail destination.
 */
export function saveTradeSubmissionDraft(
  requestId: string,
  draft: TradeEntryInput,
  storage: Storage | null = session(),
): void {
  if (!storage || !isTradeCreateRequestId(requestId)) return;
  try {
    storage.setItem(`${SUBMISSION_KEY_PREFIX}${requestId}`, serializeTradeDraft(draft));
    storage.setItem(ACTIVE_SUBMISSION_KEY, requestId);
  } catch {
    // Persistence is a recovery aid. The server-side idempotency fence still applies.
  }
}

export function readTradeSubmissionDraftRaw(
  requestId: string,
  storage: Storage | null = session(),
): string | null {
  if (!storage || !isTradeCreateRequestId(requestId)) return null;
  try {
    return storage.getItem(`${SUBMISSION_KEY_PREFIX}${requestId}`);
  } catch {
    return null;
  }
}

export function clearTradeSubmissionDraft(
  requestId: string,
  storage: Storage | null = session(),
): void {
  try {
    storage?.removeItem(`${SUBMISSION_KEY_PREFIX}${requestId}`);
    if (storage?.getItem(ACTIVE_SUBMISSION_KEY) === requestId) {
      storage.removeItem(ACTIVE_SUBMISSION_KEY);
    }
  } catch {
    /* nothing to clear */
  }
}

/** The unfinished save a fresh Add Trade visit in this tab should resume. */
export function readActiveTradeSubmissionRequestId(
  storage: Storage | null = session(),
): string | null {
  if (!storage) return null;
  try {
    const requestId = storage.getItem(ACTIVE_SUBMISSION_KEY);
    return isTradeCreateRequestId(requestId) ? requestId : null;
  } catch {
    return null;
  }
}

/**
 * Reads the draft and removes it in the same breath.
 *
 * Anything that is not a plausible draft is discarded rather than repaired — this
 * value came from a store a page script can write to, so it is treated as untrusted
 * input, and the server re-validates every field of it on submit regardless.
 */
/**
 * The stored draft, exactly as written, or null.
 *
 * Separate from parsing because this is read as a snapshot during render: it has to be
 * pure, cheap and return a value that compares equal to itself between renders, or the
 * component subscribing to it would never stop re-rendering. A string satisfies that; a
 * freshly parsed object would not.
 */
export function readTradeDraftRaw(storage: Storage | null = session()): string | null {
  if (!storage) return null;
  try {
    return storage.getItem(KEY);
  } catch {
    return null;
  }
}

/**
 * Parses a stored draft.
 *
 * Anything that is not a plausible draft is discarded rather than repaired — this value
 * came from a store a page script can write to, so it is treated as untrusted input,
 * and the server re-validates every field of it on submit regardless.
 */
export function parseTradeDraft(raw: string | null): TradeEntryInput | null {
  if (!raw) return null;
  try {
    const decoded = JSON.parse(raw);
    const financial=decoded?.version===2;
    if(financial&&(Object.keys(decoded).length!==2||!("entry" in decoded)||decoded.entry?.financialMode!=="preserve-unavailable"))return null;
    const value=financial?decoded.entry:decoded;
    if(!financial&&value?.financialMode!==undefined)return null;
    if (!isDraft(value)) return null;
    // Normalised on the way out, so nothing downstream has to know it was ever missing.
    return cleanDraft({ ...value, setupId: value.setupId ?? "" });
  } catch {
    return null;
  }
}

/** Reads and destroys in one step, for callers not rendering from it. */
export function takeTradeDraft(storage: Storage | null = session()): TradeEntryInput | null {
  const draft = parseTradeDraft(readTradeDraftRaw(storage));
  clearTradeDraft(storage);
  return draft;
}

function isDraft(value: unknown): value is TradeEntryInput {
  if (typeof value !== "object" || value === null) return false;
  const draft = value as Record<string, unknown>;
  const strings = [
    "accountId",
    "market",
    "symbol",
    "direction",
    "entryDate",
    "entryTime",
    "entryPrice",
    "quantity",
    "exitDate",
    "exitTime",
    "exitPrice",
    "fees",
  ];

  const validFills = Array.isArray(draft.fills) && draft.fills.every((value) => {
    if (typeof value !== "object" || value === null) return false;
    const fill = value as Record<string, unknown>;
    return ["side", "quantity", "price", "date", "time", "fee"].every(
      (field) => typeof fill[field] === "string",
    );
  });

  const validInstrument =
    typeof draft.instrument === "object" &&
    draft.instrument !== null &&
    Object.values(draft.instrument).every((field) => typeof field === "string");

  /*
   * Optional, unlike the rest. setupId arrived after drafts already existed, and a draft
   * written by yesterday's bundle is a trade somebody is still in the middle of — worth
   * more than the tidiness of one required field. Absent reads as "no setup", which is
   * what it was.
   */
  const validSetupId = draft.setupId === undefined || typeof draft.setupId === "string";

  return (
    strings.every((field) => typeof draft[field] === "string") &&
    validSetupId &&
    (draft.financialMode===undefined||draft.financialMode==="preserve-unavailable"&&draft.mode==="fills") &&
    (draft.mode === "simple" || draft.mode === "fills") &&
    typeof draft.stillOpen === "boolean" &&
    validFills &&
    validInstrument
  );
}

function cleanDraft(draft: TradeEntryInput): TradeEntryInput {
  return {
    accountId:draft.accountId, setupId:draft.setupId, market:draft.market,
    symbol:draft.symbol, direction:draft.direction, mode:draft.mode,
    entryDate:draft.entryDate, entryTime:draft.entryTime, entryPrice:draft.entryPrice,
    quantity:draft.quantity, stillOpen:draft.stillOpen, exitDate:draft.exitDate,
    exitTime:draft.exitTime, exitPrice:draft.exitPrice,
    fills:draft.fills,
    fees:draft.fees, instrument:draft.instrument,
    ...(draft.financialMode ? {financialMode:draft.financialMode} : {}),
  };
}
export function serializeTradeDraft(draft:TradeEntryInput):string {
  const entry=cleanDraft(draft);
  return JSON.stringify(entry.financialMode==="preserve-unavailable"?{version:2,entry}:entry);
}
