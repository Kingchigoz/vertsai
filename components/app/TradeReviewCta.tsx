"use client";

import { ClipboardCheck } from "lucide-react";

import { cn } from "@/lib/cn";
import { OPEN_TRADE_REVIEW_EVENT, TRADE_REVIEW_ANCHOR } from "@/components/app/TradeReview";

/**
 * The shortcut to the review, at the top of the sidebar.
 *
 * The review panel itself sits near the bottom of the page, under the fills and the
 * screenshots, because that is the order a trader reads a trade in — which also means a
 * trader who opened this page *to* review something has to scroll past everything they
 * already know. This is the way in, and only the way in: there is no second form here,
 * no second route, and nothing it can save.
 *
 * A button rather than a link, because what it does is open something on this page. It
 * names the element it controls, so a screen reader announces the relationship instead
 * of the trader arriving somewhere with no explanation.
 */
export function TradeReviewCta({ reviewed }: { reviewed: boolean }) {
  const go = () => {
    /*
     * Ask first, then scroll. Opening the form is a state change in another component,
     * so the scroll waits a frame for it to paint — otherwise this measures the panel's
     * collapsed height and stops short of where the form ends up.
     */
    if (!reviewed) window.dispatchEvent(new Event(OPEN_TRADE_REVIEW_EVENT));

    requestAnimationFrame(() => {
      const target = document.getElementById(TRADE_REVIEW_ANCHOR);
      if (!target) return;

      // Honoured explicitly rather than left to a stylesheet: a trader who has asked
      // their system for less motion should not be flown down the page.
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
      target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });

      // A reviewed trade opens nothing, so nothing else moves focus. This does.
      if (reviewed) target.focus({ preventScroll: true });
    });
  };

  return (
    /*
     * Accented while the review is outstanding, an ordinary panel once it is not.
     *
     * The card has one job the panels beside it do not: to be noticed by a trader who
     * has not done this yet. Once they have, the same highlight is just an unfinished
     * signal that will not go away — so the reviewed state drops to exactly what a
     * DashPanel is, and the shortcut stays available without asking for anything.
     */
    <section
      aria-labelledby="trade-review-cta-title"
      className={cn(
        "rounded-2xl border p-5",
        reviewed ? "border-line bg-surface" : "border-accent/30 bg-accent/[0.06]",
      )}
    >
      <div className="flex items-center gap-2.5">
        <ClipboardCheck
          className={cn("size-4 shrink-0", reviewed ? "text-faint" : "text-accent")}
          strokeWidth={1.75}
          aria-hidden="true"
        />
        {/* SectionLabel takes no id, so the heading carries it and the label the styling. */}
        <h2 id="trade-review-cta-title" className="label text-muted">
          Trade review
        </h2>
      </div>

      <p className="text-muted mt-3 text-small">
        {reviewed
          ? "You have written up this trade. Read it back, or change what you said."
          : "The numbers show what happened. Your review records how you traded it."}
      </p>

      {/*
        * Tinted rather than filled.
        *
        * The product keeps one emerald gradient per screen, and spending it here made the
        * shortcut louder than the trade's own result — the figure the page exists to
        * show. An accent border over an accent wash is still the only accented control
        * in the column, which is enough to be obvious without competing with the money.
        *
        * The shape, height and focus behaviour are the Button's; only the fill differs,
        * and it is written out rather than passed as a className because cn() is a plain
        * join and two border-colour utilities would be settled by stylesheet order.
        */}
      <button
        type="button"
        onClick={go}
        aria-controls={TRADE_REVIEW_ANCHOR}
        className={cn(
          "mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-full border px-5 text-small font-medium whitespace-nowrap transition-colors duration-150 ease-out-soft",
          reviewed
            ? "border-line-strong text-text hover:border-line-strong hover:bg-surface-raised"
            : "border-accent/40 bg-accent/[0.10] text-accent hover:border-accent/60 hover:bg-accent/[0.16]",
        )}
      >
        {reviewed ? "View review" : "Review this trade"}
      </button>
    </section>
  );
}
