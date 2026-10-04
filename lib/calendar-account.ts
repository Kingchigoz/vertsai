/**
 * The account a Calendar address asks for, by the one rule Calendar reads it with.
 *
 * Calendar's own rule, which differs from Trades' (lib/trades-account): the first `account` in the
 * address, if it is not empty. The page then shows that account only if it is the trader's own,
 * and otherwise their first account (app/app/calendar/page.tsx). The navigation's Calendar link
 * carries exactly what this returns, so it can never name a different account than the page shows.
 *
 * Takes the value as Next.js hands a page its search params (a string, or an array when
 * repeated) or as URLSearchParams.getAll returns it.
 */
export function requestedCalendarAccount(value: string | readonly string[] | null | undefined): string | null {
  const first = typeof value === "string" ? value : value?.[0];
  return first ? first : null;
}

/** Calendar for an account, and nothing else: its month, tab and picker start afresh, as entering Calendar always has. */
export function calendarHref(account: string | null): string {
  return account ? `/app/calendar?account=${encodeURIComponent(account)}` : "/app/calendar";
}
