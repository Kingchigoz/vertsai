import Link from "next/link";
import { ArrowRight, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/cn";

/**
 * One region of the Home dashboard.
 *
 * Every panel is built the same way — a ruled header carrying an icon, a name and an
 * optional way out, then a body. Repeating it exactly is what makes seven regions read
 * as one instrument rather than seven widgets that happened to land on the same page.
 *
 * The header rule is what separates this from the marketing site's cards: a dashboard
 * is scanned, not read, and a named header lets the eye find a region without parsing
 * its contents.
 */
/**
 * How large the secondary text inside a panel is.
 *
 * Home was reviewed and approved at the smaller size, so that stays the default and
 * nothing there moves. The account overview asks for the larger one, where the same
 * labels are read rather than glanced at. One component, two densities — better than
 * two components that drift apart.
 */
export type PanelTextSize = "small" | "body";

const SECONDARY: Record<PanelTextSize, string> = {
  small: "text-small",
  body: "text-body",
};

export function DashPanel({
  icon: Icon,
  title,
  action,
  headerAction,
  tone = "surface",
  textSize = "small",
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  /** Always a route that exists. No dead affordances. */
  action?: { label: string; href: string };
  /**
   * A control in the header rule, for a panel whose action happens in place rather than
   * somewhere else. Sits in the same slot as `action`, so a panel offers one or the
   * other and the header keeps its single shape.
   */
  headerAction?: React.ReactNode;
  /**
   * `deep` cuts the panel into the page instead of lifting it off, and is reserved for
   * the one region that leads the screen. Seven identical surfaces read as a template;
   * one of them being materially different is what gives the grid a subject.
   */
  tone?: "surface" | "deep";
  /** Secondary text size. Defaults to the size Home was approved at. */
  textSize?: PanelTextSize;
  children: React.ReactNode;
  className?: string;
}) {
  const deep = tone === "deep";

  return (
    <section
      className={cn(
        "relative flex flex-col overflow-hidden rounded-2xl border",
        deep ? "bg-hero-ground border-accent/20" : "bg-surface border-line",
        className,
      )}
    >
      {deep ? (
        <span
          aria-hidden="true"
          className="from-accent/70 to-line absolute inset-x-0 top-0 h-px bg-linear-to-r"
        />
      ) : null}
      <div className="border-line flex items-center gap-3 border-b px-5 py-4 sm:px-6">
        <span
          className={cn(
            "text-accent flex size-8 shrink-0 items-center justify-center rounded-lg",
            deep ? "bg-accent/10 ring-accent/20 ring-1" : "bg-surface-raised",
          )}
        >
          <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </span>

        <h2 className="min-w-0 flex-1 truncate text-[1.0625rem] font-medium tracking-[-0.01em]">
          {title}
        </h2>

        {headerAction ? (
          <span className={cn("shrink-0", SECONDARY[textSize])}>{headerAction}</span>
        ) : action ? (
          <Link
            href={action.href}
            className={cn(
              "text-muted hover:text-accent group inline-flex shrink-0 items-center gap-1.5 transition-colors duration-150",
              SECONDARY[textSize],
            )}
          >
            {action.label}
            <ArrowRight
              className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </Link>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col p-5 sm:p-6">{children}</div>
    </section>
  );
}

/**
 * The body of a region that has nothing in it yet.
 *
 * Vertsai launches with no history, so this is the first impression rather than an
 * edge case. Each one states what the region is for and what will fill it — the
 * dashboard should read as unstarted, never as broken, and never as loading.
 */
export function Unstarted({ title, body }: { title: string; body: string }) {
  return (
    <>
      <p className="text-[1.0625rem] leading-snug">{title}</p>
      <p className="text-muted mt-2.5 max-w-prose text-small">{body}</p>
    </>
  );
}

/**
 * A figure and what it is.
 *
 * The same shape as StatSlot, which is the placeholder it replaces — so a panel that
 * gains a real number does not change size or rhythm when it does. `tone` carries the
 * product's own P&L convention and nothing else: gains take the accent, losses take the
 * ordinary text colour rather than a red this product does not use, and anything that is
 * not a result stays plain.
 */
export function Stat({
  label,
  value,
  tone = "plain",
  textSize = "small",
}: {
  label: string;
  value: string;
  tone?: "plain" | "gain" | "loss";
  textSize?: PanelTextSize;
}) {
  return (
    <div>
      <p
        className={cn(
          "text-[1.75rem] leading-none font-light tabular-nums",
          tone === "gain" ? "text-accent" : "text-text",
        )}
      >
        {value}
      </p>
      <p className={cn("text-faint mt-2.5", SECONDARY[textSize])}>{label}</p>
    </div>
  );
}

/**
 * A slot where a number will go.
 *
 * The label is real and the value is an em dash. Showing the shape of the metric
 * without inventing its value is the honest version of a stat block, and it teaches
 * the reader what this panel will tell them once there is something to tell.
 */
export function StatSlot({
  label,
  textSize = "small",
}: {
  label: string;
  textSize?: PanelTextSize;
}) {
  return (
    <div>
      <p className="text-faint text-[1.75rem] leading-none font-light" aria-hidden="true">
        —
      </p>
      <p className={cn("text-faint mt-2.5", SECONDARY[textSize])}>{label}</p>
    </div>
  );
}
