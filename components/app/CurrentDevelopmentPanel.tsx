import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import type { PanelView } from "@/lib/trading/development-presentation";

/**
 * What Home says about the thing a trader is working on.
 *
 * ─── One sentence of theirs, one line of standing ──────────────────────────────────
 *
 * Home answers "what am I working on, and is there anything to see". The Development page
 * answers "what does the evidence say". A panel that drew the instrument as well would make
 * the page somewhere to visit rather than the place the answer lives, and a dashboard that
 * answers a question completely gives a trader no reason to go anywhere.
 *
 * ─── Why there is no dial ──────────────────────────────────────────────────────────
 *
 * There was one, and it has been retired. A dial promises a percentage of something being
 * finished, and Phase 5A defines no such figure — a change in a behavioural rate is not a
 * fraction of a trader being complete. Finding a number to fill the ring would have meant
 * inventing one, so the ring went instead.
 */
export function CurrentDevelopmentPanel({ view }: { view: PanelView }) {
  if (view.kind === "none") {
    return (
      <div className="max-w-[52ch]">
        <p className="text-title">{view.headline}</p>
        <p className="text-muted mt-3 text-small">{view.body}</p>
        <div className="mt-7">
          <ButtonLink href="/app/development/new" variant="secondary" size="sm">
            Start something
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[52ch]">
      <SectionLabel tone="faint">Working on</SectionLabel>

      {/* Their words, and the largest thing in the panel — as on the page itself. */}
      <p className="mt-4 text-[clamp(1.125rem,1.8vw,1.375rem)] leading-snug font-light tracking-[-0.02em] break-words text-balance">
        {view.title}
      </p>

      <p className="text-muted mt-4 text-small tabular-nums">{view.line}</p>
    </div>
  );
}
