import assert from "node:assert/strict";
import {describe,it} from "node:test";
import {emptyTradeEntry,tradeToEntryInput,buildTradeEntry,buildFinancialTradeEditEntry} from "../lib/trading/trade-entry.ts";
import {buildTrade,buildFinancialTrade,financialEditChangesEconomics} from "../lib/trading/trades.ts";
import {knownFinancial,unavailableFinancial} from "../lib/trading/financial-knowledge.ts";
import {evaluateGenericImport} from "../lib/trading/import/generic-evaluation.ts";
import type {TradingAccount} from "../lib/trading/accounts.ts";
import type {FinancialExecution} from "../lib/trading/executions.ts";
import {testAccount} from "./helpers/import-firestore.ts";
import {phase5Fixture} from "./helpers/import-phase-5.ts";
const executions:FinancialExecution[]=[{sequence:0,side:"buy",quantity:"10",price:"10",at:"2026-10-08T13:00:00Z",feeMinor:0,externalId:null,fingerprint:null},{sequence:1,side:"sell",quantity:"10",price:"11",at:"2026-10-08T14:00:00Z",feeMinor:0,externalId:null,fingerprint:null}];
const account=(currency:string):TradingAccount=>({...testAccount,id:"qa",currency,category:"cash",capitalKind:"cash",status:"active",markets:["stocks"]});
function stored(currency:string,fees:number|null,fillFee:number|null,financial?:unknown){return {accountId:"qa",market:"stocks" as const,symbol:"NVDA",direction:"long",instrument:{market:"stocks" as const,settlementCurrency:currency},executions:executions.map(e=>({...e,feeMinor:fillFee})),otherFeesMinor:fees,...(financial?{financial}:{}),journal:{notes:"Legacy prose stays stored",reflection:"Legacy reflection stays stored"}};}
describe("R4 edit fees display every known amount and reserve blank for unavailable",()=>{
 for(const [currency,zero,positive,rebate] of [["USD","0.00","1.25","-1.25"],["JPY","0","125","-125"],["KWD","0.000","0.125","-0.125"]] as const)for(const financial of [undefined,{otherFees:knownFinancial(0,"source-reported"),commission:knownFinancial(0,"source-reported")}])it(`${currency} ${financial?"financial":"legacy"} zero, positive, rebate and unavailable fees preserve exact currency units`,()=>{
  for(const [amount,expected] of [[0,zero],[125,positive],[-125,rebate],[null,""]] as const){const trade=stored(currency,amount,amount,financial),before=structuredClone(trade),entry=tradeToEntryInput(trade,"America/New_York",currency);assert.equal(entry.fees,expected);assert.ok(entry.fills.every(fill=>fill.fee===expected));assert.deepEqual(trade,before);assert.equal(entry.mode,financial||amount!==0?"fills":"simple");assert.equal(entry.financialMode,financial?"preserve-unavailable":undefined);assert.equal(Object.hasOwn(entry,"journal"),false);assert.equal(Object.hasOwn(entry,"notes"),false);}
 });
 it("mixed per-fill costs retain each null, zero, positive and signed rebate",()=>{
  const trade=stored("USD",0,0);trade.executions=[...trade.executions.map((e,i)=>({...e,feeMinor:i===0?null:0})),{...executions[1],sequence:2,at:"2026-10-08T15:00:00Z",feeMinor:125},{...executions[1],sequence:3,at:"2026-10-08T16:00:00Z",feeMinor:-25}];const entry=tradeToEntryInput(trade,"UTC","USD");assert.deepEqual(entry.fills.map(fill=>fill.fee),["","0.00","1.25","-0.25"]);assert.equal(entry.fees,"0.00");assert.equal(entry.mode,"fills");
 });
 for(const currency of ["USD","JPY","KWD"])it(`${currency} new forms keep intentional blank fee defaults`,()=>{const entry=emptyTradeEntry("qa","stocks",currency);assert.equal(entry.fees,"");assert.ok(entry.fills.every(fill=>fill.fee===""));});
 it("legacy zero and rebate roundtrips keep executions and derived financial results",()=>{
  for(const fees of [0,125,-125]){const on=account("USD"),trade=stored("USD",fees,0),entry=tradeToEntryInput(trade,on.timezone,on.currency),parsed=buildTradeEntry(entry,on);assert.ok(parsed.ok);const built=buildTrade(parsed.input,on);assert.ok(built.ok);assert.equal(built.trade.otherFeesMinor,fees);assert.equal(built.trade.feesTotalMinor,fees);assert.equal(built.trade.netPnlMinor,1000-fees);assert.ok(built.trade.executions.every(e=>e.feeMinor===0));const reopened=tradeToEntryInput(built.trade,on.timezone,on.currency);assert.deepEqual(reopened,entry);}
 });
 it("financial edit parsing keeps null unavailable and explicit known zero distinct",()=>{
  for(const amount of [null,0,125,-125]){const on=account("USD"),financial={otherFees:amount===null?unavailableFinancial("not-provided"):knownFinancial(amount,"source-reported")},trade=stored("USD",amount,amount,financial),before=structuredClone(trade),entry=tradeToEntryInput(trade,on.timezone,on.currency),parsed=buildFinancialTradeEditEntry(entry,on);assert.ok(parsed.ok);assert.equal(parsed.input.otherFeesMinor,amount);assert.ok(parsed.input.executions.every(e=>e.feeMinor===amount));assert.deepEqual(trade,before);assert.equal(parsed.input.financialMode,"preserve-unavailable");}
 });
 it("authentic source financial state and metadata-only economics survive reopening unchanged",()=>{
  const fixture=phase5Fixture(),work=evaluateGenericImport(fixture.input,2).normalizedPlan!;assert.ok(work.length);const item=work[0];assert.ok("financial" in item.input);const built=buildFinancialTrade(item.input,fixture.account,new Date("2026-10-09T00:00:00Z"),item.financialGroup??undefined);assert.ok(built.ok);const trade={...built.trade,id:item.tradeId,setup:null},before=structuredClone(trade),entry=tradeToEntryInput(trade,fixture.account.timezone,"USD"),parsed=buildFinancialTradeEditEntry(entry,fixture.account);assert.ok(parsed.ok);assert.equal(entry.financialMode,"preserve-unavailable");assert.equal(entry.mode,"fills");assert.equal(parsed.input.otherFeesMinor,null);assert.ok(parsed.input.executions.every(e=>e.feeMinor===null));assert.equal(financialEditChangesEconomics(trade,parsed.input),false);assert.deepEqual(trade,before);assert.equal(trade.financial.basisState,"source-valid");
 });
});
