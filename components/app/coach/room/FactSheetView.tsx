import { Info } from "lucide-react";

import { cn } from "@/lib/cn";
import type { FactSheet } from "@/lib/coach-room";

import { LocalTime } from "./parts";

/**
 * Vertsai's facts, drawn as Vertsai's: a ledger, labelled as coming from Vertsai and dated
 * to the moment the conversation started. Never in the coach's voice. This is exactly what
 * the coach was given, line for line.
 */
export function FactSheetView({ sheet, at, className }: { sheet: FactSheet; at: string | null; className?: string }) {
  return (
    <div className={className}>
      <p className="text-faint text-[0.75rem]">
        From Vertsai{at ? <LocalTime iso={at} mode="full" prefix=", " /> : null}
      </p>
      <p className="mt-1 text-small font-semibold">{sheet.headline}</p>
      <div className="mt-4 grid gap-5">
        {sheet.sections.map((section) => (
          <section key={section.title}>
            <h4 className="label text-faint">{section.title}</h4>
            <dl className="mt-2.5 grid gap-y-1.5">
              {section.rows.map((row, index) => (
                <div key={`${row.label}-${index}`} className="grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] gap-x-3 text-small leading-snug">
                  <dt className="text-muted">{row.label}</dt>
                  <dd
                    className={cn(
                      "min-w-0 tabular-nums break-words",
                      row.tone === "gain" && "text-accent in-[[data-theme=light]]:text-accent-deep",
                      row.tone === "loss" && "text-error",
                    )}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      {sheet.gaps.length ? (
        <ul className="mt-5 grid gap-1.5">
          {sheet.gaps.map((gap) => (
            <li key={gap} className="text-muted flex gap-2 text-small leading-snug">
              <Info className="text-faint mt-[3px] size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              {gap}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
