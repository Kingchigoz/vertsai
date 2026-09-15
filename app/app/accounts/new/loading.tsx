import Link from "next/link";

import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  SkeletonActions,
  SkeletonCard,
  SkeletonField,
  SkeletonLine,
  SkeletonSection,
} from "@/components/ui/FormSkeleton";

/**
 * Add an account, while it is still arriving.
 *
 * The counterpart to the trade form's, and here for the same two reasons: it gives the
 * route a boundary Next can prefetch down to, and it gives the wait a shape instead of a
 * stall. Add account was already the quicker of the two; this is so the pair behave
 * identically rather than one of them merely being fast enough to get away with it.
 *
 * ─── The one thing this cannot know ────────────────────────────────────────────────
 *
 * A loading segment receives no search params, and this route reads two. `?from=` a
 * passed evaluation retitles the heading, which is a single line either way and so moves
 * nothing. `?next=trade` adds a paragraph explaining that saving returns the trader to
 * their trade — that block is not drawn here, so on that one entry the form settles a
 * paragraph lower when it resolves. Reserving space for it would put a gap on every
 * ordinary visit to pay for the uncommon one, which is the worse trade.
 */
export default function LoadingNewAccount() {
  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link href="/app/accounts" className="hover:text-text transition-colors duration-150">
            Accounts
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">›</span>
          New account
        </SectionLabel>

        <h1 className="mt-5 text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
          Add an account
        </h1>
      </header>

      {/* max-w-2xl to match the form element, so the column does not move. */}
      <div role="status" aria-live="polite" className="max-w-2xl motion-safe:animate-pulse">
        <span className="sr-only">Loading the account form…</span>

        {/* ── what kind of account ── */}
        <SkeletonSection legend="w-24">
          <div className="grid gap-3 sm:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
          {/* The rule-and-indent note the real fieldset keeps below its choices. */}
          <div className="border-line mt-4 border-l-2 py-1 pl-4">
            <SkeletonLine className="h-3 w-full max-w-[22rem]" />
          </div>
        </SkeletonSection>

        {/* ── identity ── */}
        <div className="mt-10 grid gap-6 sm:grid-cols-2">
          <SkeletonField label="w-20" />
          <SkeletonField label="w-24" />
        </div>

        {/* ── markets ── */}
        <SkeletonSection legend="w-28" className="mt-10">
          <div className="grid gap-3 sm:grid-cols-2">
            <SkeletonCard />
            <SkeletonCard />
          </div>
        </SkeletonSection>

        <SkeletonActions />
      </div>
    </div>
  );
}
