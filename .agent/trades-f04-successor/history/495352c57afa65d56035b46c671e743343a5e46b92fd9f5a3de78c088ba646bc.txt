import assert from "node:assert/strict";
import {runOriginalPreF04Guard} from "./helpers/trades-f04-history.ts";
import {runOriginalPhase1Guard} from "./helpers/coach-journal-history.ts";
import { readFileSync } from "node:fs";
import { describe,it } from "node:test";
import { resolve } from "node:path";
import { validateSuccessorDocuments, type SuccessorManifest } from "./helpers/trades-checkpoint-successor.ts";
import { readHistoricalBundle, validateHistoricalBundle, validateHistoryResult, HISTORICAL_GUARDS, HISTORICAL_PACKAGE_PINS, sha256, type HistoryResult } from "./helpers/trades-checkpoint-history.ts";
const manifest = JSON.parse(readFileSync("tests/fixtures/trades-checkpoint-successor-hashes.json","utf8")) as SuccessorManifest;
const authority = JSON.parse(readFileSync(".agent/trades-checkpoint-successor/AUTHORITY.json","utf8")) as SuccessorManifest;

describe("original historical checkpoint and actual current successor remain distinct",()=>{
  it("checks exact6 product,7 mechanics,2 behavioral paths plus actual272 unchanged inventory paths and1140 frozen artifacts",async()=>{
    await runOriginalPhase1Guard("JOURNAL_PREDECESSOR_FULL");
  });
  it("cannot authorize seventh product,eighth mechanical,third behavior or wrong original hash even when both documents agree",()=>{
    for (const section of ["productRows","mechanicsRows","behaviorRows"] as const) {
      const extra=structuredClone(manifest);extra[section]["lib/trading/trade-derivation.ts"]=structuredClone(Object.values(extra[section])[0]);
      assert.throws(()=>validateSuccessorDocuments(extra,structuredClone(extra)),/closed/);
    }
    const wrong=structuredClone(manifest);wrong.productRows["lib/firestore/trades.ts"].old="0".repeat(64);
    assert.throws(()=>validateSuccessorDocuments(wrong,structuredClone(wrong)));
    const prior=structuredClone(manifest);prior.productRows["app/app/trades/[tradeId]/page.tsx"].current=prior.productRows["app/app/trades/[tradeId]/page.tsx"].steps[0].new;
    assert.throws(()=>validateSuccessorDocuments(prior,structuredClone(prior)),"stale accepted intermediate is not current without its authenticated continuation");
  });
  it("rejects archive,diff,inverse tampering and extra actual source bytes after a valid positive row",async()=>{
    await runOriginalPreF04Guard("TRADES_F04_CHECKPOINT_PREDECESSOR_FULL");
  });
  it("sealed histories reject duplicate paths,wrong profile,content/mode/count/tree and original inventory binding tampering",()=>{
    const raw=readHistoricalBundle("RAW_PHASE6_HISTORY"),projected=readHistoricalBundle("PROJECTED_IMPORTER_CHECKPOINT_HISTORY");
    validateHistoricalBundle(raw,"RAW_PHASE6_HISTORY");validateHistoricalBundle(projected,"PROJECTED_IMPORTER_CHECKPOINT_HISTORY");
    assert.throws(()=>validateHistoricalBundle(raw,"PROJECTED_IMPORTER_CHECKPOINT_HISTORY"));
    for (const mutate of [
      (b:typeof raw)=>{b.files[1]=structuredClone(b.files[0]);},
      (b:typeof raw)=>{b.files[0].contentBase64=Buffer.from("tamper").toString("base64");},
      (b:typeof raw)=>{b.files[0].mode="100755";},
      (b:typeof raw)=>{b.fileCount--;},
      (b:typeof raw)=>{b.canonicalTreeSha256="0".repeat(64);},
      (b:typeof raw)=>{b.immutableRootBindings[".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json"]="0".repeat(64);},
    ]) {const bad=structuredClone(raw);mutate(bad);assert.throws(()=>validateHistoricalBundle(bad,"RAW_PHASE6_HISTORY"));}
    assert.equal(Object.keys(HISTORICAL_GUARDS).length,7);
    assert.equal(raw.fileCount,855);assert.equal(projected.fileCount,855);
    assert.equal(raw.files.filter(file=>file.path.startsWith("public/")).length,14);
    assert.equal(projected.files.filter(file=>file.path.startsWith("public/")).length,14);
  });
  it("reporter result validation rejects wrong context,missing original assertions,skips,failures and forged counts",()=>{
    const bundle=readHistoricalBundle("RAW_PHASE6_HISTORY"),guard=HISTORICAL_GUARDS["W1.05"];
    const reporter=resolve(".agent/trades-checkpoint-successor/reporter.mjs");
    const good:HistoryResult={profile:"RAW_PHASE6_HISTORY",file:guard.file,treeSha256:HISTORICAL_PACKAGE_PINS.RAW_PHASE6_HISTORY.treeSha256,sourceSha256:bundle.files.find(file=>file.path===guard.file)!.sha256,reporterSha256:sha256(readFileSync(reporter)),argv:["--experimental-strip-types","--test",`--test-reporter=${reporter}`,guard.file],exitCode:0,leaves:[guard.leaf],events:[{type:"test:pass",data:{name:guard.leaf}},{type:"test:summary",data:{counts:{tests:1,passed:1,failed:0,cancelled:0,skipped:0,todo:0}}}]};
    validateHistoryResult(good,"W1.05",bundle);
    for (const mutate of [
      (r:HistoryResult)=>{r.profile="PROJECTED_IMPORTER_CHECKPOINT_HISTORY";},
      (r:HistoryResult)=>{r.events=r.events.filter(event=>event.type!=="test:pass");},
      (r:HistoryResult)=>{r.events[0].data.name="invented pass event";},
      (r:HistoryResult)=>{r.leaves=[];},
      (r:HistoryResult)=>{r.leaves=["invented replacement assertion"];},
      (r:HistoryResult)=>{r.reporterSha256="0".repeat(64);},
      (r:HistoryResult)=>{r.argv.push("--test-name-pattern=W1");},
      (r:HistoryResult)=>{r.events[0].data.skip=true;},
      (r:HistoryResult)=>{r.events[0].type="test:fail";},
      (r:HistoryResult)=>{r.events[1].data.counts!.passed=2;},
    ]) {const wrong=structuredClone(good);mutate(wrong);assert.throws(()=>validateHistoryResult(wrong,"W1.05",bundle));}
  });
  it("lint excludes only immutable importer evidence while keeping current sources and tests eligible",()=>{
    const config=readFileSync("eslint.config.mjs","utf8");
    assert.match(config,/"\.agent\/importer\/\*\*"/);
    assert.doesNotMatch(config,/"(?:\.agent\/\*\*|tests\/\*\*|lib\/\*\*|components\/\*\*)"/);
    assert.equal(Object.keys(manifest.frozenEvidence).length,1140);
    assert.equal(authority.frozenEvidence[".agent/importer/DEPENDENCY_BOUNDARY_INDEPENDENT_VERIFY.py"],manifest.frozenEvidence[".agent/importer/DEPENDENCY_BOUNDARY_INDEPENDENT_VERIFY.py"]);
  });
});
