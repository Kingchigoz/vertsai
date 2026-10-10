/**
 * The frame Development's loading boundary draws, before anything is read.
 *
 * Development is two screens: the workspace of a trader with a current focus, and the first-run
 * invitation of one without. The signed-in trader's own presentation hint (lib/presence) says
 * which was true last time; a trader with no account cannot have a focus. Anything not known draws
 * a neutral frame rather than the wrong screen.
 */
export type DevelopmentEntryFrame = "workspace" | "first-run" | "neutral";

export function developmentEntryFrame(development: boolean | null | undefined, accounts: boolean | null): DevelopmentEntryFrame {
  if (development === true) return "workspace";
  if (development === false || accounts === false) return "first-run";
  return "neutral";
}
