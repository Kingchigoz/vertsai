import {CSV_LIMITS,readCsv} from '../../../lib/trading/import/csv.ts';

type Core = 'timestamp'|'symbol'|'side'|'quantity'|'price';
const CORE: Record<string,Core> = {
 'timestamp':'timestamp','date/time':'timestamp','date and time':'timestamp','datetime':'timestamp',
 'symbol':'symbol','ticker':'symbol','contract':'symbol',
 'side':'side','action':'side','buy/sell':'side','b/s':'side',
 'quantity':'quantity','qty':'quantity',
 'price':'price','fill price':'price',
};
const OPTIONAL = new Set(['fees','total fees','commission','commissioncurrency','currency','currencyprimary','net p/l','net pnl','gross p/l','gross pnl','execution fee','order id','trade id','exchange']);
const normalize = (value:string) => value.normalize('NFKC').trim().toLowerCase().replace(/\s+/g,' ');
export type HeaderInspection = {kind:'recognized'|'unclear';records:string[][];truncated:boolean}|{kind:'error';message:string};
/** Header presence only: this never assigns date, financial, instrument or column meanings. */
export function inspectCsvHeader(text:string):HeaderInspection {
 const parsed=readCsv(text);
 if(!parsed.ok){
  const message=parsed.reason==='resource-limit'?'This file is too large or complex. Choose a CSV up to 2 MB.':parsed.reason==='duplicate-header'?'Some column names are repeated. Export a CSV with a different name for each column.':parsed.reason==='empty'||parsed.reason==='no-data-rows'?'This file needs column names and at least one trade. Export a CSV with both.':'We could not read this CSV. Export it again with column names, then choose the new file.';
  return {kind:'error',message};
 }
 const labels=parsed.table.header.map(normalize),named=labels.filter(Boolean),roles:Core[]=[];
 let known=true;
 for(const label of named){if(Object.hasOwn(CORE,label))roles.push(CORE[label]!);else if(!OPTIONAL.has(label))known=false;}
 const recognized=known&&new Set(named).size===named.length&&roles.length===5&&new Set(roles).size===5;
 const raw=[parsed.table.header,...parsed.table.rows.slice(0,1).map(row=>row.cells)];
 const truncated=raw.some(row=>row.length>8||row.some(cell=>cell.length>160));
 const records=raw.map(row=>row.slice(0,8).map(cell=>cell.length>160?`${cell.slice(0,160)}…`:cell));
 return {kind:recognized?'recognized':'unclear',records,truncated};
}
/** Bound immutable selected-file read; stale completions never grant upload permission. */
export async function inspectHeaderFile(file:File,isCurrent:()=>boolean):Promise<HeaderInspection|null>{
 if(!isCurrent())return null;
 if(!Number.isSafeInteger(file.size)||file.size<1||file.size>CSV_LIMITS.bytes)return {kind:'error',message:'Choose a CSV with trades, up to 2 MB.'};
 try{const text=await file.text();if(!isCurrent())return null;return inspectCsvHeader(text);}catch{return isCurrent()?{kind:'error',message:'This file could not be opened. Choose it again or export a new CSV.'}:null;}
}
