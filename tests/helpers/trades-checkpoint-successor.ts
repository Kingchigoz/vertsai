import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sha256, readHistoricalBundle, HISTORICAL_PACKAGE_PINS } from "./trades-checkpoint-history.ts";

interface Reconstruction { prefixBytes: number; suffixBytes: number; oldMiddle: string; newMiddle: string }
interface Step { old: string; new: string; oldArchive: string; newArchive: string; diff: string; diffSha256: string; reconstruction: Reconstruction }
interface Row { path: string; old: string; current: string; reason: string; steps: Step[] }
interface Pin { old: string; current: string; steps: Pick<Step,"old"|"new"|"diffSha256">[] }
export interface SuccessorManifest { version: number; profile: string; inventory: {path:string;sha256:string;count:number}; priorAuthority:{archive:string;sha256:string}; priorAcceptance:{archive:string;sha256:string}; preEditBaseline:{archive:string;sha256:string}; productRows:Record<string,Row>; mechanicsRows:Record<string,Row>; behaviorRows:Record<string,Row>; frozenEvidence:Record<string,string>; selfHashExcluded:boolean }
// Exact root-authorized product, mechanical and behavioral predecessors/current
// hashes are independently pinned; agreeing mutable documents cannot expand them.
export const PRODUCT_PINS: Record<string,Pin> = {
  "app/app/trades/[tradeId]/page.tsx": {
    "old": "4aa34e45415c750befd76060ab43039fe380cfb4e6109d0fe2e2fd5986c22b4b",
    "current": "8055d4e5505e6b80e73023731e37522253884d39ea497b999095ac4c5aa325e3",
    "steps": [
      {
        "old": "4aa34e45415c750befd76060ab43039fe380cfb4e6109d0fe2e2fd5986c22b4b",
        "new": "c12c5e44117f4c7a8f376bad1b8472424e02ab0f79dba4604d4760651d9f0fb9",
        "diffSha256": "f237a7c378d9edbd72d70da2667a458e123fa6d0f8ef581520488e397871a380"
      },
      {
        "old": "c12c5e44117f4c7a8f376bad1b8472424e02ab0f79dba4604d4760651d9f0fb9",
        "new": "471472cb2f261d49130de76ae16f6cd30d226b8c63b95ce204f047682384ebe9",
        "diffSha256": "047bc10d4a165b514257eb853a44fbcb30811143c250d6202e093544f6ed8add"
      },
      {
        "old": "471472cb2f261d49130de76ae16f6cd30d226b8c63b95ce204f047682384ebe9",
        "new": "8055d4e5505e6b80e73023731e37522253884d39ea497b999095ac4c5aa325e3",
        "diffSha256": "63755e51485dc498babdec24c83b3ce0ea9902292f36141b49446fa610291989"
      }
    ]
  },
  "app/app/trades/actions.ts": {
    "old": "68a337ebfecfa54b594ee2064d4cfb9975f06f3c40f1cc4813d02dba83b70c97",
    "current": "559dd29729279af2b9fdbffd215c4bf1447bc76b818400e6b028046f28e57aa1",
    "steps": [
      {
        "old": "68a337ebfecfa54b594ee2064d4cfb9975f06f3c40f1cc4813d02dba83b70c97",
        "new": "559dd29729279af2b9fdbffd215c4bf1447bc76b818400e6b028046f28e57aa1",
        "diffSha256": "a78767582dae12a7c78aa7cf7b83423b39ea9428724200188e7b68fab1981e30"
      }
    ]
  },
  "components/app/TradeForm.tsx": {
    "old": "2ce3b4c76015de2526ad81e315e7bee9f531ba643a4cc639cdcaa5f6752fc169",
    "current": "dd8bd5f48a384ba798df7caacfda8e91902fb81b16de75ffb99b28b301e4121a",
    "steps": [
      {
        "old": "2ce3b4c76015de2526ad81e315e7bee9f531ba643a4cc639cdcaa5f6752fc169",
        "new": "dd8bd5f48a384ba798df7caacfda8e91902fb81b16de75ffb99b28b301e4121a",
        "diffSha256": "8e5df4d63deab8647d2ab53070100ffb1552fb1a8944277044bac2e749207547"
      }
    ]
  },
  "firestore.indexes.json": {
    "old": "6e66c461adf99e8274b1fec5d8ac5c3dcbb7beeeb2ebb1981d4ac70c50e80ee6",
    "current": "7bfb44c94d28b82f4646160d63ef0554c1de7bc22d11af10bafd2573fe361356",
    "steps": [
      {
        "old": "6e66c461adf99e8274b1fec5d8ac5c3dcbb7beeeb2ebb1981d4ac70c50e80ee6",
        "new": "7bfb44c94d28b82f4646160d63ef0554c1de7bc22d11af10bafd2573fe361356",
        "diffSha256": "1228b10915949115926c4e20ae1cadadb6c5fdde253b1888b2b2b049db920a41"
      }
    ]
  },
  "lib/firestore/trades.ts": {
    "old": "d76e23126cd7abeb74379098ba780575448a2a9aed07fb9407f071121f8eda59",
    "current": "caae066141cefacfde99262765ad31bfed018ae74d19219998672bcd668a4d7f",
    "steps": [
      {
        "old": "d76e23126cd7abeb74379098ba780575448a2a9aed07fb9407f071121f8eda59",
        "new": "caae066141cefacfde99262765ad31bfed018ae74d19219998672bcd668a4d7f",
        "diffSha256": "0452a893537ef0f0af993120dbf9e976566d6d0a5b025fd419cdfd639537adc0"
      }
    ]
  },
  "tests/trades-ux.test.ts": {
    "old": "9a8731ac75482bc03be120176d1110bf73887a78fb31f6166b7acf08674a40a5",
    "current": "24d1e9904835ac20e4ecbbacff000107a840db546f7bd77449162f4e9dbb6652",
    "steps": [
      {
        "old": "9a8731ac75482bc03be120176d1110bf73887a78fb31f6166b7acf08674a40a5",
        "new": "24d1e9904835ac20e4ecbbacff000107a840db546f7bd77449162f4e9dbb6652",
        "diffSha256": "4bfe0d42c41e1611726f3acb7f39679c1e4ad02d85581f9625474a93fcf4b789"
      }
    ]
  }
};
export const MECHANICS_PINS: Record<string,Pin> = {
  "tests/import-phase-3-ui-state.test.ts": {
    "old": "25837995118811980139f8c8079686deb9b4af43f1f9e1a38bcfb77177dda3a4",
    "current": "08e46abd1ccba4baba0e717a05db9b54bb2e3abb9bbd4b90f8a0df5645a483e9",
    "steps": [
      {
        "old": "25837995118811980139f8c8079686deb9b4af43f1f9e1a38bcfb77177dda3a4",
        "new": "08e46abd1ccba4baba0e717a05db9b54bb2e3abb9bbd4b90f8a0df5645a483e9",
        "diffSha256": "ff16d6a532c36d111f79ee30fc658e18b47f4804f749096a4814145b7bc091ed"
      }
    ]
  },
  "tests/import-phase-4-hashes.test.ts": {
    "old": "11d85752a2a833c43f96034d7b85d713bb75b10dca0cbf55d227ff1728984ddc",
    "current": "de39852e5449d84b693947a1cd472a09596d3b5d5797026a6019fdb2047f5779",
    "steps": [
      {
        "old": "11d85752a2a833c43f96034d7b85d713bb75b10dca0cbf55d227ff1728984ddc",
        "new": "de39852e5449d84b693947a1cd472a09596d3b5d5797026a6019fdb2047f5779",
        "diffSha256": "f9aaea23a0d73c21624e70b85ebf29183fbff2568eec33210401b206b1c65a05"
      }
    ]
  },
  "tests/import-phase-5-hashes.test.ts": {
    "old": "2edc197699d50cebd39b46aa689fa21d013deedccb867c2dedeb738c34722b82",
    "current": "92d5aadd176e95e4ddfbbf22b281f067902c0cdc3960979dd43d43fd416948ef",
    "steps": [
      {
        "old": "2edc197699d50cebd39b46aa689fa21d013deedccb867c2dedeb738c34722b82",
        "new": "92d5aadd176e95e4ddfbbf22b281f067902c0cdc3960979dd43d43fd416948ef",
        "diffSha256": "23129778715de5b74fd82169282e9ef7ec0a52e0fa9a63254e978875cbab01d9"
      }
    ]
  },
  "tests/import-phase-6-hashes.test.ts": {
    "old": "27eabda856385cee171c7443c90a966d7c17465fe7987ef483e3bb8be39f0808",
    "current": "8cc9f842e40f1259d15574ae8bef9e3f14e05d602dda27232f7900a048cc7cbf",
    "steps": [
      {
        "old": "27eabda856385cee171c7443c90a966d7c17465fe7987ef483e3bb8be39f0808",
        "new": "8cc9f842e40f1259d15574ae8bef9e3f14e05d602dda27232f7900a048cc7cbf",
        "diffSha256": "ed1bf3cac5bd7a7899e436ae288096173cfc99db194bc3f3f114fb7356824c9b"
      }
    ]
  },
  "tests/import-checkpoint-boundary.test.ts": {
    "old": "34eebcc8cf41b4b98754d26769e7921624d1d3e3f6e299f9e060809408e37e81",
    "current": "2827e4cbd3dbe8c9104ebd2228481277c2dce986559f88d4cf3c700c3c0cc5c9",
    "steps": [
      {
        "old": "34eebcc8cf41b4b98754d26769e7921624d1d3e3f6e299f9e060809408e37e81",
        "new": "2827e4cbd3dbe8c9104ebd2228481277c2dce986559f88d4cf3c700c3c0cc5c9",
        "diffSha256": "d3b4aa982d4ceb96b0362d4c7217c70dea898cf8319fbb7c73829be9a2410991"
      }
    ]
  },
  "tests/import-phase-5-edits.test.ts": {
    "old": "371484c9e4369544a45c460b2afc5a3f9e9d86d9ce27e467be23f2f50efce110",
    "current": "e42b6006decb73fac318a8ed13a5d773447febebcc0846be3a32dea9b5b04dbd",
    "steps": [
      {
        "old": "371484c9e4369544a45c460b2afc5a3f9e9d86d9ce27e467be23f2f50efce110",
        "new": "e42b6006decb73fac318a8ed13a5d773447febebcc0846be3a32dea9b5b04dbd",
        "diffSha256": "4c4c7cae9599cccb5927f2966d7d4e7552190cc1ad42c173e6e3794d23fa6321"
      }
    ]
  },
  "tests/trade-list-actions.test.ts": {
    "old": "3199625e0a88022fa30e158bb1403cf2a22ab1d73f90b3d55d1bb6c93bb95fc8",
    "current": "1e9bcb2a2a28184a77c6a64aada7f0513431f3219e9d192c1838c7f0b956060f",
    "steps": [
      {
        "old": "3199625e0a88022fa30e158bb1403cf2a22ab1d73f90b3d55d1bb6c93bb95fc8",
        "new": "1e9bcb2a2a28184a77c6a64aada7f0513431f3219e9d192c1838c7f0b956060f",
        "diffSha256": "865c1520839c829c36131c28382c32fd10dbbbd93e435aedadcd3b9b303f2242"
      }
    ]
  }
};
export const BEHAVIOR_PINS: Record<string,Pin> = {
  "tests/trade-validation.test.ts": {
    "old": "4255d7f72f51cb22116b3d3286fd2a63ba294c929bdb6433fd617e6f99677907",
    "current": "b24732cc22736a330a52ff7fefa199e604f31a16c82f66f07b7bf97103506766",
    "steps": [
      {
        "old": "4255d7f72f51cb22116b3d3286fd2a63ba294c929bdb6433fd617e6f99677907",
        "new": "b24732cc22736a330a52ff7fefa199e604f31a16c82f66f07b7bf97103506766",
        "diffSha256": "f4a13da6fbafd258d9249108e03452118366fdfe54b558029695caa82cf4ac30"
      }
    ]
  },
  "tests/trade-playbook-ux.test.ts": {
    "old": "46e4625b6ccf13f17e62db33982988b79def409c0503240ebb267f7660383481",
    "current": "dadc9c8d4bba2befd33b9c8a0a93f1031214964c1300a855a41e8c0afeda466c",
    "steps": [
      {
        "old": "46e4625b6ccf13f17e62db33982988b79def409c0503240ebb267f7660383481",
        "new": "dadc9c8d4bba2befd33b9c8a0a93f1031214964c1300a855a41e8c0afeda466c",
        "diffSha256": "f214f86c5ce175d2b0a2a00c9415a58a513cd5b2381aa09893046036f4c0d927"
      }
    ]
  }
};
const BASELINE_SHA256 = "5689b0ffc55d8de1406a14300dd6da5ecf70c4857927288b1b579ecb29ad783b";
const INVENTORY_SHA256 = "e242c8164a25a309ce7d0b8598deb746874dbf15a944a3a5dfdb0c91f350aae6";
const PRIOR_AUTHORITY_SHA256 = "74e40f3e9a73bb6e4bed8daacd7ea4c6b584df16f0d641c61811759ee52db40e";
const PRIOR_ACCEPTANCE_SHA256 = "a5c794b6036cedfc0bb147f06e673f5de6ae904f4e90435fe44533cd26cb7ab3";
export const rawSuccessorHash = (path:string, root = process.cwd()) => sha256(readFileSync(resolve(root,path)));
export function inverseSuccessorProjection(current: Buffer, reconstruction: Reconstruction): Buffer {
  const {prefixBytes,suffixBytes} = reconstruction;
  assert.ok(Number.isSafeInteger(prefixBytes) && prefixBytes >= 0);
  assert.ok(Number.isSafeInteger(suffixBytes) && suffixBytes >= 0);
  assert.ok(prefixBytes+suffixBytes <= current.length);
  const end = current.length-suffixBytes;
  assert.deepEqual(current.subarray(prefixBytes,end),Buffer.from(reconstruction.newMiddle,"base64"),"exact authorized current middle");
  return Buffer.concat([current.subarray(0,prefixBytes),Buffer.from(reconstruction.oldMiddle,"base64"),current.subarray(end)]);
}
export function validateSuccessorDocuments(manifest:SuccessorManifest,authority:SuccessorManifest): void {
  assert.deepEqual(manifest,authority,"independent authority/manifest agree");
  assert.equal(manifest.version,1); assert.equal(manifest.profile,"CURRENT_TRADES_SUCCESSOR");
  assert.deepEqual(manifest.inventory,{path:".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json",sha256:INVENTORY_SHA256,count:285});
  assert.equal(manifest.priorAuthority.sha256,PRIOR_AUTHORITY_SHA256);
  assert.equal(manifest.priorAcceptance.sha256,PRIOR_ACCEPTANCE_SHA256);
  assert.equal(manifest.preEditBaseline.sha256,BASELINE_SHA256);
  for (const [rows,pins] of [[manifest.productRows,PRODUCT_PINS],[manifest.mechanicsRows,MECHANICS_PINS],[manifest.behaviorRows,BEHAVIOR_PINS]] as const) {
    assert.deepEqual(Object.keys(rows).sort(),Object.keys(pins).sort(),"closed independently authorized path set");
    for (const [path,pin] of Object.entries(pins)) {
      const row = rows[path]; assert.equal(row.path,path); assert.equal(row.old,pin.old); assert.equal(row.current,pin.current);
      assert.ok(row.reason.length > 0); assert.equal(row.steps.length,pin.steps.length);
      assert.deepEqual(row.steps.map(({old,new:next,diffSha256}) => ({old,new:next,diffSha256})),pin.steps);
      assert.equal(row.steps[0].old,row.old); assert.equal(row.steps.at(-1)!.new,row.current);
      row.steps.forEach((step,index) => {
        if (index > 0) assert.equal(step.old,row.steps[index-1].new,"authentic continuous history");
        assert.equal(step.oldArchive,`.agent/trades-checkpoint-successor/history/${step.old}.txt`);
        assert.equal(step.newArchive,`.agent/trades-checkpoint-successor/history/${step.new}.txt`);
        assert.ok(step.diff.startsWith(".agent/trades-checkpoint-successor/diffs/") && !step.diff.split("/").includes(".."));
      });
    }
  }
  assert.equal(manifest.selfHashExcluded,true);
}
export function validateSuccessorRow(path:string,row:Row,pin:Pin,read:(path:string)=>Buffer): void {
  let bytes=read(path);
  assert.equal(sha256(bytes),pin.current,`${path}: actual current bytes`);
  for (const step of [...row.steps].reverse()) {
    assert.equal(sha256(bytes),step.new);assert.deepEqual(bytes,read(step.newArchive));
    assert.equal(sha256(read(step.diff)),step.diffSha256,`${path}: exact authorized diff`);
    const old=read(step.oldArchive);assert.equal(sha256(old),step.old);
    assert.deepEqual(inverseSuccessorProjection(bytes,step.reconstruction),old,`${path}: exact historical inverse`);bytes=old;
  }
  assert.equal(sha256(bytes),row.old);
}
export function validateCurrentTradesSuccessor(root = process.cwd(), supplied?:SuccessorManifest): {inventoryPaths:number;unchangedPaths:number;productPaths:number;mechanicsInventoryPaths:number;behaviorPaths:number;frozenArtifacts:number} {
  const manifest = supplied ?? JSON.parse(readFileSync(resolve(root,"tests/fixtures/trades-checkpoint-successor-hashes.json"),"utf8")) as SuccessorManifest;
  const authority = supplied ?? JSON.parse(readFileSync(resolve(root,".agent/trades-checkpoint-successor/AUTHORITY.json"),"utf8")) as SuccessorManifest;
  validateSuccessorDocuments(manifest,authority);
  assert.equal(rawSuccessorHash(manifest.inventory.path,root),INVENTORY_SHA256);
  const inventory = JSON.parse(readFileSync(resolve(root,manifest.inventory.path),"utf8")) as {count:number;files:Record<string,string>};
  assert.equal(inventory.count,285);assert.equal(Object.keys(inventory.files).length,285);
  for (const binding of [manifest.priorAuthority,manifest.priorAcceptance,manifest.preEditBaseline]) {
    assert.equal(binding.archive,`.agent/trades-checkpoint-successor/history/${binding.sha256}.txt`);
    assert.equal(rawSuccessorHash(binding.archive,root),binding.sha256);
  }
  const prior = JSON.parse(readFileSync(resolve(root,manifest.priorAuthority.archive),"utf8")) as {closedChangedAcceptedSet:string[];supersessionsProposed:Record<string,{acceptedOldSHA256:string;candidateNewSHA256:string}>};
  assert.deepEqual([...prior.closedChangedAcceptedSet].sort(),Object.keys(PRODUCT_PINS).sort());
  for (const [path,row] of Object.entries(manifest.productRows)) { assert.equal(row.old,inventory.files[path]); assert.equal(prior.supersessionsProposed[path].acceptedOldSHA256,row.old); assert.equal(prior.supersessionsProposed[path].candidateNewSHA256,row.steps[0].new); }
  const oldBaseline = JSON.parse(readFileSync(resolve(root,manifest.preEditBaseline.archive),"utf8")) as {files:Record<string,string>};
  const frozen = Object.fromEntries(Object.entries(oldBaseline.files).filter(([path]) => path.startsWith(".agent/importer/")));
  assert.equal(Object.keys(frozen).length,1140);assert.deepEqual(manifest.frozenEvidence,frozen);
  for (const [path,hash] of Object.entries(frozen)) assert.equal(rawSuccessorHash(path,root),hash,`${path}: immutable importer archive bytes`);
  for (const [rows,pins] of [[manifest.productRows,PRODUCT_PINS],[manifest.mechanicsRows,MECHANICS_PINS],[manifest.behaviorRows,BEHAVIOR_PINS]] as const) for (const [path,row] of Object.entries(rows)) {
    assert.equal(rawSuccessorHash(path,root),pins[path].current,`${path}: actual current bytes`);
    if (rows !== manifest.productRows) assert.equal(row.old,oldBaseline.files[path],"authentic pre-edit test mechanics");
    validateSuccessorRow(path,row,pins[path],name=>readFileSync(resolve(root,name)));
  }
  const registered = {...manifest.productRows,...manifest.mechanicsRows,...manifest.behaviorRows}; let unchangedPaths=0,mechanicsInventoryPaths=0;
  for (const [path,hash] of Object.entries(inventory.files)) {
    if (registered[path]) { assert.equal(registered[path].old,hash,path); if (manifest.mechanicsRows[path]) mechanicsInventoryPaths++; }
    else { assert.equal(rawSuccessorHash(path,root),hash,`${path}: unchanged original inventory actual bytes`); unchangedPaths++; }
  }
  const indexRow=manifest.productRows["firestore.indexes.json"];
  const oldIndex=JSON.parse(readFileSync(resolve(root,indexRow.steps[0].oldArchive),"utf8")) as {indexes:unknown[];fieldOverrides:unknown};
  const currentIndex=JSON.parse(readFileSync(resolve(root,"firestore.indexes.json"),"utf8")) as typeof oldIndex;
  assert.deepEqual(currentIndex.fieldOverrides,oldIndex.fieldOverrides,"all importer field overrides preserved");
  assert.equal(currentIndex.indexes.length,oldIndex.indexes.length+21);
  for (const entry of oldIndex.indexes) assert.ok(currentIndex.indexes.some(index => JSON.stringify(index) === JSON.stringify(entry)),"original index definition preserved");
  for (const profile of Object.keys(HISTORICAL_PACKAGE_PINS) as (keyof typeof HISTORICAL_PACKAGE_PINS)[]) readHistoricalBundle(profile);
  return {inventoryPaths:285,unchangedPaths,productPaths:6,mechanicsInventoryPaths,behaviorPaths:2,frozenArtifacts:1140};
}
