"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import {
  tradingViewWidgetConfig,
  type TradingViewSymbolRequest,
  canEmbedTradingViewSymbol,
} from "@/lib/trading/tradingview-symbols";

export type WidgetLoadState = "loading" | "embedded" | "failed";

/**
 * An opaque disposable builder isolates the official script's tvwidgetsymbol URL
 * override and global listeners. It reports the official generated URL; the chart
 * itself then runs at TradingView's own origin so its cookie/storage APIs work.
 */
export function tradingViewEmbedDocument(config: NonNullable<ReturnType<typeof tradingViewWidgetConfig>>, token: string) {
  const json = JSON.stringify(config).replace(/</g, "\\u003c");
  const safeToken = JSON.stringify(token).replace(/</g, "\\u003c");
  return `<!doctype html><html><head><meta name="referrer" content="no-referrer"><style>html,body{margin:0;height:100%;width:100%}.tradingview-widget-container{height:100%;width:100%}</style></head><body>
<div class="tradingview-widget-container"><div class="tradingview-widget-container__widget" style="height:calc(100% - 32px);width:100%"></div><div class="tradingview-widget-copyright"><a href="https://www.tradingview.com/" target="_blank" rel="noopener nofollow"><span class="blue-text">Track all markets on TradingView</span></a></div></div>
<script>const report=(state)=>parent.postMessage({type:"vertsai-tradingview",token:${safeToken},state},"*");
const container=document.querySelector(".tradingview-widget-container");
const observer=new MutationObserver(()=>{const frame=container.querySelector("iframe");if(frame){observer.disconnect();parent.postMessage({type:"vertsai-tradingview",token:${safeToken},state:"configured",url:frame.src},"*");}});observer.observe(container,{childList:true,subtree:true});
const script=document.createElement("script");script.src="https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js";script.async=true;script.textContent=${JSON.stringify(json)};script.onerror=()=>report("failed");container.appendChild(script);</script>
</body></html>`;
}

/** Validate the exact URL emitted by the hosted script; never invent a widget URL. */
export function validateGeneratedTradingViewUrl(value: unknown, config: NonNullable<ReturnType<typeof tradingViewWidgetConfig>>): string | null {
  if (typeof value !== "string" || value.length > 8_000) return null;
  try {
    const url = new URL(value);
    if (url.origin !== "https://www.tradingview-widget.com" || url.pathname !== "/embed-widget/advanced-chart/" || url.username || url.password) return null;
    if (url.search !== "?locale=en") return null;
    const settings = JSON.parse(decodeURIComponent(url.hash.slice(1))) as Record<string, unknown>;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) return null;
    for (const [key, expected] of Object.entries(config)) {
      if (key !== "locale" && settings[key] !== expected) return null;
    }
    const generated = new Set(["width", "height", "utm_source", "utm_medium", "utm_campaign", "page-uri"]);
    if (Object.keys(settings).some((key) => !Object.hasOwn(config, key) && !generated.has(key))) return null;
    if (settings.width !== "100%" || settings.height !== "100%" || settings.utm_source !== "" || settings.utm_medium !== "widget_new" || settings.utm_campaign !== "advanced-chart" || settings["page-uri"] !== "__NHTTP__") return null;
    return url.href;
  } catch { return null; }
}

/** Exported lifecycle seam so cleanup/late-event behavior can be exercised without market data. */
export function mountTradingViewWidget(host: HTMLElement, config: NonNullable<ReturnType<typeof tradingViewWidgetConfig>>, onState: (state: WidgetLoadState) => void): () => void {
  const frame = document.createElement("iframe");
  const token = crypto.randomUUID();
  let chart: HTMLIFrameElement | null = null;
  let active = true;
  let settled = false;
  frame.title = `TradingView chart: ${config.symbol}`;
  frame.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox");
  frame.referrerPolicy = "no-referrer";
  frame.style.cssText = "display:none";
  const report = (state: WidgetLoadState) => {
    if (!active || settled) return;
    settled = true;
    window.clearTimeout(timeout);
    onState(state);
  };
  const onMessage = (event: MessageEvent) => {
    if (chart || !active || settled) return;
    if (event.source !== frame.contentWindow || event.data?.type !== "vertsai-tradingview" || event.data?.token !== token) return;
    if (event.data.state === "failed") { report("failed"); return; }
    if (event.data.state !== "configured") return;
    const url = validateGeneratedTradingViewUrl(event.data.url, config);
    if (!url) { report("failed"); return; }
    chart = document.createElement("iframe");
    chart.title = `TradingView chart: ${config.symbol}`;
    // The renderer is genuinely cross-origin. Only the opaque builder runs srcdoc.
    chart.setAttribute("sandbox", "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox");
    chart.referrerPolicy = "no-referrer";
    chart.style.cssText = "border:0;width:100%;height:100%;display:block";
    chart.addEventListener("load", () => report("embedded"), { once: true });
    chart.addEventListener("error", () => report("failed"));
    chart.src = url;
    frame.remove();
    host.appendChild(chart);
  };
  const timeout = window.setTimeout(() => { if (!settled) report("failed"); }, 25_000);
  window.addEventListener("message", onMessage);
  frame.addEventListener("error", () => report("failed"));
  frame.srcdoc = tradingViewEmbedDocument(config, token);
  host.appendChild(frame);
  return () => {
    active = false;
    window.clearTimeout(timeout);
    window.removeEventListener("message", onMessage);
    // Removing the whole window disposes the hosted script and its iframe/listeners.
    frame.remove();
    chart?.remove();
  };
}

export function TradingViewChart({ resolution, theme }: { resolution: TradingViewSymbolRequest; theme: "light" | "dark" }) {
  const workspaceTheme = useSyncExternalStore(subscribeTheme, () => {
    const value = document.documentElement.dataset.theme;
    return value === "light" || value === "dark" ? value : theme;
  }, () => theme);
  if (!canEmbedTradingViewSymbol(resolution)) return <UnavailableChart />;
  const config = tradingViewWidgetConfig(resolution, workspaceTheme);
  const configKey = JSON.stringify(config);
  return <WidgetChart key={configKey} configKey={configKey} />;
}

function UnavailableChart() {
  return <section aria-label="TradingView chart">
    <div className="border-line bg-bg flex h-[420px] flex-col items-center justify-center rounded-xl border px-6 text-center sm:h-[520px]" role="status">
      <CloudOff className="text-faint size-5" strokeWidth={1.5} aria-hidden="true" />
      <p className="mt-3 text-[0.9375rem] font-medium">Chart unavailable</p>
      <p className="text-muted mt-1 max-w-[44ch] text-small">This continuous futures symbol needs an exchange. Open it in TradingView to choose the intended instrument.</p>
    </div>
    <p className="text-faint mt-3 text-small">Market data availability and delays are set by TradingView.</p>
  </section>;
}

function subscribeTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

function WidgetChart({ configKey }: { configKey: string }) {
  // Server refreshes supply new objects for the same settings. Only a change to
  // their values should dispose the hosted iframe and its current chart state.
  const config = useMemo(() => JSON.parse(configKey) as NonNullable<ReturnType<typeof tradingViewWidgetConfig>>, [configKey]);
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<WidgetLoadState>("loading");
  const [attempt, setAttempt] = useState(0);
  const { symbol, theme } = config;
  useEffect(() => {
    if (!host.current) return;
    // Parent keys by all configuration values; retries also create a fresh window.
    return mountTradingViewWidget(host.current, { ...config, symbol, theme }, setState);
  }, [attempt, symbol, theme, config]);
  return <section aria-label="TradingView chart">
    <div className="border-line bg-bg relative h-[420px] overflow-hidden rounded-xl border sm:h-[520px]" aria-busy={state === "loading"}>
      <div ref={host} style={{ height: "calc(100% - 44px)", width: "100%" }} />
      <div className="tradingview-widget-copyright flex h-11 items-center justify-center text-center text-[13px]"><a href="https://www.tradingview.com/" target="_blank" rel="noopener nofollow" className="inline-flex min-h-11 items-center"><span className="blue-text">Track all markets on TradingView</span></a></div>
      {state === "loading" ? <div role="status" className="pointer-events-none absolute inset-x-0 top-0 bottom-11 flex flex-col items-center justify-center gap-5">
        <div aria-hidden="true" className="flex h-16 items-end gap-1.5">
          {[28, 44, 36, 56, 40, 62, 48].map((height, bar) => <span key={bar} className="bg-surface-raised/70 block w-2 rounded-sm motion-safe:animate-pulse" style={{ height }} />)}
        </div>
        <p className="text-faint text-small">Loading TradingView chart</p>
      </div> : null}
      {state === "failed" ? <div role="alert" className="bg-surface absolute inset-x-0 top-0 bottom-11 flex flex-col items-center justify-center gap-1 px-6 text-center">
        <span className="border-line bg-bg/40 text-faint flex size-10 items-center justify-center rounded-xl border">
          <CloudOff className="size-5" strokeWidth={1.5} aria-hidden="true" />
        </span>
        <p className="mt-3 text-[0.9375rem] font-medium">The chart did not load</p>
        <p className="text-muted max-w-[44ch] text-small">TradingView did not respond. Your trade record is not affected.</p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button type="button" className="border-line-strong text-text hover:bg-surface-raised inline-flex h-10 min-h-11 cursor-pointer items-center justify-center gap-2 rounded-full border px-5 text-small font-medium transition-colors duration-150 sm:min-h-10" onClick={() => { setState("loading"); setAttempt((value) => value + 1); }}>
            <RefreshCw className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Retry chart
          </button>
        </div>
      </div> : null}
    </div>
    <p className="text-faint mt-3 text-small">Market data availability and delays are set by TradingView.</p>
  </section>;
}
