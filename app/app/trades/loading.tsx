import { cookies } from "next/headers";

import { TradesLoading } from "@/components/app/AppRouteLoading";
import { TradesEntryLoading } from "@/components/app/TradesEntryLoading";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { THEME_COOKIE, readTheme } from "@/lib/theme";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";

/*
 * Trades' loading boundary: the frame for the screen that is actually coming.
 *
 * On the Trades list: the page's own header, then — when the trader is known to have no
 * account — its "no accounts yet" block, and otherwise nothing until the filters and the
 * trades are read (TradesEntryLoading decides, from the signed-in trader's own presentation
 * hint). A trade, its edit form and the importer load behind this boundary too, and keep the
 * skeleton they always had. The list frames carry the workspace mountain, read from the theme
 * cookie exactly as the other workspaces' loading boundaries do; the importer's frame has none.
 *
 * It reads cookies and nothing else: no session verification, no database. The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <TradesEntryLoading
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
      other={<TradesLoading />}
      theme={readTheme(store.get(THEME_COOKIE)?.value)}
    />
  );
}
