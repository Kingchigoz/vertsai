import assert from "node:assert/strict";
import {describe,it} from "node:test";
import {digest as serverDigest} from "../lib/trading/import/event-identity.ts";
import {digest,isFinancialAmount,knownFinancial,unavailableFinancial,financialNumber} from "../lib/trading/financial-knowledge.ts";
import {deriveTrade,deriveFinancialTrade,splitFinancialExecutionsOnFlip} from "../lib/trading/trade-derivation.ts";
import {coverageFromCounts,tradeOutcomeCoverage} from "../lib/trading/financial-coverage.ts";
import type {FinancialExecution} from "../lib/trading/executions.ts";
const executions:FinancialExecution[]=[{sequence:0,side:"buy",quantity:"100",price:"10",at:"2026-01-02T10:00:00Z",feeMinor:null,externalId:null,fingerprint:null},{sequence:1,side:"sell",quantity:"100",price:"11",at:"2026-01-02T11:00:00Z",feeMinor:null,externalId:null,fingerprint:null}];
const context={market:"stocks" as const,instrument:{market:"stocks" as const,settlementCurrency:"USD"},currency:"USD"};
describe("F5-01 financial knowledge and shared arithmetic",()=>{
 it("F5-01.01 known zero and unavailable states remain distinct, with exact tagged arms",()=>{
  const zero=knownFinancial(0,"source-reported");assert.ok(isFinancialAmount(zero));assert.equal(financialNumber(zero),0);
  for(const reason of ["not-provided","partial","unresolved","group-only","invalidated"] as const){const missing=unavailableFinancial(reason);assert.ok(isFinancialAmount(missing));assert.equal(financialNumber(missing),null);assert.equal(isFinancialAmount({...missing,amountMinor:0}),false);}
  assert.equal(isFinancialAmount({...zero,reason:"missing"}),false);assert.equal(isFinancialAmount({...zero,amountMinor:NaN}),false);assert.equal(isFinancialAmount({...zero,amountMinor:Number.MAX_SAFE_INTEGER+1}),false);assert.equal(isFinancialAmount(knownFinancial(-1,"source-reported"),true),false);
 });
 it("F5-01.02 hostile accessors, duplicate references and cyclic values refuse without invoking getters",()=>{
  let invoked=false;const hostile=Object.defineProperty({},"state",{get(){invoked=true;throw Error("getter");},enumerable:true});assert.equal(isFinancialAmount(hostile),false);assert.equal(invoked,false);
  assert.equal(isFinancialAmount({...knownFinancial(1,"calculated"),observationRefs:["same","same"]}),false);
  const cyclic:Record<string,unknown>={};cyclic.self=cyclic;assert.equal(isFinancialAmount(cyclic),false);
 });
 it("F5-01.03 canonical browser-safe SHA256 is byte-identical to frozen server hashing",()=>{
  for(const value of [null,{},[1,2],{z:"é𝄞",a:3},"x".repeat(160_000)])assert.equal(digest(value),serverDigest(value));
 });
 it("F5-01.04 gross arithmetic accepts missing fee without invoking the numeric fee constructor",()=>{
  const value=deriveFinancialTrade(executions,context);assert.ok(value.ok);assert.equal(value.trade.grossPnlMinor,10000);assert.equal(value.trade.commissionMinor,null);
  const legacy=executions.map(e=>({...e,feeMinor:0}));const old=deriveTrade(legacy,context);assert.ok(old.ok);assert.equal(old.trade.grossPnlMinor,value.trade.grossPnlMinor);assert.equal(old.trade.commissionMinor,0);
 });
 it("F5-01.05 a reversal split preserves missing fee and exact quantity without invented allocation",()=>{
  const split=splitFinancialExecutionsOnFlip([executions[0],{...executions[1],quantity:"120"}],"stocks");assert.ok(split.ok);assert.equal(split.groups.length,2);assert.equal(split.groups[0][1].quantity,"100");assert.equal(split.groups[1][0].quantity,"20");assert.ok(split.groups.flat().every(e=>e.feeMinor===null));
 });
 it("F5-08.01 incomplete additive coverage withholds full net and labels known subtotal",()=>{
  const value=coverageFromCounts({currency:"USD",totalTrades:3,knownIndividualTrades:1,individualSubtotal:100,groupCoveredTrades:0,groupSubtotal:0,groupCount:0,dataComplete:true});assert.equal(value.status,"incomplete");assert.equal(value.totalMinor,null);assert.equal(value.knownSubtotalMinor,100);assert.equal(value.unknownTrades,2);
  const empty=coverageFromCounts({currency:"USD",totalTrades:0,knownIndividualTrades:0,individualSubtotal:0,groupCoveredTrades:0,groupSubtotal:0,groupCount:0,dataComplete:true});assert.equal(empty.totalMinor,0);assert.equal(empty.status,"complete");
  assert.equal(coverageFromCounts({currency:"USD",totalTrades:1,knownIndividualTrades:2,individualSubtotal:0,groupCoveredTrades:0,groupSubtotal:0,groupCount:0,dataComplete:true}).status,"unavailable");
 });
 it("F5-08.02 unknown closed results never become breakeven or an outcome subset claim",()=>{
  assert.deepEqual(tradeOutcomeCoverage([{status:"closed",netPnlMinor:0},{status:"closed",netPnlMinor:null}]),{status:"incomplete",closedTrades:2,knownIndividualOutcomes:1,unknownIndividualOutcomes:1,dataComplete:true});
 });
});
