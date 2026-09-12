import type { TradeEntryInput } from "@/lib/trading/trade-entry";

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
    storage.setItem(KEY, JSON.stringify(draft));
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
    const value = JSON.parse(raw);
    return isDraft(value) ? value : null;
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

  return (
    typeof draft.accountId === "string" &&
    typeof draft.market === "string" &&
    typeof draft.symbol === "string" &&
    typeof draft.direction === "string" &&
    (draft.mode === "simple" || draft.mode === "fills") &&
    typeof draft.stillOpen === "boolean" &&
    Array.isArray(draft.fills) &&
    typeof draft.instrument === "object" &&
    draft.instrument !== null
  );
}
