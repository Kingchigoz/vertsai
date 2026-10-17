import { Button } from "@/components/ui/Button";
import { SHARE_ITEM_NOTE } from "@/lib/support/copy";

import { shareTradeAction } from "@/app/app/support/actions";

/** Shares one trade, by its id, with this chat or issue. Nothing else is shared. */
export function ShareItemForm({ chatId, issueId }: { chatId?: string | null; issueId?: string | null }) {
  return (
    <form action={shareTradeAction} className="flex flex-col gap-2">
      {chatId ? <input type="hidden" name="chatId" value={chatId} /> : null}
      {issueId ? <input type="hidden" name="issueId" value={issueId} /> : null}
      <label htmlFor="share-trade" className="text-text text-small font-medium">
        Share one trade (its ID)
      </label>
      <p className="text-faint text-[0.8125rem]">{SHARE_ITEM_NOTE}</p>
      <div className="flex gap-2">
        <input id="share-trade" name="tradeId" required maxLength={128} pattern="[A-Za-z0-9_-]+" className="bg-surface border-line-strong text-text h-10 flex-1 rounded-full border px-4 text-small" />
        <Button type="submit" size="md">
          Share
        </Button>
      </div>
    </form>
  );
}
