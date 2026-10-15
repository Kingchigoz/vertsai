import Link from "next/link";

import { AppPage } from "@/components/layout/AppPage";
import { glass } from "@/components/app/trades/glass";

/* The same glass card the live form draws each section in. */
const TRADE_FORM_CARD = `${glass.tile} px-5 py-6 sm:px-6`;
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  SkeletonActions,
  SkeletonField,
  SkeletonLine,
  SkeletonSection,
} from "@/components/ui/FormSkeleton";

/**
 * Add a trade, while it is still arriving.
 *
 * ─── Why this file exists ──────────────────────────────────────────────────────────
 *
 * Without a loading boundary a dynamic route has nothing to prefetch — Next prefetches
 * down to the nearest one — so the whole page waited on a cold server render and the app
 * appeared to stop. With it, the shell and everything below is already in the browser
 * when the trader clicks, and only the part that genuinely depends on their accounts and
 * setups is still on its way.
 *
 * ─── Why the header is real ────────────────────────────────────────────────────────
 *
 * Every word of it is fixed on this route, so it is rendered rather than approximated:
 * the trader sees the page they asked for, correctly titled, with a working way back,
 * and when the form resolves not one pixel of it moves. Only the region that cannot be
 * known ahead of time is drawn as a placeholder.
 */
export default function LoadingNewTrade() {
  return (
    <AppPage>
      <div className="w-full max-w-[70rem] pb-4">
        <header className="pt-12 pb-10 lg:pt-14">
          <SectionLabel as="p">
            <Link href="/app/trades" className="hover:text-text transition-colors duration-150">
              Trades
            </Link>
            <span className="text-faint mx-2" aria-hidden="true">›</span>
            Add trade
          </SectionLabel>

          <h1 className="mt-5 text-[clamp(1.625rem,3vw,2.25rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            Add a trade
          </h1>
          <p className="text-muted mt-4 max-w-xl text-small">
            Record what happened. Direction, status, average entry and exit, fees, realised
            P&amp;L and the trading day are all worked out from it — you never type a
            result, and Vertsai never invents one.
          </p>
        </header>

        {/*
         * max-w-3xl to match the form element itself, so the column the fields sit in is
         * the same column before and after. One polite status for the whole region: a
         * trader using a screen reader is told the form is loading once, not told about
         * each rectangle standing in for a field.
         */}
        <div role="status" aria-live="polite" className="grid grid-cols-[minmax(0,1fr)] items-start gap-8 motion-safe:animate-pulse xl:grid-cols-[13rem_minmax(0,52rem)] 2xl:gap-12">
          <div aria-hidden="true" className="hidden space-y-3 xl:block">
            {[0, 1, 2, 3].map((step) => (
              <div key={step} className="flex items-center gap-3 py-1">
                <span className="bg-surface-raised/70 block size-[1.875rem] shrink-0 rounded-full" />
                <SkeletonLine className="h-3.5 w-24" />
              </div>
            ))}
          </div>
          <div className="min-w-0 space-y-5">
          <span className="sr-only">Loading the trade form…</span>

          {/* ── where it belongs ── */}
          <div className={TRADE_FORM_CARD}><SkeletonSection legend="w-28">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-16" />
              <SkeletonField label="w-20" />
            </div>
          </SkeletonSection></div>

          {/* ── what was traded ── */}
          <div className={TRADE_FORM_CARD}><SkeletonSection legend="w-28">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-14" />
              <SkeletonField label="w-20" />
            </div>
          </SkeletonSection></div>

          {/* ── how it went ── */}
          <div className={TRADE_FORM_CARD}><SkeletonSection legend="w-24">
            <div className="grid gap-6 sm:grid-cols-2">
              <SkeletonField label="w-24" />
              <SkeletonField label="w-16" />
            </div>
            <SkeletonLine className="mt-6 h-11 w-full rounded-xl" />
          </SkeletonSection></div>

          <SkeletonActions />
          </div>
        </div>
      </div>
    </AppPage>
  );
}
