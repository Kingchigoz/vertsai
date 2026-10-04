import { cookies } from "next/headers";

import { DevelopmentEntryLoading } from "@/components/app/DevelopmentEntryLoading";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { THEME_COOKIE, readTheme } from "@/lib/theme";

/*
 * Development's loading boundary: the Development screen itself, with only its account
 * chooser held (DevelopmentEntryLoading decides whether there is one, from the signed-in
 * trader's own presentation hint). Development has no mountain, and neither does this.
 *
 * It reads cookies and nothing else: no session verification, no database. The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  return (
    <DevelopmentEntryLoading
      theme={readTheme(store.get(THEME_COOKIE)?.value)}
      presence={store.get(PRESENCE_COOKIE)?.value ?? null}
      sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
    />
  );
}
