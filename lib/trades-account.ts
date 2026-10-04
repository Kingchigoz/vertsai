/**
 * The account a Trades address asks for, by the one rule the Trades list reads it with.
 *
 * Exactly one non-empty `account` in the address is a request for that account. None, an empty
 * one, or more than one is no request at all: a repeated `account` is ambiguous, and the list
 * shows every account rather than pick one of them. The list then honours the request only if the
 * account is the trader's own (app/app/trades/page.tsx); everything that carries the request on —
 * the list's loading screen and the Trades link in the navigation — carries exactly what this
 * returns and nothing more, so none of them can disagree with the list about which account it is.
 *
 * Takes the value as Next.js hands a page its search params (a string, or an array when
 * repeated) or as URLSearchParams.getAll returns it.
 */
export function requestedTradesAccount(value: string | readonly string[] | null | undefined): string | null {
  if (typeof value === "string") return value === "" ? null : value;
  if (value && value.length === 1 && value[0] !== "") return value[0];
  return null;
}

/** The Trades list, filtered to an account or not. The account is encoded, so it can never carry another parameter. */
export function tradesListHref(account: string | null): string {
  return account ? `/app/trades?account=${encodeURIComponent(account)}` : "/app/trades";
}
