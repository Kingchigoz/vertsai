import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection,validateSuccessorDocuments,type SuccessorManifest} from "./trades-checkpoint-successor.ts";
import {combinedPhase1Metadata,readPhase1Bundle,PHASE1_PIN} from "./coach-journal-history.ts";

interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface JournalSuccessorManifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;selfHashExcluded:boolean;acceptanceStatus:string}
export const JOURNAL_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "app/app/trades/[tradeId]/page.tsx": {
    "old": "8055d4e5505e6b80e73023731e37522253884d39ea497b999095ac4c5aa325e3",
    "current": "bb5a2ea457e838d3f0e194ae64e04e01d9ac707afa9b96bbc1956acde15ca238",
    "diffSha256": "bbc862a08e1f2fd45191fc1466c75e5bf2c1c6e0835979161555ce9348cd9a68"
  },
  "app/app/trades/actions.ts": {
    "old": "559dd29729279af2b9fdbffd215c4bf1447bc76b818400e6b028046f28e57aa1",
    "current": "b0d2a21e1ef4b655ba4145542ad534ccae1dbadf04a64f41b08dd54bdf94f38d",
    "diffSha256": "3d64e05e2e43acd8fb7255188e65d53f00ca49f40b981a4bc630e5e8e8a629a0"
  },
  "app/dev/coach-qa/seed-action.ts": {
    "old": "cf0203f3fdf3aba82dc7ccc064ef935318616ed15f417f33d4169c787e0e442b",
    "current": "32928f54ce21ebecf88660e32912729eda8405f62d5919e3cea8e1febf249dc4",
    "diffSha256": "b12686ad5269c15690dde284718694e969c5b04f36b468e2be20b9bc682a4777"
  },
  "app/dev/insights-qa/seed-action.ts": {
    "old": "bad9b6f8bc0323ebbbb5064f6cebe5e2875f6a10d99f43395c78da79577b600a",
    "current": "0336e470e50a5071ccd2e6c8b2e086a0e32aba8731bb644ea035e9983931b0c6",
    "diffSha256": "366236b4e7f0f39db4b6085a6cfe59039364404fe42589f2eb694b923cfc2f30"
  },
  "components/app/TradeForm.tsx": {
    "old": "dd8bd5f48a384ba798df7caacfda8e91902fb81b16de75ffb99b28b301e4121a",
    "current": "7e5c4e8b4697ebb91d87279ec3920c3eeb6ccb4dc812318040129a14bf4ed140",
    "diffSha256": "961885c426084e28cbb15117a2260d307dcec8728c67a157ef870a9efeb6f105"
  },
  "components/app/trades/TradeOverview.tsx": {
    "old": "d5021b056bf1be06e87615f487833fff5620bb4bf8c2a11b57ae5eb5238b74c2",
    "current": "549de32af9d000a1e388ec504d4271769e8b3eabd8bb082a02a12120389db304",
    "diffSha256": "e2ff34f31cf5b5ce743eddd34fdb0dcca5dadece0c9dbe8c1f86ebe3d3f126df"
  },
  "docs/trades-rebuild-contract.md": {
    "old": "a762ba7d95816ab8528b819fa91c7fe9edfbf38bdf92337e2104fc63a601326d",
    "current": "0f1a2c6696af57cbffca802091ff431fc75780ae1cc9c6ce897fb7a7f7adf84b",
    "diffSha256": "0f72d2ad7b864fe43a2d4a0993c269f51f66a79640b0df4366a97accd5145547"
  },
  "lib/coach-facts.ts": {
    "old": "97528bdd7e69c659a222d1b670268ead68d31a2c47e40371b2eaf89b88c54b1b",
    "current": "19e74f330f2eb9002618308d552f794c2be554d7199d3a737d1ab67a838e971b",
    "diffSha256": "033b9bbe79455845e78c8d1cfd6f8f7f29d3c7c3bf0830e7e638b18bce27b52c"
  },
  "lib/firestore/coach-context.ts": {
    "old": "d80561452d58eb72b2d741532fede0420723e9e0087a6e332b2f1df45bd0f79e",
    "current": "c209aa2a0cadbbc8eb7ffcf392ab1ea12f6e5e55a47fc29672eeea04d70b682a",
    "diffSha256": "86cd7830a3fd70c940afd8d09bfec944c769a83ad6b7c551dd91ff1db35fb853"
  },
  "lib/trade-draft.ts": {
    "old": "e2d105aef69c54edbebd6a60c53d694a52ee422990d79fceeed2677c8b5c34fd",
    "current": "8200bd916d264d3298d1c176121169e5f74a73e4536c81852ef148f40bb703c6",
    "diffSha256": "f1b80f35ef59fb39e6ccad3e3d46e1d20c20e311dfc462ea4b7faee3b00eade2"
  },
  "lib/trading/trade-entry.ts": {
    "old": "90b44d163db0a846560f8807cbcbf80ce27ccae93b59592344c5f5545af818d4",
    "current": "57606093f786e86393c52acb5ad6b817fa66b99daccad3de5a270ba4af271cad",
    "diffSha256": "e413d2e14265f7c8b5069c3a886733a6057bc350b3d6b3ecfb9c9eb8cd5a856f"
  },
  "lib/trading/trades-presentation.ts": {
    "old": "1055f9c631ea4c5659c635601fd5169e39f7aeeeb0855cdfc4dff5fdd5be1b89",
    "current": "4b3d67c3b8b15a1337ac75eacb2951f2cd968c24fffb8b13618b216c898e3c07",
    "diffSha256": "3841855bd02a1d62297acea65458912e13f612900ff7c0b87275834826a0c9e1"
  },
  "tests/coach-account-scope.test.ts": {
    "old": "710a3c776ab9ffec2a32d37aa77a0631f1b5b029dfa350f81509fbe6ff99456d",
    "current": "02e8821e172dfd1ecf611563e3cb5b4913212f006d19b485185fdba340b39faa",
    "diffSha256": "4cde24e9eb10ddfb1e25d8f93256312618281b6619b6d486c924aecc6b5a8ffc"
  },
  "tests/coach-evidence-contract.test.ts": {
    "old": "48648c8d5b4de56ad8d9509954835f5e75ed32af44e4dbf6113c0562632881de",
    "current": "7fe7599555aa02069083d0e7ba25d23bf28f7ab9edc7794cb9f51df8dd392edb",
    "diffSha256": "730535ea40243970b1a9d0adcc15fbfe97f6399055aea941cd83d4d686805217"
  },
  "tests/coach-facts.test.ts": {
    "old": "24128389965e6d6abf3e489a292e22ccb8ef321f81b1dd4f079765b65a43b66f",
    "current": "9fb2ce90ab239654d523e7b31c784b1a55eb300ebba4ad7e4de1bc3ca11dd4f1",
    "diffSha256": "4738554433e90926a4a22e9e809092c5bbe8a2720ff8f8b58434e2858406d762"
  },
  "tests/coach-memory.test.ts": {
    "old": "2c5650b3221e315181ea08a2836666de2c0a4e7b4c0bf0a39c76e496d0d322fb",
    "current": "fc62f51e5cbd2124735e37a4915f999453382e2da6a28f5ac5183816474f3fc5",
    "diffSha256": "4bac1a74cd30177cf88f6f43eb092eedb535ca0f80ae05d9aab3a7c8c85ff9b5"
  },
  "tests/helpers/trades-ux-behavior.ts": {
    "old": "bc5d3fb7f04221a3c927b6e96fd1d326fbb8f4d0a2d5a3e0854c2e6aab75007f",
    "current": "3902a029051a56a48b1319484a86afe63cdb360a914e049d790b1aa882d27a5c",
    "diffSha256": "bc8824be455d5fbf2d7bcde0ddf4a0e36a6661d99c2bdced67eea0d79f20ee90"
  },
  "tests/import-phase-5-edits.test.ts": {
    "old": "e42b6006decb73fac318a8ed13a5d773447febebcc0846be3a32dea9b5b04dbd",
    "current": "6e181c0e401041dae76b36156bff44d5b3040229809990462b9de2655e00f7c3",
    "diffSha256": "279680c6e2321adfd98db440670b2d2ac8fb28bbcc2e1e4b905cc7e52d517a7d"
  },
  "tests/trade-create-action.test.ts": {
    "old": "52d7b0a8f79514b73dc88f779230472e8c84f665e7900ef40948e624cf8a0cc7",
    "current": "f9ff5f4d2419f1276fffc2b6a8ec41fa8351b011f922abf92413288d54e56e8e",
    "diffSha256": "a7441545372a23b40b4cc1c7e900dd5409b8b4be6fa9157911d8acdb739b6bec"
  },
  "tests/trade-draft.test.ts": {
    "old": "d80c1ab917da6426564cc8d02e257d0e06120bea70b6ada275bdfd45de9938b8",
    "current": "35b59d0139703ae417b164d9012798afd58bc9aae49483d01e7281ba0a0c2fa5",
    "diffSha256": "97395fb310aa1905b68ba2ce7e4aa73f79f0a039946533d2cbb24fba1aaf5824"
  },
  "tests/trade-entry.test.ts": {
    "old": "d6599b4d94e1d16570b5c680059ca4d5780846823ddd5e71fdec6a8a0a9cb9d6",
    "current": "94855b71481281a6aa1d5a49a27b1114ff5dd2ac58dc9194791be7bb35aa1693",
    "diffSha256": "7ec3ccc70314a34cfa7d12778970705d3a47baa48cf2477ec7f1fd70716e01f0"
  },
  "tests/trade-list-actions.test.ts": {
    "old": "1e9bcb2a2a28184a77c6a64aada7f0513431f3219e9d192c1838c7f0b956060f",
    "current": "a60c574c8b92e091f693f73a3ad71d8334a960fc65bdd68f2919d75fbf0a8e9f",
    "diffSha256": "df356376953dece2e115b618124d8c13feaa65b9fd8ca3754cbd787b34371f0f"
  },
  "tests/trade-playbook-ux.test.ts": {
    "old": "dadc9c8d4bba2befd33b9c8a0a93f1031214964c1300a855a41e8c0afeda466c",
    "current": "f86a50cb28b7247d1c47aefa9f6569acada8b9a793028cd44cb2e39b9b52aa57",
    "diffSha256": "81e644de0dea0cd443a245050fa05a4038c6d08ae2794bca19adb753eefee5d4"
  },
  "tests/trade-review-ux.test.ts": {
    "old": "1ed1dc7b8ab3ed2dad85c1bbc67b717409b3a4890775373df4bd00b5a676bbf1",
    "current": "60968d1bfd70c0201e5484c522e944ba709b625aadb6e79a7bf996387442df0e",
    "diffSha256": "e95d3d62327fdb2f8f83fcb27f79ad4ab16555f794fc749efead962a715a536d"
  },
  "tests/trades-checkpoint-successor.test.ts": {
    "old": "ab0042fd9e6ffc0632d4eef1331555ff29843e0813c7c59b454f45e73d168c19",
    "current": "70505001609060dc22bd38153fdc2eddd4b470d3b4e48bf94ffe8f1c30fdf326",
    "diffSha256": "6605c730e5b69491969b3bda54191764f3f04f89be868072dbf2a3a8b5f9b396"
  },
  "tests/trades-ux.test.ts": {
    "old": "24d1e9904835ac20e4ecbbacff000107a840db546f7bd77449162f4e9dbb6652",
    "current": "a541e0e7737c0ea634462b35453c98a48ff3e8010885af314eb1863b3767f114",
    "diffSha256": "619aeedf01b244402c368596eb994d161abfd0d26080e4ee6faf82e7e41b8467"
  }
};

const ROOT=".agent/coach-journal-successor/",AUTHORITY=ROOT+"AUTHORITY.json",FIXTURE="tests/fixtures/coach-journal-successor-hashes.json";
export function validateJournalDocuments(manifest:JournalSuccessorManifest,authority:JournalSuccessorManifest):void{
  assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_COACH_JOURNAL_RETIREMENT_SUCCESSOR");assert.equal(manifest.priorProfile,"PHASE1_CURRENT_SOURCE_HISTORY");
  assert.deepEqual(manifest.priorHistory,{path:PHASE1_PIN.package,sha256:PHASE1_PIN.packageSha256,treeSha256:PHASE1_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/trades-checkpoint-successor/AUTHORITY.json",sha256:"269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f"});
  assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(JOURNAL_ROW_PINS).sort(),"closed separately authorized Journal retirement paths");assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-browser-pending");
  for(const [path,pin]of Object.entries(JOURNAL_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);assert.equal(row.old,pin.old);assert.equal(row.current,pin.current);assert.equal(row.diffSha256,pin.diffSha256);assert.equal(row.oldArchive,ROOT+"history/"+row.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+row.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+row.diffSha256+".diff");}
}
export function validateJournalRow(path:string,row:Row,read:(path:string)=>Buffer):void{
  const pin=JOURNAL_ROW_PINS[path];assert.ok(pin,"closed Journal retirement row");assert.equal(row.old,pin.old);assert.equal(row.current,pin.current);assert.equal(row.diffSha256,pin.diffSha256);
  const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current bytes");assert.equal(sha256(old),pin.old,"authentic phase1 predecessor bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact independently bound authorized diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact reversible continuation");
}
export function validateCurrentJournalSuccessor(root=process.cwd(),supplied?:JournalSuccessorManifest,read=(path:string)=>readFileSync(resolve(root,path))):{originalInventory:number;continuedInventory:number;unchangedProtectedPaths:number;protectedPredecessorFiles:number;frozenArtifacts:number;changedPaths:number;historicalFiles:number}{
  const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as JournalSuccessorManifest,authority=supplied??JSON.parse(read(AUTHORITY).toString()) as JournalSuccessorManifest;validateJournalDocuments(manifest,authority);
  const bundle=readPhase1Bundle(),metadata=combinedPhase1Metadata(bundle),byPath=new Map(metadata.map(file=>[file.path,file]));
  const prior=JSON.parse(read(".agent/trades-checkpoint-successor/AUTHORITY.json").toString()) as SuccessorManifest;const priorFixture=JSON.parse(read("tests/fixtures/trades-checkpoint-successor-hashes.json").toString()) as SuccessorManifest;validateSuccessorDocuments(prior,priorFixture);
  const inventoryPath=".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json";assert.equal(sha256(read(inventoryPath)),"e242c8164a25a309ce7d0b8598deb746874dbf15a944a3a5dfdb0c91f350aae6");const inventory=JSON.parse(read(inventoryPath).toString()) as {count:number;files:Record<string,string>};assert.equal(inventory.count,285);assert.equal(Object.keys(inventory.files).length,285);
  const priorRows={...prior.productRows,...prior.mechanicsRows,...prior.behaviorRows};let continuedInventory=0;
  for(const [path,originalHash]of Object.entries(inventory.files)){const predecessor=byPath.get(path);assert.ok(predecessor);assert.equal(predecessor.sha256,priorRows[path]?.current??originalHash,"original285→exact frozen phase1 successor chain");if(manifest.rows[path])continuedInventory++;else assert.equal(sha256(read(path)),predecessor.sha256,"all unaffected285 actual current bytes");}
  const protectedPaths=new Set([...Object.keys(inventory.files),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(manifest.rows),...Object.keys(bundle.immutableRootBindings)]);
  let unchangedProtectedPaths=0,frozenArtifacts=0;
  for(const path of [...protectedPaths].sort()){
    const file=byPath.get(path);assert.ok(file);if(path.startsWith(".agent/importer/"))frozenArtifacts++;
    if(manifest.rows[path]){assert.equal(manifest.rows[path].old,file.sha256);validateJournalRow(path,manifest.rows[path],read);}
    else {assert.equal(sha256(read(path)),file.sha256,`${path}: unchanged protected predecessor bytes`);unchangedProtectedPaths++;}
    const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o111)?"100755":"100644",file.mode);
  }
  assert.equal(frozenArtifacts,1140);assert.ok(Object.keys(manifest.rows).every(path=>byPath.has(path)));return{originalInventory:285,continuedInventory,unchangedProtectedPaths,protectedPredecessorFiles:protectedPaths.size,frozenArtifacts,changedPaths:Object.keys(manifest.rows).length,historicalFiles:metadata.length};
}
