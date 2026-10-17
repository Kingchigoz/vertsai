import {resolveCanonicalTimestamp} from './time-contract.ts';

/** Private, local suggestions only. Examples must never be copied into shared layouts. */
export interface ImportDatePatternCandidate {
  format: string;
  example: string;
  requiresConfirmation: true;
  timezoneRequired: boolean;
}
const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const localPattern=/^(\d{2}|\d{4})([-/.])(\d{2})\2(\d{2}|\d{4})(T| {1,2})(\d{1,2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(?: (AM|PM))?$/i;
function localCandidate(raw:string,order:'ymd'|'dmy'|'mdy'):{format:string;example:string}|null {
  const m=localPattern.exec(raw);if(!m)return null;
  if(order==='ymd'?m[1]!.length!==4||m[4]!.length!==2:m[1]!.length!==2||m[4]!.length!==4)return null;
  const [year,month,day]=order==='ymd'?[+m[1]!,+m[3]!,+m[4]!]:order==='dmy'?[+m[4]!,+m[3]!,+m[1]!]:[+m[4]!,+m[1]!,+m[3]!];
  if(!m[10]&&m[6]!.length!==2)return null;
  let hour=+m[6]!;if(m[10]){if(hour<1||hour>12)return null;hour=hour%12+(m[10].toUpperCase()==='PM'?12:0);}
  const stamp=`${String(year).padStart(4,'0')}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}T${String(hour).padStart(2,'0')}:${m[7]}:${m[8]}${m[9]?'.'+m[9]:''}Z`;
  // UTC here checks calendar/clock validity only. It does not assign a source timezone.
  if(!resolveCanonicalTimestamp({kind:'offset',value:stamp}).ok)return null;
  const date=order==='ymd'?`yyyy${m[2]}MM${m[2]}dd`:order==='dmy'?`dd${m[2]}MM${m[2]}yyyy`:`MM${m[2]}dd${m[2]}yyyy`;
  const format=`${date}${m[5]}${m[10]?'hh':'HH'}:mm:ss${m[9]?'.'+'S'.repeat(m[9].length):''}${m[10]?' a':''}`;
  const example=`${day} ${months[month-1]} ${year}, ${hour%12||12}:${m[7]}:${m[8]} ${hour<12?'AM':'PM'}`;
  return {format,example};
}
export function suggestImportDatePatterns(cells:readonly string[]):readonly ImportDatePatternCandidate[] {
  if(!Array.isArray(cells)||cells.length===0||cells.length>1000||cells.some(v=>typeof v!=='string'||v.length>160))return [];
  const nonempty=cells.filter(v=>v!=='');if(nonempty.length!==cells.length)return [];
  const first=nonempty[0]!;
  // Tradovate and NinjaTrader write UTC with a space ("2026-10-16 05:15:05.681Z"); the instant is the same either way.
  const connector=first[10];
  if((connector==='T'||connector===' ')&&nonempty.every(value=>value[10]===connector&&/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)&&resolveCanonicalTimestamp({kind:'offset',value:`${value.slice(0,10)}T${value.slice(11)}`}).ok)){
    const fraction=/\.(\d{1,9})/.exec(first)?.[1];
    const format=`yyyy-MM-dd${connector}HH:mm:ss${fraction?'.'+'S'.repeat(fraction.length):''}XXX`;
    if(nonempty.some(value=>(/\.(\d{1,9})/.exec(value)?.[1]?.length??0)!==(fraction?.length??0)))return [];
    const parts=/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.exec(first)!;
    const hour=+parts[4]!;const example=`${+parts[3]!} ${months[+parts[2]!-1]} ${parts[1]}, ${hour%12||12}:${parts[5]}:${parts[6]} ${hour<12?'AM':'PM'} (${parts[7]==='Z'?'UTC':'UTC'+parts[7]})`;
    return [{format,example,requiresConfirmation:true,timezoneRequired:false}];
  }
  return (['ymd','dmy','mdy'] as const).flatMap(order=>{
    const candidates=nonempty.map(value=>localCandidate(value,order));const head=candidates[0];
    return head&&candidates.every(item=>item?.format===head.format)?[{...head,requiresConfirmation:true as const,timezoneRequired:true}]:[];
  });
}
export type RecognizedImportSideMeaning='buy'|'sell'|'long-position'|'short-position';
const sideWords:Readonly<Record<string,RecognizedImportSideMeaning>>={buy:'buy',b:'buy',bot:'buy',sell:'sell',s:'sell',sld:'sell',long:'long-position',short:'short-position'};
export function recognizedImportSideWord(value:string):RecognizedImportSideMeaning|null {
  if(typeof value!=='string'||value.length>32)return null;
  const word=value.normalize('NFKC').trim().toLowerCase();return Object.hasOwn(sideWords,word)?sideWords[word]!:null;
}
/** Position direction never implies execution side. Unknown values stay private and unresolved. */
export function suggestImportSideWords(values:readonly string[]) {
  if(!Array.isArray(values)||values.length>1000||values.some(value=>typeof value!=='string'||value.length>160))return [];
  return [...new Set(values)].map(value=>({value,meaning:recognizedImportSideWord(value),requiresConfirmation:true as const}));
}
