import Link from "next/link";
import { AppPage } from "@/components/layout/AppPage";
import { TRADE_DETAIL_COLUMN } from "@/components/app/TradesChrome";

/**
 * A trade that isn't there: deleted, never this trader's, or a mistyped link. Shown inside
 * the app shell, where a trade's title would stand, with the way back to the list.
 */
export default function TradeNotFound() {
  return (
    <AppPage>
      <div className={TRADE_DETAIL_COLUMN}>
        <div className="max-w-[44rem] pt-12 pb-24 lg:pt-14">
          <h1 className="text-[1.5rem] font-semibold tracking-[-0.02em]">This trade isn&apos;t here</h1>
          <p className="text-muted mt-2 text-body">It may have been deleted, or the link is incomplete. Your other trades are in the list.</p>
          <Link
            href="/app/trades"
            className="bg-accent text-on-accent focus-visible:ring-accent/60 mt-6 inline-flex h-10 items-center rounded-full px-5 text-small font-medium focus-visible:ring-2 focus-visible:outline-none"
          >
            Back to Trades
          </Link>
        </div>
      </div>
    </AppPage>
  );
}
