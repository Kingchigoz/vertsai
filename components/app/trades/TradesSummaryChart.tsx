import { formatPnl, minorToString } from "@/lib/trading/money";
import type { ClosedPositionsSummaryView, SummarySeriesPoint } from "@/lib/trading/trades-summary";
import { dayText } from "@/components/app/trades/trades-ui";

type Series = ClosedPositionsSummaryView["groups"][number]["series"];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Re-spells a bucket label only; no date arithmetic. */
function bucketLabel(point: SummarySeriesPoint, bucket: Series["bucket"], short = false): string {
  if (bucket === "day") {
    const m = Number(point.label.slice(5, 7));
    return short && MONTHS[m - 1] ? `${MONTHS[m - 1]} ${Number(point.label.slice(8, 10))}` : dayText(point.label);
  }
  if (bucket === "month") {
    const m = Number(point.label.slice(5, 7));
    return MONTHS[m - 1] ? `${MONTHS[m - 1]} ${point.label.slice(0, 4)}` : point.label;
  }
  return point.label;
}

/** Axis text only: retain minor-unit precision for small ticks, compact large ones. */
function compact(minor: number, currency: string): string {
  try {
    const major = Number(minorToString(minor, currency));
    if (Math.abs(major) < 1) return formatPnl({ minor, currency });
    return new Intl.NumberFormat("en-US", { style: "currency", currency, notation: "compact", minimumFractionDigits: 0, maximumFractionDigits: Math.abs(major) < 1000 ? 0 : 1 }).format(major);
  } catch {
    return formatPnl({ minor, currency });
  }
}

/** Evenly spaced axis ticks around the plotted range (plot scaling, not a financial figure). */
function ticks(lo: number, hi: number): number[] {
  if (lo === hi) return [-1, 0, 1];
  const span = hi - lo;
  const raw = span / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, Math.ceil([1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw));
  const start = Math.floor(lo / step) * step;
  const out: number[] = [];
  for (let v = start; v <= hi + step * 0.001 && out.length < 7; v += step) out.push(Math.round(v));
  if (out[out.length - 1] < hi) out.push(out[out.length - 1] + step);
  // Nice-tick expansion may exceed exact Money's safe range at either extreme.
  // Bound only axis coordinates; supplied point and headline amounts stay untouched.
  return Array.from(new Set(out.map((v) => Math.min(Number.MAX_SAFE_INTEGER, Math.max(Number.MIN_SAFE_INTEGER, v)))));
}

const W = 600;
const H = 200;

/** Cumulative P&L of the filtered closed trades, drawn as in Closed.png: line, soft fill, dots. */
export function PnlChart({ series }: { series: Series }) {
  const pts = series.points;
  const n = pts.length;
  // The server already marks where cumulative knowledge ends; the line stops there.
  const cums: (number | null)[] = [];
  let live = true;
  for (const p of pts) {
    live = live && p.cumulativeState === "known" && p.cumulativeMinor !== null;
    cums.push(live ? p.cumulativeMinor : null);
  }
  const known = cums.filter((v): v is number => v !== null);
  const axis = ticks(Math.min(0, ...known), Math.max(0, ...known));
  const lo = axis[0];
  const hi = axis[axis.length - 1];
  const span = hi - lo || 1;
  const y = (v: number) => ((hi - v) / span) * H;
  const x = (i: number) => (n <= 1 ? W / 2 : (i / (n - 1)) * W);
  const coords = cums.map((v, i) => (v === null ? null : { x: x(i), y: y(v) }));
  const drawn = coords.filter((c): c is { x: number; y: number } => c !== null);
  const line = drawn.map((c, i) => `${i ? "L" : "M"}${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(" ");
  const area = drawn.length > 1 ? `${line} L${drawn[drawn.length - 1].x.toFixed(1)} ${H} L${drawn[0].x.toFixed(1)} ${H} Z` : "";
  const stopped = drawn.length < n;
  const spread = (count: number) => {
    const c = Math.min(n, count);
    return Array.from(new Set(Array.from({ length: c }, (_, k) => (c <= 1 ? 0 : Math.round((k * (n - 1)) / (c - 1))))));
  };
  // Six date labels from sm up (as in Closed.png); three in a narrow card so they never collide.
  const wideIdx = spread(6);
  const narrowIdx = new Set(spread(3));
  const gradient = `pnl-fill-${series.currency}-${series.capitalKind}`;

  return (
    <figure className="min-w-0">
      <div className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2">
        <div className="text-faint relative h-28 text-[0.6875rem] tabular-nums" aria-hidden="true">
          {axis.map((v) => (
            <span key={v} className="absolute right-0 -translate-y-1/2 leading-none" style={{ top: `${(y(v) / H) * 100}%` }}>
              {compact(v, series.currency)}
            </span>
          ))}
        </div>
        <div className="relative h-28">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
            <defs>
              <linearGradient id={gradient} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" className="[stop-color:var(--color-accent)]" stopOpacity="0.32" />
                <stop offset="100%" className="[stop-color:var(--color-accent)]" stopOpacity="0" />
              </linearGradient>
            </defs>
            {axis.map((v) => (
              <line key={v} x1="0" x2={W} y1={y(v)} y2={y(v)} className={v === 0 ? "stroke-line-strong" : "stroke-line"} strokeDasharray={v === 0 ? undefined : "2 5"} strokeWidth="1" vectorEffect="non-scaling-stroke" />
            ))}
            {area ? <path d={area} fill={`url(#${gradient})`} /> : null}
            {drawn.length > 1 ? <path d={line} fill="none" className="stroke-accent" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
          </svg>
          {coords.map((c, i) =>
            c ? (
              <span
                key={pts[i].start}
                aria-hidden="true"
                className="bg-accent ring-surface absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2"
                style={{ left: `${(c.x / W) * 100}%`, top: `${(c.y / H) * 100}%` }}
              />
            ) : null,
          )}
        </div>
        <div />
        <div className="text-faint relative mt-1.5 h-4 text-[0.6875rem] tabular-nums" aria-hidden="true">
          {wideIdx.map((i, k) => (
            <span
              key={i}
              className={`absolute whitespace-nowrap ${narrowIdx.has(i) ? "" : "@max-[22rem]:hidden"} ${k === 0 && wideIdx.length > 1 ? "" : k === wideIdx.length - 1 && wideIdx.length > 1 ? "-translate-x-full" : "-translate-x-1/2"}`}
              style={{ left: `${(x(i) / W) * 100}%` }}
            >
              {bucketLabel(pts[i], series.bucket, true)}
            </span>
          ))}
        </div>
      </div>
      {stopped ? (
        <p className="text-faint mt-3 text-[0.75rem] leading-snug">
          Some results after {bucketLabel(pts[drawn.length] ?? pts[n - 1], series.bucket)} are not known, so the line stops there.
        </p>
      ) : null}
      <table className="sr-only">
        <caption>Net P&amp;L and cumulative net P&amp;L per period</caption>
        <thead><tr><th scope="col">Period</th><th scope="col">Net P&amp;L</th><th scope="col">Cumulative</th></tr></thead>
        <tbody>
          {pts.map((p) => (
            <tr key={p.start}>
              <td>{bucketLabel(p, series.bucket)}</td>
              <td>{p.state === "known" && p.netMinor !== null ? formatPnl({ minor: p.netMinor, currency: series.currency }) : "Not known"}</td>
              <td>{p.cumulativeState === "known" && p.cumulativeMinor !== null ? formatPnl({ minor: p.cumulativeMinor, currency: series.currency }) : "Not known"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

/** The figure in the card header: the last cumulative point, when it is fully known. */
export function PnlHeadline({ series }: { series: Series }) {
  const last = series.points[series.points.length - 1];
  if (!last || last.cumulativeState !== "known" || last.cumulativeMinor === null) return <span className="text-faint text-small">Not fully known</span>;
  const v = last.cumulativeMinor;
  return (
    <span className={`text-[1.25rem] leading-none font-semibold tabular-nums ${v > 0 ? "text-accent-ink" : v < 0 ? "text-error" : "text-text"}`}>
      {formatPnl({ minor: v, currency: series.currency })}
    </span>
  );
}
