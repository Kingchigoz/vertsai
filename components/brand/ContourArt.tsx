import { cn } from "@/lib/cn";
import styles from "./ContourArt.module.css";

/**
 * Which artwork the signed-in app wears behind the rail and each workspace's head.
 * "mountain" is the photograph (a dark plate and a separate daylight plate); "contour" is the
 * same idea drawn as a topographic map in the brand's emerald, one drawing for both themes.
 * Preview switch: flip it back to "mountain" to restore the photographs.
 */
export const APP_ARTWORK: "mountain" | "contour" | "aurora" | "dots" | "candles" | "line" = "dots";

/** Preview switch: the rail's "Same discipline, a brighter tomorrow" lettering. */
export const SHOW_RAIL_MOTTO = false;

/*
 * The map is computed once, at module load, from fixed numbers: the same lines on every render,
 * on the server and in the browser, so nothing shifts on hydration and nothing is random.
 */
const W = 600;
const H = 600;

function ring(cx: number, cy: number, r: number, k: number, seed: number): string {
  const steps = 84;
  const pts: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    const wobble =
      1 +
      0.17 * Math.sin(3 * a + seed) +
      0.09 * Math.sin(5 * a + seed * 1.7 + k * 0.33) +
      0.05 * Math.sin(8 * a + k * 0.61 + seed * 0.4);
    const rr = r * wobble;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a) * 0.82]);
  }
  /* A closed Catmull-Rom curve through the points, written as cubic Béziers. */
  let d = `M${pts[0]![0].toFixed(1)},${pts[0]![1].toFixed(1)}`;
  for (let i = 0; i < steps; i++) {
    const p0 = pts[(i - 1 + steps) % steps]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % steps]!;
    const p3 = pts[(i + 2) % steps]!;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)},${c1y.toFixed(1)} ${c2x.toFixed(1)},${c2y.toFixed(1)} ${p2[0].toFixed(1)},${p2[1].toFixed(1)}`;
  }
  return `${d} Z`;
}

function peak(cx: number, cy: number, count: number, start: number, step: number, seed: number) {
  return Array.from({ length: count }, (_, k) => ({ d: ring(cx, cy, start + k * step, k, seed), index: k % 4 === 3 }));
}

const MAP = [
  ...peak(390, 230, 17, 14, 24, 0.9),
  ...peak(120, 500, 9, 10, 22, 2.4),
  ...peak(560, 560, 6, 12, 20, 4.1),
];

/**
 * A topographic map: the summit's rings drawn close, every fourth line heavier as a real map
 * draws its index contours, and a trace of emerald light over the peak. It inherits its colour
 * from the text colour of where it is placed, so the same drawing reads on black and on white.
 */
export function ContourArt({ name, className }: { name: string; className?: string }) {
  if (APP_ARTWORK === "aurora") return <Aurora className={className} />;
  if (APP_ARTWORK === "dots") return <Dots name={name} className={className} />;
  if (APP_ARTWORK === "candles") return <Candles name={name} className={className} />;
  if (APP_ARTWORK === "line") return <TrendLine name={name} className={className} />;
  return <Contours name={name} className={className} />;
}

/** Soft emerald light rising out of the ground: no lines, no picture, just atmosphere. */
function Aurora({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={cn("absolute inset-0 overflow-hidden", className)}>
      <span className={cn(styles.aurora, "bg-accent/25 in-data-[theme=light]:bg-accent/20 left-[10%] top-[30%] h-[55%] w-[80%]")} />
      <span className={cn(styles.aurora, "bg-accent-deep/30 in-data-[theme=light]:bg-accent-light/25 left-[45%] top-[50%] h-[45%] w-[60%]")} style={{ animationDelay: "-9s" }} />
      <span className={cn(styles.aurora, "bg-accent-light/15 in-data-[theme=light]:bg-accent/15 -left-[10%] top-[60%] h-[40%] w-[55%]")} style={{ animationDelay: "-15s" }} />
    </div>
  );
}

/** The website's dotted canvas: a fine grid of neutral points, fading out at the edges. No colour. */
function Dots({ name, className }: { name: string; className?: string }) {
  const pattern = `dots-${name}`;
  const fade = `dots-fade-${name}`;
  return (
    <svg aria-hidden="true" className={cn("text-text absolute inset-0 h-full w-full", className)}>
      <defs>
        <pattern id={pattern} width="14" height="14" patternUnits="userSpaceOnUse">
          <circle cx="7" cy="7" r="1.08" fill="currentColor" />
        </pattern>
        <radialGradient id={fade} cx="60%" cy="55%" r="65%">
          <stop offset="0%" stopColor="#fff" stopOpacity="1" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <mask id={`${pattern}-mask`}>
          <rect width="100%" height="100%" fill={`url(#${fade})`} />
        </mask>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${pattern})`} mask={`url(#${pattern}-mask)`} opacity="0.3" />
    </svg>
  );
}

/**
 * A topographic map: the summit's rings drawn close, every fourth line heavier as a real map
 * draws its index contours, and a trace of emerald light over the peak.
 */
function Contours({ name, className }: { name: string; className?: string }) {
  const glow = `contour-light-${name}`;
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      className={cn("text-accent in-data-[theme=light]:text-accent-deep absolute inset-0 h-full w-full", className)}
    >
      <defs>
        <radialGradient id={glow} cx="65%" cy="38%" r="45%">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.16" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect width={W} height={H} fill={`url(#${glow})`} />
      {MAP.map((line, i) => (
        <path
          key={i}
          d={line.d}
          fill="none"
          stroke="currentColor"
          strokeWidth={line.index ? 1.4 : 0.8}
          strokeOpacity={line.index ? 0.42 : 0.2}
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  );
}

/*
 * A fixed run of candles, rising on the whole with ordinary pullbacks: computed once from
 * fixed numbers, so it is the same chart on every render and never mistaken for live data.
 */
const CANDLES = (() => {
  const out: { x: number; open: number; close: number; high: number; low: number }[] = [];
  let price = 300;
  for (let i = 0; i < 46; i++) {
    const drift = -3.2 + 7.5 * Math.sin(i * 0.9) + 5 * Math.sin(i * 0.37 + 1.3) - 1.2 * Math.cos(i * 2.1);
    const open = price;
    const close = price + drift;
    const high = Math.min(open, close) - 4 - Math.abs(6 * Math.sin(i * 1.7));
    const low = Math.max(open, close) + 4 + Math.abs(5 * Math.cos(i * 1.3));
    /* Rounded, so the server's numbers and the browser's are the same text and hydration matches. */
    const r = (n: number) => Math.round(n * 100) / 100;
    out.push({ x: 8 + i * 13, open: r(open), close: r(close), high: r(high), low: r(low) });
    price = close - 2.4;
  }
  return out;
})();

/** Ghost candles: a chart seen through smoked glass, rising out of the ground. */
function Candles({ name, className }: { name: string; className?: string }) {
  const fade = `candles-fade-${name}`;
  return (
    <svg viewBox="420 40 182 140" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" className={cn("absolute inset-0 h-full w-full", className)}>
      <defs>
        <linearGradient id={fade} gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="180">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="45%" stopColor="#fff" stopOpacity="1" />
          <stop offset="100%" stopColor="#fff" stopOpacity="0.6" />
        </linearGradient>
        <mask id={`${fade}-mask`}>
          <rect x="420" y="40" width="182" height="140" fill={`url(#${fade})`} />
        </mask>
      </defs>
      <g mask={`url(#${fade}-mask)`}>
        {CANDLES.map((c, i) => {
          const up = c.close < c.open;
          return (
            <g key={i} className={up ? "text-accent" : "text-error"} opacity={up ? 0.3 : 0.2}>
              <line x1={c.x + 4} x2={c.x + 4} y1={c.high} y2={c.low} stroke="currentColor" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
              <rect x={c.x - 1} y={Math.min(c.open, c.close)} width="10" height={Math.max(Math.abs(c.close - c.open), 2)} rx="1" fill="currentColor" />
            </g>
          );
        })}
      </g>
    </svg>
  );
}

/** The candles' closing prices as one smooth line, the same fixed run, rounded for hydration. */
const TREND = (() => {
  const pts = CANDLES.map((c) => [c.x + 4, c.close] as const);
  let d = `M${pts[0]![0]},${pts[0]![1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1]!;
    const [x1, y1] = pts[i]!;
    const mx = Math.round(((x0 + x1) / 2) * 100) / 100;
    d += ` C${mx},${y0} ${mx},${y1} ${x1},${y1}`;
  }
  const last = pts.at(-1)!;
  return { line: d, area: `${d} L${last[0]},400 L${pts[0]![0]},400 Z`, last };
})();

/** One rising line in emerald, a soft fall of light beneath it, and a point at its end. */
function TrendLine({ name, className }: { name: string; className?: string }) {
  const fill = `trend-fill-${name}`;
  const fade = `trend-fade-${name}`;
  return (
    <svg viewBox="300 20 305 230" preserveAspectRatio="xMaxYMax slice" aria-hidden="true" className={cn("text-accent absolute inset-0 h-full w-full", className)}>
      <defs>
        <linearGradient id={fill} gradientUnits="userSpaceOnUse" x1="0" y1="40" x2="0" y2="250">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.14" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={fade} gradientUnits="userSpaceOnUse" x1="300" y1="0" x2="605" y2="0">
          <stop offset="0%" stopColor="#fff" stopOpacity="0" />
          <stop offset="35%" stopColor="#fff" stopOpacity="1" />
        </linearGradient>
        <mask id={`${fade}-mask`}>
          <rect x="300" y="0" width="305" height="400" fill={`url(#${fade})`} />
        </mask>
      </defs>
      <g mask={`url(#${fade}-mask)`}>
        <path d={TREND.area} fill={`url(#${fill})`} />
        <path d={TREND.line} fill="none" stroke="currentColor" strokeOpacity="0.55" strokeWidth="1.6" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </g>
      <circle cx={TREND.last[0]} cy={TREND.last[1]} r="2.6" fill="currentColor" fillOpacity="0.8" />
    </svg>
  );
}
