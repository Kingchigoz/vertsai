"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type ReactNode, type MouseEvent } from "react";
import { ROW_INTERACTIVE_SELECTOR, shouldOpenRow } from "@/lib/trade-row";
import { TradesListView } from "@/components/app/trades/TradesList";
import { TradeDetailShell, type TradeIdentityView } from "@/components/app/trades/TradeDetail";
import { parseTradesContext, resetTradesPaging, tradesContextHref, type TradeTab } from "@/lib/trades-navigation";
import type { TradePageView, TradeDetailBaseView } from "@/lib/trading/trades-presentation";

const scrollKey = (href: string) => `vertsai.trades.scroll:${href}`;
function primary(event: MouseEvent) { return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey; }
function remember(href: string, rowId: string) {
  try { sessionStorage.setItem(scrollKey(href), JSON.stringify({ y: window.scrollY, rowId })); } catch { /* Private browsing may deny session storage. */ }
}
// Keep history intent through the detail -> list remount. Bubble listeners run
// only after the Journal capture guard accepts the history navigation. Intent
// stays in memory, so saved session rows alone cannot steal focus on a new load.
let historyHost: Window | null = null;
let historyReturn: { href: string; serial: number } | null = null;
let historySerial = 0;
const historySubscribers = new Set<() => void>();
function observeTradesHistory() {
  if (historyHost === window) return;
  historyHost = window;
  const returned = () => {
    historyReturn = window.location.pathname === "/app/trades"
      ? { href: `${window.location.pathname}${window.location.search}`, serial: ++historySerial }
      : null;
    for (const subscriber of historySubscribers) subscriber();
  };
  window.addEventListener("popstate", returned);
  window.addEventListener("pageshow", (event) => { if (event.persisted) returned(); });
}
/** Functional transition boundary. Committed results stay visibly pending and inert. */
export function TradesNavigation({ canonicalHref, children }: { canonicalHref: string; children: ReactNode }) {
  const router = useRouter();
  useEffect(() => {
    if (`${location.pathname}${location.search}` !== canonicalHref) router.replace(canonicalHref, { scroll: false });
  }, [canonicalHref, router]);
  return children;
}
export function TradeListController({page, accounts, deleteTrades, children, summary}: {page:TradePageView;accounts:{id:string;name:string}[];deleteTrades:(ids:string[])=>Promise<{deleted:string[];failed:{id:string;message:string}[];warnings?:string[]}>;children?:ReactNode;summary?:ReactNode}) {
  const router=useRouter(), container=useRef<HTMLDivElement>(null);
  const [pending,startTransition]=useTransition(), [actionPending,setActionPending]=useState(false);
  const [selected,setSelected]=useState<Set<string>>(new Set()), [message,setMessage]=useState<string|null>(null);
  useEffect(()=>{
    observeTradesHistory();
    let frame: number | undefined;
    const restore = () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (`${window.location.pathname}${window.location.search}` !== page.canonicalHref) return;
      let record: {y:number;rowId:string}|null=null;
      let explicit = false;
      const history = historyReturn?.href === page.canonicalHref ? historyReturn : null;
      try {
        explicit=sessionStorage.getItem("vertsai.trades.explicitReturn") === page.canonicalHref;
        if (!explicit && !history) return;
        record=JSON.parse(sessionStorage.getItem(scrollKey(page.canonicalHref))??"null");
      } catch { return; }
      if(!record || !Number.isFinite(record.y) || typeof record.rowId !== "string") return;
      const saved=record;
      frame=requestAnimationFrame(()=>{
        if (`${window.location.pathname}${window.location.search}` !== page.canonicalHref) return;
        const acceptedHistory = history !== null && historyReturn?.serial === history.serial;
        let acceptedExplicit = false;
        try { acceptedExplicit = explicit && sessionStorage.getItem("vertsai.trades.explicitReturn") === page.canonicalHref; } catch { /* History can still restore. */ }
        if (!acceptedExplicit && !acceptedHistory) return;
        const origin=page.rows.find(row=>row.id===saved.rowId);
        const links=origin?container.current?.querySelectorAll<HTMLAnchorElement>(`[data-trade-id="${origin.id.replace(/[^A-Za-z0-9_-]/g, "")}"] a[href]`):undefined;
        // Both responsive layouts exist in the DOM. Restore an actionable symbol
        // link in the visible layout, preserving its exact originating page context.
        const link=Array.from(links??[]).find(candidate=>candidate.getAttribute("href")===origin?.detailHref && candidate.getClientRects().length>0);
        (link??document.querySelector<HTMLElement>("[data-trades-heading]"))?.focus({preventScroll:true});
        window.scrollTo({top:Math.max(0,Math.min(saved.y,document.documentElement.scrollHeight-innerHeight)),behavior:"instant"});
        if (acceptedHistory) historyReturn = null;
        if (acceptedExplicit) try { sessionStorage.removeItem("vertsai.trades.explicitReturn"); } catch {}
      });
    };
    historySubscribers.add(restore);
    restore();
    return ()=>{ if (frame !== undefined) cancelAnimationFrame(frame); historySubscribers.delete(restore); };
  },[page.canonicalHref,page.rows]);
  const navigate=(href:string)=>{historyReturn=null;startTransition(()=>router.push(href));};
  const link=(event:MouseEvent<HTMLAnchorElement>,href:string,rowId?:string)=>{
    if(!primary(event))return;
    if(rowId)remember(page.canonicalHref,rowId);
    event.preventDefault();navigate(href);
  };
  const toggle=(id:string,checked:boolean)=>{
    if(checked&&selected.size>=25){setMessage("Select at most 25 trades for one deletion.");return;}
    setMessage(null);setSelected(current=>{const next=new Set(current);if(checked)next.add(id);else next.delete(id);return next;});
  };
  const remove=async()=>{
    if(!selected.size||actionPending||pending||!window.confirm(selected.size===1?"Permanently delete the selected trade and its evidence?":`Permanently delete ${selected.size} selected trades and their evidence?`))return;
    setActionPending(true);
    try { const result=await deleteTrades([...selected]);setSelected(new Set(result.failed.map(f=>f.id)));setMessage(result.failed.length?`${result.deleted.length} deleted. ${result.failed.length} failed: ${result.failed[0].message}`:`${result.deleted.length} deleted.${result.warnings?.length ? ` ${result.warnings.join(" ")}` : ""}`);startTransition(()=>router.refresh()); }
    catch {setMessage("Deletion failed. The selected trades remain here; retry.");} finally {setActionPending(false);}
  };
  const applyFilters=(raw:Record<string,string>):string|null=>{
    const parsed=parseTradesContext(raw);
    if(Object.keys(parsed.errors).length){const error=parsed.errors.to!;setMessage(error);return error;}
    navigate(tradesContextHref(resetTradesPaging(parsed.context)));
    return null;
  };
  const selectPage=()=>{if(page.rows.length>25){setMessage("Select at most 25 trades for one deletion. Select rows individually on this page.");return;}setMessage(null);setSelected(new Set(page.rows.map(r=>r.id)));};
  const openRow=(event:MouseEvent<HTMLElement>,row:{id:string;detailHref:string})=>{
    if(event.button===0&&shouldOpenRow({startedInsideControl:!!(event.target as Element).closest(ROW_INTERACTIVE_SELECTOR),modifierKey:!primary(event),hasTextSelection:!!window.getSelection()?.toString()})){remember(page.canonicalHref,row.id);navigate(row.detailHref);}
  };
  return <TradesListView containerRef={container} page={page} accounts={accounts} pending={pending} actionPending={actionPending} message={message}
    selected={selected} onToggle={toggle} onSelectPage={selectPage} onClearSelection={()=>{setMessage(null);setSelected(new Set());}} onDelete={remove}
    onApplyFilters={applyFilters} onNavigate={navigate} onLinkClick={link} onRowClick={openRow} count={children} summary={summary}/>;
}
export function TradeDetailNavigation({base,tab,identity,children}:{base:TradeDetailBaseView;tab:TradeTab;identity:TradeIdentityView;children:ReactNode}) {
  const router=useRouter(),[pending,startTransition]=useTransition();
  useEffect(() => { observeTradesHistory(); }, []);
  const navigate=(event:MouseEvent<HTMLAnchorElement>,href:string,returning=false)=>{
    if(!primary(event))return;
    historyReturn=null;
    event.preventDefault();
    if(returning)try{sessionStorage.setItem("vertsai.trades.explicitReturn",base.returnHref);}catch{}
    startTransition(()=>router.push(href,{scroll:false}));
  };
  return <TradeDetailShell base={base} tab={tab} identity={identity} pending={pending} onNavigate={navigate}>{children}</TradeDetailShell>;
}
