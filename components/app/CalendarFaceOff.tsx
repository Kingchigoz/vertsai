"use client";

/*
 * Calendar Stats, redesign E: "October against any month" (King approved 2026-10-14; preview
 * `app/app/zz-cal-stats-e`). Two months face each other across a centre spine: the month being
 * compared with on the left, the month on show on the right, each figure with a bar pointing away
 * from the spine. A small green dot marks the better figure ("better" is higher, except average
 * loss, where lower is better; trades a day has no better side). Money rows are green when made
 * and red when lost. A month that could not be read completely is held back, never summarised.
 *
 * Every figure is prepared on the server (faceSide in lib/trading/calendar-stats). The month
 * choices and the arrows are links, so the page stays server-rendered and Back works.
 *
 * Motion: bars grow out of the spine once on arrival (280ms, 30ms stagger, transform only); tiles
 * rise in once. Hover gated to real pointers. Reduced motion: bars appear at size.
 */

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { compareFaceGroups } from "@/lib/trading/calendar-face-groups";
import { formatMoney, formatPnl } from "@/lib/trading/money";

export interface FaceGroupView {
  key?: string;
  label: string;
  netMinor: number | null;
  trades: number;
  won: number;
}

export interface FaceSideView {
  name: string;
  year: number;
  /** Not fully read: held back from the comparison. */
  held: boolean;
  count: number;
  netMinor: number | null;
  days: number;
  green: number | null;
  /** 0 to 1. */
  winRate: number | null;
  profitFactor: number | null;
  /** Won trades and no losing ones: the factor has no value, and says why. */
  noLosses: boolean;
  avgWinMinor: number | null;
  /** A positive magnitude. */
  avgLossMinor: number | null;
  bestMinor: number | null;
  worstMinor: number | null;
  weekdays: FaceGroupView[];
  sides: FaceGroupView[];
  setups: FaceGroupView[];
}

export interface FaceChip {
  key: string;
  short: string;
  long: string;
  year: number;
  href: string;
  on: boolean;
}

const MOTION = `
.fo-bar { transition: transform 280ms cubic-bezier(0.23,1,0.32,1); transition-delay: var(--d, 0ms); }
.fo-in { animation: fo-in 420ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
@keyframes fo-in { from { opacity: 0; transform: translateY(6px); } }
.fo-chip { transition: background-color 150ms ease, color 150ms ease; }
@media (hover: hover) and (pointer: fine) { .fo-row:hover { background-color: color-mix(in oklab, var(--color-text) 3%, transparent); } }
@media (prefers-reduced-motion: reduce) { .fo-bar { transition: none; } .fo-in { animation: none; } }
`;
const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const tone = (n: number) => (n > 0 ? "text-accent-ink" : n < 0 ? "text-error" : "text-muted");

type Row = {
  key?: string;
  label: string;
  left: number | null;
  right: number | null;
  show: (n: number) => string;
  better: "high" | "low" | null;
  isMoney?: boolean;
  leftNote?: string;
  rightNote?: string;
};

export function CalendarFaceOff({
  currency,
  main,
  other,
  chips,
  previousHref,
  nextHref,
}: {
  currency: string;
  /** The month on show (right). */
  main: FaceSideView;
  /** The month it is set against (left). */
  other: FaceSideView | null;
  chips: FaceChip[];
  previousHref: string | null;
  nextHref: string | null;
}) {
  const money = (minor: number) => formatPnl({ minor, currency });
  const plain = (minor: number) => formatMoney({ minor: Math.abs(minor), currency });
  /* A month's name, with its year when it differs from the month it is read beside. */
  const otherName = other ? (other.year === main.year ? other.name : `${other.name} ${other.year}`) : "";
  const crosses = new Set(chips.map((c) => c.year)).size > 1;
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = strip.current;
    const on = el?.querySelector<HTMLElement>("[aria-current='true']");
    if (el && on && el.scrollWidth > el.clientWidth) el.scrollLeft = on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2;
  }, [chips]);
  const held = main.held || Boolean(other?.held);

  return (
    <section className="relative pb-16">
      <style>{MOTION}</style>

      {/* Controls in one bar: the month it is set against (left) and the month on show (right). */}
      <div className="fo-in flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between xl:gap-8">
        <div className="flex min-w-0 items-center gap-3 xl:order-1">
          <p className="text-faint shrink-0 text-[0.8125rem]">Against</p>
          {chips.length ? (
            <div ref={strip} className="relative flex min-w-0 items-center gap-x-3 overflow-x-auto [scrollbar-width:none]" role="group" aria-label="Month to compare against">
              {[...new Set(chips.map((c) => c.year))].map((year) => (
                <div key={year} className="flex shrink-0 items-center gap-1">
                  {crosses ? <span className="text-faint mr-1 text-[0.75rem] tabular-nums">{year}</span> : null}
                  {chips
                    .filter((c) => c.year === year)
                    .map((c) => (
                      <Link
                        key={c.key}
                        href={c.href}
                        scroll={false}
                        aria-current={c.on ? "true" : undefined}
                        aria-label={c.long}
                        className={cn("fo-chip flex h-8 shrink-0 items-center rounded-full px-2.5 text-[0.8125rem] font-medium", c.on ? "bg-text text-bg" : "text-muted hover:text-text hover:bg-text/[0.06]")}
                      >
                        {c.short}
                      </Link>
                    ))}
                </div>
              ))}
            </div>
          ) : (
            <p className="text-faint text-[0.8125rem]">No earlier month with trades yet.</p>
          )}
        </div>
        <div className="order-first flex shrink-0 items-center gap-1 xl:order-2">
          <Arrow href={previousHref} label="Previous month">
            <ChevronLeft className="size-4" aria-hidden="true" />
          </Arrow>
          <p className="text-text w-[10rem] text-center text-[1.0625rem] font-semibold" aria-live="polite">
            {main.name} {main.year}
          </p>
          <Arrow href={nextHref} label="Next month">
            <ChevronRight className="size-4" aria-hidden="true" />
          </Arrow>
        </div>
      </div>

      {/* The face-off: the compared month on the left, the month on show on the right, the difference between. */}
      <div className="mt-2 grid gap-x-8 gap-y-6 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] md:items-end">
        <div className="fo-in order-3 min-w-0 md:order-1">{other ? <Figure s={other} name={otherName} money={money} /> : null}</div>
        <div className="fo-in order-1 md:order-3 md:text-right" style={d(60)}>
          <Figure s={main} name={main.name} money={money} primary />
        </div>
        <div className="fo-in order-2 md:order-2 md:pb-3" style={d(120)}>
          <Difference a={other} b={main} aName={otherName} bName={main.name} plain={plain} held={held} />
        </div>
      </div>

      {held ? (
        <div className={cn(glass.tile, "fo-in mt-8 max-w-3xl p-6 sm:p-8")} style={d(160)}>
          <p className="text-text text-[1.25rem] font-semibold tracking-[-0.01em]">{main.held ? main.name : otherName}&apos;s trades could not all be read.</p>
          <p className="text-muted mt-2 text-[0.9375rem] leading-relaxed [text-wrap:balance]">
            So it is held back from the comparison: part of a month set against a whole one would mislead. Try again in a moment, or compare two other months with the arrows and months above.
          </p>
        </div>
      ) : other ? (
        <Spines a={other} b={main} aName={otherName} bName={main.name} money={money} plain={plain} />
      ) : null}
    </section>
  );
}

function Arrow({ href, label, children }: { href: string | null; label: string; children: React.ReactNode }) {
  const box = "border-line-strong inline-flex size-8 items-center justify-center rounded-full border transition-colors duration-150";
  return href ? (
    <Link href={href} scroll={false} aria-label={label} className={cn(box, "text-muted hover:text-text hover:bg-text/5")}>
      {children}
    </Link>
  ) : (
    <span aria-label={label} aria-disabled="true" role="link" className={cn(box, "text-muted opacity-40")}>
      {children}
    </span>
  );
}

function Figure({ s, name, money, primary }: { s: FaceSideView; name: string; money: (n: number) => string; primary?: boolean }) {
  return (
    <div className={cn("mt-5 min-w-0", primary && "md:text-right")}>
      {primary ? null : <p className="text-text truncate text-[1.0625rem] font-semibold">{name}</p>}
      <p
        className={cn(
          "truncate leading-none font-semibold tracking-[-0.045em] tabular-nums",
          primary ? "text-[clamp(2.5rem,5vw,4rem)]" : "mt-2 text-[clamp(2rem,3.6vw,3rem)] opacity-80",
          s.held || !s.count || s.netMinor === null ? "text-muted" : tone(s.netMinor),
        )}
      >
        {s.held ? "Held back" : !s.count ? "No trades" : s.netMinor === null ? "Unavailable" : money(s.netMinor)}
      </p>
      <p className="text-faint mt-2 text-[0.8125rem] tabular-nums">{s.held ? "Not all trades read" : s.count ? `${plural(s.count, "trade")} over ${plural(s.days, "day")}` : "Nothing traded this month"}</p>
    </div>
  );
}

function Difference({ a, b, aName, bName, plain, held }: { a: FaceSideView | null; b: FaceSideView; aName: string; bName: string; plain: (n: number) => string; held: boolean }) {
  if (!a) return null;
  if (held || !a.count || !b.count || a.netMinor === null || b.netMinor === null) {
    return <p className="text-faint text-center text-[0.8125rem] [text-wrap:balance] md:w-44">{held ? "Nothing to set side by side yet." : `Nothing to set against ${!b.count ? bName : aName} yet.`}</p>;
  }
  const diff = b.netMinor - a.netMinor;
  return (
    <div className="flex flex-col items-start md:w-44 md:items-center md:text-center">
      <span className={cn("rounded-full px-3 py-1 text-[1.0625rem] font-semibold tabular-nums", diff > 0 ? "bg-accent/15 text-accent-ink" : diff < 0 ? "bg-error/15 text-error" : "bg-text/10 text-muted")}>
        {diff === 0 ? "Level" : `${diff > 0 ? "+" : "−"}${plain(diff)}`}
      </span>
      <p className="text-muted mt-2 text-[0.8125rem] leading-snug [text-wrap:balance]">{diff === 0 ? `${bName} matched ${aName}.` : `${bName} made ${plain(diff)} ${diff > 0 ? "more" : "less"} than ${aName}.`}</p>
    </div>
  );
}

/* ── The spines: each tile sets the two months against each other, figure by figure. ── */
function Spines({ a, b, aName, bName, money, plain }: { a: FaceSideView; b: FaceSideView; aName: string; bName: string; money: (n: number) => string; plain: (n: number) => string }) {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const month: Row[] = [
    { label: "Win rate", left: a.winRate, right: b.winRate, show: pct, better: "high" },
    {
      label: "Profit factor",
      left: a.profitFactor,
      right: b.profitFactor,
      show: (n) => n.toFixed(2),
      better: "high",
      leftNote: a.noLosses ? "No losing trades" : undefined,
      rightNote: b.noLosses ? "No losing trades" : undefined,
    },
    { label: "Average win", left: a.avgWinMinor, right: b.avgWinMinor, show: plain, better: "high" },
    { label: "Average loss", left: a.avgLossMinor, right: b.avgLossMinor, show: plain, better: "low" },
    { label: "Best day", left: a.bestMinor, right: b.bestMinor, show: money, better: "high", isMoney: true },
    { label: "Worst day", left: a.worstMinor, right: b.worstMinor, show: money, better: "high", isMoney: true },
    {
      label: "Green days",
      left: a.days && a.green !== null ? a.green / a.days : null,
      right: b.days && b.green !== null ? b.green / b.days : null,
      show: pct,
      better: "high",
      leftNote: a.days && a.green !== null ? `${a.green} of ${a.days}` : undefined,
      rightNote: b.days && b.green !== null ? `${b.green} of ${b.days}` : undefined,
    },
    { label: "Trades a day", left: a.days ? a.count / a.days : null, right: b.days ? b.count / b.days : null, show: (n) => n.toFixed(1), better: null },
  ];
  const groupRows = (la: FaceGroupView[], lb: FaceGroupView[], order?: string[]): Row[] => {
    return compareFaceGroups(la, lb, order).map(({ key, left: ga, right: gb }) => {
      return {
        key,
        label: ga?.label ?? gb?.label ?? key,
        left: ga?.trades ? ga.netMinor : null,
        right: gb?.trades ? gb.netMinor : null,
        show: money,
        better: "high",
        isMoney: true,
        leftNote: ga?.trades ? `${ga.won} of ${ga.trades} won` : undefined,
        rightNote: gb?.trades ? `${gb.won} of ${gb.trades} won` : undefined,
      };
    });
  };
  const weekdays = groupRows(a.weekdays, b.weekdays, ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"]);
  const setups = groupRows(a.setups, b.setups);
  /* Direction words as the rest of Vertsai shows them today (per-market words are noted in 4r). */
  const sides = groupRows(a.sides, b.sides, ["Long", "Short"]);

  return (
    <div className="mt-8 grid items-start gap-4 xl:gap-5 min-[1700px]:grid-cols-2">
      <div className="grid gap-4 xl:gap-5">
        <Spine title="The month" rows={month} aName={aName} bName={bName} delay={160} />
        <Spine title="Long and short" rows={sides} aName={aName} bName={bName} delay={220} />
      </div>
      <div className="grid gap-4 xl:gap-5">
        <Spine title="By weekday" rows={weekdays} aName={aName} bName={bName} delay={280} />
        <Spine title="By setup" rows={setups} aName={aName} bName={bName} delay={340} limit={6} />
      </div>
    </div>
  );
}

function Spine({ title, rows, aName, bName, delay, limit }: { title: string; rows: Row[]; aName: string; bName: string; delay: number; limit?: number }) {
  const [all, setAll] = useState(false);
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGrown(true), 0);
    return () => clearTimeout(timer);
  }, []);
  const shown = limit && !all ? rows.slice(0, limit) : rows;
  const hidden = rows.length - shown.length;
  return (
    <div className={cn(glass.tile, "fo-in overflow-hidden")} style={d(delay)}>
      {/* Heading row doubles as the column key: compared month, title, month on show. */}
      <div className="border-line grid grid-cols-[minmax(0,1fr)_minmax(4.5rem,auto)_minmax(0,1fr)] items-baseline gap-3 border-b px-4 py-3.5 sm:grid-cols-[minmax(0,1fr)_minmax(6rem,auto)_minmax(0,1fr)] sm:px-6">
        <span className="text-faint truncate text-[0.75rem]">{aName}</span>
        <h2 className="text-text text-center text-[0.9375rem] font-semibold whitespace-nowrap">{title}</h2>
        <span className="text-faint truncate text-right text-[0.75rem]">{bName}</span>
      </div>
      {rows.length ? (
        <ul className={cn(!!limit && all && rows.length > 10 && "max-h-[36rem] overflow-y-auto")}>
          {shown.map((r, i) => (
            <SpineRow key={r.key ?? r.label} r={r} grown={grown} i={i} />
          ))}
        </ul>
      ) : (
        <p className="text-faint px-6 py-4 text-[0.8125rem]">Nothing in either month.</p>
      )}
      {limit && rows.length > limit ? (
        <button type="button" onClick={() => setAll((v) => !v)} className="border-line text-muted hover:text-text w-full border-t py-3 text-center text-[0.8125rem] font-medium transition-colors duration-150">
          {all ? "Show fewer" : `Show all ${rows.length} (${hidden} more)`}
        </button>
      ) : null}
    </div>
  );
}

function SpineRow({ r, grown, i }: { r: Row; grown: boolean; i: number }) {
  const max = Math.max(Math.abs(r.left ?? 0), Math.abs(r.right ?? 0)) || 1;
  const both = r.left !== null && r.right !== null;
  const win: "left" | "right" | null = !both || !r.better || r.left === r.right ? null : (r.better === "high" ? r.left! > r.right! : r.left! < r.right!) ? "left" : "right";
  const barTone = (v: number, side: "left" | "right") => (r.isMoney ? (v >= 0 ? "bg-accent" : "bg-error") : win === side ? "bg-accent" : "bg-text/25");
  const cell = (v: number | null, side: "left" | "right", note?: string) => (
    <div className={cn("flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3", side === "left" ? "items-end sm:flex-row-reverse" : "items-start")}>
      <div className={cn("min-w-0 shrink-0", side === "left" ? "text-right" : "text-left")}>
        <span className={cn("inline-flex items-center gap-1.5 text-[0.9375rem] font-semibold whitespace-nowrap tabular-nums", side === "left" && "flex-row-reverse", v === null ? "text-faint font-normal" : r.isMoney ? tone(v) : win === side ? "text-text" : "text-muted")}>
          {v === null ? "None" : r.show(v)}
          {/* The better figure carries a dot. */}
          {win === side ? <span className="bg-accent size-1.5 shrink-0 rounded-full" aria-label="better" /> : null}
        </span>
        {note ? <span className="text-faint block text-[0.6875rem] whitespace-nowrap tabular-nums">{note}</span> : null}
      </div>
      <div className="bg-text/[0.04] h-1.5 w-full min-w-0 overflow-hidden rounded-full sm:h-2 sm:w-auto sm:flex-1" aria-hidden="true">
        {v !== null && v !== 0 ? (
          <span
            className={cn("fo-bar block h-full w-full rounded-full", side === "left" ? "origin-right" : "origin-left", barTone(v, side), win !== side && r.isMoney && "opacity-60")}
            style={{ transform: `scaleX(${grown ? Math.max(0.03, Math.abs(v) / max) : 0})`, ...d(Math.min(i, 8) * 30) }}
          />
        ) : null}
      </div>
    </div>
  );
  return (
    /* Phone: the row's name sits on its own line above the pair, so a long setup name never squeezes the figures. */
    <li className="fo-row border-line grid grid-cols-2 items-center gap-x-6 gap-y-1.5 border-b px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_minmax(6rem,auto)_minmax(0,1fr)] sm:gap-3 sm:px-6">
      <span className="text-muted col-span-2 min-w-0 truncate text-center text-[0.75rem] sm:order-2 sm:col-span-1 sm:max-w-[11rem] sm:text-[0.8125rem]" title={r.label}>
        {r.label}
      </span>
      <div className="min-w-0 sm:order-1">{cell(r.left, "left", r.leftNote)}</div>
      <div className="min-w-0 sm:order-3">{cell(r.right, "right", r.rightNote)}</div>
    </li>
  );
}
