import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { formatPrice, formatQuantity } from "@/lib/trading/formatting";
import { MARKET_SPECS, type Market } from "@/lib/trading/markets";
import { formatMoney, formatPnl } from "@/lib/trading/money";
import type { TradeMoneyView } from "@/lib/trading/trades-presentation";

/*
 * The Trades screens' shared presentation vocabulary.
 *
 * Everything here formats facts the server already decided. Nothing sums, subtracts or
 * infers money: a TradeMoneyView is either known (and printed exactly as its minor units
 * say) or unavailable (and printed as the reason it is unavailable, never as zero).
 */

/* ───────────────────────────────────────────────────────────── formatting ───── */

const UNAVAILABLE_REASON: Record<string, string> = {
  "not-provided": "Not provided",
  partial: "Partly known",
  unresolved: "Unresolved",
  "group-only": "Combined with other trades",
  invalidated: "No longer valid after an edit",
};

/** The short human reason a money fact is unavailable. */
export function unavailableReason(reason: string): string {
  return UNAVAILABLE_REASON[reason] ?? "Unavailable";
}

const BASIS: Record<string, string> = {
  calculated: "Calculated from fills",
  "source-reported": "Reported by the source",
  historical: "Recorded",
  "user-confirmed": "Confirmed by you",
};

export function basisLabel(basis: string): string {
  return BASIS[basis] ?? basis;
}

/** A signed P&L figure, or null when it is not known. */
export function pnlText(value: TradeMoneyView): string | null {
  return value.state === "known" ? formatPnl({ minor: value.amountMinor, currency: value.currency }) : null;
}

/** An unsigned amount (a cost), or null when it is not known. */
export function amountText(value: TradeMoneyView): string | null {
  return value.state === "known" ? formatMoney({ minor: value.amountMinor, currency: value.currency }) : null;
}

/** Semantic financial colour: emerald for gain, red for loss, ink for zero or unknown. */
export function pnlTone(value: TradeMoneyView): string {
  if (value.state !== "known" || value.amountMinor === 0) return "text-text";
  return value.amountMinor > 0 ? "text-accent-ink" : "text-error";
}

export function priceText(value: string, market: Market): string {
  return formatPrice(value, market);
}

export function quantityText(value: string): string {
  return formatQuantity(value);
}

export function marketLabel(market: Market): string {
  return MARKET_SPECS[market].label;
}

/** "Oct 6, 2026" for a YYYY-MM-DD trading day. Read as a calendar date, not an instant. */
export function dayText(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  if (!year || !month || !date) return day;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, date)),
  );
}

/** "Oct 6, 2026, 9:46 AM" in the account's own timezone. */
export function instantText(iso: string, timeZone: string, options: { seconds?: boolean } = {}): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
      ...(options.seconds ? { second: "2-digit" } : {}), timeZone,
    }).format(date);
  } catch {
    return iso;
  }
}

/** "9:46:12 AM" in the account's own timezone. */
export function timeText(iso: string, timeZone: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone }).format(date);
  } catch {
    return iso;
  }
}

/** The timezone's own short name, e.g. "EDT", for column headers. */
export function zoneText(timeZone: string, at: string = new Date().toISOString()): string {
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "short" })
      .formatToParts(new Date(at)).find((p) => p.type === "timeZoneName");
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

/** How long a closed position was held: "45m", "3h 10m", "2d 4h". Elapsed time, not money. */
export function heldText(openedAt: string, closedAt: string | null): string | null {
  if (!closedAt) return null;
  const ms = new Date(closedAt).getTime() - new Date(openedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  const minutes = Math.round(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours}h ${minutes % 60}m` : `${hours}h`;
  const days = Math.floor(hours / 24);
  return hours % 24 ? `${days}d ${hours % 24}h` : `${days}d`;
}

/* ──────────────────────────────────────────────────────────────── atoms ───── */

/** Long / Short. Direction is a fact, not a judgement: neutral ink, emerald/red hairline only. */
export function SideChip({ direction, className }: { direction: "long" | "short"; className?: string }) {
  const long = direction === "long";
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-md border px-2 text-[0.75rem] font-medium tracking-[0.01em]",
        long ? "border-accent/30 bg-accent/[0.08] text-accent-ink" : "border-error/30 bg-error/[0.08] text-error",
        className,
      )}
    >
      {long ? "Long" : "Short"}
    </span>
  );
}

/** Buy / Sell for a single fill. */
export function FillSideChip({ side }: { side: "buy" | "sell" }) {
  const buy = side === "buy";
  return (
    <span
      className={cn(
        "inline-flex h-6 min-w-11 shrink-0 items-center justify-center rounded-md border px-2 text-[0.75rem] font-medium",
        buy ? "border-accent/30 bg-accent/[0.08] text-accent-ink" : "border-error/30 bg-error/[0.08] text-error",
      )}
    >
      {buy ? "Buy" : "Sell"}
    </span>
  );
}

/** Open / Closed. Open is the live state and carries the accent dot; closed is quiet. */
export function StatusChip({ status, className }: { status: "open" | "closed"; className?: string }) {
  const open = status === "open";
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[0.75rem]",
        open ? "border-accent/30 text-text" : "border-line-strong text-muted",
        className,
      )}
    >
      {open ? <span aria-hidden="true" className="bg-accent size-1.5 rounded-full" /> : null}
      {open ? "Open" : "Closed"}
    </span>
  );
}

/** A neutral chip for setup / capital labels. */
export function TagChip({ children, className, title }: { children: React.ReactNode; className?: string; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        /* A block, not a flex box, so a long name truncates with an ellipsis instead of pushing the page wide. */
        "border-line-strong text-muted inline-block h-6 max-w-full min-w-0 truncate rounded-md border px-2 align-middle text-[0.75rem] leading-[1.375rem]",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * A P&L figure. Unknown values say why, in quieter ink, instead of borrowing a zero.
 * `size` is the visual weight; the colour always comes from the sign.
 */
export function PnlFigure({
  value,
  size = "row",
  className,
}: {
  value: TradeMoneyView;
  size?: "row" | "panel" | "hero";
  className?: string;
}) {
  const text = pnlText(value);
  if (text === null) {
    return (
      <span className={cn("text-faint", size === "row" ? "text-small" : "text-body", className)}>
        {value.state === "unavailable" ? unavailableReason(value.reason) : "Unavailable"}
      </span>
    );
  }
  return (
    <span
      className={cn(
        "font-medium tabular-nums",
        pnlTone(value),
        size === "hero" && "text-[clamp(1.75rem,2.6vw,2.25rem)] leading-none font-semibold tracking-[-0.02em]",
        size === "panel" && "text-[1.25rem] leading-tight font-semibold tracking-[-0.01em]",
        className,
      )}
    >
      {text}
    </span>
  );
}

/** An unsigned amount (fees, costs). */
export function AmountFigure({ value, className }: { value: TradeMoneyView; className?: string }) {
  const text = amountText(value);
  if (text === null) {
    return (
      <span className={cn("text-faint", className)}>
        {value.state === "unavailable" ? unavailableReason(value.reason) : "Unavailable"}
      </span>
    );
  }
  return <span className={cn("tabular-nums", className)}>{text}</span>;
}

/**
 * One region of a trade's detail. A ruled header (icon, title, one-line purpose, an
 * optional action) and a body, matching the product's DashPanel rhythm.
 */
export function TradePanel({
  icon: Icon,
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
  labelledBy,
}: {
  icon?: LucideIcon;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  labelledBy?: string;
}) {
  const id = labelledBy ?? `panel-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={cn(glass.tile, className)}>
      <header className="border-line flex flex-wrap items-start justify-between gap-x-4 gap-y-3 border-b px-5 py-4 sm:px-6 sm:py-5">
        <div className="flex min-w-0 items-start gap-3">
          {Icon ? (
            <span className={cn(glass.mono, "text-accent-ink mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]")}>
              <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </span>
          ) : null}
          <div className="min-w-0">
            <h2 id={id} className="text-[0.9375rem] leading-snug font-medium">{title}</h2>
            {description ? <p className="text-muted mt-0.5 text-small">{description}</p> : null}
          </div>
        </div>
        {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
      </header>
      <div className={cn("px-5 py-5 sm:px-6", bodyClassName)}>{children}</div>
    </section>
  );
}

/** A definition list of label/value facts. One hairline between rows, nothing more. */
export function FactList({ facts, className }: { facts: readonly { label: string; value: React.ReactNode; hint?: string }[]; className?: string }) {
  const wide = facts.length > 5;
  return (
    <dl className={cn("divide-line divide-y", wide && "2xl:grid 2xl:grid-cols-2 2xl:gap-x-12 2xl:divide-y-0", className)}>
      {facts.map((fact) => (
        <div key={fact.label} className={cn("flex items-baseline justify-between gap-6 py-2.5 first:pt-0 last:pb-0", wide && "2xl:border-line 2xl:border-b 2xl:last:border-b-0 2xl:py-2.5 2xl:first:pt-2.5 2xl:last:pb-2.5")}>
          <dt className="text-muted shrink-0 text-small">
            {fact.label}
            {fact.hint ? <span className="text-faint block text-[0.75rem]">{fact.hint}</span> : null}
          </dt>
          <dd className="min-w-0 text-right text-small break-words tabular-nums">{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A stable-geometry placeholder bar. Pulses only when motion is allowed. */
export function SkeletonBar({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("bg-surface-raised/70 block rounded-md motion-safe:animate-pulse", className)} />;
}

/** The muted inline dash used for "not applicable" cells. */
export function Dash({ label = "Not applicable" }: { label?: string }) {
  return (
    <span className="text-faint">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
