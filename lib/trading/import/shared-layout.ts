import {hasOnlyKeys,inspectBoundedJson,isPlainRecord} from './contract-runtime.ts';
import {digest} from './event-identity.ts';
import {isCanonicalMappingTarget,type CanonicalMappingTarget} from './mapping-spec.ts';
import {type ImportMappingDraft,decodeImportMappingDraft} from './mapping-draft.ts';
import type {RetainedImportSource} from './retained-source.ts';
import {fingerprintSourceSchema} from './schema-fingerprint.ts';
import {isImportPlatformId,type ImportPlatformId} from './platforms.ts';
import {recognizedImportSideWord} from './format-questions.ts';

/** Only this projection is allowed in the cross-trader library. No financial authority. */
export interface SharedImportLayout {
  version:1;
  platformId:ImportPlatformId;
  structuralSchemaFingerprint:string;
  headers:readonly string[];
  delimiter:','|';'|'\t'|'|';
  columns:readonly {ordinal:number;target:CanonicalMappingTarget}[];
  datePattern:string;
  sideWords:readonly {word:string;side:'buy'|'sell';positionEffect:'unspecified'|'open'|'close'}[];
  rowKind:'execution';
}
const keys=['version','platformId','structuralSchemaFingerprint','headers','delimiter','columns','datePattern','sideWords','rowKind'];
const vocabulary=new Set('date time datetime timestamp execution executed trade trading fill filled order transaction symbol ticker instrument asset class type market venue exchange security id isin settlement currency primary underlying expiry expiration strike option right put call multiplier root contract month tick size value base quote lot pnl model action side buy sell quantity qty volume unit price denomination account ref reference commission commissions fee fees other total cost costs gross net profit loss realized realised amount result balance status strategy description duration direction open close entry exit position tax broker code number p l fifo'.split(' '));
/** Conservative reject policy: arbitrary names/row data are never accepted as headers. */
export function isShareableImportHeader(header:unknown):header is string {
  if(typeof header!=='string'||header.length<1||header.length>64||!/^[A-Za-z][A-Za-z /_.()-]*$/.test(header))return false;
  const words=header.replace(/([a-z])([A-Z])/g,'$1 $2').toLowerCase().split(/[^a-z]+/).filter(Boolean);
  return words.length>0&&words.length<=8&&words.every(word=>vocabulary.has(word));
}
export function isShareableDatePattern(value:unknown):value is string {
  if(typeof value!=='string'||value.length>80)return false;
  const m=/^(yyyy|dd|MM)([-/.])(MM|dd)\2(dd|yyyy)(T| {1,2})(HH:mm:ss(?:\.S{1,9})?|hh:mm:ss(?:\.S{1,9})? a)(XXX|xxx|X|Z)?$/.exec(value);
  return !!m&&(m[1]==='yyyy'?m[3]==='MM'&&m[4]==='dd':m[1]==='dd'?m[3]==='MM'&&m[4]==='yyyy':m[3]==='dd'&&m[4]==='yyyy');
}
function exact(value:unknown,names:readonly string[]):value is Record<string,unknown>{return isPlainRecord(value)&&hasOnlyKeys(value,names)&&Object.keys(value).length===names.length;}
export function decodeSharedImportLayout(input:unknown):SharedImportLayout|null {
  try{
    if(inspectBoundedJson(input)||!exact(input,keys)||input.version!==1||!isImportPlatformId(input.platformId)||input.rowKind!=='execution'||!isShareableDatePattern(input.datePattern)||!Array.isArray(input.headers)||input.headers.length<1||input.headers.length>128||input.headers.some(header=>!isShareableImportHeader(header))||![',',';','\t','|'].includes(String(input.delimiter))||!Array.isArray(input.columns)||input.columns.length<5||input.columns.length>128||!Array.isArray(input.sideWords)||input.sideWords.length<1||input.sideWords.length>8)return null;
    const headers=input.headers as string[];
    const fingerprint=fingerprintSourceSchema({version:1,delimiter:input.delimiter as SharedImportLayout['delimiter'],columns:headers.map((header,ordinal)=>({ordinal,header}))}).structural;
    if(input.structuralSchemaFingerprint!==fingerprint)return null;
    const targets=new Set<string>();
    for(const column of input.columns){if(!exact(column,['ordinal','target'])||!Number.isSafeInteger(column.ordinal)||Number(column.ordinal)<0||Number(column.ordinal)>=headers.length||!isCanonicalMappingTarget(column.target)||targets.has(column.target))return null;targets.add(column.target);}
    if(!['instrument.symbol','action','quantity','price'].every(target=>targets.has(target))||!(targets.has('timestamp')||targets.has('timestamp.date')&&targets.has('timestamp.time')))return null;
    const words=new Set<string>();
    for(const side of input.sideWords){if(!exact(side,['word','side','positionEffect'])||typeof side.word!=='string'||side.word!==side.word.toLowerCase()||words.has(side.word)||!['buy','sell'].includes(String(side.side))||!['unspecified','open','close'].includes(String(side.positionEffect)))return null;const meaning=recognizedImportSideWord(side.word);if((meaning!=='buy'&&meaning!=='sell')||meaning!==side.side)return null;words.add(side.word);}
    return structuredClone(input) as unknown as SharedImportLayout;
  }catch{return null;}
}
/** Column suggestions only: never restore numeric parsing, currency, fee sign, instrument facts, timezone, or confirmations. */
export function projectSharedImportLayout(platformId:ImportPlatformId,source:RetainedImportSource,draft:ImportMappingDraft):SharedImportLayout|null {
  if(!decodeImportMappingDraft(draft).ok||draft.workflowContext?.rowGranularity!=='execution'||!draft.time?.format||!draft.action)return null;
  const columns:SharedImportLayout['columns'][number][]=[];
  for(const entry of draft.entries){
    if(entry.input.kind==='unavailable')continue;
    if(entry.input.kind==='constant'){
      if(!['instrument.market','quantityUnit','instrument.settlementCurrency'].includes(entry.target))return null;
      continue;
    }
    if(entry.input.kind!=='column'||entry.input.header!==source.headers[entry.input.ordinal])return null;
    // Syntax transforms stay private; this only suggests targets, never restores numeric parsing.
    // Sign reinterpretation cannot be faithfully projected, so these imports remain private.
    if(entry.transforms.some(transform=>!['trim','uppercase','lowercase','canonical-decimal','canonical-money'].includes(transform.kind)))return null;
    columns.push({ordinal:entry.input.ordinal,target:entry.target});
  }
  columns.sort((a,b)=>a.ordinal-b.ordinal||a.target.localeCompare(b.target));
  const sideWords=draft.action.mappings.map(item=>({word:item.sourceValue.normalize('NFKC').trim().toLowerCase(),side:item.side,positionEffect:item.positionEffect})).sort((a,b)=>a.word.localeCompare(b.word));
  const layout={version:1,platformId,structuralSchemaFingerprint:fingerprintSourceSchema({version:1,delimiter:source.delimiter,columns:source.headers.map((header,ordinal)=>({ordinal,header}))}).structural,headers:[...source.headers],delimiter:source.delimiter,columns,datePattern:draft.time.format,sideWords,rowKind:'execution'};
  return decodeSharedImportLayout(layout);
}
export function sharedImportCohortId(layout:Pick<SharedImportLayout,'platformId'|'structuralSchemaFingerprint'>):string{return digest(['vertsai.shared-import.cohort',1,layout.platformId,layout.structuralSchemaFingerprint]);}
export function sharedImportVariantId(layout:SharedImportLayout):string{return digest(['vertsai.shared-import.variant',1,layout]);}
export function sharedImportChangedColumns(offered:SharedImportLayout,approved:SharedImportLayout):readonly number[] {
  const changed=new Set<number>();
  for(const column of [...offered.columns,...approved.columns])if(!offered.columns.some(c=>c.ordinal===column.ordinal&&c.target===column.target)||!approved.columns.some(c=>c.ordinal===column.ordinal&&c.target===column.target))changed.add(column.ordinal);
  // Semantic corrections count even when the dropdown targets stayed the same.
  if(offered.datePattern!==approved.datePattern)for(const c of offered.columns)if(c.target.startsWith('timestamp'))changed.add(c.ordinal);
  if(digest(offered.sideWords)!==digest(approved.sideWords))for(const c of offered.columns)if(c.target==='action')changed.add(c.ordinal);
  return [...changed].sort((a,b)=>a-b);
}
