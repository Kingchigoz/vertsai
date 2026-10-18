import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { it } from "node:test";
const read=(path:string)=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");
it("summary streams independently through an optional ReactNode slot,Log/invalid range do not query",()=>{
 const page=read("app/app/trades/page.tsx"),controller=read("components/app/trades/TradesNavigation.tsx"),list=read("components/app/trades/TradesList.tsx"),wrapper=read("components/app/trades/TradesSummaryData.tsx");
 assert.match(page,/summary=\{context.view === "log" \? undefined : <Suspense/);assert.match(page,/<TradesSummaryData uid=\{uid\} context=\{context\}/);assert.ok(!page.includes("await getTradesSummary"));assert.ok(!page.includes("summary={aggregate"));
 assert.match(controller,/summary\?:ReactNode/);assert.match(controller,/summary=\{summary\}/);assert.match(list,/summary\?: React.ReactNode/);assert.match(list,/\{props.summary\}/);assert.ok(!list.includes("rows.length > 0 ? <TradesSummaryBand"));assert.match(wrapper,/if \(context.view === "log"\) return null/);assert.match(wrapper,/result=\{result\}/);
});
it("presentation accepts exact DTO, hides only ready empty scope, retains frames and derives no metrics",()=>{
 const band=read("components/app/trades/TradesSummaryBand.tsx");assert.match(band,/result\?: TradesSummaryResult/);assert.match(band,/result\?\.state === "ready" && result.summary.scope.includedTrades === 0/);assert.match(band,/result.retryable/);assert.match(band,/href=\{result.retryHref\}/);const parts=read("components/app/trades/TradesSummaryParts.tsx");assert.match(parts,/xl:grid-cols-\[minmax\(0,1.06fr\)/);assert.ok(!band.includes("Not available yet"));/* Final presentation (Claude, 2026-10-08) replaced the technical-phase placeholder frames. */assert.ok(!band.includes("JSON.stringify"));assert.ok(!band.includes(".reduce("));assert.ok(!band.includes("getTradesSummary"));
});
it("all30exact equality/day-direction indexes retain ordering and matching implicit document suffix",()=>{
 const value=JSON.parse(read("firestore.indexes.json"));const equalities=["accountId","capitalKind","market","status"];
 for(let mask=1;mask<16;mask++)for(const direction of ["ASCENDING","DESCENDING"]){const fields=[...equalities.filter((_,i)=>mask&(1<<i)).map(fieldPath=>({fieldPath,order:"ASCENDING"})),{fieldPath:"tradingDay",order:direction}];assert.ok(value.indexes.some((index:{collectionGroup:string;queryScope:string;fields:unknown[]})=>index.collectionGroup === "trades"&&index.queryScope === "COLLECTION"&&JSON.stringify(index.fields) === JSON.stringify(fields)),`${mask}:${direction}`);assert.equal(fields.at(-1)!.order,direction);}
 const supportFields=[
  ["urgent","resolvedAt","createdAt"],
  ["privacyRequest","resolvedAt","privacyDueAt"],
  ["ownerEmail","resolvedAt","deadlineAt"],
  ["ownerEmail","privacyRequest","resolvedAt","privacyDueAt"],
 ];
 assert.deepEqual(value.indexes.filter((index:{collectionGroup:string})=>index.collectionGroup==="supportIssues"),supportFields.map(fields=>({collectionGroup:"supportIssues",queryScope:"COLLECTION",fields:fields.map(fieldPath=>({fieldPath,order:"ASCENDING"}))})));
 assert.equal(value.indexes.filter((index:{collectionGroup:string})=>index.collectionGroup!=="supportIssues").length,48);
 assert.equal(value.indexes.length,52);assert.equal(value.fieldOverrides.length,22);
});
it("account financial-group aggregation has an index covering its filters and both sum fields",()=>{
 const value=JSON.parse(read("firestore.indexes.json"));
 const fields=["accountId","state","activeMemberCount","activeNetMinor"].map(fieldPath=>({fieldPath,order:"ASCENDING"}));
 assert.equal(value.indexes.filter((index:{collectionGroup:string;queryScope:string;fields:unknown[]})=>index.collectionGroup === "importFinancialGroups"&&index.queryScope === "COLLECTION"&&JSON.stringify(index.fields) === JSON.stringify(fields)).length,1);
});
