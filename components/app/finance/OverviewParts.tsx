import Link from "next/link";
import { SectionEntered } from "@/components/app/useSectionEntered";

import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { formatMoney, formatPnl } from "@/lib/trading/money";

/*
 * The pieces of the Finance Overview (approved redesign, King 2026-10-14; preview
 * `app/app/zz-fin-overview`). Plain, server-drawn: every figure comes prepared from the page,
 * which takes them from lib/trading/finance-metrics. Colour only where money moves: green in,
 * red out; a personal account's own capital moving is never green or red.
 */

export type Tone = "in" | "out" | "plain" | "muted";
const toneClass = (tone: Tone) => (tone === "in" ? "text-accent-ink" : tone === "out" ? "text-error" : tone === "muted" ? "text-faint line-through decoration-1" : "text-text");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const dayOf = (on: string) => `${Number(on.slice(8))} ${MONTHS[Number(on.slice(5, 7)) - 1]}`;
export const money = (minor: number, currency: string) => formatMoney({ minor, currency });
export const signed = (minor: number, currency: string) => formatPnl({ minor, currency });
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/* A row that opens its record: the whole row is the link. */
export const ROW_LINK = "fn-row focus-visible:outline-line-strong -mx-2 flex w-[calc(100%+1rem)] items-baseline gap-3 rounded-md px-2 py-2.5 text-[0.8125rem] focus-visible:outline-1 focus-visible:-outline-offset-1";

export function Panel({ title, className, action, children }: { title: string; className?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={cn(glass.tile, "flex min-w-0 flex-col p-5 sm:p-6", className)}>
      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-text text-[1rem] font-semibold tracking-[-0.01em]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function TextLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="text-muted hover:text-text shrink-0 text-[0.8125rem] transition-colors duration-150">
      {children}
    </Link>
  );
}

export function Figure({ label, value, tone }: { label: string; value: string; tone: Tone }) {
  return (
    <div className="min-w-0">
      <p className="text-faint text-[0.75rem]">{label}</p>
      <p className={cn("truncate text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] tabular-nums", toneClass(tone))}>{value}</p>
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-faint text-[0.875rem] leading-relaxed">{children}</p>;
}

export interface MonthBar {
  key: string;
  label: string;
  long: string;
  inMinor: number;
  outMinor: number;
}

/* Each month: what came to the trader above the line, what went out below. Bars rise once (20ms stagger). */
export function MonthChart({ months, currency, personal }: { months: MonthBar[]; currency: string; personal: boolean }) {
  const max = Math.max(1, ...months.map((m) => Math.max(m.inMinor, m.outMinor)));
  if (months.every((m) => !m.inMinor && !m.outMinor)) {
    return (
      <div className="mt-6">
        <Empty>No money moved in this period. Choose a longer period above.</Empty>
      </div>
    );
  }
  return (
    <SectionEntered sectionKey="finance-months" className="mt-6 flex h-48 items-stretch gap-1 sm:gap-1.5" role="img" aria-label="Money in and out by month">
      {months.map((m, i) => (
        <div key={m.key} tabIndex={0} aria-label={`${m.long}: in ${money(m.inMinor, currency)}, out ${money(m.outMinor, currency)}`} className="fn-month focus-visible:ring-accent relative flex min-w-0 flex-1 flex-col rounded-md outline-none focus-visible:ring-2">
          <div className="relative flex flex-1 items-end justify-center">
            {m.inMinor ? <span className={cn("fn-grow block w-[min(70%,1.75rem)] rounded-t-[3px]", personal ? "bg-text/60" : "bg-accent")} style={{ height: `${(m.inMinor / max) * 100}%`, ["--d" as string]: `${i * 20}ms`, ["--o" as string]: "bottom" }} /> : null}
          </div>
          <div className="bg-line-strong h-px" />
          <div className="relative flex flex-1 items-start justify-center">
            {m.outMinor ? <span className={cn("fn-grow block w-[min(70%,1.75rem)] rounded-b-[3px]", personal ? "bg-text/25" : "bg-error/80")} style={{ height: `${(m.outMinor / max) * 100}%`, ["--d" as string]: `${i * 20}ms`, ["--o" as string]: "top" }} /> : null}
          </div>
          <span className="text-faint mt-1.5 truncate text-center text-[0.6875rem]">{m.label}</span>
          <span className={cn("fn-tip bg-surface-raised border-line-strong text-text absolute bottom-full z-20 mb-1 w-max rounded-lg border px-2.5 py-1.5 text-[0.75rem] leading-snug tabular-nums shadow-lg", i > months.length / 2 ? "right-0" : "left-0")}>
            <span className="text-faint block">{m.long}</span>
            <span className="block">In {money(m.inMinor, currency)}</span>
            <span className="block">Out {money(m.outMinor, currency)}</span>
          </span>
        </div>
      ))}
    </SectionEntered>
  );
}

/* Costs by category, largest first. */
export function Categories({ rows, totalMinor, count, currency, empty }: { rows: { key: string; label: string; amountMinor: number }[]; totalMinor: number; count: number; currency: string; empty: string }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <div>
      <p className="text-text text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{money(totalMinor, currency)}</p>
      <p className="text-faint text-[0.75rem]">{plural(count, "cost")}</p>
      <SectionEntered as="ul" sectionKey="finance-categories" className="mt-4 flex flex-col gap-3">
        {rows.map((r) => (
          <li key={r.key}>
            <div className="flex items-baseline justify-between gap-3 text-[0.8125rem]">
              <span className="text-muted min-w-0 truncate">{r.label}</span>
              <span className="text-text shrink-0 tabular-nums">{money(r.amountMinor, currency)}</span>
            </div>
            <div className="bg-text/[0.06] mt-1.5 h-1 overflow-hidden rounded-full">
              <div className="fn-fill bg-error/70 h-full rounded-full" style={{ width: `${(r.amountMinor / (totalMinor || 1)) * 100}%` }} />
            </div>
          </li>
        ))}
      </SectionEntered>
    </div>
  );
}

export interface LedgerRow {
  id: string;
  on: string;
  text: string;
  /** "Pending, not counted", "Rejected", "Cancelled", or "Allocated" / "To allocate". */
  status: { text: string; tone: "caution" | "faint" | "muted" } | null;
  amount: string;
  tone: Tone;
  href: string;
}

export function Rows({ rows, empty, more }: { rows: LedgerRow[]; empty: string; more?: number }) {
  if (!rows.length) return <Empty>{empty}</Empty>;
  return (
    <>
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="border-line border-b last:border-b-0">
            <Link href={r.href} scroll={false} className={ROW_LINK}>
              <span className="text-faint w-12 shrink-0 tabular-nums">{dayOf(r.on)}</span>
              <span className="min-w-0 flex-1">
                {r.text ? (
                  <span className="text-text block truncate" title={r.text}>
                    {r.text}
                  </span>
                ) : null}
                {r.status ? <span className={cn("text-[0.6875rem] whitespace-nowrap", r.status.tone === "caution" ? "text-caution" : r.status.tone === "muted" ? "text-muted" : "text-faint")}>{r.status.text}</span> : null}
              </span>
              <span className={cn("shrink-0 tabular-nums", toneClass(r.tone))}>{r.amount}</span>
            </Link>
          </li>
        ))}
      </ul>
      {more ? <p className="text-faint mt-2 text-[0.75rem]">and {more} more</p> : null}
    </>
  );
}

export interface Part {
  key: string;
  label: string;
  amountMinor: number;
  color: string;
}

export function SplitBar({ parts, thin }: { parts: Part[]; thin?: boolean }) {
  const all = parts.reduce((a, p) => a + p.amountMinor, 0) || 1;
  return (
    <div className={cn("flex gap-0.5 overflow-hidden rounded-full", thin ? "h-1.5" : "h-2.5")} aria-hidden="true">
      {parts.map((p) => (p.amountMinor ? <span key={p.key} className="h-full" style={{ width: `${(p.amountMinor / all) * 100}%`, background: p.color }} /> : null))}
    </div>
  );
}

export function Legend({ parts, currency }: { parts: Part[]; currency: string }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {parts.map((p) =>
        p.amountMinor ? (
          <li key={p.key} className="flex items-center gap-2 text-[0.8125rem]">
            <span className="size-2 shrink-0 rounded-[3px]" style={{ background: p.color }} />
            <span className="text-muted min-w-0 flex-1 truncate" title={p.label}>
              {p.label}
            </span>
            <span className="text-text tabular-nums">{money(p.amountMinor, currency)}</span>
          </li>
        ) : null,
      )}
    </ul>
  );
}

export function AllocationGlance({ waiting, waitingMinor, waitingHref, noun, parts, totalMinor, currency }: { waiting: number; waitingMinor: number; waitingHref: string; noun: "payout" | "withdrawal"; parts: Part[]; totalMinor: number; currency: string }) {
  return (
    <div className="flex flex-col gap-4">
      {waiting ? (
        <Link href={waitingHref} className="border-caution/40 bg-caution/10 text-text hover:bg-caution/15 rounded-lg border px-3 py-2 text-[0.8125rem] transition-colors duration-150">
          {plural(waiting, noun)} to allocate, {money(waitingMinor, currency)}
        </Link>
      ) : null}
      {totalMinor ? (
        <>
          <div>
            <p className="text-text text-[1.375rem] leading-tight font-semibold tracking-[-0.02em] tabular-nums">{money(totalMinor, currency)}</p>
            <p className="text-faint text-[0.75rem]">allocated in this period</p>
          </div>
          <SplitBar parts={parts} />
          <Legend parts={parts} currency={currency} />
        </>
      ) : !waiting ? (
        <Empty>Nothing allocated in this period.</Empty>
      ) : null}
    </div>
  );
}

export interface AttemptCard {
  id: string;
  n: number;
  status: "active" | "passed" | "failed";
  costMinor: number;
  from: string;
  to: string | null;
  href: string;
}

/* The evaluation's attempts as one chain, ending in the account it became. */
export function AttemptChain({ attempts, became, currency }: { attempts: AttemptCard[]; became: string | null; currency: string }) {
  if (!attempts.length) return <Empty>No attempts recorded yet.</Empty>;
  return (
    <ol className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))]">
      {attempts.map((a) => (
        <li key={a.id}>
          <Link href={a.href} scroll={false} className="border-line hover:border-line-strong focus-visible:outline-accent block h-full w-full rounded-xl border p-4 text-left transition-colors duration-150 focus-visible:outline-2">
            <span className="text-faint block text-[0.75rem]">Attempt {a.n}</span>
            <span className={cn("mt-1 block text-[1rem] font-semibold", a.status === "passed" ? "text-accent-ink" : a.status === "failed" ? "text-error" : "text-caution")}>
              {a.status === "passed" ? "Passed" : a.status === "failed" ? "Failed" : "In progress"}
            </span>
            <span className="text-muted mt-2 block text-[0.8125rem] tabular-nums">{money(a.costMinor, currency)}</span>
            <span className="text-faint block text-[0.75rem] tabular-nums">
              {dayOf(a.from)} to {a.to ? dayOf(a.to) : "now"}
            </span>
          </Link>
        </li>
      ))}
      {became ? (
        <li className="border-accent/40 bg-accent/[0.06] rounded-xl border p-4">
          <p className="text-faint text-[0.75rem]">Became</p>
          <p className="text-text mt-1 text-[1rem] font-semibold [overflow-wrap:anywhere]">{became}</p>
          <p className="text-muted mt-2 text-[0.8125rem]">Its costs count toward that account&apos;s break-even.</p>
        </li>
      ) : null}
    </ol>
  );
}
