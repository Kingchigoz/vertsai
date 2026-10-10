import { cn } from "@/lib/cn";
import type { Mark, TrackView } from "@/lib/development/view";

export interface TrackFigure {
  value: string;
  detail: string;
  /** Not a figure yet ("None yet"): set quietly, never at the size of a real rate. */
  placeholder?: boolean;
}

/**
 * The situation track: every qualifying situation as one mark on one line, each side carrying its
 * own figure. It is the whole of Development's evidence in one object, and it can only say what
 * happened:
 *
 *   left of "Started"    the starting point: the situations the baseline was recorded from
 *   right of it          every situation since, in order, the latest at the end
 *   a tall mark          followed
 *   a low mark           not followed
 *   a dashed mark        still in progress
 *
 * Both sides use the same hue and the same mark width, so the comparison is the density of tall
 * marks and nothing else; the starting side is simply quieter. Shape carries the meaning, not
 * colour, so it reads in either theme and without colour. No target line and no progress bar: the
 * figures above each side state the comparison exactly. The open side carries a dashed rule to its
 * end, because the track goes on and the next situation lands there.
 *
 * Marks rise in once when first drawn, so a new situation is noticed; reduced motion draws them in
 * place. On a narrow screen the oldest are left out and counted.
 */
export function SituationTrack({
  track,
  legend,
  figures,
  empty = "The next situation will appear here.",
  showStart = true,
  showSince = true,
  label,
  className,
}: {
  track: TrackView;
  legend: { followed: string; missed: string };
  /** The figure each side carries: the starting rate, and the rate since. */
  figures?: { start: TrackFigure | null; since: TrackFigure | null; sinceTone?: "accent" | "plain" };
  /** What the open side says before its first situation. */
  empty?: string;
  showStart?: boolean;
  showSince?: boolean;
  /** What the picture says, for assistive technology. */
  label: string;
  className?: string;
}) {
  const hasStart = showStart && track.start.length > 0;
  return (
    <figure className={cn("min-w-0", className)}>
      <div role="img" aria-label={label} className="flex items-stretch">
        {hasStart ? (
          <Segment
            marks={track.start}
            hidden={track.startHidden}
            quiet
            caption={showSince ? "Before you started" : "Your latest situations"}
            short={showSince ? "Before" : "Latest"}
            figure={figures?.start ?? null}
            className={cn("min-w-[5.5rem] shrink-0", showSince ? "pr-4 sm:pr-5" : "flex-1")}
          />
        ) : null}
        {hasStart && showSince ? (
          <div aria-hidden="true" className="relative flex w-px shrink-0 flex-col items-center">
            <span className="bg-line-strong absolute inset-y-0 w-px" />
            <span className="bg-accent absolute top-0 size-1.5 -translate-y-1/2 rounded-full ring-4 ring-[var(--color-surface)]" />
          </div>
        ) : null}
        {showSince ? (
          <Segment
            marks={track.since}
            hidden={track.sinceHidden}
            caption={hasStart ? `Since ${track.startedOn}` : `Since you started, ${track.startedOn}`}
            short={`Since ${track.startedOn}`}
            figure={figures?.since ?? null}
            figureTone={figures?.sinceTone ?? "plain"}
            empty={empty}
            className={cn("min-w-0 flex-1", hasStart && "pl-4 sm:pl-5")}
            open
          />
        ) : null}
      </div>
      <figcaption className="text-faint mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.75rem]">
        <span className="inline-flex items-center gap-2">
          <MarkGlyph state="followed" />
          {legend.followed}
        </span>
        <span className="inline-flex items-center gap-2">
          <MarkGlyph state="missed" />
          {legend.missed}
        </span>
        {track.since.some((m) => m.state === "pending") ? (
          <span className="inline-flex items-center gap-2">
            <MarkGlyph state="pending" />
            In progress
          </span>
        ) : null}
        {hasStart && showSince ? <span>Lighter marks are from before you started</span> : null}
      </figcaption>
    </figure>
  );
}

/**
 * One side of the track. Its width is its marks' width (the header text wraps inside it rather
 * than widening it), so on a narrow screen the open side keeps the room its marks need.
 */
function Segment({
  marks,
  hidden,
  quiet = false,
  caption,
  short,
  figure,
  figureTone = "plain",
  empty,
  className,
  open = false,
}: {
  marks: Mark[];
  hidden: number;
  quiet?: boolean;
  caption: string;
  short: string;
  figure: TrackFigure | null;
  figureTone?: "accent" | "plain";
  empty?: string;
  className?: string;
  open?: boolean;
}) {
  /* On a phone only the latest of a long segment fit; the rest are counted with the earlier ones. */
  const narrowKeep = quiet ? 10 : 20;
  const narrowHidden = Math.max(0, marks.length - narrowKeep);
  return (
    /* A column whose marks sit at its foot, so both sides' marks share one baseline whatever their headers wrap to. */
    <div className={cn("flex flex-col", className)}>
      <div className="w-0 min-w-full">
        <p className={cn("flex flex-wrap items-baseline gap-x-2 text-[0.75rem]", quiet ? "text-faint" : "text-muted")}>
          <span className="sm:hidden">{short}</span>
          <span className="hidden sm:inline">{caption}</span>
          {hidden + narrowHidden > 0 ? (
            <span className="text-faint tabular-nums">
              <span className="sm:hidden">+{hidden + narrowHidden} earlier</span>
              {hidden > 0 ? <span className="hidden sm:inline">+{hidden} earlier</span> : null}
            </span>
          ) : null}
        </p>
        {figure ? (
          <p className="mt-1.5">
            <span
              className={cn(
                "block leading-none font-semibold tracking-[-0.03em] tabular-nums",
                quiet || figure.placeholder ? "text-muted text-[1.5rem] sm:text-[1.75rem]" : "text-[2rem] sm:text-[2.5rem]",
                !quiet && !figure.placeholder && (figureTone === "accent" ? "text-accent in-[[data-theme=light]]:text-accent-ink" : "text-text"),
              )}
            >
              {figure.value}
            </span>
            {figure.detail ? <span className="text-faint mt-1.5 block text-[0.75rem] text-pretty">{figure.detail}</span> : null}
          </p>
        ) : null}
      </div>
      <div className={cn("mt-auto shrink-0", figure ? "pt-4" : "pt-3")}>
        <div className="relative flex h-16 items-end overflow-hidden sm:h-20">
          {open ? <span aria-hidden="true" className="border-line-strong absolute inset-x-0 bottom-0 border-b border-dashed" /> : null}
          {marks.length ? (
            <ol className="relative flex h-full items-end gap-[3px] sm:gap-1">
              {marks.map((mark, i) => (
                <li key={mark.key} className={cn("flex h-full w-[5px] shrink-0 items-end sm:w-2", i < narrowHidden && "max-sm:hidden")}>
                  <MarkBar mark={mark} quiet={quiet} delay={Math.min(i, 24) * 10} />
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-faint relative pb-2 text-[0.75rem]">{empty}</p>
          )}
        </div>
      </div>
    </div>
  );
}

function MarkBar({ mark, quiet, delay }: { mark: Mark; quiet: boolean; delay: number }) {
  if (mark.state === "pending") return <span className="border-line-strong block h-full w-full rounded-full border border-dashed" />;
  const followed = mark.state === "followed";
  return (
    <span
      style={{ transitionDelay: `${delay}ms` }}
      className={cn(
        "relative block w-full origin-bottom rounded-full transition-[scale,opacity] duration-[320ms] ease-[cubic-bezier(0.23,1,0.32,1)] motion-safe:starting:scale-y-[0.35] motion-safe:starting:opacity-0",
        /* Short of full height, so a new mark's ring fits inside the row. */
        followed ? "h-[calc(100%-4px)]" : "h-[22%]",
        /*
         * One hue on both sides; the starting side is quieter, never a different colour, and on
         * both sides a followed mark is more salient than a missed one. Measured against the
         * surface in both themes, every mark here is at least 3:1 (non-text contrast).
         */
        followed
          ? quiet
            ? "bg-accent/70 in-[[data-theme=light]]:bg-accent-deep"
            : "bg-accent in-[[data-theme=light]]:bg-accent-ink"
          : quiet
            ? "bg-text/45"
            : "bg-text/55",
      )}
    >
      {mark.fresh ? <span aria-hidden="true" className="ring-accent/70 absolute -inset-x-px -top-[3px] -bottom-px rounded-full ring-1 transition-opacity delay-300 duration-[600ms] ease-out starting:opacity-0" /> : null}
    </span>
  );
}

function MarkGlyph({ state }: { state: Mark["state"] }) {
  return (
    <span aria-hidden="true" className="flex h-3.5 w-1.5 items-end">
      {state === "pending" ? (
        <span className="border-line-strong block h-full w-full rounded-full border border-dashed" />
      ) : (
        <span className={cn("block w-full rounded-full", state === "followed" ? "bg-accent in-[[data-theme=light]]:bg-accent-ink h-full" : "bg-text/55 h-[30%]")} />
      )}
    </span>
  );
}
