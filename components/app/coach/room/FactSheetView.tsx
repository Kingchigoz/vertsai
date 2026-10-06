import { Info } from "lucide-react";

import { cn } from "@/lib/cn";
import type { FactSheet } from "@/lib/coach-room";

import { LocalTime } from "./parts";

/**
 * Vertsai's facts, drawn as Vertsai's: a ledger, labelled as coming from Vertsai and dated
 * to the moment the conversation started. Never in the coach's voice. This is exactly what
 * the coach was given, line for line.
 */
/** Characters a value may have and still sit beside its label; longer, it takes its own line. */
const LINE_SHARE_MAX = 26;

export function FactSheetView({ sheet, at, className }: { sheet: FactSheet; at: string | null; className?: string }) {
  return (
    <div className={className}>
      <p className="text-faint text-[0.75rem]">
        From Vertsai{at ? <LocalTime iso={at} mode="full" prefix=", " /> : null}
      </p>
      <h2 className="mt-1 text-small font-semibold">{sheet.headline}</h2>
      {sheet.gaps.length || sheet.omitted ? (
        <ul className="mt-3 grid gap-1.5">
          {/*
           * Said to the trader exactly as the coach is told it: this sheet is not the whole record. Under
           * the headline, ahead of the figures, because it says how to read every one of them.
           */}
          {sheet.omitted ? (
            <li className="text-muted flex gap-2 text-small leading-snug">
              <Info className="text-faint mt-[3px] size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {`This sheet is incomplete: ${sheet.omitted} ${sheet.omitted === 1 ? "item" : "items"} couldn't be shown.`}
            </li>
          ) : null}
          {sheet.gaps.map((gap) => (
            <li key={gap} className="text-muted flex gap-2 text-small leading-snug">
              <Info className="text-faint mt-[3px] size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {gap}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-5 grid gap-6">
        {sheet.sections.map((section) => (
          <section key={section.title}>
            <h3 className="label text-faint">{section.title}</h3>
            {/*
             * Kept like a statement: the label on the left, the figure set flush right on the same line,
             * so a column of amounts lines up and reads down. A value too long to share a line (a list of
             * mistakes, a sentence about the capital) takes its own line under its label instead of
             * being squeezed into a column and broken mid-phrase.
             */}
            <dl className="mt-2">
              {section.rows.map((row, index) => {
                const own = [...row.value].length > LINE_SHARE_MAX;
                return (
                  <div
                    key={`${row.label}-${index}`}
                    className={cn(
                      "border-line flex border-t py-[0.3125rem] text-small leading-snug",
                      own ? "flex-col gap-0.5" : "items-baseline justify-between gap-x-4",
                    )}
                  >
                    <dt className="text-muted min-w-0">{row.label}</dt>
                    <dd
                      className={cn(
                        "min-w-0 tabular-nums break-words",
                        !own && "max-w-[65%] shrink-0 text-right",
                        row.tone === "gain" && "text-accent in-[[data-theme=light]]:text-accent-deep",
                        row.tone === "loss" && "text-error",
                      )}
                    >
                      {row.value}
                    </dd>
                  </div>
                );
              })}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
