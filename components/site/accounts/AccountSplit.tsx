"use client";

import { useState } from "react";

import { Window } from "@/components/site/Window";

/**
 * Accounts: the one number a blended journal hands you, and the three it is made of.
 * The switch moves between them; the figures slide and fade rather than jump, so the
 * total is visibly the three put together. Illustrative figures.
 */
const PARTS = [
  {
    name: "Personal",
    kind: "Your own capital",
    value: "+$1,240.50",
    note: "Yours. Real money, made at your broker.",
  },
  {
    name: "MAX50",
    kind: "Evaluation",
    value: "+$2,950.00",
    note: "Not earnings. It proves you can pass the firm's rules.",
  },
  {
    name: "Funded 50K",
    kind: "Funded",
    value: "+$680.00",
    note: "The firm's capital, under its rules, with its own payouts.",
  },
];

export function AccountSplit() {
  const [apart, setApart] = useState(false);

  return (
    <Window title="Accounts / This month">
      <div className="s-split p-5 sm:p-6" data-apart={apart}>
        <div role="group" aria-label="How to read this month" className="flex flex-wrap gap-2">
          <button type="button" className="s-chip" aria-pressed={!apart} onClick={() => setApart(false)}>
            All accounts together
          </button>
          <button type="button" className="s-chip" aria-pressed={apart} onClick={() => setApart(true)}>
            Each account on its own
          </button>
        </div>

        <div className="s-split__stage mt-6">
          {/* Together: one figure that means nothing on its own. */}
          <div className="s-split__together" aria-hidden={apart}>
            <p className="s-small">All accounts, this month</p>
            <p className="s-num mt-2 text-[clamp(2.5rem,5vw,3.5rem)] leading-none font-medium tracking-[-0.04em]">
              +$4,870.50
            </p>
            <p className="s-small mt-4 max-w-[26rem]">
              Part of this is your money, part is a test you passed, and part belongs to a firm.
              Added together, it is none of them.
            </p>
          </div>

          {/* Apart: the same month, one kind of money at a time. */}
          <ul className="s-split__apart" aria-hidden={!apart}>
            {PARTS.map((part, i) => (
              <li key={part.name} className="s-split__part" style={{ "--i": i } as React.CSSProperties}>
                <div className="flex items-baseline justify-between gap-4">
                  <span>
                    <span className="block text-[0.9375rem] font-medium">{part.name}</span>
                    <span className="s-small block">{part.kind}</span>
                  </span>
                  <span className="s-num text-[1.375rem] font-medium tracking-[-0.02em] text-[var(--s-emerald)]">
                    {part.value}
                  </span>
                </div>
                <p className="s-small mt-2">{part.note}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Window>
  );
}
