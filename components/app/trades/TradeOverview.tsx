import Link from "next/link";
import { cn } from "@/lib/cn";
import { ArrowUpRight, BarChart3, Database, FileText, Layers } from "lucide-react";

import { CAPITAL_KIND_LABELS } from "@/lib/trading/accounts";
import type { TradeOverviewView } from "@/lib/trading/trades-presentation";
import {
  AmountFigure, FactList, PnlFigure, TradePanel,
  dayText, heldText, instantText, priceText, quantityText,
} from "@/components/app/trades/trades-ui";

const COMPLETE_COVERAGE = "Complete financial coverage.";

const INSTRUMENT_LABELS: Record<string, string> = {
  settlementCurrency: "Settlement currency",
  underlying: "Underlying",
  right: "Right",
  strike: "Strike",
  expiry: "Expiry",
  multiplier: "Multiplier",
  root: "Contract root",
  contractMonth: "Contract month",
  tickSize: "Tick size",
  tickValue: "Tick value",
  base: "Base currency",
  quote: "Quote currency",
  lotSize: "Lot size",
};

function labelFor(key: string): string {
  if (INSTRUMENT_LABELS[key]) return INSTRUMENT_LABELS[key];
  const spaced = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function instrumentValue(value: unknown): string {
  if (typeof value === "string") return value.length ? value.charAt(0).toUpperCase() + value.slice(1) : "None";
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "None";
}

/** Minutes after midnight as a clock time, e.g. 1020 -> "5:00 PM". */
function boundaryText(minutes: number): string {
  if (!Number.isFinite(minutes)) return "Unavailable";
  const hours = Math.floor(minutes / 60) % 24;
  const rest = minutes % 60;
  const suffix = hours >= 12 ? "PM" : "AM";
  const display = hours % 12 === 0 ? 12 : hours % 12;
  return `${display}:${String(rest).padStart(2, "0")} ${suffix}`;
}

function Figure({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-muted text-small">{label}</p>
      <p className="mt-1 text-body">{children}</p>
    </div>
  );
}

export function TradeOverview({ view }: { view: TradeOverviewView }) {
  const open = view.status === "open";
  const unit = (quantity: string) => quantityText(quantity) === "1"
    ? ({ contracts: "contract", shares: "share", lots: "lot" } as Record<string, string>)[view.quantityUnit] ?? view.quantityUnit
    : view.quantityUnit;
  const held = heldText(view.openedAt, view.closedAt);
  const tz = view.account.timezone;
  const instrumentFacts = Object.entries(view.instrument)
    .filter(([key]) => key !== "market")
    .filter(([key, value]) => key !== "settlementCurrency" || value !== view.account.currency)
    .map(([key, value]) => ({ label: labelFor(key), value: instrumentValue(value) }));

  // Direction, fills, account and market already stand in the header above every tab.
  const position = [
    { label: "Total opened", value: `${quantityText(view.openedQuantity)} ${unit(view.openedQuantity)}` },
    { label: open ? "Current size" : "Remaining", value: `${quantityText(view.remainingQuantity)} ${unit(view.remainingQuantity)}` },
    { label: "Entry basis", hint: "Weighted position basis", value: priceText(view.entryBasis, view.market) },
    { label: "Exit average", value: view.exitBasis === null ? <span className="text-faint">No exits yet</span> : priceText(view.exitBasis, view.market) },
    { label: "Opened", value: instantText(view.openedAt, tz) },
    { label: "Closed", value: view.closedAt ? instantText(view.closedAt, tz) : "Still open" },
    ...(held ? [{ label: "Held", value: held }] : []),
  ];

  const tradeFacts = [
    { label: "Capital", value: CAPITAL_KIND_LABELS[view.account.capitalKind] },
    { label: "Currency", value: view.account.currency },
    ...instrumentFacts,
    { label: "Trading day starts", value: boundaryText(view.dayBoundaryMinutes) },
    {
      label: "Trading day",
      hint: view.openTradingDay !== view.tradingDay ? `Opened on ${dayText(view.openTradingDay)}` : undefined,
      value: dayText(view.tradingDay),
    },
    { label: "Setup", value: <SetupFact link={view.setupLink} fallback={view.setup} /> },
  ];

  const recordFacts = [
    { label: "Source", value: view.source === "import" ? "Imported" : "Entered manually" },
    ...(view.importId
      ? [{ label: "Import ID", value: <span className="font-mono text-[0.75rem] break-all">{view.importId}</span> }]
      : []),
    { label: "Fill grouping", value: view.grouping.strategy === "manual" ? "Manual" : "Flat to flat" },
    { label: "Created", value: instantText(view.createdAt, tz) },
    { label: "Last edited", value: instantText(view.updatedAt, tz) },
  ];

  return (
    <div>
      <div className="grid gap-4 lg:grid-cols-12 lg:gap-5">
        <div className="space-y-4 lg:col-span-7 lg:space-y-5">
          <TradePanel icon={BarChart3} title="Costs and breakdown">
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3">
              {/* An open position has only realized partial exits so far; say so rather than
                  show a bare "Gross P&L $0.00" that reads as the trade's performance. */}
              <Figure label={open ? "Realized gross to date" : "Gross P&L"}>
                {open && view.exitBasis === null ? <span className="text-faint">No exits yet</span> : <PnlFigure value={view.gross} size="row" />}
              </Figure>
              <Figure label="Commission"><AmountFigure value={view.commission} /></Figure>
              <Figure label="Other costs"><AmountFigure value={view.otherCosts} /></Figure>
              <Figure label="Total costs"><AmountFigure value={view.totalCosts} /></Figure>
              <Figure label="Reported by source"><PnlFigure value={view.reportedNet} size="row" /></Figure>
            </div>
            {view.coverage !== COMPLETE_COVERAGE ? <p className="text-faint mt-4 text-small">{view.coverage}</p> : null}
          </TradePanel>
          <TradePanel icon={Layers} title="Position">
            <FactList facts={position} />
          </TradePanel>
        </div>
        <div className="space-y-4 lg:col-span-5 lg:space-y-5">
          <TradePanel icon={FileText} title="Trade">
            <FactList facts={tradeFacts} />
          </TradePanel>
          <TradePanel icon={Database} title="Record">
            <FactList facts={recordFacts} />
          </TradePanel>
        </div>
      </div>
      <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2">
        <Link href={view.auditHref} prefetch={false} scroll={false} className="text-muted hover:text-text inline-flex min-h-11 items-center text-small underline underline-offset-4 transition-colors duration-150">
          Financial audit evidence
        </Link>
      </div>
    </div>
  );
}

/**
 * The setup this trade was filed under, as the version it used. The link opens today's
 * Playbook setup; when that setup has been edited, archived or removed since, a quiet note
 * says so. That is ordinary history, never an error.
 */
function SetupFact({ link, fallback }: { link: TradeOverviewView["setupLink"]; fallback: TradeOverviewView["setup"] }) {
  if (!link) {
    return fallback ? <>{fallback.name}</> : <span className="text-faint">None linked</span>;
  }
  const name = link.frozenName ?? "Setup name not recorded";
  // The note describes today's Playbook setup; the line above it describes this trade's version.
  const note =
    link.state === "missing"
      ? "No longer in your Playbook"
      : link.state === "archived"
        ? link.editedSince
          ? `Archived in your Playbook · edited since, now version ${link.currentRevision}`
          : "Archived in your Playbook"
        : link.editedSince
          ? `Edited since · Playbook is on version ${link.currentRevision}`
          : "Current Playbook version";
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      {link.href ? (
        <Link
          href={link.href}
          prefetch={false}
          className="hover:text-accent-ink focus-visible:outline-accent ease-out-soft -my-2 inline-flex items-center gap-1 py-2 rounded-sm font-medium underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-current"
        >
          <span className={link.frozenName ? undefined : "text-muted"}>{name}</span>
          <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">(open in Playbook)</span>
        </Link>
      ) : (
        <span className={link.frozenName ? undefined : "text-muted"}>{name}</span>
      )}
      <span className="text-faint text-[0.75rem] leading-snug">
        Version {link.revision} used for this trade
      </span>
      <span className={cn("text-[0.75rem] leading-snug", link.editedSince || link.state !== "active" ? "text-muted" : "text-faint")}>{note}</span>
    </span>
  );
}
