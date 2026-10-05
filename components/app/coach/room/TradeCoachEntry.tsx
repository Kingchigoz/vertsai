"use client";

import { ArrowRight, LoaderCircle } from "lucide-react";

import { StartForm } from "./StartForm";

/**
 * From a trade, straight into a conversation about it with the trader's coach: the same
 * trade review Coach offers, opened with this trade's facts beside it. Shown only to a
 * trader who has set up their coach.
 */
export function TradeCoachEntry({ tradeId, coachName, portrait }: { tradeId: string; coachName: string; portrait: React.ReactNode }) {
  return (
    <StartForm subject={{ kind: "trade", tradeId }}>
      {({ pending, error }) => (
        <>
          <button
            type="submit"
            disabled={pending}
            className="group border-line bg-surface hover:bg-surface-raised/60 active:bg-surface-raised focus-visible:ring-accent/60 flex w-full items-center gap-3 rounded-2xl border p-4 text-left transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none"
          >
            {portrait}
            <span className="min-w-0 flex-1">
              <span className="block text-small font-semibold">Talk it through with {coachName}</span>
              <span className="text-muted block text-[0.75rem] leading-snug">A coaching conversation about this trade.</span>
            </span>
            {pending ? (
              <LoaderCircle className="text-muted size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <ArrowRight className="text-faint group-hover:text-text size-4 shrink-0 transition-[color,transform] duration-150 group-hover:translate-x-0.5" aria-hidden="true" />
            )}
          </button>
          {error ? <p className="text-error mt-2 text-small">{error}</p> : null}
        </>
      )}
    </StartForm>
  );
}
