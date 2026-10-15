"use client";

import { useEffect, useRef, useState } from "react";

import { PRICE } from "@/lib/pricing";

/**
 * About: the monthly bill the founder kept running into, played once as it comes into
 * view. The journal prices the founder paid arrive line by line, each is struck out in red,
 * and Vertsai's one price rises in their place. (King, 2026-10-14: the About bill keeps the
 * other apps' amounts; the Pricing page shows none.)
 *
 * One orchestrated moment, run once (a visitor reads it, they do not replay it). CSS
 * transitions keyed off `data-shown`; reduced motion keeps only the fades (site.css).
 * Without JavaScript the finished bill shows, because `data-shown` starts on the server
 * as "static".
 */

/* Competitors are never named; these are the prices the founder was asked to pay. */
const LINES = [
  { label: "Journal app", amount: "$39" },
  { label: "The upgrade", amount: "$59" },
  { label: "The full version", amount: "More" },
];

export function FounderBill() {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<"static" | "waiting" | "played">("static");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    // Hide only once JavaScript can be trusted to bring it back.
    let frame = 0;
    const hide = setTimeout(() => setShown((s) => (s === "static" ? "waiting" : s)), 0);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        // Let the hidden state paint first, or a block already on screen at load would
        // skip straight to finished with nothing to play.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setShown("played"));
        });
      },
      { threshold: 0.45 },
    );
    observer.observe(node);
    return () => {
      clearTimeout(hide);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return (
    <div ref={ref} className="s-bill" data-shown={shown} aria-label="What I was paying, and Vertsai's price">
      <p className="s-small">What I was paying for, separately, every month</p>

      <ul className="s-bill__lines mt-6">
        {LINES.map((line, i) => (
          <li key={line.label} className="s-bill__line" style={{ "--i": i } as React.CSSProperties}>
            <span>{line.label}</span>
            <span className="s-num">{line.amount}</span>
          </li>
        ))}
      </ul>

      <div className="s-bill__ours">
        <span className="text-[var(--s-text)]">Vertsai, your trading development platform</span>
        <span className="s-num text-[clamp(2.25rem,4vw,3rem)] leading-none font-medium tracking-[-0.04em] text-[var(--s-text)]">
          <span className="align-super text-[0.45em] text-[var(--s-emerald-light)]">{PRICE.symbol}</span>
          {PRICE.amount}
        </span>
      </div>
      <p className="s-bill__ours s-small text-right">a {PRICE.period}</p>
    </div>
  );
}
