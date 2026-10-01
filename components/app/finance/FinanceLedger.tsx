import {
  ArrowDownToLine,
  ArrowUpFromLine,
  BadgeCheck,
  ClipboardCheck,
  Database,
  HandCoins,
  Receipt,
  RotateCcw,
  TriangleAlert,
  Undo2,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/cn";
import {
  FINANCE_CATEGORY_LABELS,
  PAYOUT_STATUS_LABELS,
  WITHDRAWAL_STATUS_LABELS,
  type FinanceCategory,
  type FinanceEntry,
} from "@/lib/trading/finance";
import { formatFinanceDate } from "@/lib/trading/finance-period";

import { Badge } from "./FinanceParts";
import { ledgerAmount } from "./format";

export const CATEGORY_ICONS: Record<FinanceCategory, LucideIcon> = {
  evaluation: ClipboardCheck,
  reset: RotateCcw,
  activation: BadgeCheck,
  platform_data: Database,
  software_tools: Wrench,
  other_cost: Receipt,
  payout: Wallet,
  refund: Undo2,
  other_income: HandCoins,
  deposit: ArrowUpFromLine,
  withdrawal: ArrowDownToLine,
};

/**
 * The category as an icon in a tile and a word. Every tile is the same quiet neutral: the
 * amount's own sign and colour already say which way the money moved, and the emerald is
 * kept for the few things on a screen that need it.
 */
export function CategoryMark({ category, withLabel = true, size = "md" }: { category: FinanceCategory; withLabel?: boolean; size?: "sm" | "md" }) {
  const Icon = CATEGORY_ICONS[category];
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-hidden="true"
        className={cn(
          "flex shrink-0 items-center justify-center rounded-lg",
          size === "sm" ? "size-6 rounded-md" : "size-7",
          "bg-surface-raised text-muted",
        )}
      >
        <Icon className="size-3.5" strokeWidth={1.75} />
      </span>
      {withLabel ? <span className="text-muted truncate text-[0.8125rem]">{FINANCE_CATEGORY_LABELS[category]}</span> : null}
    </span>
  );
}

export function AmountText({ entry, currency }: { entry: FinanceEntry; currency: string }) {
  const counted =
    entry.category === "payout" ? entry.payout?.status === "received" : entry.category === "withdrawal" ? entry.withdrawal?.status === "completed" : true;
  return (
    <span
      className={cn(
        "tabular-nums",
        !counted ? "text-faint" : entry.direction === "in" ? "text-(--fin-gain)" : entry.direction === "transfer" ? "text-text" : "text-error",
      )}
    >
      {ledgerAmount(entry.amountMinor, entry.direction, currency)}
    </span>
  );
}

export function PayoutStatusBadge({ entry }: { entry: FinanceEntry }) {
  if (entry.category === "withdrawal" && entry.withdrawal) {
    const status = entry.withdrawal.status;
    return <Badge tone={status === "completed" ? "neutral" : status === "pending" ? "caution" : "muted"}>{WITHDRAWAL_STATUS_LABELS[status]}</Badge>;
  }
  if (entry.category !== "payout" || !entry.payout) return null;
  const status = entry.payout.status;
  return <Badge tone={status === "received" ? "neutral" : status === "pending" ? "caution" : "muted"}>{PAYOUT_STATUS_LABELS[status]}</Badge>;
}

/**
 * A read-only ledger: used where the ledger is shown, not edited. Fixed layout, so the
 * description is the column that gives way and the amount is never clipped.
 */
export function LedgerTable({
  entries,
  currency,
  caption,
  visibleRows,
}: {
  entries: readonly FinanceEntry[];
  currency: string;
  caption: string;
  /**
   * Rows always shown. Rows past it appear only on a tall, wide screen, where the panel has
   * room for them; elsewhere they are hidden rather than pushing the dashboard off the screen.
   */
  visibleRows?: number;
}) {
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[0.8125rem]">
      <caption className="sr-only">{caption}</caption>
      <colgroup>
        <col className="w-[3.75rem]" />
        <col />
        <col className="w-[6.5rem]" />
      </colgroup>
      <thead>
        <tr className="text-faint text-left text-[0.75rem]">
          <th scope="col" className="pb-1.5 font-normal">Date</th>
          <th scope="col" className="pb-1.5 font-normal">Description</th>
          <th scope="col" className="pb-1.5 text-right font-normal">Amount</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry, index) => (
          <tr key={entry.id} className={visibleRows !== undefined && index >= visibleRows ? "hidden min-[1800px]:[@media(min-height:1200px)]:table-row" : undefined}>
            <td className="border-line text-muted border-t py-1.5 whitespace-nowrap tabular-nums">{formatFinanceDate(entry.occurredOn)}</td>
            <td className="border-line border-t py-1.5 pr-2">
              <span className="flex min-w-0 items-center gap-2">
                <CategoryMark category={entry.category} withLabel={false} size="sm" />
                <span className="text-text min-w-0 truncate" title={entry.description}>{entry.description}</span>
                <span className="sr-only">, {FINANCE_CATEGORY_LABELS[entry.category]}</span>
                {entry.payout && entry.payout.status !== "received" ? (
                  <span className="text-faint shrink-0 text-[0.75rem]">{PAYOUT_STATUS_LABELS[entry.payout.status].toLowerCase()}</span>
                ) : entry.withdrawal && entry.withdrawal.status !== "completed" ? (
                  <span className="text-faint shrink-0 text-[0.75rem]">{WITHDRAWAL_STATUS_LABELS[entry.withdrawal.status].toLowerCase()}</span>
                ) : entry.direction === "transfer" && entry.description !== FINANCE_CATEGORY_LABELS[entry.category] ? (
                  /* A deposit and a withdrawal are both unsigned; the word keeps them apart. */
                  <span aria-hidden="true" className="text-faint shrink-0 text-[0.75rem]">{FINANCE_CATEGORY_LABELS[entry.category].toLowerCase()}</span>
                ) : null}
              </span>
            </td>
            <td className="border-line border-t py-1.5 text-right whitespace-nowrap"><AmountText entry={entry} currency={currency} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Records kept out of every figure, said out loud. */
export function ExcludedNotice({ count, currency }: { count: number; currency: string }) {
  return (
    <p role="status" className="border-caution/40 bg-caution/10 text-text mb-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-[0.8125rem]">
      <TriangleAlert className="text-caution mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {count} Finance record{count === 1 ? " is" : "s are"} not in {currency} or could not be read, and {count === 1 ? "is" : "are"} left out of every figure on these pages.
    </p>
  );
}
