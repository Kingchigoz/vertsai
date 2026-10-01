import { cookies } from "next/headers";

import { THEME_COOKIE, readTheme } from "@/lib/theme";

import { WorkspaceBackdrop } from "./WorkspaceMountain";

/**
 * A loading boundary's mountain, drawn with its skeleton.
 *
 * The plate comes from the theme cookie — the one the root layout stamped on <html> — and
 * nothing else is read: no session, no database. Without a readable cookie the mountain is
 * left out rather than guessed, so a skeleton can never show the wrong theme's mountain.
 * Kept apart from WorkspaceMountain because reading cookies is server-only.
 */
export async function WorkspaceLoadingBackdrop({ children }: { children: React.ReactNode }) {
  const theme = readTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <WorkspaceBackdrop theme={theme}>
      {children}
    </WorkspaceBackdrop>
  );
}
