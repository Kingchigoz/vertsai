"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";
import { TAB_OFF, TAB_ON } from "@/components/app/trades/TradesStates";

/* The only client piece of the summary band: it toggles which pre-rendered group's cards are
 * shown. Every figure inside `panels[].node` was formatted on the server, and money from
 * different currencies or capital kinds is never on screen together. */

export interface SummaryPanel {
  key: string;
  label: string;
  node: React.ReactNode;
}

export function TradesSummaryShell({
  ariaLabel,
  scopeLine,
  panels,
  initialKey,
}: {
  ariaLabel: string;
  scopeLine: string;
  panels: SummaryPanel[];
  /** The group shown first; the caller picks the one with the most trades. */
  initialKey?: string;
}) {
  const [selected, setSelected] = useState(initialKey ?? panels[0]?.key);
  const current = panels.find((p) => p.key === selected) ?? panels[0];
  return (
    <section aria-label={ariaLabel} className="mt-6">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-faint min-w-0 text-[0.75rem]">
          {scopeLine}
          {panels.length === 1 && current ? ` · ${current.label}` : ""}
        </p>
        {panels.length > 1 ? (
          <div role="group" aria-label="Currency and capital" className="-mx-1 max-w-full overflow-x-auto px-1 [scrollbar-width:none]">
            <div className="bg-surface/60 inline-flex gap-1 rounded-xl p-1 shadow-[0_0_0_1px_var(--color-line)]">
              {panels.map((p) => {
                const on = p.key === current?.key;
                return (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setSelected(p.key)}
                    className={cn(
                      "h-9 shrink-0 rounded-lg px-3.5 text-small whitespace-nowrap transition-[transform,background-color,color,box-shadow] duration-150 active:scale-[0.97] motion-reduce:transition-none motion-reduce:active:scale-100 max-md:h-10",
                      on ? TAB_ON : TAB_OFF,
                    )}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>
      {current?.node}
    </section>
  );
}
