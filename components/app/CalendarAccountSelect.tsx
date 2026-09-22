import Link from "next/link";
import { Check, ChevronDown } from "lucide-react";

import { cn } from "@/lib/cn";
import type { TradingAccount } from "@/lib/trading/accounts";

/**
 * Which account the calendar is about.
 *
 * ─── Why a disclosure of links rather than a <select> ──────────────────────────────
 *
 * Changing account is a navigation here: it changes the currency every figure on the page
 * is counted in, the timezone "today" is resolved in, and therefore which day a trade sits
 * on. Making that a link keeps it in the URL — shareable, reloadable — and keeps the whole
 * page working without JavaScript, which a client-side menu would not. <details> supplies
 * the open/closed affordance natively, and every item inside navigates away, so unlike the
 * month picker this control needs no state in the URL of its own.
 *
 * ─── The second line ───────────────────────────────────────────────────────────────
 *
 * An account's name is whatever the trader called it, and two accounts at one firm are
 * often named nearly the same thing. The line underneath is the account's own identity:
 * the broker identifier it was given if there is one, otherwise the firm or broker behind
 * it, and failing both the currency — which is never absent and is the fact this page most
 * depends on. Nothing here is composed or inferred; a field that is empty is skipped.
 *
 * A single-account trader gets the same identity block without a chevron, because a
 * chooser with one choice is furniture.
 */
export function CalendarAccountSelect({
  accounts,
  account,
  href,
}: {
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  href: (next: { account: string }) => string;
}) {
  if (accounts.length <= 1) {
    return (
      <div className="border-line bg-surface w-full rounded-xl border px-3.5 py-2 sm:w-60">
        <Identity account={account} />
      </div>
    );
  }

  return (
    <details className="relative w-full sm:w-60">
      <summary
        className={cn(
          "marker:content-none flex cursor-pointer list-none items-center gap-3",
          "border-line bg-surface hover:border-line-strong rounded-xl border px-3.5 py-2",
          "ease-out-soft transition-colors duration-150",
          "focus-visible:outline-accent focus-visible:outline-2",
        )}
        aria-label={`Account: ${account.name}. Choose a different account`}
      >
        <Identity account={account} />
        <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />
      </summary>

      {/* Absolute, so opening the list never reflows the header or the calendar below. */}
      <div className="border-line bg-surface absolute right-0 z-20 mt-1.5 w-full min-w-[15rem] rounded-xl border p-1 shadow-lg">
        {accounts.map((candidate) => {
          const active = candidate.id === account.id;
          return (
            <Link
              key={candidate.id}
              href={href({ account: candidate.id })}
              aria-current={active ? "true" : undefined}
              className={cn(
                "ease-out-soft flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors duration-150",
                active ? "bg-selected" : "hover:bg-surface-raised",
              )}
            >
              <Identity account={candidate} />
              {active ? (
                <Check className="text-accent size-4 shrink-0" aria-hidden="true" />
              ) : null}
            </Link>
          );
        })}
      </div>
    </details>
  );
}

function Identity({ account }: { account: TradingAccount }) {
  return (
    <span className="min-w-0 flex-1">
      <span className="text-text block truncate text-[0.875rem] leading-tight font-medium">
        {account.name}
      </span>
      <span className="text-faint block truncate text-[0.75rem] leading-tight">
        {identifierOf(account)}
      </span>
    </span>
  );
}

/** Real stored identity only — never a composed or guessed label. */
function identifierOf(account: TradingAccount): string {
  return (
    account.externalIds[0]?.value ?? account.propFirm ?? account.broker ?? account.currency
  );
}
