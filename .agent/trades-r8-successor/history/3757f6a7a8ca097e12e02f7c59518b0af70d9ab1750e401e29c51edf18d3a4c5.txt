import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTradesContext,parseTradeReturnTo,tradeDetailHref,tradeEditHref,tradesContextHref,resetTradesPaging,parseTradeTab } from "../lib/trades-navigation.ts";
describe("canonical Trades navigation",()=>{
  it("strict defaults, only 10/20/50, forced status and date validation",()=>{
    assert.equal(parseTradesContext({size:"25"}).context.size,10);
    for(const size of [10,20,50])assert.equal(parseTradesContext({size:String(size)}).context.size,size);
    assert.equal(parseTradesContext({view:"open",status:"closed"}).context.status,"open");
    assert.equal(parseTradesContext({view:"closed",status:"open"}).context.status,"closed");
    assert.ok(parseTradesContext({from:"2026-10-02",to:"2026-10-01"}).errors.to);
    assert.equal(parseTradesContext({from:"2026-02-30"}).context.from,null);
  });
  it("rejects ambiguous account and incompatible cursors, canonicalizes all supported intersections",()=>{
    assert.equal(parseTradesContext({account:["one","two"]}).context.account,null);
    assert.equal(parseTradesContext({after:"one",before:"two"}).cursorReset,true);
    const value=parseTradesContext({view:"closed",account:"a",capital:"cash",market:"stocks",from:"2026-01-01",to:"2026-10-08",sort:"oldest",size:"50",before:"t"}).context;
    assert.deepEqual(parseTradeReturnTo(tradesContextHref(value)),value);
    assert.equal(resetTradesPaging(value,{sort:"newest"}).before,null);
  });
  it("return destinations reject external schemes, encoded path tricks, nested URLs, hashes and foreign query keys",()=>{
    for(const value of ["https://evil.test/app/trades","//evil.test/app/trades","javascript:alert(1)","/app/trades#x","/app/trades?returnTo=x","/app/trades?tvwidgetsymbol=NASDAQ:MSFT","/app/trades/../trades","/app/trades/%2e%2e/trades","/app/%74rades","/app/trades?after=x&before=y","/app/trades?from=2026-10-08&to=2026-10-01","/app/trades?account="+"x".repeat(2100)])assert.equal(parseTradeReturnTo(value),null,value);
  });
  it("detail/edit hrefs preserve original sequence and selected tab",()=>{
    const context=parseTradesContext({view:"open",account:"a",size:"20",after:"t1",sort:"oldest"}).context;
    const href=tradeDetailHref("t2","journal",tradesContextHref(context));
    const url=new URL(href,"https://vertsai.test");
    assert.deepEqual(parseTradeReturnTo(url.searchParams.get("returnTo")),context);
    assert.equal(url.searchParams.get("tab"),"journal");
    assert.ok(tradeEditHref("t2","journal",tradesContextHref(context)).startsWith("/app/trades/t2/edit?"));
    assert.equal(parseTradeTab(["chart","journal"]),"overview");
    assert.throws(()=>tradeDetailHref("../foreign","overview","/app/trades"));
  });
});

// Execute the actual component effect, including React's StrictMode cleanup/replay.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import { activeListTree, elements, renderComponent, row, type Element } from "./helpers/trades-ux-behavior.ts";
function restoreFixture({strict=false,marker="/app/trades",canonicalHref="/app/trades",y=800,available=true,linkVisible=true,mobile=false,savedId=row.id}:{strict?:boolean;marker?:string|null;canonicalHref?:string;y?:number;available?:boolean;linkVisible?:boolean;mobile?:boolean;savedId?:string}={}) {
  const effects:(()=>void|(()=>void))[]=[],frames=new Map<number,()=>void>(),events:unknown[]=[],pushes:string[]=[];
  const storage=new Map<string,string>([[`vertsai.trades.scroll:${canonicalHref}`,JSON.stringify({y,rowId:savedId})]]);
  if(marker!==null)storage.set("vertsai.trades.explicitReturn",marker);
  const originRow={...row,detailHref:tradeDetailHref(row.id,"overview",canonicalHref)};
  let sequence=0;
  type FocusTarget={tagName:string;getAttribute:(name:string)=>string|null;getClientRects:()=>unknown[];focus:(options:unknown)=>void};
  const document:{activeElement:FocusTarget|null;documentElement:{scrollHeight:number};querySelector:(selector:string)=>FocusTarget}={activeElement:null,documentElement:{scrollHeight:3000},querySelector(selector){assert.equal(selector,"[data-trades-heading]");return heading;}};
  const target=(tagName:string,label:string,visible:boolean,href:string|null):FocusTarget=>({tagName,getAttribute(name){return name==="href"?href:null;},getClientRects:()=>visible?[{}]:[],focus(options){assert.deepEqual(JSON.parse(JSON.stringify(options)),{preventScroll:true});document.activeElement=this;events.push(label);}});
  const desktopLink=target("A","link",linkVisible&&!mobile,originRow.detailHref),mobileLink=target("A","link",linkVisible&&mobile,originRow.detailHref),heading=target("H1","heading",true,null);
  const component:Record<string,(props:unknown)=>Element>={};
  const source=readFileSync("components/app/trades/TradesNavigation.tsx","utf8");
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  runInNewContext(code,{exports:component,require:(name:string)=>name==="react"?{
    useEffect:(effect:()=>void|(()=>void))=>effects.push(effect),useRef:()=>({current:{querySelectorAll:(selector:string)=>{assert.equal(selector,`[data-trade-id="${row.id}"] a[href]`);return available?[desktopLink,mobileLink]:[];}}}),
    useState:(value:unknown)=>[typeof value==="function"?value():value,()=>{}],useTransition:()=>[false,(fn:()=>void)=>fn()]
  }:name==="next/navigation"?{useRouter:()=>({push:(href:string)=>pushes.push(href)})}:name==="react/jsx-runtime"?{jsx:(type:unknown,props:Record<string,unknown>)=>({type,props}),jsxs:(type:unknown,props:Record<string,unknown>)=>({type,props})}:{CAPITAL_KINDS:[],MARKETS:[]},
  sessionStorage:{getItem:(key:string)=>storage.get(key),setItem:(key:string,value:string)=>storage.set(key,value),removeItem:(key:string)=>storage.delete(key)},requestAnimationFrame:(fn:()=>void)=>{frames.set(++sequence,fn);return sequence;},cancelAnimationFrame:(id:number)=>frames.delete(id),
  document,window:{scrollY:y,scrollTo:({top}:{top:number})=>events.push(top)},innerHeight:800,Set});
  const actual=activeListTree();
  const controller=component.TradeListController({page:{...actual.props.page,rows:available?[originRow]:[],context:parseTradeReturnTo(canonicalHref),canonicalHref},accounts:[],deleteTrades:()=>{}});
  const list=actual.h.render(actual.h.exports.TradesListView,{...actual.props,...controller.props});
  const symbolElement=elements(list).find(element=>element.props.href===originRow.detailHref && element.props.children===row.symbol)!;
  if(available){
    assert.ok(symbolElement,"the actual list renders the symbol link with the exact detail destination");
    const html=renderComponent("components/app/trades/TradesList.tsx","TradesListView",{...actual.props,...controller.props});
    const anchors=[...html.matchAll(/<a\b([^>]*)>([^<]+)<\/a>/g)];
    assert.ok(anchors.some(([,attributes,text])=>text===row.symbol && attributes.includes(`href="${originRow.detailHref.replaceAll("&","&amp;")}"`)),"the active SSR symbol target is a native anchor, so browser Enter activation applies");
  }
  const cleanup=effects[0]();if(strict){if(typeof cleanup==="function")cleanup();effects[0]();}
  return {detailHref:originRow.detailHref,storage,events,frames,document,desktopLink,mobileLink,heading,pushes,flush(){for(const fn of frames.values())fn();frames.clear();},cleanup,
    pressEnter(){
      // Model the browser's Enter-to-click default action for a focused native
      // anchor, then execute the actual list link and controller click handlers.
      assert.ok(document.activeElement);
      assert.equal(document.activeElement.tagName,"A");
      assert.equal(document.activeElement.getAttribute("href"),symbolElement.props.href);
      let prevented=false;
      (symbolElement.props.onClick as (event:unknown)=>void)({button:0,metaKey:false,ctrlKey:false,shiftKey:false,altKey:false,preventDefault(){prevented=true;}});
      assert.equal(prevented,true);
    }};
}
describe("explicit return scroll restoration",()=>{
  it("survives StrictMode cleanup/replay and consumes only after actual restoration",()=>{
    const f=restoreFixture({strict:true});assert.equal(f.storage.get("vertsai.trades.explicitReturn"),"/app/trades");f.flush();assert.deepEqual(f.events,["link",800]);assert.equal(f.storage.has("vertsai.trades.explicitReturn"),false);
  });
  it("clamps to document bounds and falls back to the heading for a removed row",()=>{
    const high=restoreFixture({strict:true,y:99999,available:false});high.flush();assert.deepEqual(high.events,["heading",2200]);
    const low=restoreFixture({y:-200});low.flush();assert.deepEqual(low.events,["link",0]);
  });
  it("returns focus to the actual symbol anchor and Enter reopens its exact origin context on desktop and mobile",()=>{
    for(const mobile of [false,true]){
      const canonicalHref="/app/trades?view=closed&account=account&size=20&after=previous";
      const f=restoreFixture({strict:true,mobile,canonicalHref,marker:canonicalHref});f.flush();
      assert.equal(f.document.activeElement,mobile?f.mobileLink:f.desktopLink);
      assert.ok(f.document.activeElement);
      assert.equal(f.document.activeElement.tagName,"A");
      assert.equal(f.document.activeElement.getAttribute("href"),f.detailHref);
      assert.equal(new URL(f.detailHref,"https://vertsai.test").searchParams.get("returnTo"),canonicalHref);
      f.pressEnter();assert.deepEqual(f.pushes,[f.detailHref]);
      assert.deepEqual(JSON.parse(f.storage.get(`vertsai.trades.scroll:${canonicalHref}`)!),{y:800,rowId:row.id});
      assert.equal(f.storage.has("vertsai.trades.explicitReturn"),false);
    }
  });
  it("falls back safely to the heading when the originating link is hidden or no exact saved trade remains",()=>{
    for(const options of [{linkVisible:false},{savedId:"foreign-trade"},{savedId:row.id+"!"}]){
      const f=restoreFixture(options);f.flush();assert.equal(f.document.activeElement,f.heading);
      assert.deepEqual(f.events,["heading",800]);assert.deepEqual(f.pushes,[]);
    }
  });
  it("leaves browser Back/Forward authoritative and ignores a replaced return request",()=>{
    for(const marker of [null,"/app/trades?view=open"]){const f=restoreFixture({strict:true,marker});f.flush();assert.deepEqual(f.events,[]);assert.equal(f.storage.get("vertsai.trades.explicitReturn"),marker??undefined);}
    const f=restoreFixture();f.storage.set("vertsai.trades.explicitReturn","/app/trades?view=closed");f.flush();assert.deepEqual(f.events,[]);assert.equal(f.storage.get("vertsai.trades.explicitReturn"),"/app/trades?view=closed");
  });
});
