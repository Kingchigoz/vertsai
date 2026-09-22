import { DevelopmentFirstRun } from "@/components/app/DevelopmentFirstRun";

export const metadata = { title: "Development" };

/**
 * The Development route.
 *
 * ─── Why there is no state read here yet ───────────────────────────────────────────
 *
 * This screen is the no-Development state, and the honest reason every trader sees it is
 * that no trader can have a Development: the record, the claim and everything that used to
 * maintain them were removed deliberately, and what replaces them has not been designed.
 *
 * So the branch is not written. Guessing at a shape for a Development now — a document, a
 * claim, a status field — and reading it from here would decide the data model as a side
 * effect of rendering a page, which is exactly the decision this stage is meant to leave
 * open. When there is something to ask, this is the one place that asks it, and the other
 * half goes beside the component below.
 *
 * ─── And why it reads no theme either ──────────────────────────────────────────────
 *
 * It did, for as long as the hero was a photographed room that had to be a different file
 * in each environment. It is one cutout now, over a desk the environment draws, so there is
 * nothing here to choose and no reason for this route to touch the session.
 */
export default function DevelopmentPage() {
  return <DevelopmentFirstRun />;
}
