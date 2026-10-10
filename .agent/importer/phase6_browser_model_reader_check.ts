import {readFileSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {phase6Harness} from '../../tests/helpers/import-phase-6.ts';
import {decodeEnrichmentProof,shardEnrichmentProof} from '../../lib/trading/import/enrichment-proof.ts';
import {replayEnrichmentProof} from '../../lib/trading/import/enrichment.ts';
const [oldPath,newPath,output]=process.argv.slice(2);if(!oldPath||!newPath||!output?.startsWith('/private/tmp/'))throw Error('explicit private paths required');
const old=JSON.parse(readFileSync(oldPath,'utf8')),current=JSON.parse(readFileSync(newPath,'utf8')),records=[];
for(const kind of ['desktop','reversal']as const)for(const [label,model]of [['Chrome-tested historical model',old],['New untested current-backend model',current]]as const){
 const h=phase6Harness();h.seed();const {receipt,proof}=model[kind].history;assert.ok(decodeEnrichmentProof(proof));const shards=shardEnrichmentProof(proof,receipt.receiptId);assert.ok(shards);const path=`users/owner/importEnrichments/${receipt.receiptId}`;h.put(path,receipt);for(const shard of shards)h.put(path+'/proof/'+String(shard.index).padStart(3,'0'),shard);
 const replay=replayEnrichmentProof(proof);let readAccepted=false,error:string|null=null;try{const joined=await h.enrichmentReaders.readEnrichmentProof('owner',receipt.receiptId);assert.deepEqual(joined.proof,proof);readAccepted=true;}catch(caught){error=caught instanceof Error?caught.message:String(caught);}
 assert.equal(replay,label==='New untested current-backend model');assert.equal(readAccepted,label==='New untested current-backend model');if(!readAccepted)assert.equal(error,'enrichment-proof-invalid');assert.equal(h.writes.length,0);records.push({kind,label,structuralProofAccepted:true,semanticReplayAccepted:replay,actualCurrentRepositoryReadAccepted:readAccepted,error,readonlyWrites:h.writes.length});
}
writeFileSync(output,JSON.stringify({status:'PASS',records},null,2)+'\n');console.log(JSON.stringify({status:'PASS',records}));
