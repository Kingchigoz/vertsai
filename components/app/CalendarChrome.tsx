import type { TradingAccount } from "@/lib/trading/accounts";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";

const SUBTITLES: Record<string, string> = {
  calendar: "Your trading history, events and notes — all in one place.",
  events: "Your trading events, all in one place.",
  notes: "What you noticed, kept against the day you noticed it.",
};

/**
 * What this page is, and which account it is about.
 *
 * Above the tabs, because it is true of all of them: the account scopes every tab's data,
 * so it belongs to the page rather than to any one section. The tabs, the control row and
 * the two columns beneath them live in CalendarLayout, which all three tabs share.
 */
export function CalendarHeader({
  tab,
  accounts,
  account,
  href,
}: {
  tab: string;
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  href: (next: { account: string }) => string;
}) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
          Calendar
        </h1>
        <p className="text-muted mt-1 text-[0.9375rem]">{SUBTITLES[tab]}</p>
      </div>

      <CalendarAccountSelect accounts={accounts} account={account} href={href} />
    </header>
  );
}
