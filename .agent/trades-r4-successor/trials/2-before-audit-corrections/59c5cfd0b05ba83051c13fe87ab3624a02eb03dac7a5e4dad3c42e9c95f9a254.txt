import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {dirname, relative, resolve} from "node:path";
import {runInNewContext} from "node:vm";
import {describe, it} from "node:test";
import ts from "typescript";
import {emptyTradeEntry, EMPTY_TRADE_FORM_STATE, type TradeFormState} from "../lib/trading/trade-entry.ts";
import type {TradingAccount} from "../lib/trading/accounts.ts";
import {testAccount} from "./helpers/import-firestore.ts";

type Props=Record<string,unknown>;
type Element={type:unknown;props:Props};
const native=createRequire(import.meta.url);
const React=native("react");
const root=process.cwd();
function componentHarness(){
 let stateAt=0,refAt=0;
 const states:unknown[]=[],refs:{current:unknown}[]=[];
 let returnedState:TradeFormState=EMPTY_TRADE_FORM_STATE;
 let receivedAction:unknown;
 const dispatch=()=>{throw Error("The test must retain the action binding, not dispatch an invented action.");};
 const react={...React,useState(initial:unknown){const at=stateAt++;if(!(at in states))states[at]=initial;return [states[at],(value:unknown)=>{states[at]=typeof value==="function"?value(states[at]):value;}];},useRef(initial:unknown){return refs[refAt++]??(refs[refAt-1]={current:initial});},useMemo:(fn:()=>unknown)=>fn(),useCallback:(fn:unknown)=>fn,useEffect:()=>{},useActionState(action:unknown){receivedAction=action;return [returnedState,dispatch,false];}};
 const cache=new Map<string,Props>();
 function load(file:string):Props{
  const path=[resolve(root,file),resolve(root,file)+".ts",resolve(root,file)+".tsx"].find(existsSync);assert.ok(path,file);
  assert.match(relative(root,path),/^(components\/(app|ui)\/|lib\/)/,"closed actual component dependencies");
  if(cache.has(path))return cache.get(path)!;const exports:Props={};cache.set(path,exports);
  let code=ts.transpileModule(readFileSync(path,"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  if(relative(root,path)==="components/app/TradeForm.tsx")code+="\nexports.testBody = TradeFormBody;";
  runInNewContext(code,{exports,console,Intl,Date,URLSearchParams,TextEncoder,require(id:string){
   if(id==="react")return react;
   if(id==="next/navigation")return {useRouter:()=>({push(){throw Error("Unexpected navigation");},refresh(){throw Error("Unexpected refresh");}})};
   if(id==="next/link")return {__esModule:true,default:({children,...props}:Props)=>React.createElement("a",props,children)};
   if(id.startsWith("@/"))return load(id.slice(2));if(id.startsWith("."))return load(resolve(dirname(path),id));
   assert.ok(["react/jsx-runtime","lucide-react"].includes(id),`Unexpected package ${id}`);return native(id);
  }},{filename:path});return exports;
 }
 const body=load("components/app/TradeForm.tsx").testBody as (props:Props)=>Element;
 function expand(value:unknown):Element[]{
  if(!value||typeof value!=="object"||!("props"in value))return [];const element=value as Element;
  if(typeof element.type==="function")return expand(element.type(element.props));
  return [element,...[element.props.children].flat(Infinity).flatMap(expand)];
 }
 return {dispatch,get receivedAction(){return receivedAction;},render(props:Props,state=EMPTY_TRADE_FORM_STATE){stateAt=refAt=0;returnedState=state;return expand(body(props));}};
}
const account:TradingAccount={...testAccount,id:"qa",category:"cash",capitalKind:"cash",status:"active",markets:["stocks","forex"],currency:"CAD"};
const requestId="5ca50b01-2cb2-4e40-8dc4-0ae999da65ce";
function props(mode:"create"|"edit",advanced=false):Props{
 const initial={...emptyTradeEntry("max","stocks","USD"),setupId:"",symbol:"",direction:"long",stillOpen:false,mode:advanced?"fills":"simple",entryPrice:"20.00",quantity:"10",fills:[{sequence:0,side:"buy",quantity:"10",price:"20.00",date:"2026-10-08",time:"09:00",fee:"2.00"}],instrument:{...emptyTradeEntry("max","stocks","USD").instrument},...(mode==="edit"&&advanced?{financialMode:"preserve-unavailable"}: {})};
 return {initial,accounts:[{...account,id:"max",currency:"USD"},account],setups:[{id:"setup",name:"Owned setup",market:"forex",direction:"short",status:"active"}],action:async()=>EMPTY_TRADE_FORM_STATE,mode,revision:mode==="edit"?7:undefined,createRequestId:mode==="create"?requestId:undefined,submitLabel:"Save trade",cancelHref:"/app/trades",returnTo:"/app/trades?account=qa",detailTab:"fills",existingAccountId:"qa",existingCapitalKind:"cash"};
}
function controls(elements:Element[]){return elements.filter(e=>["input","select","textarea"].includes(String(e.type))).map(e=>({type:e.type,name:e.props.name,value:e.props.value,checked:e.props.checked}));}

const longAccountName="QA account with a deliberately long complete display name used to prove labels are retained";
function wrapperFor(elements:Element[],id:string){return elements.find(e=>e.type==="div"&&[e.props.children].flat(Infinity).some(child=>!!child&&typeof child==="object"&&"props" in child&&(child as Element).props.htmlFor===id))!;}
function text(value:unknown):string {if(value===null||value===undefined||typeof value==="boolean")return "";if(typeof value==="string"||typeof value==="number")return String(value);if(Array.isArray(value))return value.map(text).join("");return typeof value==="object"&&"props" in value?text((value as Element).props.children):"";}
describe("R4 Account and Market native selects constrain intrinsic width locally",()=>{
 for(const mode of ["create","edit"] as const)it(`${mode} controls and Field wrappers keep width constraints, native labels and state handlers`,()=>{
  const h=componentHarness(),p=props(mode);p.accounts=[{...account,id:"max",name:longAccountName,currency:"USD",markets:["stocks"]},account];let elements=h.render(p);
  const select=(name:string)=>{const control=elements.find(e=>e.type==="select"&&e.props.name===name);assert.ok(control);return control;};
  for(const name of ["accountId","market"]){const control=select(name);for(const token of ["min-w-0","w-full","max-w-full","truncate"])assert.ok(String(control.props.className).split(/\s+/).includes(token));const wrapper=wrapperFor(elements,name);assert.ok(wrapper);for(const token of ["min-w-0","w-full"])assert.ok(String(wrapper.props.className).split(/\s+/).includes(token));assert.equal(typeof control.props.onChange,"function");assert.equal(control.props.id,name);assert.equal(control.props.name,name);}
  assert.equal(select("accountId").props.value,"max");assert.equal(select("market").props.value,"stocks");assert.ok(elements.some(e=>e.type==="option"&&e.props.value==="max"&&text(e).includes(longAccountName)));assert.ok(elements.some(e=>e.type==="option"&&e.props.value==="forex"&&text(e)==="Forex — not enabled on this account"));for(const name of ["accountId","market"]){const placeholder=[select(name).props.children].flat(Infinity).find(child=>child&&typeof child==="object"&&"props" in child&&(child as Element).props.value==="") as Element;assert.ok(placeholder);assert.equal(placeholder.props.disabled,true);}
  (select("accountId").props.onChange as (event:{target:{value:string}})=>void)({target:{value:"qa"}});elements=h.render(p);assert.equal(select("accountId").props.value,"qa");
  (select("market").props.onChange as (event:{target:{value:string}})=>void)({target:{value:"forex"}});elements=h.render(p);assert.equal(select("market").props.value,"forex");assert.ok(elements.some(e=>e.type==="option"&&e.props.value==="forex"&&text(e)==="Forex"));
  const failed={errors:{accountId:"Choose an account.",market:"Choose an enabled market."},message:"Check fields."};elements=h.render(p,failed);for(const name of ["accountId","market"]){assert.equal(select(name).props["aria-invalid"],true);if(name==="market")assert.ok(String(select(name).props["aria-describedby"]).includes(`${name}-error`));else assert.equal(select(name).props["aria-describedby"],undefined);assert.ok(elements.some(e=>e.type==="p"&&e.props.id===`${name}-error`));}assert.ok(elements.some(e=>e.type==="label"&&e.props.htmlFor==="accountId"));assert.ok(elements.some(e=>e.type==="label"&&e.props.htmlFor==="market"));
  const form=elements.find(e=>e.type==="form")!;assert.equal(form.props.action,h.dispatch);assert.equal(h.receivedAction,p.action);const before=controls(elements),reset=new Event("reset",{cancelable:true});(form.props.onReset as (event:Event)=>void)(reset);assert.equal(reset.defaultPrevented,true);assert.deepEqual(controls(h.render(p,failed)),before);
 });
});
