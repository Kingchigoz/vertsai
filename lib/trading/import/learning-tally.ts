import {hasOnlyKeys,inspectBoundedJson,isPlainRecord} from './contract-runtime.ts';
import {decodeSharedImportLayout,sharedImportCohortId,sharedImportVariantId,type SharedImportLayout} from './shared-layout.ts';
export type SharedImportLayoutStatus='collecting'|'suggested'|'official'|'withdrawn';
export interface ImportLearningTally {
  version:1;saturated:boolean;cohortId:string;revision:number;epoch:number;status:SharedImportLayoutStatus;
  variants:readonly {layout:SharedImportLayout;count:number}[];
  offeredVariantId:string|null;voters:number;offered:number;corrected:number;columnCorrections:readonly number[];
}
const keys=['version','saturated','cohortId','revision','epoch','status','variants','offeredVariantId','voters','offered','corrected','columnCorrections'];
const integer=(v:unknown,min=0):v is number=>Number.isSafeInteger(v)&&Number(v)>=min&&Number(v)<=1_000_000;
function exact(v:unknown,k:readonly string[]):v is Record<string,unknown>{return isPlainRecord(v)&&hasOnlyKeys(v,k)&&Object.keys(v).length===k.length;}
export function decodeImportLearningTally(input:unknown):ImportLearningTally|null {
  try{
    if(inspectBoundedJson(input)||!exact(input,keys)||input.version!==1||typeof input.saturated!=='boolean'||input.saturated&&input.status!=='collecting'||!integer(input.revision,1)||!integer(input.epoch,1)||!['collecting','suggested','official','withdrawn'].includes(String(input.status))||!integer(input.voters)||!integer(input.offered)||!integer(input.corrected)||Number(input.corrected)>Number(input.offered)||!Array.isArray(input.variants)||input.variants.length<1||input.variants.length>64||!Array.isArray(input.columnCorrections))return null;
    const ids=new Set<string>();let total=0;let columns=0;
    for(const variant of input.variants){if(!exact(variant,['layout','count'])||!integer(variant.count))return null;const layout=decodeSharedImportLayout(variant.layout);if(!layout||sharedImportCohortId(layout)!==input.cohortId||ids.has(sharedImportVariantId(layout)))return null;ids.add(sharedImportVariantId(layout));total+=variant.count;columns=layout.headers.length;}
    if(input.offeredVariantId!==null&&(typeof input.offeredVariantId!=='string'||!ids.has(input.offeredVariantId)))return null;
    if(total!==input.voters||input.columnCorrections.length!==columns||input.columnCorrections.some(v=>!integer(v)||Number(v)>Number(input.corrected)))return null;
    const active=input.variants.filter(v=>v.count>0);
    if(['suggested','official'].includes(String(input.status))&&(active.length!==1||total<3))return null;
    if(['suggested','official'].includes(String(input.status))&&sharedImportVariantId(active[0]!.layout)!==input.offeredVariantId)return null;
    if(input.status==='official'&&(total<10||Number(input.offered)===0||10*Number(input.corrected)>=Number(input.offered)))return null;
    return structuredClone(input) as unknown as ImportLearningTally;
  }catch{return null;}
}
export function createImportLearningTally(layout:SharedImportLayout):ImportLearningTally {
  return {version:1,saturated:false,cohortId:sharedImportCohortId(layout),revision:1,epoch:1,status:'collecting',variants:[{layout,count:0}],offeredVariantId:null,voters:0,offered:0,corrected:0,columnCorrections:layout.headers.map(()=>0)};
}
export function currentSharedImportLayout(tally:ImportLearningTally):SharedImportLayout|null {
  if(tally.saturated||(tally.status!=='suggested'&&tally.status!=='official'))return null;
  const active=tally.variants.filter(v=>v.count>0);return active.length===1?active[0]!.layout:null;
}
function chooseStatus(tally:ImportLearningTally):SharedImportLayoutStatus {
  if(tally.offered>0&&(5*tally.corrected>=tally.offered||tally.columnCorrections.some(count=>count>=3)))return 'withdrawn';
  const active=tally.variants.filter(v=>v.count>0);
  if(active.length!==1||tally.voters<3)return 'collecting';
  return tally.voters>=10&&tally.offered>0&&10*tally.corrected<tally.offered?'official':'suggested';
}
/** Caller proves distinct trader + real approved source. No browser-supplied vote enters here. */
export class ImportLearningCapacityError extends Error {}
export function updateImportLearningTally(tally:ImportLearningTally,change:{layout:SharedImportLayout;previousVariantId:string|null;newExposure?:boolean;correction?:{any:boolean;columns:readonly number[];previouslyCorrected?:boolean}}):ImportLearningTally {
  const next=structuredClone(tally),variantId=sharedImportVariantId(change.layout);
  if(sharedImportCohortId(change.layout)!==next.cohortId)throw new Error('Learning cohort mismatch');
  const variants=next.variants.map(v=>({...v}));
  const previous=change.previousVariantId===null?null:variants.find(v=>sharedImportVariantId(v.layout)===change.previousVariantId);
  if(change.previousVariantId!==null&&(!previous||previous.count<1))throw new Error('Learning voter state invalid');
  const changed=change.previousVariantId!==variantId;
  if(changed){
    if(previous)previous.count--;
    let variant=variants.find(v=>sharedImportVariantId(v.layout)===variantId);
    if(!variant){if(variants.length>=64)throw new ImportLearningCapacityError('Learning variant limit');variant={layout:change.layout,count:0};variants.push(variant);}
    variant.count++;if(!previous)next.voters++;
  }
  next.variants=variants;
  if(change.newExposure)next.offered++;
  if(change.correction?.any){if(!change.correction.previouslyCorrected)next.corrected++;const counts=[...next.columnCorrections];for(const ordinal of new Set(change.correction.columns)){if(!Number.isSafeInteger(ordinal)||ordinal<0||ordinal>=counts.length)throw new Error('Learning correction invalid');counts[ordinal]++;}next.columnCorrections=counts;}
  // A withdrawn epoch stays withdrawn. A later new approved vote may start a clean exposure
  // epoch only after unanimity has actually returned; dissenting votes are retained.
  if(tally.status==='withdrawn'){
    const active=next.variants.filter(v=>v.count>0);
    if(changed&&!change.correction?.any&&active.length===1&&next.voters>=3){next.epoch++;next.offeredVariantId=sharedImportVariantId(active[0]!.layout);next.offered=0;next.corrected=0;next.columnCorrections=next.columnCorrections.map(()=>0);next.status='suggested';}
    else next.status='withdrawn';
  }else next.status=chooseStatus(next);
  if(next.status==='suggested'||next.status==='official'){
    const activeId=sharedImportVariantId(next.variants.find(v=>v.count>0)!.layout);
    if(next.offeredVariantId!==activeId){
      if(next.offeredVariantId!==null)next.epoch++;next.offeredVariantId=activeId;next.offered=0;next.corrected=0;next.columnCorrections=next.columnCorrections.map(()=>0);next.status='suggested';
    }
  }
  next.revision++;
  if(next.voters>1_000_000||next.revision>1_000_000||next.epoch>1_000_000||next.offered>1_000_000||JSON.stringify(next).length>400_000)throw new ImportLearningCapacityError('Learning capacity exceeded');
  if(!decodeImportLearningTally(next))throw new Error('Learning tally refused invalid state');
  return next;
}
/** Offering never adds an approval vote. */
export function recordImportLearningExposure(tally:ImportLearningTally):ImportLearningTally {
  const next={...tally,offered:tally.offered+1,revision:tally.revision+1};
  if(tally.status!=='withdrawn')next.status=chooseStatus(next);
  if(next.offered>1_000_000||next.revision>1_000_000)throw new ImportLearningCapacityError('Learning exposure limit');
  if(!decodeImportLearningTally(next))throw new Error('Learning exposure state invalid');return next;
}
