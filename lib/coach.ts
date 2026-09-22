/**
 * Who a trader can have beside them.
 *
 * ─── Why this is a module and not two hardcoded cards ─────────────────────────────
 *
 * The choice has to survive being read back. It arrives from a query string today and will
 * arrive from a stored preference later, and both of those are untrusted strings until
 * something checks them — so the catalogue and the parser live together, and every screen
 * that needs either takes it from here rather than re-listing the coaches itself.
 *
 * ─── What the artwork already says ────────────────────────────────────────────────
 *
 * Each coach's card is a finished piece of artwork with the name and the line beneath it
 * lettered into the image. The name and tagline are still recorded here, because a picture
 * cannot be read aloud: they are what a screen reader announces and what the selected state
 * is described by. They are deliberately not drawn over the card a second time.
 */


export const COACH_IDS = ["male", "female"] as const;
export type CoachId = (typeof COACH_IDS)[number];

export interface Coach {
  id: CoachId;
  /** As lettered into the artwork. */
  name: string;
  /** The three words under the name, likewise already in the picture. */
  tagline: string;
  /**
   * The card. One image, in both themes.
   *
   * ─── Why there is no light variant ────────────────────────────────────────────────
   *
   * There was, and it was wrong: switching the theme swapped the coach for a different
   * render, so the character a trader had chosen changed appearance when they turned the
   * lights on. A coach is a character, not a surface — the theme dresses the room around
   * them, never them. This is the approved artwork, and it is what both themes show.
   *
   * So there is deliberately no second field and no helper that takes a theme. Selecting
   * artwork by theme is the bug, and the way to keep it fixed is for the choice not to
   * exist anywhere to be made.
   */
  art: string;
  /** Everything the card says, for anyone who cannot see it. */
  alt: string;
}

export const COACHES: readonly Coach[] = [
  {
    id: "male",
    name: "Male Coach",
    tagline: "Supportive. Strategic. Motivating.",
    art: "/brand/coach-male.png",
    alt: "Male Coach — supportive, strategic, motivating. Discipline creates freedom.",
  },
  {
    id: "female",
    name: "Female Coach",
    tagline: "Insightful. Encouraging. Focused.",
    art: "/brand/coach-female.png",
    alt: "Female Coach — insightful, encouraging, focused. Progress looks good on you.",
  },
];

/**
 * A coach id, or nothing.
 *
 * Returns null rather than falling back to a default. Nobody should be given a coach they
 * did not choose because a link was mistyped — the screen simply opens with nothing
 * selected, which is where it starts anyway.
 */
export function readCoachId(value: unknown): CoachId | null {
  return typeof value === "string" && (COACH_IDS as readonly string[]).includes(value)
    ? (value as CoachId)
    : null;
}

export function coachById(id: CoachId | null): Coach | null {
  return id === null ? null : (COACHES.find((coach) => coach.id === id) ?? null);
}
