import { CAPITAL_KINDS, type CapitalKind } from "./trading/accounts.ts";
import { isMarket, type Market } from "./trading/markets.ts";
import { isTradingDay } from "./trading/trading-day.ts";

export const TRADE_TABS = ["overview", "chart", "fills", "journal"] as const;
export type TradeTab = typeof TRADE_TABS[number];
export const LIST_KEYS = ["view", "account", "capital", "market", "status", "from", "to", "sort", "size", "after", "before"] as const;
export interface TradesListContext {
  view: "log" | "open" | "closed";
  account: string | null;
  capital: CapitalKind | null;
  market: Market | null;
  status: "open" | "closed" | null;
  from: string | null;
  to: string | null;
  sort: "newest" | "oldest";
  size: 10 | 20 | 50;
  after: string | null;
  before: string | null;
}
export type SearchValues = Record<string, string | readonly string[] | undefined>;
export const safeTradeId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
function one(value: SearchValues[string]) { return typeof value === "string" ? value : Array.isArray(value) && value.length === 1 ? value[0] : undefined; }
export function parseTradesContext(input: SearchValues | URLSearchParams) {
  const values: SearchValues = input instanceof URLSearchParams ? Object.fromEntries([...new Set(input.keys())].map(key => [key, input.getAll(key)])) : input;
  const v = (key: string) => one(values[key]);
  const view = v("view") === "open" || v("view") === "closed" ? v("view") as "open" | "closed" : "log";
  const status = view !== "log" ? view : v("status") === "open" || v("status") === "closed" ? v("status") as "open" | "closed" : null;
  const after = v("after"), before = v("before");
  const cursorReset = !!(values.after || values.before) && (!!after && !!before || !!values.after && !safeTradeId(after) || !!values.before && !safeTradeId(before));
  const context: TradesListContext = {
    view, status,
    account: safeTradeId(v("account")) ? v("account")! : null,
    capital: (CAPITAL_KINDS as readonly string[]).includes(v("capital") ?? "") ? v("capital") as CapitalKind : null,
    market: isMarket(v("market")) ? v("market") as Market : null,
    from: isTradingDay(v("from")) ? v("from")! : null,
    to: isTradingDay(v("to")) ? v("to")! : null,
    sort: v("sort") === "oldest" ? "oldest" : "newest",
    size: v("size") === "20" ? 20 : v("size") === "50" ? 50 : 10,
    after: !cursorReset && safeTradeId(after) ? after : null,
    before: !cursorReset && safeTradeId(before) ? before : null,
  };
  const errors: { from?: string; to?: string } = {};
  if (context.from && context.to && context.from > context.to) errors.to = "End day must be on or after start day.";
  const canonicalHref = tradesContextHref(context);
  const original = input instanceof URLSearchParams ? `/app/trades${input.size ? `?${input}` : ""}` : null;
  return { context, errors, cursorReset, canonicalHref, normalized: original !== null && original !== canonicalHref };
}
export function tradesContextHref(context: TradesListContext): string {
  const params = new URLSearchParams();
  if (context.view !== "log") params.set("view", context.view);
  for (const key of ["account", "capital", "market", "from", "to"] as const) if (context[key]) params.set(key, context[key]!);
  if (context.view === "log" && context.status) params.set("status", context.status);
  if (context.sort !== "newest") params.set("sort", context.sort);
  if (context.size !== 10) params.set("size", String(context.size));
  if (context.after) params.set("after", context.after);
  else if (context.before) params.set("before", context.before);
  return `/app/trades${params.size ? `?${params}` : ""}`;
}
export function resetTradesPaging(context: TradesListContext, changes: Partial<TradesListContext> = {}): TradesListContext {
  const next = { ...context, ...changes, after: null, before: null };
  if (next.view !== "log") next.status = next.view;
  return next;
}
/** Only a reconstructed relative URL can ever be used as a navigation destination. */
export function parseTradeReturnTo(input: unknown): TradesListContext | null {
  if (typeof input !== "string" || input.length > 2048 || input.split("?")[0] !== "/app/trades" || /[\\#\u0000-\u0020]/.test(input)) return null;
  try {
    const url = new URL(input, "https://vertsai.invalid");
    if (url.origin !== "https://vertsai.invalid" || url.pathname !== "/app/trades" || url.hash || url.username || url.password) return null;
    if ([...url.searchParams.keys()].some(key => !(LIST_KEYS as readonly string[]).includes(key))) return null;
    const parsed = parseTradesContext(url.searchParams);
    if (Object.keys(parsed.errors).length || parsed.cursorReset) return null;
    return parsed.context;
  } catch { return null; }
}
export function parseTradeTab(value: unknown): TradeTab { return typeof value === "string" && (TRADE_TABS as readonly string[]).includes(value) ? value as TradeTab : "overview"; }
export function tradeDetailHref(id: string, tab: TradeTab, returnTo: string): string {
  if (!safeTradeId(id)) throw new Error("Invalid trade reference.");
  const context = parseTradeReturnTo(returnTo);
  const params = new URLSearchParams({ tab, returnTo: context ? tradesContextHref(context) : "/app/trades" });
  return `/app/trades/${id}?${params}`;
}
export function tradeEditHref(id: string, tab: TradeTab, returnTo: string): string { return tradeDetailHref(id, tab, returnTo).replace(`/${id}?`, `/${id}/edit?`); }
