import { cn } from "@/lib/cn";
import type { BoundarySide, BoundaryView } from "@/lib/trading/development-presentation";

/**
 * The line the trader drew.
 *
 * ─── Why a line and not a chart ────────────────────────────────────────────────────
 *
 * Development owns the one thing nothing else in Vertsai has: a moment the trader chose.
 * Insights has no time axis anywhere, because it has no legitimate boundary to draw one
 * against. So the instrument here is the boundary itself — two halves of a record with a
 * seam between them — and everything else follows from that.
 *
 * A dial was the obvious alternative and is the wrong one. A dial implies completion toward
 * a target, and there is no figure in this product that could honestly fill it: a change in
 * a behavioural rate is not a fraction of a trader being finished.
 *
 * ─── Sealed is a material, not a caption ───────────────────────────────────────────
 *
 * The before half is cut into the page on the near-black the product reserves for a surface
 * that sits below the ground rather than above it; the since half is on the ordinary raised
 * surface. Frozen should feel frozen. Labelling two identical panels "before" and "since"
 * would leave the single most important property of the baseline — that it cannot move — as
 * something a trader has to be told rather than something they can see.
 *
 * ─── The seam is the only emerald on the page ──────────────────────────────────────
 *
 * Rationed deliberately. Colouring the direction a rate moved would encode a verdict, and
 * this product reports rates and lets the trader decide what they mean. The one thing that
 * has earned the accent is the moment they committed.
 *
 * ─── A side with nothing to say renders its reason, never a zero ───────────────────
 *
 * Each half takes an optional note, which is what the empty state, a missing baseline and a
 * count being rebuilt all use. Nothing here invents a figure to fill a gap: `figure` is null
 * where the engine counted nothing, and null is drawn as an em dash rather than as 0%.
 */
export function DevelopmentBoundary({
  boundary,
  beforeNote,
  sinceNote,
  className,
}: {
  boundary: BoundaryView;
  /** Shown in place of a figure where that half has none. */
  beforeNote?: string;
  sinceNote?: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "border-line grid overflow-hidden rounded-2xl border sm:grid-cols-2",
        className,
      )}
    >
      <Half side={boundary.before} label="Before" note={beforeNote} sealed />
      <Half side={boundary.since} label="Since you started" note={sinceNote} />
    </div>
  );
}

function Half({
  side,
  label,
  note,
  sealed = false,
}: {
  side: BoundarySide | null;
  label: string;
  note?: string;
  sealed?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-w-0 flex-col p-6 sm:p-8",
        sealed
          ? "bg-hero-ground"
          : /*
             * The seam. Horizontal when the halves stack and vertical when they sit side by
             * side, so the reading stays temporal at every width: earlier above or to the
             * left, later below or to the right.
             */
            "bg-surface border-accent/40 border-t sm:border-t-0 sm:border-l",
      )}
    >
      <p className="label text-faint">{side ? side.label : label}</p>

      <p
        className={cn(
          "mt-6 text-[clamp(2rem,4.5vw,3rem)] leading-none font-light tracking-[-0.03em] tabular-nums",
          side?.figure ? "text-text" : "text-faint",
        )}
      >
        {side?.figure ?? <span aria-hidden="true">—</span>}
        {side && !side.figure ? <span className="sr-only">Nothing counted yet</span> : null}
      </p>

      {/*
       * The counts, always, directly beneath the figure they came from. A rate without its
       * denominator is a claim without its evidence, and this product does not make those.
       */}
      <p className="text-muted mt-4 text-small tabular-nums">
        {side ? side.basis : (note ?? "")}
      </p>

      {side && note ? <p className="text-faint mt-2 text-small">{note}</p> : null}
    </div>
  );
}
