"use client";

import { Check } from "lucide-react";

import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { TRADE_FORM_FIELDSETS, useTradeDraft, when, type Draft } from "@/components/app/trades/TradeFormPreview";

/**
 * The guided Add / Edit trade: a step rail on the left that ticks each section off as it is
 * filled and jumps to it, and a summary bar pinned under the form that reads the trade back
 * in one line. Both only read the form; nothing here is submitted or worked out.
 */
export const TRADE_FORM_AREA_GUIDED = [
  "grid grid-cols-[minmax(0,1fr)] items-start gap-8 xl:grid-cols-[13rem_minmax(0,52rem)] 2xl:gap-12",
  TRADE_FORM_FIELDSETS,
  "[&_form>fieldset]:scroll-mt-8",
].join(" ");

const STEPS = [
  { title: "Where it belongs", done: (d: Draft) => Boolean(d.account && d.market) },
  { title: "What was traded", done: (d: Draft) => Boolean(d.symbol) },
  {
    title: "How it went",
    done: (d: Draft) =>
      d.detailed ? d.fills.complete : Boolean(d.entry.price && d.size && (d.open || d.exit.price)),
  },
  { title: "Costs", done: () => true, optional: true },
] as const;

export function TradeFormSteps() {
  const { anchor, draft } = useTradeDraft();
  const jump = (index: number) => {
    const fieldsets = anchor.current?.closest("[data-trade-form-area]")?.querySelectorAll("form > fieldset");
    const target = fieldsets?.[index];
    if (!(target instanceof HTMLElement)) return;
    target.scrollIntoView({ behavior: "smooth", block: "start" });
    target.querySelector<HTMLElement>("input:not([type=hidden]),select,textarea,button")?.focus({ preventScroll: true });
  };
  return (
    <div ref={anchor} className="hidden xl:sticky xl:top-8 xl:block">
    <nav aria-label="Trade sections">
      <ol className="relative">
        <span aria-hidden="true" className="bg-line absolute top-4 bottom-4 left-[0.9375rem] w-px" />
        {STEPS.map((step, index) => {
          const done = step.done(draft);
          const optional = "optional" in step && step.optional;
          return (
            <li key={step.title} className="relative">
              <button
                type="button"
                onClick={() => jump(index)}
                className="hover:bg-surface-raised/50 ease-out-soft flex w-full items-center gap-3 rounded-xl py-2.5 pr-2 text-left transition-colors duration-150"
              >
                <span
                  className={cn(
                    "relative z-10 flex size-[1.875rem] shrink-0 items-center justify-center rounded-full text-[0.75rem] font-semibold tabular-nums",
                    done && !optional ? "bg-accent text-bg" : cn(glass.mono, "text-muted"),
                  )}
                >
                  {done && !optional ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /> : index + 1}
                </span>
                <span className="min-w-0">
                  <span className="text-text block text-small leading-tight">{step.title}</span>
                  <span className="text-faint mt-0.5 block text-[0.75rem] leading-tight">
                    {optional ? "Optional" : done ? "Done" : "To fill in"}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
    </div>
  );
}

/** The trade read back in one line, pinned under the form while it is being filled in. */
export function TradeFormSummaryBar() {
  const { anchor, draft } = useTradeDraft();
  const long = draft.detailed ? draft.fills.first !== "sell" : draft.direction !== "short";
  const fills = draft.fills.buys + draft.fills.sells;
  const exit = draft.open ? "still open" : draft.exit.price || null;
  const exitWhen = draft.open ? null : when(draft.exit.date || draft.entry.date, draft.exit.time);
  return (
    <div ref={anchor} className={cn(glass.tile, "sticky bottom-4 z-20 mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-3.5 text-small")}>
      <span className={cn("text-[1.0625rem] font-semibold tracking-[-0.01em]", !draft.symbol && "text-faint")}>{draft.symbol || "Symbol"}</span>
      <span className={cn("inline-flex h-6 items-center rounded-md border px-2 text-[0.75rem] font-medium", long ? "border-accent/30 bg-accent/[0.08] text-accent-ink" : "border-error/30 bg-error/[0.08] text-error")}>
        {long ? "Long" : "Short"}
      </span>
      {draft.detailed ? (
        <span className="text-muted tabular-nums">
          {fills} {fills === 1 ? "fill" : "fills"} · {draft.fills.buys} {draft.fills.buys === 1 ? "buy" : "buys"}, {draft.fills.sells} {draft.fills.sells === 1 ? "sell" : "sells"}
        </span>
      ) : (
        <span className="text-muted flex min-w-0 flex-wrap items-center gap-x-2 tabular-nums">
          {draft.size ? <span className="text-text">{draft.size}{draft.unit ? ` ${draft.unit}` : ""}</span> : null}
          <span>in <span className="text-text">{draft.entry.price || "—"}</span></span>
          <span aria-hidden="true" className={cn("h-px w-5", long ? "bg-accent/60" : "bg-error/60")} />
          <span>out <span className="text-text">{exit ?? "—"}</span></span>
          {exitWhen ? <span className="text-faint">{exitWhen}</span> : null}
        </span>
      )}
      <span className="text-faint ml-auto">Result worked out when you save</span>
    </div>
  );
}
