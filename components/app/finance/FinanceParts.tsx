import { cn } from "@/lib/cn";

import { donutFigure } from "./donut-centre";
import { money, percent, SERIES, SERIES_OTHER } from "./format";

export interface Segment {
  key: string;
  label: string;
  amountMinor: number;
}

/** Colours by position in a fixed order; the sixth and later fold into Other. */
export function colourSegments(segments: readonly Segment[]): (Segment & { color: string })[] {
  if (segments.length <= SERIES.length) return segments.map((s, i) => ({ ...s, color: SERIES[i] }));
  const head = segments.slice(0, SERIES.length - 1).map((s, i) => ({ ...s, color: SERIES[i] }));
  const rest = segments.slice(SERIES.length - 1).reduce((sum, s) => sum + s.amountMinor, 0);
  return [...head, { key: "other", label: "Other", amountMinor: rest, color: SERIES_OTHER }];
}

/**
 * A ring of shares. Every segment is separated by a 2px gap in the surface colour, and the
 * legend beside it names each one with its share and amount, so no share is colour alone.
 */
export function Donut({
  segments,
  size = 128,
  thickness = 14,
  centre,
  caption,
  label,
}: {
  segments: readonly (Segment & { color: string })[];
  size?: number;
  thickness?: number;
  centre: string;
  caption: string;
  label: string;
}) {
  const total = segments.reduce((sum, s) => sum + s.amountMinor, 0);
  const figure = donutFigure(centre, size, thickness);
  const r = (size - thickness) / 2;
  const circumference = 2 * Math.PI * r;
  const gap = segments.filter((s) => s.amountMinor > 0).length > 1 ? 2 : 0;
  let offset = 0;

  return (
    <div className="relative shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-surface-raised)" strokeWidth={thickness} />
        {total > 0
          ? segments.map((s) => {
              const length = (s.amountMinor / total) * circumference;
              const dash = Math.max(0, length - gap);
              const node = (
                <circle
                  key={s.key}
                  cx={size / 2}
                  cy={size / 2}
                  r={r}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={thickness}
                  strokeDasharray={`${dash} ${circumference - dash}`}
                  strokeDashoffset={-offset}
                />
              );
              offset += length;
              return s.amountMinor > 0 ? node : null;
            })
          : null}
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span
          className={cn(
            "text-text leading-tight font-semibold tracking-[-0.01em] tabular-nums",
            figure.wrap ? "max-w-[calc(100%-2rem)] text-balance" : "whitespace-nowrap",
          )}
          // Sized to the ring's opening, from its geometry: a long figure steps down only as far as it must (see donutFigure).
          style={{ fontSize: `${figure.px}px` }}
        >
          {figure.wrap ? centre.split(",").flatMap((part, i) => (i === 0 ? [part] : [<wbr key={i} />, `,${part}`])) : centre}
        </span>
        <span className="text-faint text-[0.6875rem] leading-[1.65]">{caption}</span>
      </div>
    </div>
  );
}

/** Label, amount and share in aligned columns, with an optional swatch naming the series. */
export function BreakdownRows({
  rows,
  currency,
  total,
  dense = false,
}: {
  rows: readonly { key: string; label: string; amountMinor: number; color?: string }[];
  currency: string;
  total: number;
  dense?: boolean;
}) {
  return (
    <dl className={cn("grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-3", dense ? "gap-y-1.5" : "gap-y-2")}>
      {rows.map((row) => (
        <div key={row.key} className="contents">
          <dt className="text-muted flex min-w-0 items-center gap-2 text-[0.8125rem]">
            {row.color ? <span aria-hidden="true" className="size-2 shrink-0 rounded-[3px]" style={{ background: row.color }} /> : null}
            <span className="leading-snug">{row.label}</span>
          </dt>
          <dd className="text-text text-right text-[0.8125rem] tabular-nums">{money(row.amountMinor, currency)}</dd>
          <dd className="text-faint text-right text-[0.75rem] tabular-nums">{total > 0 ? percent(row.amountMinor / total) : <Missing reason="No share" />}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * A share bar made of its parts, each separated by a 2px gap. Used under Money In and
 * Money Out so the composition reads at a glance; the rows above name every part.
 */
export function ShareBar({ parts, label }: { parts: readonly { key: string; amountMinor: number; color: string }[]; label: string }) {
  const total = parts.reduce((sum, p) => sum + p.amountMinor, 0);
  if (total <= 0) return <div aria-hidden="true" className="bg-surface-raised h-2 rounded-full" />;
  return (
    <div role="img" aria-label={label} className="flex h-2 gap-0.5 overflow-hidden rounded-full">
      {parts
        .filter((p) => p.amountMinor > 0)
        .map((p) => (
          <span key={p.key} className="h-full first:rounded-l-full last:rounded-r-full" style={{ flexGrow: p.amountMinor, flexBasis: 0, background: p.color }} />
        ))}
    </div>
  );
}

export type BadgeTone = "accent" | "caution" | "neutral" | "muted";

/** A state, in words first. Colour only reinforces what the label already says. */
export function Badge({ tone = "neutral", children }: { tone?: BadgeTone; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 shrink-0 items-center rounded-md border px-2 text-[0.75rem] font-medium whitespace-nowrap",
        tone === "accent" && "border-accent/35 bg-accent/10 text-(--fin-gain)",
        tone === "caution" && "border-caution/40 bg-caution/10 text-[color-mix(in_oklab,var(--color-caution)_70%,var(--color-text))]",
        tone === "neutral" && "border-line-strong text-text",
        tone === "muted" && "border-line text-muted",
      )}
    >
      {children}
    </span>
  );
}

/** An absent value: a quiet dash to the eye, and the reason to a screen reader. */
export function Missing({ reason }: { reason: string }) {
  return (
    <>
      <span aria-hidden="true" className="text-faint">–</span>
      <span className="sr-only">{reason}</span>
    </>
  );
}
