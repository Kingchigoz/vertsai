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
describe("TradeForm retains state-owned values when React requests an action reset",()=>{
 for(const mode of ["create","edit"] as const)for(const advanced of [false,true])it(`${mode} ${advanced?"fills":"simple"} cancels a cancelable reset event and keeps action/attempt/control bindings after validation`,()=>{
  const h=componentHarness(),p=props(mode,advanced);let edited=h.render(p);
  // This exercises actual component handlers and rendered props; native DOM reset is
  // verified separately in the browser, not simulated by this hook harness.
  const change=(name:string,value:string,checked?:boolean)=>{
   const control=edited.find(e=>e.props.name===name&&(name!=="direction"||e.props.value===value));assert.ok(control);
   (control.props.onChange as (event:{target:{value:string;checked?:boolean}})=>void)({target:{value,checked}});edited=h.render(p);
  };
  change("accountId","qa");change("market","forex");change("setupId","setup");change("symbol","EURUSD");
  if(advanced)change("fill.side","sell");else{change("direction","short");change("stillOpen","",true);}
  const before=edited,form=before.find(e=>e.type==="form")!;
  assert.equal(h.receivedAction,p.action);assert.equal(form.props.action,h.dispatch);assert.equal(typeof form.props.onSubmit,"function");assert.equal(form.props.noValidate,true);
  const event=new Event("reset",{cancelable:true});(form.props.onReset as (event:Event)=>void)(event);assert.equal(event.defaultPrevented,true);
  const failed={errors:{entryDate:"Choose an entry date."},message:"Check the highlighted fields."};const after=h.render(p,failed),afterForm=after.find(e=>e.type==="form")!;
  assert.deepEqual(controls(after),controls(before));assert.equal(afterForm.props.action,h.dispatch);assert.equal(h.receivedAction,p.action);
  const values=controls(after);assert.equal(values.find(e=>e.name==="accountId")?.value,"qa");assert.equal(values.find(e=>e.name==="market")?.value,"forex");assert.equal(values.find(e=>e.name==="setupId")?.value,"setup");assert.equal(values.find(e=>e.name==="symbol")?.value,"EURUSD");
  if(advanced)assert.equal(values.find(e=>e.name==="fill.side")?.value,"sell");else assert.equal(values.find(e=>e.name==="direction"&&e.value==="short")?.checked,true);
  if(!advanced)assert.equal(values.find(e=>e.name==="stillOpen")?.checked,true);
  if(mode==="create")assert.equal(values.find(e=>e.name==="createRequestId")?.value,requestId);else{assert.equal(values.find(e=>e.name==="revision")?.value,7);assert.equal(values.some(e=>e.name==="financialEditAcknowledgment"),advanced);}
  const repeated=new Event("reset",{cancelable:true});(afterForm.props.onReset as (event:Event)=>void)(repeated);assert.equal(repeated.defaultPrevented,true);
  assert.equal(after.filter(e=>e.type==="button"&&e.props.type==="reset").length,0);
 });
});
