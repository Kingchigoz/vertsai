import Link from "next/link";
import { type LucideIcon } from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { cn } from "@/lib/cn";
import type { TradingAccount } from "@/lib/trading/accounts";

import { FINANCE_SERIES_TOKENS } from "./format";
import { RememberAccountKinds } from "./FinanceLoadingShape";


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
  accounts,
  account,
  children,
}: {
  accounts: readonly TradingAccount[];
  account: TradingAccount;
  children: React.ReactNode;
}) {
  /*
   * The approved redesign (King, 2026-10-14) draws the header, tabs and period on each tab
   * (FinanceHeader, from the page's own data), so the shell is only the page's frame, with no
   * mountain, as the approved preview.
   */
  return (
    <div className={FINANCE_SERIES_TOKENS}>
      {/* Lets the next Finance loading skeleton take this account's shape (kinds only, this tab only). */}
      <RememberAccountKinds kinds={Object.fromEntries(accounts.map((a) => [a.id, a.capitalKind]))} current={account.id} />
      <AppPage>
        <div className="pt-6 pb-16">{children}</div>
      </AppPage>
    </div>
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

/* The words are small; the target is not. An invisible margin makes it about 44px tall on touch, without moving the header. */
export function PanelLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      className="text-muted hover:text-text focus-visible:outline-accent relative rounded text-[0.8125rem] transition-colors duration-150 after:absolute after:-inset-x-2 after:-inset-y-3.5 after:content-[''] focus-visible:outline-2"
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
