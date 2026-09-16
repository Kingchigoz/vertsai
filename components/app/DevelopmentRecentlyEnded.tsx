import { SectionLabel } from "@/components/ui/SectionLabel";
import type { EndedView } from "@/lib/trading/development-presentation";

/**
 * The last thing a trader finished.
 *
 * ─── Why this exists at all ────────────────────────────────────────────────────────
 *
 * Ending a Development frees the single slot, which means without this the thing somebody
 * has spent six weeks on disappears at the exact moment they complete it. That is the wrong
 * lesson to teach about finishing something.
 *
 * ─── Why it is one line and not a list ─────────────────────────────────────────────
 *
 * It is continuity, not history. What they called it, how it ended, what that ending meant,
 * when, and anything they wrote down — and no figures, because a finished Development's
 * numbers belong with the record Phase 5F will build around them. Quoting a rate here would
 * be that feature arriving without its context, and a trader would reasonably ask where the
 * rest of it was.
 *
 * ─── Why the ending says what it meant ─────────────────────────────────────────────
 *
 * "Completed" and "Retired" are only distinguishable to somebody who remembers the wording of
 * the two buttons. A trader coming back a month later should be able to tell which of the two
 * they chose without that, so the record carries the claim rather than only the label.
 */
export function DevelopmentRecentlyEnded({ ended }: { ended: EndedView }) {
  return (
    <section aria-label="What you last worked on" className="border-line mt-16 border-t pt-8">
      <SectionLabel tone="faint">Before this</SectionLabel>

      <div className="mt-5 flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:gap-4">
        <p className="text-muted min-w-0 text-body">{ended.title}</p>
        <p className="text-faint shrink-0 text-small">
          <span>{ended.ending}</span>
          <span className="text-line-strong mx-2" aria-hidden="true">
            ·
          </span>
          <span className="whitespace-nowrap">{ended.endedOn}</span>
        </p>
      </div>

      <p className="text-faint mt-2.5 max-w-[64ch] text-small">{ended.meaning}</p>

      {ended.note ? (
        <p className="text-muted border-line mt-5 max-w-[64ch] border-l pl-4 text-small">
          {ended.note}
        </p>
      ) : null}
    </section>
  );
}
