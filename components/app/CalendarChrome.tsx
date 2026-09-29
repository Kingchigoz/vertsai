import type { TradingAccount } from "@/lib/trading/accounts";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";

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
    <header className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
          Calendar
        </h1>
        <p className="text-muted mt-1 text-[0.9375rem]">
          Your trading history and performance — all in one place.
        </p>
      </div>

      <CalendarAccountSelect accounts={accounts} account={account} href={href} />
    </header>
  );
}
