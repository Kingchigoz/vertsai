import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInThisContext} from 'node:vm';
import ts from 'typescript';
import * as freshness from '../lib/route-freshness.ts';
import * as flowHooks from '../components/app/import-flow/flow-hooks.ts';
import * as headerInspection from '../components/app/import-flow/header-inspection.ts';
import {readSummary} from '../components/app/import-flow/read-summary.ts';
import * as futuresContracts from '../lib/trading/import/futures-contracts.ts';
import {currencyOptions,isCurrency} from '../lib/trading/money.ts';
import * as actions from '../components/app/import-flow/review-actions.ts';
import {captureReviewedDetails,confirmReviewedDetails,unmappedFeeConvention} from '../components/app/import-flow/review-actions.ts';
import {buildImportProviderPresetDraft} from '../lib/trading/import/provider-presets.ts';
import {applyImportMappingDraftEdit,evaluateImportMappingDraft} from '../lib/trading/import/mapping-workflow.ts';
import {applyImportConfirmationCommand} from '../lib/trading/import/mapping-confirmations.ts';
import {createImportMappingReviewState} from '../lib/trading/import/mapping-review-state.ts';
import {applyImportReviewBatch} from '../lib/trading/import/review-batch.ts';
import {parseRetainedImportSource} from '../lib/trading/import/retained-source.ts';
import {confirmationMeaning} from '../lib/trading/import/import-ui-labels.ts';
import * as reading from '../components/app/import-flow/read-file.ts';
import {simpleMappingEdits,unchangedEdit} from '../components/app/import-flow/simple-mapping.ts';
import type {ImportUiController,ImportUiState} from '../lib/trading/import/import-ui-state.ts';
import type {ImportMappingConfirmationRequest} from '../lib/trading/import/mapping-workflow.ts';
import type {ImportMappingDraft} from '../lib/trading/import/mapping-draft.ts';
function ok<T>(value:{ok:true;value:T}|{ok:false;code:string}):T{if(!value.ok)assert.fail(JSON.stringify(value));return value.value;}
function preset(kind:'desktop'|'ibkr'|'web'='desktop') {
 const file=kind==='desktop'?'import-phase-5-desktop.csv':kind==='ibkr'?'import-phase-6-ibkr-stock.csv':'import-phase-6-ttp-rich.csv';
 const source=ok(parseRetainedImportSource({text:readFileSync(`tests/fixtures/${file}`,'utf8'),filename:'test.csv',delimiter:null}));
 let draft=buildImportProviderPresetDraft(source,kind==='desktop'?'ttp/desktop-executions':kind==='ibkr'?'ibkr/flex-stock-executions':'ttp/web-executions',1)!;
 draft={...draft,time:{...draft.time!,timezone:{kind:'confirmed',value:'America/New_York'}},workflowContext:{version:1,rowGranularity:'execution',sourcePrecision:{pricesAreExact:false,priceScale:2},reportedPnlSplit:'unavailable'}};
 const inert=unmappedFeeConvention(draft);if(inert)draft=ok(applyImportMappingDraftEdit(draft,inert));
 return {source,draft,evaluation:ok(evaluateImportMappingDraft({version:1,source,draft,confirmations:[]}))};
}
function controllerFixture() {
 const f=preset();let state={accountId:'account',sessionId:'session',session:{accountId:'account',sessionId:'session',artifactDigest:f.source.artifactDigest,structuralSchemaFingerprint:f.evaluation.structuralSchemaFingerprint,draftRevision:1},review:{report:{state:{draft:f.draft,draftRevision:1},review:{evaluation:f.evaluation,confirmations:[]}}},busy:null,error:null} as unknown as ImportUiState;
 const listeners=new Set<()=>void>(),accepted:string[]=[];let previews=0,batchCalls=0;
 const notify=()=>listeners.forEach(fn=>fn());let afterConfirm:(()=>void|Promise<void>)|undefined;
 const controller={getSnapshot:()=>state,subscribe:(fn:()=>void)=>{listeners.add(fn);return()=>listeners.delete(fn);},async confirmBatch(requests:readonly ImportMappingConfirmationRequest[],isCurrent:()=>boolean=()=>true){
   if(!isCurrent())return;batchCalls++;let review=state.review!.report.review;
   for(const request of requests){accepted.push(request.confirmationRef);const result=ok(applyImportConfirmationCommand({version:1,source:f.source,draft:f.draft,confirmations:review.confirmations},{version:1,kind:'accept',confirmationRef:request.confirmationRef,schemaFingerprint:request.schemaFingerprint,mappingDigest:request.mappingDigest,mappingRevision:request.mappingRevision},'2026-10-15T12:00:00Z'));review=result.review;}
   const revision=state.session!.draftRevision+requests.length;state={...state,session:{...state.session!,draftRevision:revision},review:{...state.review!,report:{...state.review!.report,state:{...state.review!.report.state,draftRevision:revision},review}}};notify();await afterConfirm?.();
 },async preview(){previews++;const evaluation=state.review!.report.review.evaluation;state={...state,review:null,preview:{draftRevision:state.session!.draftRevision,receipt:{mappingDigest:evaluation.mappingDigest,mappingRevision:evaluation.mappingRevision}} as ImportUiState['preview']};notify();}} as unknown as ImportUiController;
 return {controller,get:()=>state,set:(next:ImportUiState)=>{state=next;notify();},get accepted(){return accepted;},get previews(){return previews;},get batchCalls(){return batchCalls;},afterConfirm:(fn:typeof afterConfirm)=>{afterConfirm=fn;}};
}
test('missing-fee presets become executable with an inert convention and no invented fee entries',()=>{
 for(const kind of ['desktop','ibkr'] as const){const {source,draft,evaluation}=preset(kind);assert.equal(draft.entries.some(e=>/^financial\.(commission|otherFee|executionFee|totalExecutionCost)$/.test(e.target)),false);assert.equal(draft.feeSemantics?.sign,'cost-positive');const confirmed=ok(evaluateImportMappingDraft({version:1,source,draft,confirmations:evaluation.confirmationRequests.map(r=>({...r,confirmedAt:'2026-10-15T12:00:00Z'}))}));assert.equal(confirmed.readiness,'executable-mapping');}
 const web=preset('web');assert.equal(web.draft.feeSemantics?.sign,null);assert.equal(unmappedFeeConvention(web.draft),null,'mapped fees still need their sign answered');
});
test('one visible review confirms exactly its requests and previews after expected revision increments',async()=>{
 const f=controllerFixture(),shown=captureReviewedDetails(f.get());assert.ok(shown);await confirmReviewedDetails(f.controller,shown);assert.deepEqual(f.accepted,shown.requests.map(r=>r.confirmationRef));assert.equal(f.batchCalls,1);assert.equal(f.previews,1);
});
test('account, source, accepted-value and confirmation-list drift stop the sequence without accepting new meanings',async()=>{
 for(const drift of ['account','source','accepted-value','new-request','revision'] as const){const f=controllerFixture(),shown=captureReviewedDetails(f.get());let once=false;f.afterConfirm(()=>{if(once)return;once=true;const state=f.get();if(drift==='account'){f.set({...state,accountId:'other'});f.set(state);}else if(drift==='source')f.set({...state,session:{...state.session!,artifactDigest:'changed'}});else if(drift==='revision')f.set({...state,session:{...state.session!,draftRevision:99}});else{const evaluation=state.review!.report.review.evaluation;const requests=drift==='new-request'?[...evaluation.confirmationRequests,{...evaluation.confirmationRequests[0]!,confirmationRef:'newly-required'}]:evaluation.confirmationRequests.map((r,i)=>i===1?{...r,acceptedValue:'changed'}:r);f.set({...state,review:{...state.review!,report:{...state.review!.report,review:{...state.review!.report.review,evaluation:{...evaluation,confirmationRequests:requests}}}}});}});await assert.rejects(confirmReviewedDetails(f.controller,shown),/details changed/);assert.deepEqual(f.accepted,shown!.requests.map(r=>r.confirmationRef),drift+' confirms only the previously shown atomic list');assert.equal(f.previews,0,drift);}
 const f=controllerFixture(),shown=captureReviewedDetails(f.get());f.set({...f.get(),sessionId:'new-session'});await assert.rejects(confirmReviewedDetails(f.controller,shown),/details changed/);assert.equal(f.accepted.length,0);
});

type Element={type:unknown;props:Record<string,unknown>};
function runtime() {
 const values:unknown[]=[],cleanups:(()=>void)[]=[];let cursor=0;const mountedEffects=new Set<unknown>();
 const react={useState(initial:unknown){const index=cursor++;if(!(index in values))values[index]=typeof initial==='function'?(initial as ()=>unknown)():initial;return [values[index],(value:unknown)=>{values[index]=typeof value==='function'?(value as (old:unknown)=>unknown)(values[index]):value;}];},useMemo:(fn:()=>unknown)=>fn(),useEffect(fn:()=>void|(()=>void),deps:unknown[]){if(deps.length===0&&!mountedEffects.has(fn.toString())){mountedEffects.add(fn.toString());const cleanup=fn();if(cleanup)cleanups.push(cleanup);}},useId:()=>String(cursor++),useRef:(value:unknown)=>{const index=cursor++;if(!(index in values))values[index]={current:value};return values[index];},useSyncExternalStore:(_s:unknown,get:()=>unknown)=>get()};
 const deps:Record<string,unknown>={'react':react,'react/jsx-runtime':{jsx:(type:unknown,props:Record<string,unknown>)=>({type,props}),jsxs:(type:unknown,props:Record<string,unknown>)=>({type,props})},'next/link':{default:'Link'},'next/navigation':{useRouter:()=>({refresh(){}})},'@/components/ui/Button':{Button:'Button'},'@/components/app/import/import-glass':{glass:{}},'@/components/app/import/import-client-port':{createProductionImportPort(){}},'@/components/app/import/ImportSessionRecovery':{ImportSessionRecovery:'Recovery'},'@/lib/trading/import/import-ui-state':{},'@/lib/trading/import/import-ui-labels':{confirmationMeaning},'@/lib/trading/import/futures-contracts':futuresContracts,'@/lib/trading/money':{formatMoney:()=>'',currencyOptions,isCurrency},'./flow-hooks':flowHooks,'./header-inspection':headerInspection,'./SelectBox':{SelectBox:'SelectBox',selectClass:''},'./read-summary':{readSummary},'@/app/app/trades/import/platform-actions':{},'@/app/app/trades/import/learning-actions':{},'./review-actions':actions,'./read-file':reading,'./simple-mapping':{simpleMappingEdits,unchangedEdit},'./TimezoneSelect':{TimezoneSelect:'Timezone',timezoneLabel:(value:string)=>value},'./MatchStep':{},'./PlatformPicker':{},'./PreviewStep':{},'./platforms':{platformById(){}}};
 function load(file:string){const exported:Record<string,(props:Record<string,unknown>)=>Element>={};const code=ts.transpileModule(readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;runInThisContext(`(function(exports,require){${code}\n})`,{filename:file})(exported,(name:string)=>{assert.ok(Object.hasOwn(deps,name),name);return deps[name];});return exported;}
 deps['@/lib/route-freshness']=freshness;
 deps['@/components/app/import/useImportCloseRefresh']=load('components/app/import/useImportCloseRefresh.ts');
 return {load,unmount:()=>cleanups.forEach(fn=>fn()),render:(component:(props:Record<string,unknown>)=>Element,props:Record<string,unknown>)=>{cursor=0;return component(props);}};
}
function elements(value:unknown):Element[]{if(Array.isArray(value))return value.flatMap(elements);if(value&&typeof value==='object'&&'props'in value){const el=value as Element;return [el,...elements(el.props.children)];}return [];}
function text(value:unknown):string{if(Array.isArray(value))return value.map(text).join('');if(value&&typeof value==='object'&&'props'in value)return text((value as Element).props.children);return typeof value==='string'||typeof value==='number'?String(value):'';}
test('visible mapping summary spells out numeric transforms and full financial authority, in plain words',()=>{
 /* King, 2026-10-16: the summary reads in the trader's words, and still shows every meaning Astra required. */
 const f=preset();const draft=structuredClone(f.draft);draft.entries=draft.entries.map(entry=>entry.target==='price'?{...entry,transforms:[{kind:'canonical-money',currency:'USD',decimalSeparator:',',groupingSeparator:'.'},{kind:'negate-decimal'},{kind:'absolute-decimal'}]}:entry);
 const lines=(d:ImportMappingDraft)=>readSummary(d,[],[]).flatMap(group=>group.lines);
 const price=lines(draft).find(line=>line.label==='Price')!.value;for(const expected of ['amounts in USD','sign reversed','read without its sign'])assert.ok(price.includes(expected),price);
 assert.equal(lines(draft).find(line=>line.label==='Numbers')!.value,'Written like 1.234,56');
 const commissionSource=ok(parseRetainedImportSource({text:readFileSync('tests/fixtures/import-phase-6-ibkr-commission.csv','utf8'),filename:'commission.csv',delimiter:null}));const commissionDraft=buildImportProviderPresetDraft(commissionSource,'ibkr/flex-stock-executions',1)!;
 assert.match(readSummary(commissionDraft,[],[]).find(group=>group.title==='Money')!.lines.find(line=>line.label==='Currency')!.value,/Commission currency from column “CommissionCurrency”/);assert.equal(commissionDraft.moneyDenominations![0]!.column.ordinal,7);
 const total=structuredClone(preset('web').draft);total.feeSemantics={sign:'cost-positive',includes:'total-execution-cost'};const fee=readSummary(total,[],[]).find(group=>group.title==='Money')!.lines.find(line=>line.label==='Fees')!.value;assert.ok(fee.includes('all fees and commission for each fill'),fee);assert.ok(fee.includes('It covers every cost of each fill'),fee);
 const every=readSummary(f.draft,f.evaluation.confirmationRequests,[]).flatMap(group=>group.lines.flatMap(line=>line.refs));for(const request of f.evaluation.confirmationRequests)assert.ok(every.includes(request.confirmationRef),`${request.confirmationRef} is shown`);
});
test('recognized headers need no question; changing or cancelling an unclear file resets its answer',async()=>{
 const r=runtime(),component=r.load('components/app/import-flow/ImportFlow.tsx').UploadStep!,uploads:unknown[][]=[];const state={accountId:'account',sessionId:'session',session:{state:'awaiting-upload'},busy:null,error:null};const controller={subscribe(){return()=>{};},getSnapshot:()=>state,setFile(){},upload:async(...args:unknown[])=>{uploads.push(args);}};
 const props={controller,accounts:[{id:'account',name:'Demo',status:'active'}],platformName:null,unsure:true,onBack(){}};let tree=r.render(component,props);
 const choose=(file:File|null)=>{(elements(tree).find(el=>el.type==='input'&&el.props.type==='file')!.props.onChange as (event:unknown)=>void)({target:{files:file?[file]:[]}});tree=r.render(component,props);};
 const settle=async()=>{for(let i=0;i<5;i++)await Promise.resolve();tree=r.render(component,props);};
 const upload=()=>elements(tree).find(el=>el.type==='Button')!;
 assert.ok(!text(tree).includes('first row'));choose(new File(['Timestamp,Symbol,Side,Quantity,Price\n2026-10-16,ZZ,BUY,1,10'],'known.csv'));assert.equal(upload().props.disabled,true);await settle();assert.ok(text(tree).includes('Column names found'));assert.equal(upload().props.disabled,false);assert.ok(!text(tree).includes('How your file starts'));
 (upload().props.onClick as ()=>void)();await settle();assert.deepEqual(uploads,[['auto',true]]);
 choose(new File(['When,Market,Direction,Size,Amount\n2026-10-16,ZZ,BUY,1,10'],'unclear.csv'));await settle();assert.equal(upload().props.disabled,true);assert.ok(text(tree).includes('When'));const names=()=>{(elements(tree).find(el=>el.type==='button'&&el.props.children==='Column names')!.props.onClick as ()=>void)();tree=r.render(component,props);};names();assert.equal(upload().props.disabled,false);
 choose(new File(['When,Market,Direction,Size,Amount\n2026-10-17,ZZ,SELL,1,11'],'next.csv'));assert.equal(upload().props.disabled,true);await settle();assert.ok(elements(tree).filter(el=>el.type==='button'&&['Column names','A trade'].includes(String(el.props.children))).every(el=>el.props['aria-pressed']===false));names();choose(null);assert.equal(upload().props.disabled,true);assert.ok(!text(tree).includes('How your file starts'));
});
test('preview acknowledgment shows whole-receipt unknown outcomes and combined groups, and refuses a changed preview',()=>{
 const r=runtime(),component=r.load('components/app/import-flow/PreviewStep.tsx').PreviewStep!;const receipt={version:2,importEligibility:'confirmable',counts:{reconstructedTrades:20,rejectedEvents:0},financialSummary:{knownTotalCost:19,unknownTotalCost:1,knownIndividualNet:8,unknownIndividualNet:12,groups:2,knownCombinedGroups:1,unattributedGroups:1}};
 const state={busy:null,error:null,previewCurrent:true,preview:{previewDigest:'shown',receipt,diagnostics:[]},previewPage:{pageIndex:0,pageCount:2,trades:[]},previewRecovery:{displayCurrency:'USD',classificationCounts:{new:20,alreadyImported:0,overlapping:0},workflowContext:{rowGranularity:'execution',sourcePrecision:{pricesAreExact:false,priceScale:2},reportedPnlSplit:'unavailable'}}};let current=state;const calls:string[]=[];const controller={getSnapshot:()=>current,acknowledge:()=>calls.push('source'),acknowledgeFinancial:()=>calls.push('financial'),approve:async()=>{calls.push('approve');}};
 const tree=r.render(component,{controller,state,accountName:'Demo',feesMapped:false}),copy=text(tree);for(const expected of ['unknown for 1 of 20','Known for 19 of 20','unknown for 12 of 20','2 results in the file cover several trades','1 with a known amount','not split between trades or days','1 has no date','One fill','Rounded to 2 decimals','Importing adds exactly the trades shown here.'])assert.ok(copy.includes(expected),copy);assert.ok(!copy.includes('results show before fees'));
 current={...state,preview:{...state.preview,previewDigest:'changed'}};const button=elements(tree).find(el=>el.type==='Button')!;(button.props.onClick as ()=>void)();assert.deepEqual(calls,[]);current=state;(button.props.onClick as ()=>void)();assert.deepEqual(calls,['source','financial','approve']);
 const noCosts=r.render(component,{controller,state:{...state,preview:{...state.preview,receipt:{...receipt,financialSummary:{...receipt.financialSummary,knownTotalCost:0,unknownTotalCost:20}}}},accountName:'Demo',feesMapped:false});assert.ok(text(noCosts).includes('no fees column'));assert.ok(text(noCosts).includes('so fees stay unknown'));
});

test('changing local answers during an await invalidates consent even when the saved draft is unchanged',async()=>{
 const f=controllerFixture(),shown=captureReviewedDetails(f.get());let current=true;f.afterConfirm(()=>{current=false;});await assert.rejects(confirmReviewedDetails(f.controller,shown,()=>current),/details changed/);assert.deepEqual(f.accepted,shown!.requests.map(r=>r.confirmationRef),'an already committed atomic confirmation cannot be rolled back by local cancellation');assert.equal(f.previews,0);
});

test('using a shared layout changes only editable columns and leaves every financial and source meaning unanswered',()=>{
 const r=runtime(),component=r.load('components/app/import-flow/MatchStep.tsx').MatchStep!;
 const headers=['Timestamp','Symbol','Side','Quantity','Price','Fees','Net Pnl'];
 const inspection={filename:'local.csv',sessionId:'session',columnPageCount:1,columnCount:7,rowCount:2,columns:headers.map((header,ordinal)=>({header,ordinal,emptyHeader:false})),sampleRows:[{cells:['03/04/2026 09:31:00','ZZ','BUY','1','10','1','2'].map((value,ordinal)=>({ordinal,text:value,truncated:false}))}],suggestions:[]};
 const draft={version:1,entries:[],action:null,time:null,currency:null,feeSemantics:null,financialSemantics:[],workflowContext:null};const state={accountId:'account',sessionId:'session',inspection,inspectionPages:{},providerPresets:[],review:{report:{state:{draft}}},busy:null,error:null};let edits=0;
 const offer={version:1,status:'suggested',layout:{rowKind:'execution',headers,columns:[{ordinal:0,target:'timestamp'},{ordinal:1,target:'instrument.symbol'},{ordinal:2,target:'action'},{ordinal:3,target:'quantity'},{ordinal:4,target:'price'},{ordinal:5,target:'financial.totalExecutionCost'},{ordinal:6,target:'financial.reportedNetPnl'}]}};
 const props={controller:{getSnapshot:()=>state,edit:()=>{edits++;}},state,account:{markets:['stocks'],currency:'USD'},platform:null,inputClass:'',onFeesMapped(){},sharedOffer:offer};let tree=r.render(component,props);const use=elements(tree).find(el=>el.type==='button'&&el.props.children==='Use suggested columns')!;assert.equal(use.props.disabled,false);(use.props.onClick as ()=>void)();tree=r.render(component,props);
 for(const [label,ordinal] of [['Date and time',0],['Symbol',1],['Buy or sell',2],['Quantity',3],['Price',4],['Fees',5],['Profit or loss',6]] as const)assert.equal(elements(tree).find(el=>el.type==='select'&&el.props['aria-label']===label)?.props.value,ordinal,label);
 for(const label of ['Fees include','Fee sign','Profit or loss','Price precision','Day or month first'])assert.equal(elements(tree).find(el=>el.props.label===label)?.props.value,null,label);
 assert.equal(elements(tree).find(el=>el.type==='select'&&el.props['aria-label']==='Currency')?.props.value,'');assert.equal(elements(tree).find(el=>el.props.id!==undefined&&el.type==='Timezone')?.props.value,'');assert.equal(edits,0,'no draft edits or confirmations happen on adoption');
 const currencySelect=elements(tree).find(el=>el.type==='select'&&el.props['aria-label']==='Currency')!;
 const codes=elements(currencySelect).filter(el=>el.type==='option'&&el.props.value!=='').map(el=>el.props.value);
 const options=currencyOptions();assert.deepEqual(codes,[...new Set(['USD',...options.common,...options.others].filter(isCurrency))]);assert.ok(codes.includes('KWD'),'valid non-common currency remains selectable');assert.equal(new Set(codes).size,codes.length);assert.equal(codes[0],'USD');
 tree=r.render(component,{...props,account:{...props.account,currency:'BHD'}});const accountSelect=elements(tree).find(el=>el.type==='select'&&el.props['aria-label']==='Currency')!;const accountCodes=elements(accountSelect).filter(el=>el.type==='option'&&el.props.value!=='').map(el=>el.props.value);assert.equal(accountCodes[0],'BHD');assert.equal(accountCodes.filter(code=>code==='BHD').length,1);assert.equal(accountSelect.props.value,'','account currency is offered first, never chosen implicitly');
});
test('trade answer, file change and Back during platform saving cancel the actual upload handler',async()=>{
 for(const action of ['A trade','file','Back']){
  const r=runtime(),component=r.load('components/app/import-flow/ImportFlow.tsx').UploadStep!;let release!:(value:boolean)=>void;const pending=new Promise<boolean>(done=>{release=done;});const uploaded:unknown[]=[];const state={accountId:'account',sessionId:'session',session:{state:'awaiting-upload'},busy:null,error:null};const props={controller:{subscribe(){return()=>{};},getSnapshot:()=>state,setFile(){uploaded.push('file');},async upload(){uploaded.push('upload');}},accounts:[{id:'account',name:'Demo',status:'active'}],platformName:null,unsure:true,onBack(){},persistPlatform:()=>pending};let tree=r.render(component,props);
  const file=async(name:string)=>{(elements(tree).find(el=>el.type==='input'&&el.props.type==='file')!.props.onChange as (event:unknown)=>void)({target:{files:[new File(['When,Market,Direction,Size,Amount\n2026-10-16,ZZ,BUY,1,10'],name)]}});for(let i=0;i<5;i++)await Promise.resolve();tree=r.render(component,props);};await file('original.csv');(elements(tree).find(el=>el.type==='button'&&el.props.children==='Column names')!.props.onClick as ()=>void)();tree=r.render(component,props);(elements(tree).find(el=>el.type==='Button')!.props.onClick as ()=>void)();assert.deepEqual(uploaded,[]);
  tree=r.render(component,props);if(action==='file')await file('replacement.csv');else (elements(tree).find(el=>el.type==='button'&&el.props.children===action)!.props.onClick as ()=>void)();release(true);for(let i=0;i<4;i++)await Promise.resolve();assert.deepEqual(uploaded,[],action);
 }
});

test('a late header read from the old file cannot enable or replace the selected file',async()=>{
 const r=runtime(),component=r.load('components/app/import-flow/ImportFlow.tsx').UploadStep!;let finish!:(value:string)=>void;const slow={name:'old.csv',size:100,text:()=>new Promise<string>(done=>{finish=done;})};const state={accountId:'account',sessionId:'session',session:{state:'awaiting-upload'},busy:null,error:null};const props={controller:{subscribe(){return()=>{};},getSnapshot:()=>state},accounts:[{id:'account',name:'Demo',status:'active'}],platformName:null,unsure:true,onBack(){}};let tree=r.render(component,props);
 const select=(file:unknown)=>{(elements(tree).find(el=>el.type==='input'&&el.props.type==='file')!.props.onChange as (event:unknown)=>void)({target:{files:[file]}});tree=r.render(component,props);};select(slow);select(new File(['When,Market,Direction,Size,Amount\n2026-10-16,ZZ,BUY,1,10'],'current.csv'));for(let i=0;i<5;i++)await Promise.resolve();finish('Timestamp,Symbol,Side,Quantity,Price\n2026-10-16,ZZ,BUY,1,10');for(let i=0;i<5;i++)await Promise.resolve();tree=r.render(component,props);assert.ok(text(tree).includes('current.csv'));assert.ok(text(tree).includes('How your file starts'));assert.ok(!text(tree).includes('Column names found'));assert.equal(elements(tree).find(el=>el.type==='Button')!.props.disabled,true);
});


test('Check details sends all 16 pending answers once and preserves the approved progress and review',async()=>{
 const r=runtime(),component=r.load('components/app/import-flow/MatchStep.tsx').MatchStep!,source=ok(parseRetainedImportSource({filename:'answers.csv',delimiter:null,text:'Timestamp,Symbol,Side,Quantity,Price,Fees,Result\n2026-10-16T10:00:00Z,ZZ,BUY,2,100.00,1.00,2.00\n2026-10-16T10:10:00Z,ZZ,SELL,2,101.00,1.00,2.00'})),report=ok(createImportMappingReviewState(source));
 const targets=['timestamp','instrument.symbol','action','quantity','price'];
 const inspection={filename:'answers.csv',sessionId:'session',columnPageCount:1,columnCount:7,rowCount:2,columns:source.headers.map((header,ordinal)=>({header,ordinal,emptyHeader:false})),sampleRows:source.rows.map(row=>({cells:row.cells.map((value,ordinal)=>({ordinal,text:value,truncated:false}))})),suggestions:targets.map((target,ordinal)=>({target,input:{kind:'column',ordinal,header:source.headers[ordinal]}}))};
 let state={accountId:'account',sessionId:'session',session:{accountId:'account',sessionId:'session',artifactDigest:source.artifactDigest,structuralSchemaFingerprint:report.state.structuralSchemaFingerprint,draftRevision:1},inspection,inspectionPages:{},providerPresets:[],review:{report},busy:null,error:null} as unknown as ImportUiState;
 let release!:()=>void;const wait=new Promise<void>(done=>{release=done;});const batches:unknown[][]=[];let single=0,confirm=0;
 const controller={subscribe(){return()=>{};},getSnapshot:()=>state,edit(){single++;assert.fail('one answer must not be sent separately');},async editBatch(edits:import('../lib/trading/import/mapping-workflow.ts').ImportMappingDraftEdit[]){batches.push(edits);await wait;const result=ok(applyImportReviewBatch(source,state.review!.report.state,{version:1,kind:'edits',accountId:'account',sessionId:'session',expectedRevision:state.session!.draftRevision,artifactDigest:source.artifactDigest,structuralSchemaFingerprint:report.state.structuralSchemaFingerprint,edits},'2026-10-16T12:00:00Z'));state={...state,session:{...state.session!,draftRevision:result.report.state.draftRevision},review:{...state.review!,report:result.report}};},confirmBatch(){confirm++;}};
 const props=()=>({controller,state,account:{markets:['stocks'],currency:'USD'},platform:null,inputClass:'',onFeesMapped(){}});let tree=r.render(component,props());
 const select=(label:string,value:string)=>{(elements(tree).find(el=>el.type==='select'&&el.props['aria-label']===label)!.props.onChange as (event:unknown)=>void)({target:{value}});tree=r.render(component,props());};
 const choose=(label:string,value:string)=>{(elements(tree).find(el=>el.props.label===label)!.props.onChange as (value:string)=>void)(value);tree=r.render(component,props());};
 select('Fees','5');select('Profit or loss','6');select('Currency','USD');choose('Fees include','total');choose('Fee sign','cost-positive');choose('Profit or loss','net');choose('Price precision','exact');
 const button=elements(tree).find(el=>el.type==='Button')!;assert.equal(button.props.disabled,false);(button.props.onClick as ()=>void)();tree=r.render(component,props());assert.ok(text(tree).includes('Saving your answers')&&!text(tree).includes(' of 16'));assert.equal(batches.length,1);assert.equal(batches[0]!.length,16);assert.equal(single,0);assert.equal(confirm,0);
 release();for(let i=0;i<10;i++)await Promise.resolve();tree=r.render(component,props());assert.ok(text(tree).includes('We’ll read your file like this'));assert.ok(text(tree).includes('Preview trades'));assert.equal(single,0);assert.equal(confirm,0);
});

test('preset answers remain bound to the original file through navigation, cancellation and delayed preset saving',async()=>{
 for(const drift of ['account','source','transient','local','unmount'] as const){
  const r=runtime(),component=r.load('components/app/import-flow/MatchStep.tsx').MatchStep!,f=preset(),report=ok(createImportMappingReviewState(f.source));
  const inspection={filename:'original.csv',sessionId:'session',columnPageCount:1,columnCount:f.source.headers.length,rowCount:f.source.rows.length,columns:f.source.headers.map((header,ordinal)=>({header,ordinal,emptyHeader:false})),sampleRows:f.source.rows.map(row=>({cells:row.cells.map((value,ordinal)=>({ordinal,text:value,truncated:false}))})),suggestions:[]};
  let state={accountId:'account',sessionId:'session',session:{accountId:'account',sessionId:'session',artifactDigest:f.source.artifactDigest,structuralSchemaFingerprint:report.state.structuralSchemaFingerprint,draftRevision:1},inspection,inspectionPages:{},providerPresets:[{presetId:'ttp/desktop-executions'}],review:{report},busy:null,error:null} as unknown as ImportUiState;
  const listeners=new Set<()=>void>();let release!:()=>void;const wait=new Promise<void>(done=>{release=done;});let edits=0,callbacks=0;
  const controller={getSnapshot:()=>state,subscribe(fn:()=>void){listeners.add(fn);return()=>listeners.delete(fn);},async applyProviderPreset(){await wait;},async editBatch(){edits++;}};
  const props=()=>({controller,state,account:{markets:['stocks'],currency:'USD'},platform:null,inputClass:'',onFeesMapped(){callbacks++;},onTimezone(){callbacks++;}});let tree=r.render(component,props());
  const choose=(label:string,value:string)=>{(elements(tree).find(el=>el.props.label===label)!.props.onChange as (value:string)=>void)(value);tree=r.render(component,props());};choose('Price precision','exact');
  const timezone=elements(tree).find(el=>el.type==='Timezone')!;(timezone.props.onChange as (value:string)=>void)('America/New_York');tree=r.render(component,props());
  (elements(tree).find(el=>el.type==='Button')!.props.onClick as ()=>void)();
  if(drift==='local')choose('Price precision','rounded');
  else if(drift==='unmount')r.unmount();
  else{const before=state;state=drift==='source'?{...state,session:{...state.session!,artifactDigest:'f'.repeat(64)}}:{...state,accountId:'destination',sessionId:'destination'};listeners.forEach(fn=>fn());if(drift==='transient'){state=before;listeners.forEach(fn=>fn());}}
  release();for(let i=0;i<8;i++)await Promise.resolve();assert.equal(edits,0,drift);assert.equal(callbacks,0,drift);
 }
});
