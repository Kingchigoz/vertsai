import Link from "next/link";
import { Info } from "lucide-react";

import type { TradesSummaryResult } from "@/lib/trading/trades-summary";
import { SummarySkeleton } from "@/components/app/trades/TradesStates";
import { glass } from "@/components/app/trades/glass";
import { TradesSummaryOpen } from "@/components/app/trades/TradesSummaryOpen";
import { TradesSummaryClosed } from "@/components/app/trades/TradesSummaryClosed";
import { cn } from "@/lib/cn";

/* Server-owned recorded summary. `result` undefined = still loading. */

function Loading({ view }: { view: "open" | "closed" }) {
  // Same three cards as the ready band, so nothing moves when it lands.
  return <SummarySkeleton view={view} />;
}

/* Trader-facing wording for the server's unavailable reasons; no metric is ever shown with them. */
const UNAVAILABLE_COPY: Record<string, string> = {
  "scope-too-large": "Summaries cover up to 1,000 trades. Narrow the account, market or dates to see one.",
  "resource-limit": "This selection is too large to summarize. Narrow the account, market or dates.",
  "payload-limit": "This selection is too large to summarize. Narrow the account, market or dates.",
  "index-unavailable": "The summary is still being prepared. Try again in a moment.",
  "read-unavailable": "The summary couldn't load just now. Try again.",
};

export function TradesSummaryBand({ view, result }: { view: "open" | "closed"; result?: TradesSummaryResult }) {
  if (!result) return <Loading view={view} />;
  const label = view === "open" ? "Open positions summary" : "Closed positions summary";
  if (result.state === "unavailable") {
    return (
      <section aria-label={label} className={cn(glass.tile, "mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-5 sm:px-6")}>
        <Info className="text-muted size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <p className="text-muted min-w-0 flex-1 text-small">{UNAVAILABLE_COPY[result.reason] ?? result.message}</p>
        {result.retryable ? (
          <Link
            href={result.retryHref}
            prefetch={false}
            className="border-line-strong text-text hover:bg-surface-raised inline-flex h-10 items-center rounded-lg border px-4 text-small font-medium transition-[transform,background-color] duration-150 active:scale-[0.97] motion-reduce:active:scale-100"
          >
            Retry
          </Link>
        ) : null}
      </section>
    );
  }
  // A complete scope with nothing in it hides the band; the table explains why.
  if (result?.state === "ready" && result.summary.scope.includedTrades === 0) return null;
  const { summary } = result;
  return summary.kind === "open" ? <TradesSummaryOpen summary={summary} /> : <TradesSummaryClosed summary={summary} />;
}
