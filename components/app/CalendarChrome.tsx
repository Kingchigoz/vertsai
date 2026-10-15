import type { TradingAccount } from "@/lib/trading/accounts";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { CalendarFirstRun } from "@/components/app/CalendarFirstRun";
import { AppPage } from "@/components/layout/AppPage";

/** The header's own row: the title on the left, the account it is about on the right (below it on a phone). */
export const CALENDAR_HEADER = "flex flex-wrap items-start justify-between gap-4";

/**
 * What this page is. Fixed, so Calendar's loading screen draws it too and the page that
 * arrives lands on it unmoved.
 */
export function CalendarHeading() {
  return (
    <div className="min-w-0">
      <h1 className="text-text text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em]">
        Calendar
      </h1>
    </div>
  );
}

/**
 * What this page is, and which account it is about.
 *
 * Above the tabs, because it is true of both of them: the account scopes every tab's data,
 * so it belongs to the page rather than to either section. The tabs, the control row and
 * the content beneath them live in CalendarLayout, which both tabs share.
 */
export function CalendarHeader({
  accounts,
  account,
  href,
}: {
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  href: (next: { account: string }) => string;
}) {
  return (
    <header className={CALENDAR_HEADER}>
      <CalendarHeading />

      <CalendarAccountSelect accounts={accounts} account={account} href={href} />
    </header>
  );
}

/**
 * Calendar for a trader with no account yet (4i): it needs one, and says why. Drawn by the page and,
 * when the trader is known to have none, by the loading screen: the same screen either way.
 */
export function CalendarNoAccount() {
  return (
    <AppPage className="py-6">
      <CalendarFirstRun variant="no-account" />
    </AppPage>
  );
}
