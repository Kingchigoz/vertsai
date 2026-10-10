import {phase6RepositoryFixture,withEnrichment} from '../../tests/helpers/import-phase-6.ts';
import {ok} from '../../tests/helpers/import-phase-5.ts';
import {writeFileSync} from 'node:fs';
await withEnrichment(async()=>{
 const f=await phase6RepositoryFixture('reversal'),unit=f.page.units[0];
 const preview=ok(await f.h.enrichment.previewEnrichmentUnit(f.uid,{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,allocationRule:null}));
 const receipt=ok(await f.h.enrichment.applyEnrichmentUnit(f.uid,{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,previewDigest:preview.previewDigest,acknowledgeFinancialChange:true,allocationAcknowledgment:null}));
 const beforeStore=JSON.stringify([...f.h.store]),writesBefore=f.h.writes.length;
 const finance=async()=>({trades:(await f.h.trades.listTrades(f.uid,{accountId:'account'})).map(t=>({id:t.id,revision:t.revision,netPnlMinor:t.netPnlMinor,feesTotalMinor:t.feesTotalMinor,financial:t.financial})),group:[...f.h.store].find(([path])=>path.includes('/importFinancialGroups/'))[1]});
 const financeBefore=await finance();
 const listing=await f.h.enrichment.listEnrichmentUnits(f.uid,{version:1,...f.request,expectedRevision:1,pageIndex:0});
 const explicitAllocationPreview=await f.h.enrichment.previewEnrichmentUnit(f.uid,{version:1,...f.request,expectedRevision:1,unitId:unit.unitId,allocationRule:'realised-net-of-row-fee'});
 const financeAfter=await finance();
 const result={version:1,derivation:'Actual original reversal retained source→confirmed ordinary approval→durable engine→richer retained reviewing source→explicit combined-only apply→same-source listing and explicit allocation proposal',receiptId:receipt.receiptId,listing,explicitAllocationPreview,financeBefore,financeAfter,writesBefore,writesAfter:f.h.writes.length,storeByteEqual:beforeStore===JSON.stringify([...f.h.store]),financialProjectionEqual:JSON.stringify(financeBefore)===JSON.stringify(financeAfter),fixtureOnly:true,noProductionWrite:true};
 writeFileSync('/private/tmp/vertsai-phase6-postgate-combined-allocation-selfreview-result.json',JSON.stringify(result,null,2)+'\n');
 console.log(JSON.stringify({listing,explicitAllocationPreview,writesBefore,writesAfter:f.h.writes.length,storeByteEqual:result.storeByteEqual,financialProjectionEqual:result.financialProjectionEqual}));
});
