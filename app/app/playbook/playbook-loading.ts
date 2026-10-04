/**
 * The frame the Playbook's loading boundary draws, before anything is read.
 *
 * The Playbook is the trader's own — never an account's — so what it may assume is whether
 * the trader has any setup (lib/presence's setups flag), and nothing about accounts.
 *
 * - "first-run": known to have none. The first-run itself, which is what arrives.
 * - "library": known to have setups. The Playbook's own header under the mountain; below it
 *   nothing, because its filters follow the setups the trader has and its cards are theirs.
 * - "neutral": not known. Nothing that implies either.
 * - "other": a setup, a new setup or an edit form, which keep the frame they have always had.
 */
export type PlaybookEntryFrame = "first-run" | "library" | "neutral" | "other";

export function playbookEntryFrame(input: { setups: boolean | null; pathname: string }): PlaybookEntryFrame {
  if (input.pathname.replace(/\/+$/u, "") !== "/app/playbook") return "other";
  if (input.setups === null) return "neutral";
  return input.setups ? "library" : "first-run";
}
