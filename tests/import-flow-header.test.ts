import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {inspectCsvHeader,inspectHeaderFile} from '../components/app/import-flow/header-inspection.ts';
import {CSV_LIMITS} from '../lib/trading/import/csv.ts';
const generic='Timestamp,Symbol,Side,Quantity,Price,Fees\n2026-10-16T09:30:00Z,ZZ,BUY,1,10,1';
test('strong generic and supported TTP/IBKR names establish only header presence',()=>{
 assert.equal(inspectCsvHeader(generic).kind,'recognized');
 for(const name of ['import-phase-5-desktop.csv','import-phase-6-ttp-rich.csv','import-phase-6-ibkr-stock.csv','import-phase-6-ibkr-commission.csv'])assert.equal(inspectCsvHeader(readFileSync(`tests/fixtures/${name}`,'utf8')).kind,'recognized',name);
 const result=inspectCsvHeader('\ufeff timestamp ; Symbol ; SIDE ; Quantity ; Price ; Fees\nnow;ZZ;BUY;1;10;1');assert.equal(result.kind,'recognized','NFKC, case, whitespace and BOM do not assign data meanings');
});
test('trade rows, arbitrary words, extra unknown names and duplicate core meanings never auto-confirm',()=>{
 for(const text of ['2026-10-16,ZZ,BUY,1,10\n2026-10-17,ZZ,SELL,1,11','2026-10-16,09:30,ZZ,BUY,1,10\n2026-10-17,09:30,ZZ,SELL,1,11','Alpha,Beta,Gamma,Delta,Epsilon\na,b,c,d,e','Timestamp,Symbol,Side,Quantity,Price,Private note\nnow,ZZ,BUY,1,10,note','Timestamp,Date/Time,Symbol,Side,Quantity,Price\nnow,now,ZZ,BUY,1,10','Timestamp,Symbol,Side,Quantity,Price, symbol \nnow,ZZ,BUY,1,10,ZZ','1,2,3,4,5\n2,3,4,5,6'])assert.equal(inspectCsvHeader(text).kind,'unclear',text);
});
test('the existing parser handles quoted delimiters and newlines; display is bounded without rewriting source',()=>{
 const result=inspectCsvHeader('When,"Market, name",Direction,Size,Amount\n"2026-10-16\n09:30",ZZ,BUY,1,10');assert.equal(result.kind,'unclear');assert.deepEqual(result.records,[['When','Market, name','Direction','Size','Amount'],['2026-10-16\n09:30','ZZ','BUY','1','10']]);
 const text='A,B,C,D,E,F,G,H,I\n'+['x'.repeat(200),'b','c','d','e','f','g','h','i'].join(',');const bounded=inspectCsvHeader(text);if(bounded.kind==='error')assert.fail();assert.equal(bounded.truncated,true);assert.equal(bounded.records[1]!.length,8);assert.equal(bounded.records[1]![0]!.length,161);assert.equal(text.includes('x'.repeat(200)),true);
});
test('malformed, duplicate, invalid, empty or over-limit CSV fails closed with no manual override',async()=>{
 for(const text of ['','Timestamp,Symbol,Side,Quantity,Price','Timestamp,Symbol,Side,Quantity,Price\n"unterminated,ZZ,BUY,1,10','Timestamp,Symbol,Side,Quantity,Price\nnow,ZZ,BUY,1','Timestamp,Symbol,Side,Quantity,Price,Price\nnow,ZZ,BUY,1,10,10','Timestamp,Symbol,Side,Quantity,Price\nnow,ZZ,BUY,1,\u0000','x'.repeat(CSV_LIMITS.bytes+1)])assert.equal(inspectCsvHeader(text).kind,'error');
 let reads=0;const result=await inspectHeaderFile({size:CSV_LIMITS.bytes+1,text:async()=>{reads++;return generic;}} as File,()=>true);assert.equal(result?.kind,'error');assert.equal(reads,0);
 const failed=await inspectHeaderFile({size:10,text:async()=>{throw new Error('do not expose details');}} as unknown as File,()=>true);assert.equal(failed?.kind,'error');assert.ok(failed?.kind==='error'&&!failed.message.includes('do not expose'));
});
test('file inspection ignores revoked consent and stale completions',async()=>{
 let finish!:(text:string)=>void,current=true;const pending=inspectHeaderFile({size:100,text:()=>new Promise<string>(done=>{finish=done;})} as File,()=>current);current=false;finish(generic);assert.equal(await pending,null);
 let reads=0;assert.equal(await inspectHeaderFile({size:100,text:async()=>{reads++;return generic;}} as File,()=>false),null);assert.equal(reads,0);
});
