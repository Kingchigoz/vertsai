"use client";

import { useEffect, useRef, useState } from "react";

import { PRICE } from "@/lib/pricing";

/**
 * What one price brings together (King, 2026-10-14: no other app's price on the site). The four
 * parts of Vertsai named in the section beside it each arrive with a tick, once, as the block
 * comes into view; then the one price, a month. Nothing is compared with anyone.
 *
 * The finished list is the server render, so without JavaScript nothing is hidden.
 */
const PARTS = ["Performance analytics", "Journaling", "Playbooks", "AI-assisted coaching"];

export function PriceCompare() {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"static" | "waiting" | "played">("static");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let frame = 0;
    const hide = setTimeout(() => setState((s) => (s === "static" ? "waiting" : s)), 0);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        // Let the hidden state paint first, or a block already on screen at load would
        // skip straight to finished with nothing to play.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setState("played"));
        });
      },
      { threshold: 0.4 },
    );
    observer.observe(node);
    return () => {
      clearTimeout(hide);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className="s-cmp" data-shown={state}>
      <p className="s-small">Together, in one place</p>
      <ul className="mt-5 grid gap-3">
        {PARTS.map((part, i) => (
          <li key={part} className="s-cmp__row flex items-center gap-3 border-b border-[var(--s-line)] pb-3 text-[0.9375rem]" style={{ "--i": i } as React.CSSProperties}>
            <span className="s-cmp__tick grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_oklab,var(--s-emerald)_15%,transparent)] text-[var(--s-emerald)]" aria-hidden="true">
              <svg viewBox="0 0 16 16" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
            </span>
            {part}
          </li>
        ))}
      </ul>

      <div className="s-cmp__years mt-8 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <p className="text-[0.9375rem] font-medium">Vertsai, your trading development platform</p>
        <p className="sm:text-right">
          <span className="s-num block text-[clamp(2rem,3.5vw,2.5rem)] leading-none font-medium tracking-[-0.03em]">
            {PRICE.symbol}
            {PRICE.amount}
            <span className="s-faint text-[0.9375rem] font-normal tracking-normal"> / {PRICE.period}</span>
          </span>
        </p>
      </div>
    </div>
  );
}
