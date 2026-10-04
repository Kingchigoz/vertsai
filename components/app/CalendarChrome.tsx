import { CalendarRange } from "lucide-react";

import type { TradingAccount } from "@/lib/trading/accounts";
import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

/** The header's own row: the title on the left, the account it is about on the right (below it on a phone). */
export const CALENDAR_HEADER = "flex flex-wrap items-start justify-between gap-4";

/**
 * What this page is. Fixed, so Calendar's loading screen draws it too and the page that
 * arrives lands on it unmoved.
 */
export function CalendarHeading() {
  return (
    <div className="min-w-0">
      <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
        Calendar
      </h1>
      <p className="text-muted mt-1 text-[0.9375rem]">
        Your trading history and performance — all in one place.
      </p>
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
 * Calendar for a trader with no account yet: it needs one, and says why. Drawn by the page and,
 * when the trader is known to have none, by the loading screen — the same screen either way.
 */
export function CalendarNoAccount() {
  return (
    <div className="mx-auto max-w-2xl py-16">
      <EmptyState
        icon={CalendarRange}
        label="Calendar"
        title="Add an account to start your calendar"
        description="The calendar arranges your trades by date and shows what each month came to. It needs an account first, because a trading day — and the currency its results are counted in — is defined by the account it belongs to."
        action={
          <ButtonLink href="/app/accounts/new" variant="primary">
            Add an account
          </ButtonLink>
        }
      />
    </div>
  );
}
