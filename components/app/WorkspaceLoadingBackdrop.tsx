import { WorkspaceBackdrop } from "./WorkspaceMountain";
import { loadingTheme } from "./workspace-theme";

/**
 * A loading boundary's mountain, drawn with its skeleton.
 *
 * The plate follows the shell's own precedence (loadingTheme): the theme cookie, and only
 * without one the signed-in account's stored preference, so a skeleton can never show a
 * different theme from the page that replaces it (MOBILE-GLITCH-001). With no answer the
 * mountain is left out rather than guessed. Kept apart from WorkspaceMountain because
 * reading cookies is server-only.
 */
export async function WorkspaceLoadingBackdrop({ children }: { children: React.ReactNode }) {
  const theme = await loadingTheme();
  return (
    <WorkspaceBackdrop theme={theme}>
      {children}
    </WorkspaceBackdrop>
  );
}
