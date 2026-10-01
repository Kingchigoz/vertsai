"use client";

import { useRouter } from "next/navigation";

/**
 * What the equity chart plots.
 *
 * Two readings of the same days: what the account is worth, or what it has made. One is the
 * other plus the opening balance, so they cannot disagree — and an account with no opening
 * balance has only the second, which is why the page does not render this at all there
 * rather than offering a choice with one side greyed out.
 *
 * ─── Why this is a select and a client component ──────────────────────────────────
 *
 * The rest of the page's controls are links, because they are. This one is a choice from a
 * closed list, which is what a select is for, and a select cannot navigate without script.
 * It changes the query and nothing else: no state is stored, no preference is written, and
 * the server re-reads the same rollups on the other side of it.
 */
export function AccountBasisSelect({
  accountId,
  basis,
  range,
}: {
  accountId: string;
  basis: "balance" | "pnl";
  range: string;
}) {
  const router = useRouter();

  return (
    <label className="relative inline-flex items-center">
      <span className="sr-only">What to plot</span>
      <select
        value={basis}
        onChange={(event) => {
          const next = event.target.value;
          router.push(
            `/app/accounts/${accountId}?range=${range}${next === "pnl" ? "&basis=pnl" : ""}`,
            { scroll: false },
          );
        }}
        className="border-line bg-bg/70 text-muted hover:text-text h-7 appearance-none rounded-lg border pr-7 pl-2.5 text-small transition-colors duration-150 max-sm:h-11"
      >
        <option value="balance">Balance</option>
        <option value="pnl">Net P&amp;L</option>
      </select>
      <svg
        aria-hidden="true"
        viewBox="0 0 12 12"
        className="text-faint pointer-events-none absolute right-2 size-3"
      >
        <path d="M2 4.5 6 8.5 10 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}
