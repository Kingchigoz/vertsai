import { cn } from "@/lib/cn";
import type { DotGroup, Segment } from "@/lib/trading/insight-presentation";

/**
 * The two marks this product draws, and the rules they both keep.
 *
 * A share is never computed here. Every proportion arrives from the engine's own rate(), so a
 * band and a table row drawn from the same segment list cannot disagree about what the
 * proportion is. Both marks are decoration in the accessibility tree, because every figure
 * they stand for is written beside them in words.
 */

/* ──────────────────────────────────────────────────────────────── one trade ───── */

/**
 * One trade, one mark.
 *
 * ─── Why a comparison is drawn in units and not proportions ────────────────────────
 *
 * Every other way of drawing two groups — a bar, a ring, a stacked band — is a proportion,
 * and a proportion is precisely the thing that lets six trades look as substantial as sixty.
 * A field of one mark per trade cannot do that. The sample is the picture: two sides that
 * differ in size differ in area, at a glance, with no scale and nothing to explain.
 *
 * It is also the only drawing in this product a trader can check by counting, which is the
 * whole promise of the thing.
 */
const DOTS: Record<DotGroup["tone"], string> = {
  won: "bg-accent/85",
  lost: "border-line-strong border",
  level: "bg-text/15",
  held: "bg-text/70",
  wanting: "border-line border",
};

export function DotField({
  groups,
  columns,
  className,
}: {
  /** In the order they are laid, which groups like with like. */
  groups: readonly DotGroup[];
  columns: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("grid w-fit gap-[5px]", className)}
      style={{ gridTemplateColumns: `repeat(${columns}, 7px)` }}
    >
      {groups.flatMap((group) =>
        Array.from({ length: group.n }, (_, index) => (
          <span
            key={`${group.key}-${index}`}
            className={cn("size-[7px] rounded-full", DOTS[group.tone])}
          />
        )),
      )}
    </span>
  );
}

/* ─────────────────────────────────────────────────────────────── one tally ───── */

/**
 * A tally of answers, as a divided band.
 *
 * ─── Where a proportion is the right mark ──────────────────────────────────────────
 *
 * A comparison needs units because the two samples differ and the difference matters. A
 * single tally does not: every answer is counted out of the same denominator, which is
 * written beside it, so a band is exactly what it is. It carries three answers in one object
 * where three separate figures would have to be added up by the reader.
 *
 * ─── The ramp is the domain's order, never a verdict ───────────────────────────────
 *
 * Adherence runs yes, partly, no. Execution runs clean, okay, poor. The ink follows that
 * order rather than a hue, so nothing here is red or green: a trader's answer to "did you
 * follow your plan" is not a pass or a fail, and colouring it as one would be this page's
 * loudest unearned claim. It also survives greyscale and a colour deficiency intact.
 *
 * ─── Below the floor it is not drawn ───────────────────────────────────────────────
 *
 * A band two thirds filled off three answers reads as a law. The counts never wait; only the
 * picture does, and the empty track is the product's own idiom for a gauge with no reading.
 */
const INK = ["bg-text/75", "bg-text/38", "bg-text/16"] as const;

export function TallyBand({
  segments,
  drawn = true,
  extent = 1,
  height = "h-2.5",
  className,
}: {
  segments: readonly Segment[];
  /** False leaves the track empty, which is a true statement about the evidence. */
  drawn?: boolean;
  /** How much of the field this tally occupies: its sample, against the largest here. */
  extent?: number | null;
  height?: string;
  className?: string;
}) {
  const run = extent === null ? 0 : Math.max(0, Math.min(1, extent));

  return (
    <span aria-hidden="true" className={cn("relative block w-full", height, className)}>
      <span
        className={cn(
          "absolute inset-x-0 top-1/2 h-px -translate-y-1/2",
          drawn
            ? "bg-line"
            : "bg-[repeating-linear-gradient(to_right,var(--color-line-strong)_0_3px,transparent_3px_10px)]",
        )}
      />

      {drawn && run > 0 ? (
        <span className="absolute inset-y-0 left-0 flex gap-px" style={{ width: `${run * 100}%` }}>
          {segments.map((segment, index) => (
            <span
              key={segment.key}
              className={cn("h-full", INK[Math.min(index, INK.length - 1)])}
              style={{ width: `${(segment.share.value ?? 0) * 100}%` }}
            />
          ))}
        </span>
      ) : null}
    </span>
  );
}

/**
 * The counts the band stands for, named.
 *
 * Every answer in the domain, zeroes included, because "you have never once partly followed
 * it" is worth seeing and a legend that drops its empty answers quietly changes what the
 * denominator means. Never withheld: below the drawing floor these counts are the whole
 * reading.
 */
export function TallyKey({
  segments,
  shares = false,
  className,
}: {
  segments: readonly Segment[];
  /**
   * Whether to print each answer's share as well as its count.
   *
   * Off below the drawing floor and on above it, decided by the same threshold that governs
   * the band — because "100%" off one reviewed trade reads as a law where "1" reads as one
   * trade. At a mature sample the reverse is true: a reader looking at 116 of 264 wants the
   * proportion, and making them work it out is the room failing to grow with the record.
   */
  shares?: boolean;
  className?: string;
}) {
  return (
    <dl className={cn("flex flex-wrap gap-x-7 gap-y-2", className)}>
      {segments.map((segment, index) => (
        <div key={segment.key} className="flex items-center gap-2">
          <dt className="text-muted flex items-center gap-2 text-small">
            <span
              aria-hidden="true"
              className={cn("size-2 shrink-0", INK[Math.min(index, INK.length - 1)])}
            />
            {segment.label}
          </dt>
          <dd className="text-small tabular-nums">
            {segment.n}
            {shares && segment.percent ? (
              <span className="text-faint ml-1.5">{segment.percent}</span>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * What the marks in a field of trades mean.
 *
 * ─── Why this appeared only once there was a real record to look at ────────────────
 *
 * At nine trades a reader counts the dots and the encoding explains itself. At a hundred and
 * thirty-five they cannot, and the filled-against-hollow distinction becomes the entire
 * reading of the picture with nothing anywhere naming it. This is the one thing the mature
 * record exposed that a development account never could.
 */
export function DotKey({
  level = false,
  className,
}: {
  /** Only where a trade actually finished level; an empty legend entry teaches nothing. */
  level?: boolean;
  className?: string;
}) {
  const marks: { tone: DotGroup["tone"]; label: string }[] = [
    { tone: "won", label: "Won" },
    { tone: "lost", label: "Lost" },
    ...(level ? ([{ tone: "level", label: "Finished level" }] as const) : []),
  ];

  return (
    <ul className={cn("flex flex-wrap gap-x-6 gap-y-2", className)}>
      {marks.map((mark) => (
        <li key={mark.tone} className="text-faint flex items-center gap-2 text-small">
          <span
            aria-hidden="true"
            className={cn("size-[7px] shrink-0 rounded-full", DOTS[mark.tone])}
          />
          {mark.label}
        </li>
      ))}
    </ul>
  );
}
