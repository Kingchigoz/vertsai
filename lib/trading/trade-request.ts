/** One browser-visible Add Trade attempt. UUID v4 is generated on the server. */
const TRADE_CREATE_REQUEST_ID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export function isTradeCreateRequestId(value: unknown): value is string {
  return typeof value === "string" && TRADE_CREATE_REQUEST_ID.test(value);
}

/** The one Firestore document a manual create request is allowed to produce. */
export function tradeIdForCreateRequest(requestId: string): string {
  if (!isTradeCreateRequestId(requestId)) {
    throw new Error("The trade save request is invalid; nothing was saved.");
  }
  return `manual-${requestId}`;
}
