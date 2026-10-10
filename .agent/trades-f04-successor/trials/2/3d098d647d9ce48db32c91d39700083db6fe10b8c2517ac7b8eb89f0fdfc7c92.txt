/** Manual display labels only; contract metadata and importer admission have their own grammar. */
export const TRADE_SYMBOL_MAX_LENGTH = 32;

const LEGACY_SYMBOL = /^[A-Za-z0-9._/-]{1,32}$/;
const DISPLAY_EXTENSION = /^(?:[A-Za-z0-9][A-Za-z0-9_-]*:)?[A-Za-z0-9][A-Za-z0-9._/-]*!?$/;

/** Validate ASCII before uppercasing; callers decide whether outer form whitespace is trimmed. */
export function isTradeDisplaySymbol(value: unknown): value is string {
  return typeof value === "string" && value.length >= 1 && value.length <= TRADE_SYMBOL_MAX_LENGTH &&
    (LEGACY_SYMBOL.test(value) || (/[!:]/.test(value) && DISPLAY_EXTENSION.test(value)));
}
