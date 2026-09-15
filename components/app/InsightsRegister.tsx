import Link from "next/link";

import { cn } from "@/lib/cn";
import type { Chapter, ChapterId, Fullness } from "@/lib/trading/insight-presentation";

/**
 * The profile's own table of contents, and its summary in the same object.
 *
 * ─── Why the navigation carries the figures ────────────────────────────────────────
 *
 * A trader arrives with one of three questions: has anything changed, how am I actually
 * trading, or which of my setups do I really run. Those are different rooms, and a page that
 * answers all of them at once answers none of them well. But a bare menu would make the
 * common case — "anything new?" — cost a click and a page.
 *
 * So the register is both. Each cell names a chapter and states its own live figure, which
 * means a single glance across the top answers the check-in question, and a single click
 * answers the exploring one. On a mature account it reads as a dense summary; on a new one
 * it reads as an outline of everything this product is going to learn.
 *
 * ─── Five peers, on one line ───────────────────────────────────────────────────────
 *
 * They are not ranked and they are not tiered. A trader moving between them is moving
 * between rooms of one house, and a navigation that promoted one of them would be deciding
 * on their behalf which question they arrived with.
 *
 * ─── The mark, and why there is no word beside it ──────────────────────────────────
 *
 * Three states of fullness, drawn rather than labelled. A word in this position — "strong",
 * "good", "healthy" — would be a grade on the trader, which is a thing nothing on this screen
 * hands out. The mark says how much is in the room; the figure beside it says what.
 *
 * ─── Addressed, not toggled ────────────────────────────────────────────────────────
 *
 * Every chapter is a link to an address. It can be opened in a tab, bookmarked, shared with a
 * coach and reversed with Back, and it works with no JavaScript at all — which a set of
 * client-side tabs holding the same state could not claim.
 */

const FILL: Record<Fullness, string> = {
  full: "bg-accent",
  part: "bg-accent/40",
  none: "bg-line-strong",
};

export function InsightsRegister({
  chapters,
  open,
  href,
}: {
  chapters: readonly Chapter[];
  open: ChapterId;
  /** Builds a chapter's address, keeping whatever scope the page is already under. */
  href: (chapter: ChapterId) => string;
}) {
  return (
    <nav aria-label="Insights chapters" className="mt-8">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
        {chapters.map((chapter) => {
          const selected = chapter.id === open;

          return (
            <li key={chapter.id} className="min-w-0">
              <Link
                href={href(chapter.id)}
                aria-current={selected ? "page" : undefined}
                className={cn(
                  "group block h-full rounded-xl border px-4 py-3.5 transition-colors duration-150",
                  selected
                    ? "bg-surface border-line-strong"
                    : "hover:border-line border-transparent hover:bg-surface/40",
                )}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={cn("size-1.5 shrink-0 rounded-full", FILL[chapter.fullness])}
                  />
                  <span
                    className={cn(
                      "label min-w-0 truncate transition-colors duration-150",
                      selected ? "text-text" : "text-muted group-hover:text-text",
                    )}
                  >
                    {chapter.name}
                  </span>
                </span>

                <span
                  className={cn(
                    "mt-2.5 block truncate text-small tabular-nums transition-colors duration-150",
                    selected ? "text-accent" : "text-faint",
                  )}
                >
                  {chapter.figure}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
