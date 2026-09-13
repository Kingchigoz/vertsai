"use client";

import { useLayoutEffect } from "react";

import { clearTradeSubmissionDraft } from "@/lib/trade-draft";

/** Removes only the draft whose confirmed Trade detail page has arrived. */
export function TradeDraftCompletion({ requestId }: { requestId: string }) {
  useLayoutEffect(() => {
    clearTradeSubmissionDraft(requestId);
  }, [requestId]);

  return null;
}
