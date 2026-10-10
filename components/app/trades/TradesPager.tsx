"use client";

import Link from "next/link";
import { useId } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

import { cn } from "@/lib/cn";
import type { TradePageView } from "@/lib/trading/trades-presentation";
import { rawFilterParams } from "@/components/app/trades/TradesFilters";
import { FIELD_CLASS } from "@/components/app/trades/TradesStates";

const ARROW_CLASS =
  "border-line-strong text-text ease-out-soft inline-flex size-10 items-center justify-center rounded-lg border transition-[color,background-color,transform] duration-150 active:scale-[0.97] motion-reduce:active:scale-100 max-md:size-11";

/** The list's footer: how many are shown, rows per page, and Previous / Next. No page numbers. */
export function TradesPager({
  page,
  onApplyFilters,
  onLinkClick,
  count,
  className,
}: {
  page: TradePageView;
  onApplyFilters: (raw: Record<string, string>) => string | null;
  onLinkClick: (event: React.MouseEvent<HTMLAnchorElement>, href: string) => void;
  count?: React.ReactNode;
  className?: string;
}) {
  const sizeId = useId();
  const arrow = (href: string | null, direction: "previous" | "next") => {
    const label = direction === "previous" ? "Previous page" : "Next page";
    const Icon = direction === "previous" ? ChevronLeft : ChevronRight;
    if (!href) {
      return (
        <span aria-disabled="true" aria-label={label} role="link" className={cn(ARROW_CLASS, "cursor-not-allowed opacity-40")}>
          <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </span>
      );
    }
    return (
      <Link href={href} prefetch={false} aria-label={label} onClick={(event) => onLinkClick(event, href)} className={cn(ARROW_CLASS, "hover:bg-surface-raised")}>
        <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
      </Link>
    );
  };

  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3", className)}>
      <div className="text-muted min-h-5 text-small tabular-nums">{count}</div>
      <div className="flex items-center gap-3">
        <label htmlFor={sizeId} className="text-faint text-small">Rows</label>
        <select
          id={sizeId}
          value={page.context.size}
          onChange={(event) => onApplyFilters(rawFilterParams(page.context, { size: event.target.value === "10" ? "" : event.target.value }))}
          className={cn(FIELD_CLASS, "w-20 max-md:h-11")}
        >
          <option value="10">10</option>
          <option value="20">20</option>
          <option value="50">50</option>
        </select>
        <div className="flex items-center gap-2">
          {arrow(page.previousHref, "previous")}
          {arrow(page.nextHref, "next")}
        </div>
      </div>
    </div>
  );
}
