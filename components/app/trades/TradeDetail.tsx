"use client";

import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Info, Pencil } from "lucide-react";

import { CapitalKindBadge } from "@/components/app/CapitalKindBadge";
import { buttonClassName } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { CapitalKind } from "@/lib/trading/accounts";
import type { Market } from "@/lib/trading/markets";
import type { TradeDetailBaseView, TradeMoneyView } from "@/lib/trading/trades-presentation";
import type { TradeTab } from "@/lib/trades-navigation";
import {
  PnlFigure, SideChip, SkeletonBar, StatusChip, TagChip,
  basisLabel, instantText, marketLabel, unavailableReason,
} from "@/components/app/trades/trades-ui";

/** The stable facts of a trade, shown above every tab. Projected on the server; never computed here. */
export interface TradeIdentityView {
  symbol: string; market: Market; direction: "long" | "short"; status: "open" | "closed";
  tradingDay: string; openedAt: string; closedAt: string | null; timezone: string;
  accountName: string; capitalKind: CapitalKind; currency: string;
  setupName: string | null; result: TradeMoneyView; resultLabel: string; fillCount: number;
  /** "1 trade · 3 fills", built on the server by describeTradeVolume. */
  volume?: string;
  /** Said only when there is more than one fill to be confused about. */
  volumeNote?: string | null;
  /** Open positions only: the recorded remaining size, e.g. "100 of 100 shares open". Server fields only. */
  openSize?: string | null;
  /** The neighbour lookup could not run; Previous and Next are disabled and say why. */
  neighboursUnavailable?: boolean;
}

const TABS: readonly { tab: TradeTab; label: string }[] = [
  { tab: "overview", label: "Overview" },
  { tab: "chart", label: "Chart" },
  { tab: "fills", label: "Fills" },
  { tab: "journal", label: "Journal" },
];

type Navigate = (event: React.MouseEvent<HTMLAnchorElement>, href: string, returning?: boolean) => void;

function Neighbour({ href, direction, onNavigate }: { href: string | null; direction: "previous" | "next"; onNavigate: Navigate }) {
  const previous = direction === "previous";
  const Icon = previous ? ChevronLeft : ChevronRight;
  const longLabel = previous ? "Previous trade" : "Next trade";
  const content = (
    <>
      {previous ? <Icon className="size-4" aria-hidden="true" /> : null}
      <span className="sr-only sm:not-sr-only">{longLabel}</span>
      {previous ? null : <Icon className="size-4" aria-hidden="true" />}
    </>
  );
  const classes = buttonClassName({ variant: "secondary", size: "sm", className: "max-sm:size-11 max-sm:justify-center max-sm:px-0 transition-[color,background-color,transform] active:scale-[0.97] motion-reduce:active:scale-100" });
  if (!href) {
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={longLabel}
        title={previous ? "No previous trade in this list" : "No next trade in this list"}
        className={cn(classes, "cursor-not-allowed opacity-40 hover:bg-transparent")}
      >
        {content}
      </span>
    );
  }
  return (
    <Link href={href} prefetch={false} aria-label={longLabel} onClick={(event) => onNavigate(event, href)} className={classes}>
      {content}
    </Link>
  );
}

export function TradeDetailShell({
  base, tab, identity, pending, onNavigate, children,
}: {
  base: TradeDetailBaseView;
  tab: TradeTab;
  identity: TradeIdentityView;
  pending: boolean;
  onNavigate: Navigate;
  children: React.ReactNode;
}) {
  const closedResult = identity.result;
  const resultNote =
    closedResult.state === "known" ? basisLabel(closedResult.basis) : unavailableReason(closedResult.reason);
  return (
    <div>
      {/* One compact action row and a two-line identity keep the active tab (above all the
          Chart tab's TradingView chart) close to the top of the viewport. */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 lg:pt-6">
        <Link
          data-trades-return
          href={base.returnHref}
          prefetch={false}
          onClick={(event) => onNavigate(event, base.returnHref, true)}
          className="text-muted hover:text-text -ml-2 inline-flex h-11 items-center gap-2 rounded-lg px-2 text-small transition-colors duration-150 ease-out-soft"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Trades
        </Link>
        <div className="flex items-center gap-2">
          <Link
            href={base.editHref}
            prefetch={false}
            aria-label="Edit trade"
            onClick={(event) => onNavigate(event, base.editHref)}
            className={buttonClassName({ variant: "secondary", size: "sm", className: "shrink-0 max-sm:size-11 max-sm:justify-center max-sm:px-0 transition-[color,background-color,transform] active:scale-[0.97] motion-reduce:active:scale-100" })}
          >
            <Pencil className="size-3.5" aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Edit trade</span>
          </Link>
          <span aria-hidden="true" className="bg-line mx-1 hidden h-5 w-px sm:block" />
          <Neighbour href={base.neighbours.previousHref} direction="previous" onNavigate={onNavigate} />
          <Neighbour href={base.neighbours.nextHref} direction="next" onNavigate={onNavigate} />
        </div>
      </div>

      {identity.neighboursUnavailable ? (
        <p role="status" className="text-muted mt-2 flex items-start gap-2 text-small">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Previous and Next could not be loaded just now. Reload the trade to try again; Back to Trades still returns you to your list.
        </p>
      ) : null}
      {base.neighbours.state === "mismatch" ? (
        <p role="status" className="text-muted mt-2 flex items-start gap-2 text-small">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          This trade no longer matches the list you opened it from, so Previous and Next are off. Back to Trades still returns you there.
        </p>
      ) : null}

      <section aria-label="Trade summary" className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-0">
        {/* Below lg the result sits under the identity as one line, so the symbol, chips and
            meta keep the full width instead of wrapping beside a half-width figure. */}
        <div className="min-w-0 lg:pr-10">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-[clamp(1.625rem,2.6vw,2.125rem)] leading-tight font-semibold tracking-[-0.02em] break-words">
              {identity.symbol}
            </h1>
            <div className="flex flex-wrap items-center gap-2">
              <SideChip direction={identity.direction} />
              <StatusChip status={identity.status} />
              {identity.setupName ? <TagChip title="Setup">{identity.setupName}</TagChip> : null}
              <CapitalKindBadge capitalKind={identity.capitalKind} />
            </div>
          </div>
          <p className="text-muted mt-2 text-small">
            {marketLabel(identity.market)}
            <span aria-hidden="true"> · </span>
            Opened {instantText(identity.openedAt, identity.timezone)}
            <span aria-hidden="true"> · </span>
            {identity.accountName}
            {identity.volume ? (
              <>
                <span aria-hidden="true"> · </span>
                <span className="text-faint">{identity.volume}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="border-line lg:border-l lg:pl-10 lg:text-right">
          {identity.status === "open" && identity.openSize ? (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 lg:flex-col lg:items-end lg:gap-1.5">
              <p className="label text-faint">Position</p>
              <p className="text-[clamp(1.5rem,2.2vw,2rem)] leading-none font-semibold tracking-[-0.02em] tabular-nums">{identity.openSize}</p>
              <p className="text-faint flex flex-wrap items-baseline gap-x-2 text-small lg:justify-end">
                <span>Realized to date</span>
                <PnlFigure value={identity.result} size="row" />
                <span>{resultNote}</span>
              </p>
            </div>
          ) : (
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 lg:flex-col lg:items-end lg:gap-1.5">
              <p className="label text-faint">{identity.resultLabel}</p>
              <PnlFigure value={identity.result} size="hero" />
              <p className="text-faint text-small">{resultNote}</p>
            </div>
          )}
        </div>
      </section>

      <div className="relative mt-5">
        <span aria-hidden="true" className="bg-line absolute inset-x-0 bottom-0 h-px" />
        <nav aria-label="Trade sections" className="relative flex overflow-x-auto overflow-y-hidden [scrollbar-width:none]">
          {TABS.map(({ tab: id, label }) => {
            const active = id === tab;
            const href = base.tabHrefs[id];
            return (
              <Link
                key={id}
                href={href}
                prefetch={false}
                scroll={false}
                aria-current={active ? "page" : undefined}
                onClick={(event) => onNavigate(event, href)}
                className={cn(
                  "inline-flex h-11 shrink-0 items-center gap-2 border-b-2 px-4 text-small whitespace-nowrap transition-colors duration-150 ease-out-soft",
                  active ? "border-accent text-text font-medium" : "text-muted hover:text-text border-transparent",
                )}
              >
                {label}
                {id === "fills" ? (
                  <>
                    <span aria-hidden="true" className="text-faint text-[0.75rem] tabular-nums">{identity.fillCount}</span>
                    <span className="sr-only">({identity.fillCount})</span>
                  </>
                ) : null}
              </Link>
            );
          })}
        </nav>
        {pending ? (
          <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 transition-opacity delay-150 duration-150 starting:opacity-0"><span className="bg-accent/60 block h-full motion-safe:animate-pulse" /></span>
        ) : null}
        {pending ? <span role="status" className="sr-only">Loading</span> : null}
      </div>

      <div
        aria-busy={pending}
        inert={pending}
        className={cn("mt-4 transition-opacity duration-150 ease-out-soft lg:mt-5", pending && "opacity-60 delay-150")}
      >
        {children}
      </div>
    </div>
  );
}

/* ───────────────────────────────────────────── tab skeletons (stable geometry) ───── */

function PanelSkeleton({ rows, className }: { rows: number; className?: string }) {
  return (
    <div className={cn("bg-surface border-line rounded-2xl border", className)}>
      <div className="border-line flex items-center gap-3 border-b px-5 py-4 sm:px-6">
        <SkeletonBar className="size-8 rounded-lg" />
        <SkeletonBar className="h-4 w-32" />
      </div>
      <div className="space-y-3.5 px-5 py-4 sm:px-6">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="flex justify-between gap-6">
            <SkeletonBar className="h-4 w-28" />
            <SkeletonBar className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function OverviewSkeleton() {
  return (
    <div aria-hidden="true" className="grid gap-4 lg:grid-cols-12 lg:gap-5">
      <div className="space-y-4 lg:col-span-7 lg:space-y-5">
        <PanelSkeleton rows={5} />
        <PanelSkeleton rows={8} />
      </div>
      <div className="space-y-4 lg:col-span-5 lg:space-y-5">
        <PanelSkeleton rows={7} />
        <PanelSkeleton rows={5} />
      </div>
    </div>
  );
}

export function ChartSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      <SkeletonBar className="bg-surface border-line h-[520px] w-full rounded-2xl border" />
      <div className="flex gap-3">
        <SkeletonBar className="h-24 w-32 rounded-xl" />
        <SkeletonBar className="h-24 w-32 rounded-xl" />
        <SkeletonBar className="h-24 w-32 rounded-xl" />
      </div>
    </div>
  );
}

export function FillsSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      <div className="bg-surface border-line rounded-2xl border">
        <div className="border-line flex items-center gap-3 border-b px-5 py-4 sm:px-6">
          <SkeletonBar className="size-8 rounded-lg" />
          <SkeletonBar className="h-4 w-32" />
        </div>
        <div className="space-y-4 px-5 py-4 sm:px-6">
          {Array.from({ length: 6 }, (_, index) => <SkeletonBar key={index} className="h-5 w-full" />)}
        </div>
      </div>
      <PanelSkeleton rows={4} />
    </div>
  );
}

export function JournalSkeleton() {
  return (
    <div aria-hidden="true" className="space-y-4">
      {Array.from({ length: 4 }, (_, index) => (
        <div key={index} className="bg-surface border-line rounded-2xl border px-5 py-4 sm:px-6">
          <SkeletonBar className="h-4 w-40" />
          <SkeletonBar className="mt-4 h-24 w-full" />
        </div>
      ))}
    </div>
  );
}

/** The whole shell as a placeholder, for the route's loading state. */
export function TradeDetailSkeleton() {
  return (
    <div aria-busy="true">
      <span role="status" className="sr-only">Loading trade</span>
      <div aria-hidden="true">
        <div className="flex items-center justify-between pt-4 lg:pt-6">
          <SkeletonBar className="h-6 w-32" />
          <div className="flex gap-2">
            <SkeletonBar className="size-11 rounded-full sm:h-8 sm:w-24" />
            <SkeletonBar className="size-11 rounded-full sm:h-8 sm:w-28" />
            <SkeletonBar className="size-11 rounded-full sm:h-8 sm:w-24" />
          </div>
        </div>
        <div className="mt-3 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-0">
          <div className="lg:pr-10">
            <div className="flex flex-wrap items-center gap-3">
              <SkeletonBar className="h-9 w-40" />
              <SkeletonBar className="h-6 w-14" />
              <SkeletonBar className="h-6 w-16" />
              <SkeletonBar className="h-6 w-20" />
            </div>
            <SkeletonBar className="mt-2 h-4 w-96 max-w-full" />
          </div>
          <div className="space-y-1.5 lg:flex lg:flex-col lg:items-end lg:border-l lg:border-line lg:pl-10">
            <SkeletonBar className="h-3 w-24" />
            <SkeletonBar className="h-9 w-40" />
            <SkeletonBar className="h-4 w-28" />
          </div>
        </div>
        <div className="border-line mt-5 flex border-b">
          {TABS.map(({ tab }) => (
            <div key={tab} className="flex h-11 items-center px-4"><SkeletonBar className="h-4 w-16" /></div>
          ))}
        </div>
        <div className="mt-4 lg:mt-5"><OverviewSkeleton /></div>
      </div>
    </div>
  );
}
