import { quantityUnitFor } from "@/lib/trading/execution-language";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { ArrowUpRight, BarChart3, Database, FileText, Layers, type LucideIcon } from "lucide-react";
import { glass } from "@/components/app/trades/glass";

import { CAPITAL_KIND_LABELS } from "@/lib/trading/accounts";
import type { TradeOverviewView } from "@/lib/trading/trades-presentation";
import {
  AmountFigure, FactList, PnlFigure,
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

export function TradeOverview({ view }: { view: TradeOverviewView }) {
  const open = view.status === "open";
  const held = heldText(view.openedAt, view.closedAt);
  const tz = view.account.timezone;
  const instrumentFacts = Object.entries(view.instrument)
    .filter(([key]) => key !== "market")
    .filter(([key, value]) => key !== "settlementCurrency" || value !== view.account.currency)
    .map(([key, value]) => ({ label: labelFor(key), value: instrumentValue(value) }));

  const tradeFacts: { label: string; value: React.ReactNode; hint?: string }[] = [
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

  const sizeOpened = `${quantityText(view.openedQuantity)} ${quantityUnitFor(view.openedQuantity, view.quantityUnit)}`;
  const sizeLeft = `${quantityText(view.remainingQuantity)} ${quantityUnitFor(view.remainingQuantity, view.quantityUnit)}`;
  const long = view.direction === "long";

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] xl:gap-5 2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      <div className="space-y-4 xl:space-y-5">
        {/* The trade told in order: in, the time held, out. */}
        <Card icon={Layers} title="Position">
          <ol className="relative">
            <TimelineStep
              tone={long ? "accent" : "error"}
              title={`Opened ${long ? "long" : "short"}`}
              time={instantText(view.openedAt, tz)}
              figure={priceText(view.entryBasis, view.market)}
              figureNote="Entry basis, weighted"
            />
            <li aria-hidden={held ? undefined : true} className="border-line-strong ml-[0.4375rem] border-l border-dashed py-3 pl-6">
              <span className="text-muted bg-surface-raised/60 inline-flex h-7 items-center rounded-full px-3 text-[0.75rem] tabular-nums shadow-[0_0_0_1px_var(--color-line)]">
                {held ? `Held ${held}` : open ? "Still open" : "Held time not recorded"}
              </span>
            </li>
            <TimelineStep
              tone={open ? "open" : "text"}
              title={open ? "Exit" : "Closed"}
              time={view.closedAt ? instantText(view.closedAt, tz) : null}
              figure={view.exitBasis === null ? null : priceText(view.exitBasis, view.market)}
              figureNote={view.exitBasis === null ? "No exits yet" : "Exit average"}
            />
          </ol>
          <dl className="border-line mt-5 grid grid-cols-2 gap-x-6 border-t pt-4">
            <div className="min-w-0">
              <dt className="text-faint text-[0.75rem] leading-none">Total opened</dt>
              <dd className="text-text mt-2 text-[0.9375rem] leading-tight font-semibold tabular-nums">{sizeOpened}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-faint text-[0.75rem] leading-none">{open ? "Current size" : "Remaining"}</dt>
              <dd className="text-text mt-2 text-[0.9375rem] leading-tight font-semibold tabular-nums">{sizeLeft}</dd>
            </div>
          </dl>
        </Card>

        {/* The trade's context as small tiles, read at a glance rather than down a list. */}
        <Card icon={FileText} title="Trade">
          <dl className="grid grid-cols-2 gap-3">
            {tradeFacts.map((fact) => (
              <div key={fact.label} className={cn("bg-bg/30 min-w-0 rounded-xl px-4 py-3.5 shadow-[0_0_0_1px_var(--color-line)]", fact.label === "Setup" && "col-span-2")}>
                <dt className="text-faint text-[0.75rem] leading-none">{fact.label}</dt>
                <dd className={cn("text-text mt-2 min-w-0 text-small font-medium tabular-nums [overflow-wrap:anywhere]", fact.label === "Setup" && "[&>span]:!items-start")}>{fact.value}</dd>
                {fact.hint ? <p className="text-faint mt-1 text-[0.75rem]">{fact.hint}</p> : null}
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <div className="space-y-4 xl:space-y-5">
        {/* A statement: each amount on its own line, the recorded result as the bottom line. */}
        <Card icon={BarChart3} title="Costs and breakdown">
          <dl className="text-small">
            <StatementLine label={open ? "Realized gross to date" : "Gross P&L"}>
              {open && view.exitBasis === null ? <span className="text-faint">No exits yet</span> : <PnlFigure value={view.gross} size="row" />}
            </StatementLine>
            <StatementLine label="Commission"><AmountFigure value={view.commission} /></StatementLine>
            <StatementLine label="Other costs"><AmountFigure value={view.otherCosts} /></StatementLine>
            <StatementLine label="Total costs"><AmountFigure value={view.totalCosts} /></StatementLine>
          </dl>
          <div className="border-line-strong mt-4 flex items-end justify-between gap-4 border-t-2 border-double pt-4">
            <p className="text-muted text-small">{view.resultLabel}</p>
            <PnlFigure value={view.net} size="hero" />
          </div>
          <p className="text-faint mt-4 flex flex-wrap justify-between gap-x-4 gap-y-1 text-[0.75rem]">
            <span>Reported by source</span>
            <PnlFigure value={view.reportedNet} size="row" />
          </p>
          {view.coverage !== COMPLETE_COVERAGE ? <p className="text-faint mt-3 text-small">{view.coverage}</p> : null}
        </Card>

        <Card icon={Database} title="Record">
          <FactList facts={recordFacts} />
        </Card>
        <Link href={view.auditHref} prefetch={false} scroll={false} className="text-muted hover:text-text inline-flex min-h-11 items-center text-small underline underline-offset-4 transition-colors duration-150">
          Financial audit evidence
        </Link>
      </div>
    </div>
  );
}

/** One moment in the trade: a dot on the line, what happened and when, and the price it happened at. */
function TimelineStep({ tone, title, time, figure, figureNote }: { tone: "accent" | "error" | "text" | "open"; title: string; time: string | null; figure: string | null; figureNote: string }) {
  return (
    <li className="flex items-start justify-between gap-4">
      <div className="flex min-w-0 items-start gap-4">
        <span
          aria-hidden="true"
          className={cn(
            "mt-1 size-3.5 shrink-0 rounded-full",
            tone === "accent" && "bg-accent shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-accent)_18%,transparent)]",
            tone === "error" && "bg-error shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-error)_18%,transparent)]",
            tone === "text" && "bg-text",
            tone === "open" && "border-line-strong bg-bg border-2",
          )}
        />
        <div className="min-w-0">
          <p className="text-text text-small font-medium">{title}</p>
          {time ? <p className="text-faint mt-1 text-[0.75rem] tabular-nums">{time}</p> : null}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <p className={cn("text-[clamp(1.25rem,1.8vw,1.625rem)] leading-none font-semibold tracking-[-0.02em] tabular-nums", !figure && "text-faint")}>{figure ?? "—"}</p>
        <p className="text-faint mt-1.5 text-[0.75rem]">{figureNote}</p>
      </div>
    </li>
  );
}

/** A statement line: the label, a dotted leader, the amount. */
function StatementLine({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-3 py-2">
      <dt className="text-muted shrink-0">{label}</dt>
      <span aria-hidden="true" className="border-line-strong min-w-4 flex-1 translate-y-[-0.2rem] border-b border-dotted" />
      <dd className="text-text shrink-0 font-medium tabular-nums">{children}</dd>
    </div>
  );
}

/** A glass card with its title on a lit icon tile, the same family as the Trades summary cards. */
function Card({ icon: Icon, title, children }: { icon: LucideIcon; title: string; children: React.ReactNode }) {
  const id = `overview-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={id} className={cn(glass.tile, "px-5 py-5 sm:px-6 sm:py-6")}>
      <h2 id={id} className="text-muted mb-5 flex items-center gap-2.5 text-small font-medium">
        <span aria-hidden="true" className={cn(glass.mono, "text-accent-ink flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]")}>
          <Icon className="size-4" strokeWidth={1.75} />
        </span>
        {title}
      </h2>
      {children}
    </section>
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
    <span className="inline-flex max-w-full min-w-0 flex-col items-end gap-0.5">
      {link.href ? (
        <Link
          href={link.href}
          prefetch={false}
          className="hover:text-accent-ink focus-visible:outline-accent ease-out-soft -my-2 inline-flex max-w-full min-w-0 items-center gap-1 py-2 rounded-sm font-medium underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-current"
        >
          <span className={cn("min-w-0 [overflow-wrap:anywhere]", !link.frozenName && "text-muted")}>{name}</span>
          <ArrowUpRight className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="sr-only">(open in Playbook)</span>
        </Link>
      ) : (
        <span className={cn("min-w-0 [overflow-wrap:anywhere]", !link.frozenName && "text-muted")}>{name}</span>
      )}
      <span className="text-faint text-[0.75rem] leading-snug">
        Version {link.revision} used for this trade
      </span>
      <span className={cn("text-[0.75rem] leading-snug", link.editedSince || link.state !== "active" ? "text-muted" : "text-faint")}>{note}</span>
    </span>
  );
}
