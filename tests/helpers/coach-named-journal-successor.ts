import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentJournalSuccessor,JOURNAL_ROW_PINS} from "./coach-journal-successor.ts";
import {readPreN1aBundle,combinedPreN1aMetadata,PRE_N1A_PIN} from "./coach-named-journal-history.ts";
interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface NamedJournalManifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const NAMED_JOURNAL_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "app/app/ai-coach/conversation-actions.ts": {
    "old": "3ac3800a1fabe482c3fd41c4361818f3d1ffc2df5b0c4f675c9766304426dfa1",
    "current": "63e89670e6592a06e9e9c9a049d5875dc651ecf241f8d22569485acc60dab45e",
    "diffSha256": "dd9920b2763722ee92d7a8d85e2e9ddce9d91dfa1e6891b32d79281af3ae376e"
  },
  "docs/trades-rebuild-contract.md": {
    "old": "0f1a2c6696af57cbffca802091ff431fc75780ae1cc9c6ce897fb7a7f7adf84b",
    "current": "9644d23cc0e85b934fe508e22ea5afabdc47b1201b732a6a2fd388ec0b903452",
    "diffSha256": "c0b82987ac4969249308f8027ff6338b19200cc6618b90135a4d07736f75e778"
  },
  "lib/coach-ai.ts": {
    "old": "d7d98a7a61f172e2d70fff7ea8ca14ebcea26535702e242fecb2d1154266c8cf",
    "current": "6d3211e01b49e56fc224091c10964937abe4a05359afd3374d87cc3da704bd3f",
    "diffSha256": "de21b8a0548fda56ad465fd8ac0278a425672ce738de7af39a9920197f3d54b4"
  },
  "lib/coach-facts.ts": {
    "old": "19e74f330f2eb9002618308d552f794c2be554d7199d3a737d1ab67a838e971b",
    "current": "1e49e85dd626774b3898827c0f4cdd151eb8e5cdabea932a53ade15d06a8b419",
    "diffSha256": "6e49bd6f9ef012ede3f3d4fea524a709ebf84f1115da1c32710e433f5c2b8939"
  },
  "lib/coach-reply.ts": {
    "old": "cbfa75af34ec547a12cf152bf7485561714d8fa34d7dc73abe6da6a4986e0948",
    "current": "a4ed58d37245c2b7476efbcbc35a0afaae1f6fd800bfa4ddca9c90086439979d",
    "diffSha256": "50d1f51c2379efa92deceaac94b9da82b462114696d4140b4b540f1d2e9aa5e7"
  },
  "lib/firestore/coach-context.ts": {
    "old": "c209aa2a0cadbbc8eb7ffcf392ab1ea12f6e5e55a47fc29672eeea04d70b682a",
    "current": "a2b92df053da71884e65efd5a53a21c9c5b9c4c23075a3e02655aac78357205e",
    "diffSha256": "95eb0eeecb9542dbbe447a4c7c9489ffc204b064393c6b93fd56e884cf3d9aed"
  },
  "tests/coach-account-scope.test.ts": {
    "old": "02e8821e172dfd1ecf611563e3cb5b4913212f006d19b485185fdba340b39faa",
    "current": "c9516e79db0034e69a35d2641eb345a952b5d8c1a2633dfd7a97b54199bfadc2",
    "diffSha256": "615584d8f725d97fb76bed3bbe08d98d4a0b9a469a6978a194315a8ead226a7e"
  },
  "tests/coach-facts.test.ts": {
    "old": "9fb2ce90ab239654d523e7b31c784b1a55eb300ebba4ad7e4de1bc3ca11dd4f1",
    "current": "298f7f11cd872a4d7c6906a2bad3f23d3016552817f11d1d0902f145c12e50af",
    "diffSha256": "b13e2e35c825733a75286d7d4b4e58ad1e837549f827e871268828efe8baf97b"
  },
  "tests/coach-journal-successor.test.ts": {
    "old": "8a2ecf5239b1fb4fa42983b1e63f8f74c4f173487951b8888a21bf9138479773",
    "current": "f4bbbaf65e75c39d5729794361049758ddbadac6dd474124aa049581a80d3509",
    "diffSha256": "6f19ab16044bd26d0aa36ee6375fbe678ee61b76d01bf4a603e9faca4014a66e"
  }
};
export const NAMED_JOURNAL_ADDED_PINS:Record<string,string>={
  "lib/coach-journal-intent.ts": "43730ace1c17278495c4e6fb255a0745178e4ed62b3ba6ca61c94425ccf132d2",
  "tests/coach-named-journal.test.ts": "38b6f5c5629e4739a188a577558cccd896e386c859aabcb5919cf394f23cfd58",
  "docs/coach-named-journal-checkpoint.md": "c63fba0e320201a9659a1801f90ebfb6420be2bfdb3528063b0b0def5043ac97"
};
const PRIOR_BINDINGS:Record<string,string>={
  ".agent/coach-journal-successor/AUTHORITY.json": "9cf6575557b6d09474bb61bb0bb8797fb2dec93fad15b6acc0d32f37113eb57a",
  "tests/fixtures/coach-journal-successor-hashes.json": "9cf6575557b6d09474bb61bb0bb8797fb2dec93fad15b6acc0d32f37113eb57a",
  "tests/helpers/coach-journal-successor.ts": "c2149ae81da138d941192a6fcf5f359275fe8ea9b22bb78b7d6a4b03b45c04db",
  "tests/helpers/coach-journal-history.ts": "3c1c71f1a380211179c474d2b20813ae2944434ea71fe9a969089196ea572819",
  ".agent/trades-checkpoint-successor/AUTHORITY.json": "269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f",
  "tests/fixtures/trades-checkpoint-successor-hashes.json": "269c7f3ec8d3d18a13ffc480b9fe104a0f500a1e49147626a45767cfb115950f",
  "tests/helpers/trades-checkpoint-successor.ts": "2a19818c521d0e1821b40638fc4505ece9274d6b26d4fbbbcdd1323c7f518a07",
  "tests/helpers/trades-checkpoint-history.ts": "9cccd5e2500bfca42f120744e12f4abd3db7ad8e16af80484c4270ba546ca40d"
};
const ROOT=".agent/coach-named-journal-successor/",FIXTURE="tests/fixtures/coach-named-journal-successor-hashes.json";
export function validateNamedJournalDocuments(manifest:NamedJournalManifest,authority:NamedJournalManifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_NAMED_TRADE_JOURNAL_SUCCESSOR");assert.equal(manifest.priorProfile,"COACH_JOURNAL_PRE_N1A_SOURCE_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_N1A_PIN.package,sha256:PRE_N1A_PIN.packageSha256,treeSha256:PRE_N1A_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/coach-journal-successor/AUTHORITY.json",sha256:PRIOR_BINDINGS[".agent/coach-journal-successor/AUTHORITY.json"]});
 assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-browser-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(NAMED_JOURNAL_ROW_PINS).sort(),"closed N1a continuation paths");assert.deepEqual(manifest.addedSources,NAMED_JOURNAL_ADDED_PINS,"closed added feature paths");
 for(const [path,pin]of Object.entries(NAMED_JOURNAL_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateNamedJournalRow(path:string,row:Row,read:(path:string)=>Buffer):Buffer {
 const pin=NAMED_JOURNAL_ROW_PINS[path];assert.ok(pin,"closed N1a row");for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current source bytes");assert.equal(sha256(old),pin.old,"authentic pre-N1a source bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact approved diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact inverse successor");return old;
}
export function validateCurrentNamedJournalSuccessor(root=process.cwd(),supplied?:NamedJournalManifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as NamedJournalManifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as NamedJournalManifest;validateNamedJournalDocuments(manifest,authority);
 const bundle=readPreN1aBundle(),metadata=combinedPreN1aMetadata(bundle),byPath=new Map(metadata.map(file=>[file.path,file]));const predecessors=new Map<string,Buffer>();
 for(const [path,row]of Object.entries(manifest.rows)){const file=byPath.get(path);assert.ok(file);assert.equal(row.old,file.sha256);predecessors.set(path,validateNamedJournalRow(path,row,read));}
 for(const [path,hash]of Object.entries(NAMED_JOURNAL_ADDED_PINS)){assert.ok(!byPath.has(path),"new source absent from authentic predecessor");assert.equal(sha256(read(path)),hash);const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o111)?"100755":"100644","100644");}
 // Only verified exact continuations can be inverted for the unchanged predecessor guard.
 const priorRead=(path:string)=>Buffer.from(predecessors.get(path)??read(path));const inherited=validateCurrentJournalSuccessor(root,undefined,priorRead);
 const inventory=JSON.parse(priorRead(".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json").toString()) as {files:Record<string,string>};
 const protectedPaths=new Set([...Object.keys(inventory.files),...Object.keys(JOURNAL_ROW_PINS),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PRIOR_BINDINGS),...Object.keys(manifest.rows)]);
 for(const path of protectedPaths){const file=byPath.get(path);assert.ok(file);assert.equal(sha256(priorRead(path)),file.sha256,`${path}: unchanged inherited bytes or exact predecessor`);const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o111)?"100755":"100644",file.mode);}
 assert.equal(bundle.externalImmutableFiles.filter(file=>file.path.startsWith(".agent/importer/")).length,1140);
 return {inherited,originalInventory:285,frozenExternalArtifacts:1310,continuedPaths:Object.keys(manifest.rows).length,addedSources:Object.keys(manifest.addedSources).length,protectedPredecessorPaths:protectedPaths.size,historicalFiles:2181};
}
