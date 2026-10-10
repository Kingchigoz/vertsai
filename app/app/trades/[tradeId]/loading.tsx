import { WorkspaceLoadingBackdrop } from "@/components/app/WorkspaceLoadingBackdrop";
import { TradeDetailSkeleton } from "@/components/app/trades/TradeDetail";
import { TRADE_DETAIL_COLUMN } from "@/components/app/TradesChrome";
import { AppPage } from "@/components/layout/AppPage";

export default function TradeDetailLoading() {
  return (
    <WorkspaceLoadingBackdrop>
      <AppPage>
        <div className={TRADE_DETAIL_COLUMN}>
          <TradeDetailSkeleton />
        </div>
      </AppPage>
    </WorkspaceLoadingBackdrop>
  );
}
