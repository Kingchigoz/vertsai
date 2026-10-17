import {parseRetainedImportSource} from '../../lib/trading/import/retained-source.ts';
import {createEmptyImportMappingDraft,type ImportMappingDraft} from '../../lib/trading/import/mapping-draft.ts';
import {evaluateImportMappingDraft} from '../../lib/trading/import/mapping-workflow.ts';
import type {MappingEntry} from '../../lib/trading/import/mapping-spec.ts';
import {ok,P5_NOW} from './import-phase-5.ts';
export function sharedLayoutFixture(symbol='PRIVATE_SYMBOL_NEVER_SHARE') {
  const source=ok(parseRetainedImportSource({text:`Timestamp,Symbol,Side,Quantity,Price,Currency,Fees,Execution price,Size\n2026-10-01 09:00:00,${symbol},BUY,1,10,USD,1.00,10,1\n2026-10-01 10:00:00,${symbol},SELL,1,12,USD,1.00,12,1`,filename:'PRIVATE_FILENAME.csv',delimiter:null}));
  const column=(target:MappingEntry['target'],ordinal:number):MappingEntry=>({target,input:{kind:'column',ordinal,header:source.headers[ordinal]!},transforms:[],optional:false});
  const constant=(target:MappingEntry['target'],value:string):MappingEntry=>({target,input:{kind:'constant',value,confirmationRef:'constant:'+target},transforms:[],optional:false});
  const draft:ImportMappingDraft={...createEmptyImportMappingDraft(),ignoredColumns:[7,8],entries:[column('timestamp',0),column('instrument.symbol',1),column('action',2),column('quantity',3),column('price',4),column('currency',5),column('instrument.settlementCurrency',5),column('financial.totalExecutionCost',6),constant('instrument.market','stocks'),constant('quantityUnit','shares')],action:{mappings:[{sourceValue:'BUY',side:'buy',positionEffect:'unspecified'},{sourceValue:'SELL',side:'sell',positionEffect:'unspecified'}],quantitySign:'unsigned'},time:{format:'yyyy-MM-dd HH:mm:ss',timezone:{kind:'confirmed',value:'America/New_York'},dstFold:'require-per-value'},currency:{source:'row',value:null,allowMixed:false},feeSemantics:{sign:'cost-positive',includes:'total-execution-cost'},financialSemantics:[{target:'financial.totalExecutionCost',scope:'execution',basis:'user-confirmed',authority:'authoritative',completeness:'complete',executionCostTotal:{version:1,includesComponentTargets:[]}}],workflowContext:{version:1,rowGranularity:'execution',sourcePrecision:{pricesAreExact:true,priceScale:12},reportedPnlSplit:'unavailable'}};
  const pending=ok(evaluateImportMappingDraft({version:1,source,draft,confirmations:[]}));const confirmations=pending.confirmationRequests.map(request=>({...request,confirmedAt:P5_NOW}));
  const mapping=ok(evaluateImportMappingDraft({version:1,source,draft,confirmations}));return {source,draft,confirmations,mapping};
}
