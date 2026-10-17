import { cookies } from "next/headers";

import { TradesLoading } from "@/components/app/AppRouteLoading";
import { NestedRouteLoading } from "@/components/app/NestedRouteLoading";
import { TradesEntryLoading } from "@/components/app/TradesEntryLoading";
import { TradeImportLoading } from "@/components/app/trades/TradeImportLoading";
import { SESSION_COOKIE } from "@/lib/auth/constants";
import { PRESENCE_COOKIE } from "@/lib/presence";
import { loadingTheme } from "@/components/app/workspace-theme";
import { presenceTagFromSessionCookie } from "@/lib/presence-identity";
import { importWorkerEnabled } from "@/lib/server/import-worker";

import TradeEditLoading from "./[tradeId]/edit/loading";
import TradeDetailLoading from "./[tradeId]/loading";
import LoadingNewTrade from "./new/loading";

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
 * It reads cookies; only when no theme cookie is set does loadingTheme also ask the session
 * and stored preference, so the skeleton matches the page (MOBILE-GLITCH-001). The session
 * cookie's trader is tagged without verification only to ignore another trader's hint
 * (lib/presence-identity); it grants nothing.
 */
export default async function Loading() {
  const store = await cookies();
  /* Add trade, the importer, a trade and its edit form in their own frames (NestedRouteLoading). */
  return (
    <NestedRouteLoading
      routes={[
        { pattern: "/app/trades/new", label: "Add a trade", frame: <LoadingNewTrade /> },
        { pattern: "/app/trades/import", label: "Import trades", frame: <TradeImportLoading workerEnabled={importWorkerEnabled()} /> },
        { pattern: "/app/trades/*/edit", label: "Edit trade", frame: <TradeEditLoading /> },
        { pattern: "/app/trades/*", label: "Trade", frame: <TradeDetailLoading /> },
      ]}
    >
      <TradesEntryLoading
        presence={store.get(PRESENCE_COOKIE)?.value ?? null}
        sessionTag={presenceTagFromSessionCookie(store.get(SESSION_COOKIE)?.value)}
        other={<TradesLoading />}
        theme={await loadingTheme()}
      />
    </NestedRouteLoading>
  );
}
