import {financialPnl} from "./FinancialCoverage";
import Link from "next/link";
import { ChartCandlestick, ChevronRight, Info, Star } from "lucide-react";

import { SetupCover } from "@/components/app/SetupCover";
import { formatProfitFactor } from "@/lib/trading/account-analytics";
import { cn } from "@/lib/cn";
import type { SetupPerformanceRead } from "@/lib/firestore/playbook-performance";
import { detailsOf, type Setup } from "@/lib/trading/playbook";
import { boundedTradeCount, SETUP_STATS_CAP } from "@/lib/trading/playbook-stats";
import type { Trade } from "@/lib/trading/trades";

/**
 * The pieces a setup is drawn from, shared by the Playbook's card view, its list view and
 * the setup page, so a figure reads identically wherever it appears.
 */

export const SURFACE = "border-line bg-surface min-w-0 rounded-xl border";

/**
 * The Playbook's one content width, inside the app's AppPage workspace.
 *
 * Every Playbook page (the library, a setup, its form) sits in the same column, so moving
 * between them never shifts the heading. It starts at the workspace's left edge, like every
 * other page, and stops at 150rem rather than drawing rows thousands of pixels long; it is
 * never centred, so a big screen never starts the page in the middle.
 */
export const SECTION_WIDTH = "w-full max-w-[150rem]";

/**
 * Emerald used as text is legible on the dark ground and too pale on white, so in daylight
 * a tag keeps its tinted border and fill and takes ink for its words.
 */
const LIGHT_INK = "in-[[data-environment=depth][data-theme=light]]:text-text";

/* ──────────────────────────────────────────────────────────────── figures ───── */

export interface SetupFigures {
  trades: string;
  winRate: string;
  /** 0 to 1, for the ring; null when nothing has decided yet. */
  winShare: number | null;
  avgTrade: string;
  avgTradeTone: "gain" | "loss" | "plain";
  profitFactor: string;
  netPnl: string;
  netTone: "gain" | "loss" | "plain";
  /** Running result for the trend line, one currency only. */
  curve: number[] | null;
  /** Why the money figures are blank, if they are. */
  moneyNote: string | null;
  /** The same reason, short enough to sit under a card's figures. */
  shortNote: string | null;
}

const DASH = "—";

/**
 * What a card or row shows for a setup.
 *
 * Money appears only when every trade under the setup is in one currency. Trades and win
 * rate are counts, so they span currencies; an average of dollars and euros is not a
 * number Vertsai will print.
 */
export function figuresFor(read: SetupPerformanceRead | undefined): SetupFigures {
  const blank: SetupFigures = {
    trades: DASH,
    winRate: DASH,
    winShare: null,
    avgTrade: DASH,
    avgTradeTone: "plain",
    profitFactor: DASH,
    netPnl: DASH,
    netTone: "plain",
    curve: null,
    moneyNote: null,
    shortNote: null,
  };

  if (!read || read.status === "unavailable") {
    const note = "Performance could not be read right now.";
    return { ...blank, moneyNote: note, shortNote: note };
  }
  if (read.status === "too-many") {
    return {
      ...blank,
      trades: boundedTradeCount(SETUP_STATS_CAP),
      moneyNote: "This setup has more history than the Playbook reads at once, so its figures are withheld rather than shown from part of it.",
      shortNote: `Over ${SETUP_STATS_CAP.toLocaleString("en-US")} trades. Figures withheld rather than shown from part of the history.`,
    };
  }

  const { stats } = read;
  const figures: SetupFigures = {
    ...blank,
    trades: stats.trades.toLocaleString("en-US"),
    winRate: stats.winRate === null ? DASH : `${Math.round(stats.winRate * 100)}%`,
    winShare: stats.winRate,
  };

  if (stats.trades === 0) return figures;

  const one = stats.single;
  if (!one) {
    const note = `Trades in ${stats.currencies.length} currencies. Money is never added across currencies.`;
    return { ...figures, moneyNote: note, shortNote: note };
  }

  return {
    ...figures,
    avgTrade: financialPnl(one.avgTradeMinor,one.currency),
    avgTradeTone: tone(one.avgTradeMinor),
    profitFactor: formatProfitFactor(one.profitFactor),
    netPnl: financialPnl(one.netPnlMinor,one.currency),
    netTone: tone(one.netPnlMinor),
    curve: one.curve.length >= 2 ? one.curve : null,
    ...(one.netPnlMinor===null?{moneyNote:"Individual outcome coverage is incomplete; financial comparisons are unavailable.",shortNote:"Financial outcomes incomplete."}:{}),
  };
}

export function tone(minor: number|null): "gain" | "loss" | "plain" {
  return minor!==null&&minor > 0 ? "gain" : minor!==null&&minor < 0 ? "loss" : "plain";
}

/**
 * A gain is emerald where emerald reads, on the dark ground. In daylight the accent measures
 * 2.2:1 on white, so a gain takes ink, like a good chip's words; its "+" and the red of a
 * loss still tell the two apart.
 */
export function toneText(value: "gain" | "loss" | "plain"): string {
  return value === "gain" ? cn("text-accent", LIGHT_INK) : value === "loss" ? "text-error" : "text-text";
}

/**
 * Why a card's figures are dashes or bounded, in words on the card itself: a tooltip would
 * leave touch and keyboard readers with "1,000+" and four dashes and no reason for either.
 * The figures point at it with aria-describedby.
 */
export function FiguresNote({ id, note, className }: { id: string; note: string; className?: string }) {
  return (
    <p id={id} className={cn("text-faint flex items-start gap-1.5 text-[0.75rem] leading-[1.35]", className)}>
      <Info className="mt-px size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      <span className="min-w-0">{note}</span>
    </p>
  );
}

/* ─────────────────────────────────────────────────────────────────── tags ───── */

/**
 * The few tags a setup is recognised by in a list: its type, then its timeframes, then
 * its best conditions, at most `limit`, with the rest counted rather than wrapped.
 */
export function tagsFor(setup: Setup, limit = 3): { shown: string[]; more: number } {
  const details = detailsOf(setup);
  const all = [
    ...(details.setupType ? [details.setupType] : []),
    ...details.timeframes,
    ...details.bestConditions,
  ];
  return { shown: all.slice(0, limit), more: Math.max(0, all.length - limit) };
}

export function Chip({
  children,
  tone: chipTone = "plain",
  wrap = false,
  capped = false,
  title,
  className,
}: {
  children: React.ReactNode;
  tone?: "plain" | "good" | "avoid" | "status";
  /**
   * For a value that must be read whole on the setup's own page: the chip grows onto a second
   * line instead of cutting the words off. New setup types and tags are at most 20
   * characters, but values saved before those limits can be up to 40, and are shown whole
   * here. Lists of tags on cards and rows keep one line each and count the rest instead.
   */
  wrap?: boolean;
  /** Cut at about 22 characters, for tags in a card or row where one must not take the width. */
  capped?: boolean;
  /** The full text, when the chip may be cut short. */
  title?: string;
  className?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex items-center rounded-full border px-2.5 text-[0.75rem]",
        wrap ? "min-h-6 max-w-full py-1 leading-snug break-words" : "h-6 truncate leading-none whitespace-nowrap",
        !wrap && (capped ? "max-w-[min(100%,10.5rem)]" : "max-w-full"),
        chipTone === "good" && cn("border-accent/40 bg-accent/[0.08] text-accent", LIGHT_INK),
        chipTone === "avoid" && cn("border-error/40 bg-error/[0.08] text-error", LIGHT_INK),
        chipTone === "status" && "border-line-strong text-faint",
        chipTone === "plain" && "border-line-strong bg-surface-raised/60 text-muted",
        className,
      )}
    >
      {/* An ellipsis only draws on a block of text, not on the flex chip around it. */}
      {wrap ? children : <span className="min-w-0 truncate">{children}</span>}
    </span>
  );
}

export function SetupTags({ setup, limit = 3 }: { setup: Setup; limit?: number }) {
  const { shown, more } = tagsFor(setup, limit);
  if (shown.length === 0) return null;

  /*
   * Capped, so one long label (a setup type saved before types were kept short) is cut with
   * an ellipsis and its full text on hover, instead of taking a whole card row.
   */
  const chip = (tag: string) => (
    <Chip key={tag} capped title={tag.length > 18 ? tag : undefined}>
      {tag}
    </Chip>
  );
  const last = shown[shown.length - 1]!;

  return (
    <span className="flex min-w-0 flex-wrap gap-1.5">
      {shown.slice(0, -1).map(chip)}
      {/*
        * The count travels with the last tag it follows: the two wrap together, so "+2" never
        * starts a line on its own.
        */}
      <span className="flex max-w-full min-w-0 gap-1.5">
        {chip(last)}
        {more > 0 ? (
          <Chip className="shrink-0" title={`${more} more`}>
            +{more}
          </Chip>
        ) : null}
      </span>
    </span>
  );
}

/* ────────────────────────────────────────────────────────────────── cover ───── */

/**
 * The setup's chart, or an honest blank where it has none. Never a drawn stand-in, and
 * never a broken-image symbol: nothing failed to load, the trader simply has not added one.
 */
export function SetupThumb({
  url,
  name,
  className,
  compact = false,
  priority = false,
}: {
  url: string | null;
  name: string;
  className?: string;
  compact?: boolean;
  /** In the first visible row: fetched straight away instead of when scrolled near. */
  priority?: boolean;
}) {
  if (url) {
    return (
      /*
       * The screenshot fills the frame (object-cover), so the ground only shows while it loads:
       * a soft surface, not the near-black letterbox the full view uses, which in daylight
       * read as a broken image.
       */
      <span className={cn("bg-surface-raised block overflow-hidden", className)}>
        <SetupCover src={url} alt={`Screenshot of ${name}`} priority={priority} className="h-full w-full object-cover" />
      </span>
    );
  }
  return (
    <span
      className={cn(
        "bg-surface-raised/50 text-faint flex flex-col items-center justify-center gap-1.5",
        /*
         * In a narrow card the star and menu reach the middle of the band, so the words move
         * to its lower left, clear of them.
         */
        "@max-[15rem]:flex-row @max-[15rem]:items-end @max-[15rem]:justify-start @max-[15rem]:px-3 @max-[15rem]:pb-2.5",
        className,
      )}
    >
      <ChartCandlestick className="size-4" strokeWidth={1.5} aria-hidden="true" />
      {compact ? null : <span className="text-[0.75rem] leading-none">No screenshot yet</span>}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────────── star ───── */

export function FavoriteButton({
  setupId,
  favorite,
  name,
  action,
  className,
  shape = "square",
}: {
  setupId: string;
  favorite: boolean;
  name: string;
  action: (formData: FormData) => Promise<void>;
  className?: string;
  /** "pill" when it sits beside a pill button, so the pair reads as one set. */
  shape?: "square" | "pill";
}) {
  return (
    <form action={action} className={className}>
      <input type="hidden" name="setupId" value={setupId} />
      <input type="hidden" name="favorite" value={favorite ? "0" : "1"} />
      <button
        type="submit"
        aria-pressed={favorite}
        aria-label={favorite ? `Unstar ${name}` : `Star ${name}`}
        title={favorite ? "Starred. Starred setups stay at the top." : "Star to keep it at the top"}
        className={cn(
          "flex items-center justify-center transition-colors duration-150 active:translate-y-px",
          shape === "pill" ? "border-line-strong hover:bg-surface-raised size-10 rounded-full border" : "size-9 rounded-lg max-sm:size-11",
          favorite ? "text-caution" : "text-faint hover:text-text",
        )}
      >
        <Star className="size-4" strokeWidth={1.75} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
      </button>
    </form>
  );
}

/* ──────────────────────────────────────────────────────────── example trades ───── */

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * The trades filed under a setup, newest first: real records, linked to themselves.
 *
 * Win or loss is read from the canonical net result of a closed trade. The result is in
 * that trade's own currency, and there is no R: Vertsai does not record a trade's planned
 * risk, so a multiple of it would be invented.
 */
export function ExampleTrades({
  trades,
  thumbnails,
  total,
}: {
  trades: readonly Trade[];
  thumbnails: ReadonlyMap<string, string>;
  /** Every trade filed under the setup, when more exist than are listed. */
  total?: number;
}) {
  if (trades.length === 0) {
    return (
      <div className="border-line flex flex-1 flex-col items-center justify-center rounded-lg border border-dashed px-5 py-6 text-center">
        <p className="text-body">No example trades yet</p>
        <p className="text-muted mx-auto mt-1.5 max-w-[26ch] text-small">Trades you file under this setup appear here.</p>
      </div>
    );
  }

  /* A column of blanks would read as failed images, so thumbnails appear only when a trade has one. */
  const withThumbs = trades.some((trade) => thumbnails.has(trade.id));

  return (
    <div>
      <ul className="divide-line -my-1 divide-y">
        {trades.map((trade) => {
          const result = trade.status !== "closed" ? "Open" : trade.netPnlMinor===null?"Unavailable":trade.netPnlMinor > 0 ? "Win" : trade.netPnlMinor < 0 ? "Loss" : "Flat";
          const thumb = thumbnails.get(trade.id) ?? null;
          return (
            <li key={trade.id}>
              <Link
                href={`/app/trades/${trade.id}`}
                className="group hover:bg-surface-raised/50 -mx-2 flex items-center gap-3.5 rounded-lg px-2 py-2.5 transition-colors duration-150"
              >
                {withThumbs ? (
                  <SetupThumb url={thumb} name={trade.symbol} compact className="border-line h-14 w-20 shrink-0 overflow-hidden rounded-md border" />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small">
                    {DAY.format(new Date(`${trade.tradingDay}T00:00:00Z`))}
                    <span className="text-faint"> · {trade.symbol}</span>
                  </span>
                  <span className="mt-1.5 block">
                    <Chip tone={result === "Win" ? "good" : result === "Loss" ? "avoid" : "status"}>{result}</Chip>
                  </span>
                </span>
                <span className={cn("shrink-0 text-body font-semibold tabular-nums", toneText(tone(trade.netPnlMinor)))}>
                  {financialPnl(trade.netPnlMinor,trade.currency)}
                </span>
                <ChevronRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors duration-150" strokeWidth={1.75} aria-hidden="true" />
              </Link>
            </li>
          );
        })}
      </ul>
      {total !== undefined && total > trades.length ? (
        <p className="text-faint mt-3 text-[0.75rem]">
          The {trades.length} most recent of {total.toLocaleString("en-US")} trades filed under this setup.
        </p>
      ) : null}
    </div>
  );
}
