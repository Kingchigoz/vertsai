import assert from 'node:assert/strict';
import {test} from 'node:test';
import {projectSharedImportLayout,decodeSharedImportLayout,isShareableImportHeader,sharedImportCohortId,sharedImportVariantId,sharedImportChangedColumns} from '../lib/trading/import/shared-layout.ts';
import {createImportLearningTally,updateImportLearningTally,recordImportLearningExposure,decodeImportLearningTally,currentSharedImportLayout} from '../lib/trading/import/learning-tally.ts';
import {sharedLayoutFixture} from './helpers/shared-layout-fixture.ts';
import {suggestImportDatePatterns,suggestImportSideWords,recognizedImportSideWord} from '../lib/trading/import/format-questions.ts';
import {TRADOVATE_CASH_HISTORY_AVAILABLE,matchExactCashHistoryRows} from '../lib/trading/import/cash-history.ts';
const fixture=()=>{const f=sharedLayoutFixture();const layout=projectSharedImportLayout('other',f.source,f.draft);assert.ok(layout);return {...f,layout};};
test('shared projection contains only headers and column meanings, never source values or authority',()=>{
 const {source,draft,layout}=fixture();assert.equal(decodeSharedImportLayout(layout)?.platformId,'other');
 const serialized=JSON.stringify(layout);for(const forbidden of ['PRIVATE_SYMBOL','PRIVATE_FILENAME','2026-10-01','America/New_York','USD','owner','accountId','confirmedAt','transforms','feeSemantics','pricesAreExact'])assert.ok(!serialized.includes(forbidden),forbidden);
 assert.deepEqual(Object.keys(layout).sort(),['version','platformId','structuralSchemaFingerprint','headers','delimiter','columns','datePattern','sideWords','rowKind'].sort());
 assert.notEqual(sharedImportCohortId(layout),sharedImportCohortId({...layout,platformId:'ibkr'}));
 for(const value of ['100','2026-10-01','king@example.com','King Name','a'.repeat(65)])assert.equal(isShareableImportHeader(value),false,value);
 assert.equal(isShareableImportHeader('FifoPnlRealized'),true);
 assert.equal(decodeSharedImportLayout({...layout,sourceRows:source.rows}),null);
 assert.equal(projectSharedImportLayout('other',{...source,headers:['Private Person',...source.headers.slice(1)]},draft),null);
 const changed=structuredClone(draft);changed.entries=changed.entries.map(entry=>entry.target==='quantity'?{...entry,transforms:[{kind:'negate-decimal'}]}:entry);assert.equal(projectSharedImportLayout('other',source,changed),null);
 const dateChanged={...layout,datePattern:'dd/MM/yyyy HH:mm:ss'};assert.deepEqual(sharedImportChangedColumns(layout,dateChanged),[0]);
});
test('thresholds require distinct agreed votes and observed offer denominator, retaining disagreement',()=>{
 const {layout}=fixture();let tally=createImportLearningTally(layout);
 for(let i=1;i<=10;i++){tally=updateImportLearningTally(tally,{layout,previousVariantId:null});assert.equal(tally.status,i<3?'collecting':'suggested');}
 const unchanged=updateImportLearningTally(tally,{layout,previousVariantId:sharedImportVariantId(layout)});assert.equal(unchanged.voters,10);
 tally=recordImportLearningExposure(unchanged);assert.equal(tally.status,'official');
 const other={...layout,datePattern:'dd/MM/yyyy HH:mm:ss'};tally=updateImportLearningTally(tally,{layout:other,previousVariantId:null});assert.equal(tally.status,'collecting');assert.equal(tally.voters,11);assert.equal(tally.variants.length,2);
 assert.equal(decodeImportLearningTally({...tally,uid:'private'}),null);
});
test('withdrawal uses actual offered people and unions later column corrections without recounting people',()=>{
 const {layout}=fixture();let tally=createImportLearningTally(layout);for(let i=0;i<10;i++)tally=updateImportLearningTally(tally,{layout,previousVariantId:null});for(let i=0;i<20;i++)tally=recordImportLearningExposure(tally);
 const date={...layout,datePattern:'dd/MM/yyyy HH:mm:ss'};
 tally=updateImportLearningTally(tally,{layout:date,previousVariantId:sharedImportVariantId(layout),correction:{any:true,columns:[0]}});assert.equal(tally.corrected,1);assert.equal(tally.offered,20);
 tally=updateImportLearningTally(tally,{layout:date,previousVariantId:sharedImportVariantId(date),correction:{any:true,columns:[2],previouslyCorrected:true}});assert.equal(tally.corrected,1);assert.deepEqual(tally.columnCorrections.slice(0,3),[1,0,1]);
 for(let i=0;i<2;i++)tally=updateImportLearningTally(tally,{layout:date,previousVariantId:sharedImportVariantId(layout),correction:{any:true,columns:[0]}});assert.equal(tally.status,'withdrawn');assert.equal(tally.corrected,3);assert.equal(tally.offered,20);
 const epoch=tally.epoch;for(let i=0;i<7;i++)tally=updateImportLearningTally(tally,{layout:date,previousVariantId:sharedImportVariantId(layout)});assert.equal(tally.status,'suggested');assert.ok(tally.epoch>epoch);assert.equal(tally.offered,0);
});
test('changed offered candidate gets a new denominator even across collecting, then changing back gets another epoch',()=>{
 const {layout}=fixture();let tally=createImportLearningTally(layout);for(let i=0;i<3;i++)tally=updateImportLearningTally(tally,{layout,previousVariantId:null});tally=recordImportLearningExposure(tally);const aEpoch=tally.epoch;
 const b={...layout,datePattern:'dd/MM/yyyy HH:mm:ss'};tally=updateImportLearningTally(tally,{layout:b,previousVariantId:null});assert.equal(tally.status,'collecting');
 for(let i=0;i<3;i++)tally=updateImportLearningTally(tally,{layout:b,previousVariantId:sharedImportVariantId(layout)});assert.equal(tally.status,'suggested');assert.ok(tally.epoch>aEpoch);assert.equal(tally.offered,0);const bEpoch=tally.epoch;
 for(let i=0;i<4;i++)tally=updateImportLearningTally(tally,{layout,previousVariantId:sharedImportVariantId(b)});assert.equal(tally.status,'suggested');assert.ok(tally.epoch>bEpoch);assert.equal(currentSharedImportLayout(tally)?.datePattern,layout.datePattern);
});
test('date and side suggestions preserve ambiguity and require confirmation without guessing timezone',()=>{
 const candidates=suggestImportDatePatterns(['03/04/2026 09:31:00']);assert.equal(candidates.length,2);assert.ok(candidates.every(v=>v.requiresConfirmation&&v.timezoneRequired));assert.match(candidates[0]!.example,/3 Apr/);assert.match(candidates[1]!.example,/4 Mar/);
 assert.equal(suggestImportDatePatterns(['31/02/2026 09:31:00']).length,0);assert.equal(suggestImportDatePatterns(['2026-10-01 09:31:00','10/02/2026 09:31:00']).length,0);
 const iso=suggestImportDatePatterns(['2026-10-03T09:31:00-04:00']);assert.equal(iso[0]!.example,'3 Oct 2026, 9:31:00 AM (UTC-04:00)');assert.equal(iso[0]!.timezoneRequired,false);
 assert.equal(suggestImportDatePatterns(['2026-09-18 9:31:00 AM'])[0]!.format,'yyyy-MM-dd hh:mm:ss a');
 assert.equal(recognizedImportSideWord('__proto__'),null);assert.equal(recognizedImportSideWord('constructor'),null);assert.equal(recognizedImportSideWord('Long'),'long-position');assert.deepEqual(suggestImportSideWords(['Bot','Sld','unexpected']).map(v=>v.meaning),['buy','sell',null]);
});
test('Cash History remains unavailable and only exact unambiguous complete keys can match',()=>{
 assert.equal(TRADOVATE_CASH_HISTORY_AVAILABLE,false);const key={date:'2026-10-01',time:'09:31:00',contract:'ESZ6',orderId:'123'};
 assert.deepEqual(matchExactCashHistoryRows([key],[{key,amountMinor:12}]),[{kind:'matched',executionIndex:0,amountMinor:12}]);
 for(const invalid of [{...key,time:'09:31:01'},{...key,orderId:'other'}])assert.equal(matchExactCashHistoryRows([key],[{key:invalid,amountMinor:12}])[0]!.kind,'review');
 assert.deepEqual(matchExactCashHistoryRows([key,key],[{key,amountMinor:12}]),[{kind:'review',reason:'ambiguous-match'}]);assert.ok(matchExactCashHistoryRows([key],[{key,amountMinor:1},{key,amountMinor:2}]).every(v=>v.kind==='review'));
 assert.deepEqual(matchExactCashHistoryRows([key],[{key:{...key,date:'2026-99-99',time:'99:99:99'},amountMinor:12}]),[{kind:'review',reason:'invalid-key'}]);
});
test('integer boundaries exclude exactly ten percent from official and withdraw at exactly twenty percent',()=>{
 const {layout}=fixture(),b={...layout,datePattern:'dd/MM/yyyy HH:mm:ss'};
 function initial(offered:number){let t=createImportLearningTally(layout);for(let i=0;i<10;i++)t=updateImportLearningTally(t,{layout,previousVariantId:null});for(let i=0;i<offered;i++)t=recordImportLearningExposure(t);return t;}
 let t=initial(10);const epoch=t.epoch;t=updateImportLearningTally(t,{layout:b,previousVariantId:sharedImportVariantId(layout),correction:{any:true,columns:[0]}});t=updateImportLearningTally(t,{layout,previousVariantId:sharedImportVariantId(b)});assert.equal(t.epoch,epoch);assert.equal(t.status,'suggested','exactly 1/10 is not fewer than 1/10');t=recordImportLearningExposure(t);assert.equal(t.status,'official','1/11 is fewer than 1/10');
 const exact=updateImportLearningTally(initial(5),{layout:b,previousVariantId:sharedImportVariantId(layout),correction:{any:true,columns:[0]}});assert.equal(exact.status,'withdrawn');
 const below=updateImportLearningTally(initial(6),{layout:b,previousVariantId:sharedImportVariantId(layout),correction:{any:true,columns:[0]}});assert.equal(below.status,'collecting');
});
