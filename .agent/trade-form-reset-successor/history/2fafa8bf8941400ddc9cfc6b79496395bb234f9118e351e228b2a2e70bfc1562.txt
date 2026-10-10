import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
import {runOriginalPreResetGuard} from "./helpers/trade-form-reset-history.ts";
import {readPreN1aBundle,validatePreN1aBundle,validatePreN1aResult,PRE_N1A_PIN,PRE_N1A_TEST_GROUPS,PRE_N1A_RESULT_PINS,PRE_N1A_LEAF_EVIDENCE_SHA256,type PreN1aResult,type PreN1aBundle} from "./helpers/coach-named-journal-history.ts";


describe("N1a appends named-trade Journal evidence without repinning prior contracts",()=>{
 it("checks actual current bytes, exact9 continuations/3 added sources, inherited285 and all1310 prior immutable artifacts",async()=>{
  await runOriginalPreResetGuard();
 });
 it("rejects self-authorizing extra/wrong/stale paths and altered exact old/new/diff/inverse bytes after proving the positive baseline",async()=>{
  await runOriginalPreResetGuard();
 });
 it("allows unrelated baseline-only source edits rather than freezing all historical2181 files",async()=>{
  await runOriginalPreResetGuard();
 });
 it("seals exact2181 closure and refuses widened external roots, bad modes/content/tree and missing original files",()=>{
  const bundle=readPreN1aBundle();validatePreN1aBundle(bundle);assert.equal(bundle.fileCount,2181);assert.equal(bundle.files.length,871);assert.equal(bundle.externalImmutableFiles.length,1310);assert.equal(bundle.files.filter(file=>["firestore.rules","firestore.indexes.json"].includes(file.path)).length,2);
  for(const mutate of [(b:PreN1aBundle)=>{b.files=b.files.slice(1);},(b:PreN1aBundle)=>{b.files=[{...b.files[0],mode:"100755"},...b.files.slice(1)];},(b:PreN1aBundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("wrong").toString("base64")},...b.files.slice(1)];},(b:PreN1aBundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/coach-facts.ts"},...b.externalImmutableFiles.slice(1)];},(b:PreN1aBundle)=>{b.canonicalTreeSha256="0".repeat(64);},(b:PreN1aBundle)=>{b.sourceBaselineSha256="0".repeat(64);}]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePreN1aBundle(bad));}
 });
 it("binds genuine original170 event-derived leaves/per-file provenance and rejects missing/renamed/misattributed/skipped/filtered results",()=>{
  const bundle=readPreN1aBundle(),group="NAMED_JOURNAL_PREDECESSOR_FULL",files=PRE_N1A_TEST_GROUPS[group],restoredRoot="/authenticated-pre-n1a";
  const bytes=readFileSync(`.agent/coach-named-journal-successor/history/${PRE_N1A_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PRE_N1A_LEAF_EVIDENCE_SHA256);const names=JSON.parse(bytes.toString()) as Record<string,string[]>;
  const events:PreN1aResult["events"]=[];for(const file of files){for(const name of names[file])events.push({type:"test:pass",data:{name,file:`${restoredRoot}/${file}`,details:{type:"test"}}});events.push({type:"test:summary",data:{success:true,file:`${restoredRoot}/${file}`,counts:{tests:names[file].length,passed:names[file].length,failed:0,cancelled:0,skipped:0,todo:0}}});}events.push({type:"test:summary",data:{success:true,counts:{tests:170,passed:170,failed:0,cancelled:0,skipped:0,todo:0}}});
  const good:PreN1aResult={group,profile:"COACH_JOURNAL_PRE_N1A_SOURCE_HISTORY",restoredRoot,treeSha256:PRE_N1A_PIN.treeSha256,sourceHashes:Object.fromEntries(files.map(file=>[file,bundle.files.find(f=>f.path===file)!.sha256])),reporterSha256:"268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f",argv:["--experimental-strip-types","--test",`--test-reporter=${resolve(restoredRoot,".agent/trades-checkpoint-successor/reporter.mjs")}`,...files],exitCode:0,events,leaves:events.filter(e=>e.type==="test:pass").map(e=>e.data.name!)};validatePreN1aResult(good,group,bundle);assert.equal(PRE_N1A_RESULT_PINS[group].leaves,170);
  for(const mutate of [(r:PreN1aResult)=>{r.events=r.events.slice(1);},(r:PreN1aResult)=>{r.events[0].data.name="Forged pass";},(r:PreN1aResult)=>{r.events[0].data.file=restoredRoot+"/tests/foreign.test.ts";},(r:PreN1aResult)=>{r.events[0].data.skip=true;},(r:PreN1aResult)=>{r.events[0].type="test:fail";},(r:PreN1aResult)=>{r.argv.push("--test-name-pattern=journal");},(r:PreN1aResult)=>{r.sourceHashes[files[0]]="0".repeat(64);},(r:PreN1aResult)=>{r.events.at(-1)!.data.counts!.passed=169;}]){const bad=structuredClone(good);mutate(bad);assert.throws(()=>validatePreN1aResult(bad,group,bundle));}
 });
});
