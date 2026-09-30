import Image from "next/image";
import Link from "next/link";
import {
  CalendarRange,
  ChartColumnBig,
  ChartPie,
  Check,
  ChevronDown,
  ClipboardCheck,
  ListOrdered,
  Wallet,
  type LucideIcon,
} from "lucide-react";

import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";
import { AppPage } from "@/components/layout/AppPage";
import { Dropdown } from "@/components/ui/Dropdown";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";
import {
  FINANCE_PERIODS,
  FINANCE_PERIOD_LABELS,
  describePeriod,
  type FinancePeriod,
  type FinancePeriodKey,
} from "@/lib/trading/finance-period";
import mountainDark from "@/public/brand/mountain.png";
import mountainLight from "@/public/brand/mountain-light.png";

import type { FinanceTab } from "@/app/app/finance/finance-context";

import { ActiveTabIntoView } from "./ActiveTabIntoView";
import { FINANCE_SERIES_TOKENS } from "./format";

/* Same reason as the rail: the dev server does not fingerprint, so it asks by path. */
const ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

const TAB_ICONS: Record<FinanceTab, LucideIcon> = {
  overview: ChartColumnBig,
  transactions: ListOrdered,
  payouts: Wallet,
  evaluations: ClipboardCheck,
  allocation: ChartPie,
};

/**
 * The mountain layer, positioned against the nearest `relative isolate` box that spans the
 * full width of the workspace.
 *
 * Drawn by the Finance shell and by Finance's loading boundary with the same geometry,
 * plate and `sizes`, so both ask for the same image. On a cold visit the boundary paints
 * first and starts the download at once; the screen that replaces it then reuses that
 * download, and the mountain never arrives after the header.
 */
export function FinanceMountain({ theme }: { theme: Theme }) {
  const light = theme === "light";
  const plate = ARTWORK_IS_DIRECT ? (light ? "/brand/mountain-light.png" : "/brand/mountain.png") : light ? mountainLight : mountainDark;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[clamp(14rem,16vw,19rem)] overflow-hidden">
      <div
        className="absolute inset-y-0 right-0 w-full md:w-[68%]"
        style={{
          maskImage:
            "linear-gradient(to right, transparent 0%, #000 60%), linear-gradient(to bottom, #000 20%, transparent 92%)",
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, #000 60%), linear-gradient(to bottom, #000 20%, transparent 92%)",
          maskComposite: "intersect",
          WebkitMaskComposite: "source-in",
        }}
      >
        <Image
          src={plate}
          alt=""
          fill
          priority
          unoptimized={ARTWORK_IS_DIRECT}
          sizes="(min-width: 768px) 68vw, 100vw"
          className={cn(
            "object-cover",
            light ? "object-[50%_50%] opacity-60" : "object-[50%_36%] opacity-55 [filter:saturate(0.5)_brightness(0.78)_contrast(1.08)]",
          )}
        />
      </div>
    </div>
  );
}

/**
 * The top of every populated Finance screen.
 *
 * ─── The mountain ──────────────────────────────────────────────────────────────────
 *
 * The rail's own peak, laid across the upper right of the workspace as atmosphere, not as
 * a picture: masked so it dissolves leftward before it reaches the heading and downward
 * before it reaches the first row of figures. Because it fades into transparency rather
 * than into a painted colour, it meets whatever ground the theme has — there is no band
 * underneath it and no rectangle for daylight to expose. Night uses the dusk plate turned
 * down toward the product's teal ground; daylight uses the pale plate, which carries its
 * own soft edges.
 *
 * ─── Geometry that does not move ───────────────────────────────────────────────────
 *
 * The tab row is the same five links in the same places on every screen; only which one
 * is marked changes. Each link carries the selected account and period.
 */
export function FinanceShell({
  theme,
  title,
  description,
  tab,
  tabs,
  accounts,
  account,
  accountHref,
  period,
  periodHref,
  children,
}: {
  theme: Theme;
  title: string;
  description: string;
  tab: FinanceTab;
  tabs: readonly { id: FinanceTab; label: string; href: string }[];
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  accountHref: (next: { account: string }) => string;
  /** Omitted on screens where a period would mean nothing. */
  period?: FinancePeriod;
  periodHref?: (key: FinancePeriodKey) => string;
  children: React.ReactNode;
}) {
  const light = theme === "light";

  return (
    <div className={cn("relative isolate -mx-5 sm:-mx-10", FINANCE_SERIES_TOKENS)}>
      <FinanceMountain theme={theme} />

      <div className="px-5 sm:px-10">
      <AppPage>
        <header className="flex flex-col gap-4 pt-6 lg:flex-row lg:items-start lg:justify-between lg:gap-8 lg:pt-7">
          <div className="min-w-0">
            <p className={light ? "label text-text" : "label text-accent"}>Finance</p>
            <h1 className="text-text mt-2 text-[clamp(1.75rem,2.3vw,2.375rem)] leading-[1.1] font-semibold tracking-[-0.025em]">
              {title}
            </h1>
            <p className="text-muted mt-1.5 max-w-[44rem] text-[0.9375rem] leading-relaxed text-pretty">{description}</p>
          </div>
          <div className="flex w-full flex-col gap-2.5 sm:w-auto sm:flex-row sm:items-center lg:shrink-0 lg:pt-1 [&_button]:text-left">
            <CalendarAccountSelect accounts={accounts} account={account} href={accountHref} />
            {period && periodHref ? <PeriodSelect period={period} href={periodHref} /> : null}
          </div>
        </header>

        <nav aria-label="Finance" className="border-line mt-5 -mx-5 border-b px-5 sm:mx-0 sm:px-0">
          <ActiveTabIntoView />
          <ul className="-mb-px flex gap-1 overflow-x-auto [mask-image:linear-gradient(to_right,#000_92%,transparent)] [scrollbar-width:none] sm:gap-2 sm:[mask-image:none]">
            {tabs.map((item) => {
              const Icon = TAB_ICONS[item.id];
              const active = item.id === tab;
              return (
                <li key={item.id} className="shrink-0">
                  <Link
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "ease-out-soft relative flex h-11 items-center gap-2 rounded-t-lg px-3 text-[0.9375rem] transition-colors duration-150 sm:px-4",
                      "focus-visible:outline-accent focus-visible:outline-2 focus-visible:-outline-offset-2",
                      active ? "text-text font-medium" : "text-muted hover:text-text",
                    )}
                  >
                    <Icon
                      className={cn("size-4 shrink-0", active ? (light ? "text-accent-deep" : "text-accent") : "")}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    {item.label}
                    {active ? (
                      <span aria-hidden="true" className={cn("absolute inset-x-2 bottom-0 h-0.5 rounded-full", light ? "bg-accent-deep" : "bg-accent")} />
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="pt-4 pb-10">{children}</div>
      </AppPage>
      </div>
    </div>
  );
}

function PeriodSelect({ period, href }: { period: FinancePeriod; href: (key: FinancePeriodKey) => string }) {
  return (
    <Dropdown
      className="w-full sm:w-auto"
      label={`Period: ${period.label}. Choose a different period`}
      trigger={
        <>
          <CalendarRange className="text-muted size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          <span className="min-w-0 flex-1 text-left">
            <span className="text-text block truncate text-[0.875rem] leading-tight font-medium">{period.label}</span>
            <span className="text-faint block truncate text-[0.75rem] leading-tight">{describePeriod(period)}</span>
          </span>
          <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />
        </>
      }
      triggerClassName={cn(
        "flex w-full cursor-pointer items-center gap-3 sm:w-60",
        "border-line bg-surface hover:border-line-strong rounded-xl border px-3.5 py-2",
        "ease-out-soft transition-colors duration-150",
        "focus-visible:outline-accent focus-visible:outline-2",
      )}
      panelClassName="border-line bg-surface absolute right-0 z-20 mt-1.5 w-full min-w-[15rem] rounded-xl border p-1 shadow-lg"
    >
      {FINANCE_PERIODS.map((key) => {
        const active = key === period.key;
        return (
          <Link
            key={key}
            href={href(key)}
            data-dismiss
            aria-current={active ? "true" : undefined}
            className={cn(
              "ease-out-soft flex items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-[0.875rem] transition-colors duration-150",
              active ? "bg-selected text-text" : "text-muted hover:bg-surface-raised hover:text-text",
            )}
          >
            {FINANCE_PERIOD_LABELS[key]}
            {active ? <Check className="text-accent size-4 shrink-0" aria-hidden="true" /> : null}
          </Link>
        );
      })}
    </Dropdown>
  );
}

/**
 * A Finance section. One surface, one hairline, a compact header. The header's right-hand
 * slot holds a link or an in-place control, never both.
 */
export function FinancePanel({
  title,
  titleId,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: string;
  titleId?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section aria-labelledby={titleId} className={cn("bg-surface border-line flex min-w-0 flex-col rounded-2xl border", className)}>
      <div className="flex min-h-12 items-center justify-between gap-3 px-4 pt-3.5 sm:px-5">
        <h2 id={titleId} className="text-text min-w-0 text-[1rem] leading-snug font-medium tracking-[-0.01em] text-pretty">
          {title}
        </h2>
        {action ? <div className="text-small shrink-0">{action}</div> : null}
      </div>
      <div className={cn("flex min-h-0 flex-1 flex-col px-4 pt-2 pb-4 sm:px-5", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-muted hover:text-text focus-visible:outline-accent rounded text-[0.8125rem] transition-colors duration-150 focus-visible:outline-2"
    >
      {children}
    </Link>
  );
}

/**
 * A compact figure. Sized so four sit in one row with the dashboard still in view.
 * The label and detail wrap rather than truncate: they name what the money is, so a
 * narrow column may add a line but never hides words. Cards in a row stretch together.
 */
export function FinanceMetric({
  icon: Icon,
  label,
  value,
  tone = "plain",
  detail,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  tone?: "plain" | "gain" | "loss" | "unavailable";
  detail?: React.ReactNode;
}) {
  return (
    <div className="bg-surface border-line flex min-w-0 items-start gap-3 rounded-2xl border px-4 py-3">
      <span className="bg-surface-raised text-muted hidden size-9 shrink-0 items-center justify-center rounded-xl sm:flex">
        <Icon className="size-[1.125rem]" strokeWidth={1.75} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <p className="text-muted text-[0.8125rem] leading-snug text-pretty">{label}</p>
        <p
          className={cn(
            "mt-0.5 truncate text-[1.1875rem] leading-tight font-semibold tracking-[-0.02em] tabular-nums sm:text-[1.375rem]",
            tone === "gain" && "text-(--fin-gain)",
            tone === "loss" && "text-error",
            tone === "plain" && "text-text",
            tone === "unavailable" && "text-faint",
          )}
        >
          {value}
        </p>
        {detail ? <p className="text-faint mt-0.5 text-[0.75rem] leading-snug text-pretty">{detail}</p> : null}
      </div>
    </div>
  );
}

/** A quiet, honest absence inside a panel. Says what would fill it. */
export function PanelEmpty({ title, body, action }: { title: string; body?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-start justify-center gap-1 py-4">
      <p className="text-text text-[0.9375rem]">{title}</p>
      {body ? <p className="text-muted max-w-prose text-[0.8125rem] leading-relaxed">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}
