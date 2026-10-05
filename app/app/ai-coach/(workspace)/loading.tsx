import { CoachOpeningSkeleton } from "@/components/app/coach/room/CoachOpening";

/**
 * The room's opening, while it loads: the room's own rail is already standing (it belongs to
 * the layout above this boundary), so this draws only the opening's column, in its own shape.
 */
export default function CoachOpeningLoading() {
  return <CoachOpeningSkeleton />;
}
