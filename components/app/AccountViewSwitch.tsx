import Link from "next/link";

import { cn } from "@/lib/cn";
import type { EquityRange } from "@/lib/trading/account-equity";

/**
 * Two readings of one account.
 *
 * ─── What it switches ──────────────────────────────────────────────────────────────
 *
 * The view, and nothing else. Both halves are links to this same account with a different
 * `view` in the query, so choosing one is an ordinary navigation: no state is written, no
 * record is created, no preference is stored, and the two pages read the same account, the
 * same trades and the same rules. A trader who lands on Pro from a shared link sees exactly
 * what the sender saw.
 *
 * The chosen range travels with the switch, because losing it is the one thing that would
 * make flipping between the views feel like starting again.
 *
 * ─── Why the view lives in the URL ────────────────────────────────────────────────
 *
 * It is the simplest thing that works and the only one that is shareable, back-buttonable
 * and correct on a cold load. A stored preference would be a fourth place the account page
 * can be in and a database write for a visual choice; local storage would disagree with the
 * link a trader just sent someone. There is one account and one set of figures behind both
 * halves — this chooses how much of it to show, never which numbers are true.
 */
export type AccountView = "simple" | "pro";

export function AccountViewSwitch({
  view,
  accountId,
  range,
}: {
  view: AccountView;
  accountId: string;
  range: EquityRange;
}) {
  const href = (target: AccountView) =>
    target === "simple"
      ? `/app/accounts/${accountId}?range=${range}`
      : `/app/accounts/${accountId}?view=pro&range=${range}`;

  return (
    <div
      role="group"
      aria-label="How much of this account to show"
      className="border-line-strong bg-surface inline-flex shrink-0 items-center rounded-xl border p-1"
    >
      {(["simple", "pro"] as const).map((option) => (
        <Link
          key={option}
          href={href(option)}
          scroll={false}
          aria-current={option === view ? "page" : undefined}
          className={cn(
            "rounded-lg px-5 py-1.5 text-small capitalize transition-colors duration-150",
            option === view
              ? "from-accent to-accent-deep text-bg bg-linear-to-r font-medium"
              : "text-muted hover:text-text",
          )}
        >
          {option}
        </Link>
      ))}
    </div>
  );
}
