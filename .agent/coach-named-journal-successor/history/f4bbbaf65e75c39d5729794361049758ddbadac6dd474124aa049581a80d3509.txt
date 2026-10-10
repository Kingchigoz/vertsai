import {runOriginalPreN1aGuard} from "./helpers/coach-named-journal-history.ts";
import assert from "node:assert/strict";
import {lstatSync,mkdtempSync,readFileSync,rmSync,symlinkSync} from "node:fs";
import {tmpdir} from "node:os";
import {resolve} from "node:path";
import {describe,it} from "node:test";
import {validateJournalDocuments,type JournalSuccessorManifest} from "./helpers/coach-journal-successor.ts";
import {combinedPhase1Metadata,readPhase1Bundle,validatePhase1Bundle,validatePhase1Result,verifyPhase1Tree,PHASE1_PIN,PHASE1_RESULT_PINS,PHASE1_LEAF_EVIDENCE_SHA256,PHASE1_TEST_GROUPS,type Phase1Bundle,type Phase1Result} from "./helpers/coach-journal-history.ts";
import {sha256} from "./helpers/trades-checkpoint-history.ts";
const manifest=JSON.parse(readFileSync("tests/fixtures/coach-journal-successor-hashes.json","utf8")) as JournalSuccessorManifest;

describe("Journal retirement follows frozen Trades evidence without expanding its authority",()=>{
  it("checks all actual current285, exact26 new continuation paths, the exact protected predecessor union and1140 frozen artifacts",async()=>{
    await runOriginalPreN1aGuard("NAMED_JOURNAL_PREDECESSOR_FULL");
  });
  it("rejects extra paths, wrong predecessors and stale current bytes even when both documents agree",()=>{
    const extra=structuredClone(manifest);extra.rows["lib/trading/trades.ts"]=structuredClone(Object.values(extra.rows)[0]);assert.throws(()=>validateJournalDocuments(extra,structuredClone(extra)),/closed/);
    for(const property of ["old","current"] as const){const wrong=structuredClone(manifest);wrong.rows["lib/coach-facts.ts"][property]="0".repeat(64);assert.throws(()=>validateJournalDocuments(wrong,structuredClone(wrong)));}
    const prior=structuredClone(manifest);prior.priorAuthority.sha256="0".repeat(64);assert.throws(()=>validateJournalDocuments(prior,structuredClone(prior)));
  });
  it("rejects modified financial core, original archives, current source, diff and inverse",async()=>{
    await runOriginalPreN1aGuard("NAMED_JOURNAL_PREDECESSOR_FULL");
  });
  it("seals the complete2075 closure and refuses external widening, wrong bytes/mode/tree and omitted protected files",()=>{
    const bundle=readPhase1Bundle();validatePhase1Bundle(bundle);assert.equal(combinedPhase1Metadata(bundle).length,2075);
    assert.equal(bundle.files.filter(file=>["firestore.indexes.json","firestore.rules"].includes(file.path)).length,2);
    assert.equal(bundle.externalImmutableFiles.filter(file=>file.path.startsWith(".agent/importer/")).length,1140);
    for(const mutate of [
      (b:Phase1Bundle)=>{b.files=b.files.slice(1);},
      (b:Phase1Bundle)=>{b.files=[{...b.files[0],contentBase64:Buffer.from("tamper").toString("base64")},...b.files.slice(1)];},
      (b:Phase1Bundle)=>{b.files=[{...b.files[0],mode:"100755"},...b.files.slice(1)];},
      (b:Phase1Bundle)=>{b.externalImmutableFiles=[{...b.externalImmutableFiles[0],path:"lib/trading/trades.ts"},...b.externalImmutableFiles.slice(1)];},
      (b:Phase1Bundle)=>{b.files=[{...b.files[0],path:".env.local"},...b.files.slice(1)];},
      (b:Phase1Bundle)=>{b.profile="CURRENT";},
      (b:Phase1Bundle)=>{b.canonicalTreeSha256="0".repeat(64);},
      (b:Phase1Bundle)=>{b.sourceBaselineSha256="0".repeat(64);},
    ]){const bad={...bundle};mutate(bad);assert.throws(()=>validatePhase1Bundle(bad));}
    const directory=mkdtempSync(resolve(tmpdir(),"vertsai-phase1-symlink-negative-"));try{symlinkSync(resolve("lib/coach-facts.ts"),resolve(directory,"forged-source.ts"));assert.ok(lstatSync(resolve(directory,"forged-source.ts")).isSymbolicLink());assert.throws(()=>verifyPhase1Tree(directory,bundle));}finally{rmSync(directory,{recursive:true,force:true});}
  });
  it("binds event-derived original per-file names and counts, rejects missing/renamed/misattributed passes, skips, failure and filtered argv",()=>{
    const bundle=readPhase1Bundle(),group="JOURNAL_PREDECESSOR_FULL",files=PHASE1_TEST_GROUPS[group],restoredRoot="/authenticated-phase1";
    const bytes=readFileSync(`.agent/coach-journal-successor/history/${PHASE1_LEAF_EVIDENCE_SHA256}.json`);assert.equal(sha256(bytes),PHASE1_LEAF_EVIDENCE_SHA256);const names=JSON.parse(bytes.toString()) as Record<string,string[]>;
    const events:Phase1Result["events"]=[];
    for(const file of files){for(const name of names[file])events.push({type:"test:pass",data:{name,file:`${restoredRoot}/${file}`,details:{type:"test"}}});events.push({type:"test:summary",data:{success:true,file:`${restoredRoot}/${file}`,counts:{tests:names[file].length,passed:names[file].length,failed:0,cancelled:0,skipped:0,todo:0}}});}
    events.push({type:"test:summary",data:{success:true,counts:{tests:349,passed:349,failed:0,cancelled:0,skipped:0,todo:0}}});
    const good:Phase1Result={group,profile:"PHASE1_CURRENT_SOURCE_HISTORY",restoredRoot,treeSha256:PHASE1_PIN.treeSha256,sourceHashes:Object.fromEntries(files.map(file=>[file,bundle.files.find(f=>f.path===file)!.sha256])),reporterSha256:"268662782b7422281a1584792ce1bf8a4e694d7d4efdedd5016aa8bf9650861f",argv:["--experimental-strip-types","--test",`--test-reporter=${resolve(restoredRoot,".agent/trades-checkpoint-successor/reporter.mjs")}`,...files],exitCode:0,events,leaves:events.filter(event=>event.type==="test:pass").map(event=>event.data.name!)};
    validatePhase1Result(good,group,bundle);assert.equal(PHASE1_RESULT_PINS[group].leaves,349);assert.equal(files.length,13);
    for(const mutate of [
      (r:Phase1Result)=>{r.events=r.events.filter((_,index)=>index!==0);},
      (r:Phase1Result)=>{r.events[0].data.name="Forged pass";},
      (r:Phase1Result)=>{r.events[0].data.file=restoredRoot+"/tests/trade-entry.test.ts";},
      (r:Phase1Result)=>{r.events[0].data.skip=true;},
      (r:Phase1Result)=>{r.events[0].type="test:fail";},
      (r:Phase1Result)=>{r.argv.push("--test-name-pattern=notes");},
      (r:Phase1Result)=>{r.sourceHashes[files[0]]="0".repeat(64);},
      (r:Phase1Result)=>{r.events.at(-1)!.data.counts!.passed=348;},
      (r:Phase1Result)=>{r.events.at(-1)!.data.success=false;},
    ]){const bad=structuredClone(good);mutate(bad);assert.throws(()=>validatePhase1Result(bad,group,bundle));}
  });
});
