import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentR4Successor,protectedR4Metadata,R4_ROW_PINS,R4_ADDED_PINS} from "./trades-r4-successor.ts";
import {readPreR4Bundle} from "./trades-r4-history.ts";
import {readPreF04Bundle,combinedPreF04Metadata,PRE_F04_PIN,type PreF04Bundle,type SourceMetadata} from "./trades-f04-history.ts";
interface Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface F04Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};priorAuthority:{path:string;sha256:string};rows:Record<string,Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const F04_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "components/app/TradeForm.tsx": {
    "old": "a0c4810c0a38571c938c810010a8cf6259fb26ff474b8287043683051f193123",
    "current": "345f05a2bd818b2b0a56cdddc2217d0b3a79b8721e735075ecab7d9ed5eddd2c",
    "diffSha256": "466a8fb1c0b456a39c0b293b070b0d8fa0603c1f560b993bb1b8186a08cd1a75"
  },
  "lib/trading/trade-entry.ts": {
    "old": "16e39a9420cb4a3a85ff0c36f6b57a390c0ac3b5da3c168adbdebca2035271f7",
    "current": "ada0d2fd24aab9978528be7d760b7f4c0ae415419477b5e416bbe9a6f7a830bc",
    "diffSha256": "eba459ca918b523ee4e7297122ef3c0589005ef89b36cad2bb9641ef6e80e51a"
  },
  "lib/trading/trades.ts": {
    "old": "d0c54d32ad8fa231c4cc1944012a8e1d8249abf825f2366ad47f740bd0efd7dc",
    "current": "1723a8d1c3f3ada384e9bfba6667aad68229beff23628a314d0696c168aa36a4",
    "diffSha256": "e09b1f29d254072efeead4593a92b6e37602741f93d362121c82ff65dfd8435f"
  },
  "lib/firestore/trades.ts": {
    "old": "caae066141cefacfde99262765ad31bfed018ae74d19219998672bcd668a4d7f",
    "current": "03826088a5e2c8257a3462db2f5237a7a1559e298acad87bced8f0e82d53ff19",
    "diffSha256": "1b946b76bc607249f2c7fae52a19ccc611f545c76609202dee67a5e6def6b0a1"
  },
  "tests/trades-r4-successor.test.ts": {
    "old": "e60186b03bee637c4d5cbf369ad69359f0db4bef05ae964e5991ebcf456438db",
    "current": "9a3068d506d384ce59d83d53d40caec74cdd0c35e4041c1e6dc25853059a99e0",
    "diffSha256": "17b59796a1f33f493a63276b7b4cd9f52da45c79c44eeafcb6ba69a0ccb73977"
  },
  "tests/trades-checkpoint-successor.test.ts": {
    "old": "70505001609060dc22bd38153fdc2eddd4b470d3b4e48bf94ffe8f1c30fdf326",
    "current": "495352c57afa65d56035b46c671e743343a5e46b92fd9f5a3de78c088ba646bc",
    "diffSha256": "ebc2cd87b194288b5f45d1995535aab7214334eccc0818fd5d75d336d98be16a"
  }
};
export const F04_ADDED_PINS:Record<string,string>={
  "lib/trading/trade-symbols.ts": "3d098d647d9ce48db32c91d39700083db6fe10b8c2517ac7b8eb89f0fdfc7c92",
  "tests/trade-symbols-f04.test.ts": "2e3df632769c3f584d8a1f35a41d05d6f1139659c3c86c22b6b532bfc4802701",
  "tests/trades-f04-successor.test.ts": "fbbaa486ed5bcd0e61c7874d5b8c6a8a427761ede5aca05e6d15a3767605bc9b",
  "docs/trades-f04-checkpoint.md": "81dd422cd4eadf0e97a9edb923153dae0c95b88b471aef606ddcd9ad3f21cb29"
};
const PRIOR_BINDINGS:Record<string,string>={
  ".agent/trades-r4-successor/AUTHORITY.json": "0d73d04f50488a990b17a4fb60564a6ca4ee292950e28e1f9631b41d3fb7efee",
  "tests/fixtures/trades-r4-successor-hashes.json": "0d73d04f50488a990b17a4fb60564a6ca4ee292950e28e1f9631b41d3fb7efee",
  "tests/helpers/trades-r4-history.ts": "1e62a4c932692a1ee6aad844db1c92b69282025919cd16a08e5aa66842fe3912",
  "tests/helpers/trades-r4-successor.ts": "eacd7c74805f9d2df81542fbbe196fad5ffcd13226f651be99f6dff6e8acbb25"
};
const ROOT=".agent/trades-f04-successor/",FIXTURE="tests/fixtures/trades-f04-successor-hashes.json";
export function validateF04Documents(manifest:F04Manifest,authority:F04Manifest):void {
 assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADES_F04_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADES_F04_SUCCESSOR_HISTORY");
 assert.deepEqual(manifest.priorHistory,{path:PRE_F04_PIN.package,sha256:PRE_F04_PIN.packageSha256,treeSha256:PRE_F04_PIN.treeSha256});assert.deepEqual(manifest.priorAuthority,{path:".agent/trades-r4-successor/AUTHORITY.json",sha256:PRIOR_BINDINGS[".agent/trades-r4-successor/AUTHORITY.json"]});
 assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(F04_ROW_PINS).sort(),"closed F04 continuation paths");assert.deepEqual(manifest.addedSources,F04_ADDED_PINS,"closed F04 added guard, behavior and checkpoint paths");
 for(const [path,pin]of Object.entries(F04_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}
}
export function validateF04Row(path:string,row:Row,read:(path:string)=>Buffer):Buffer {
 const pin=F04_ROW_PINS[path];assert.ok(pin,"closed F04 row");assert.equal(row.path,path);for(const key of ["old","current","diffSha256"] as const)assert.equal(row[key],pin[key]);
 const current=read(path),old=read(row.oldArchive);assert.equal(sha256(current),pin.current,"actual current source bytes before projection");assert.equal(sha256(old),pin.old,"authentic accepted R4 source bytes");assert.deepEqual(current,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact F04 display-symbol/guard diff");assert.deepEqual(inverseSuccessorProjection(current,row.reconstruction),old,"exact inverse F04 successor");return old;
}
export function validateCurrentF04Successor(root=process.cwd(),supplied?:F04Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {
 const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as F04Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as F04Manifest;validateF04Documents(manifest,authority);
 const bundle=readPreF04Bundle(),byPath=new Map(combinedPreF04Metadata(bundle).map(file=>[file.path,file])),predecessors=new Map<string,Buffer>();
 // Authenticate all six actual F04 sources before substituting any exact predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,byPath.get(path)?.sha256);predecessors.set(path,validateF04Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),byPath.get(path)!.mode,path+": exact current mode");}
 for(const [path,hash]of Object.entries(F04_ADDED_PINS)){assert.equal(byPath.has(path),false,"new F04 source absent from accepted R4 predecessor");assert.equal(sha256(read(path)),hash,"actual current added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const priorRead=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,hash]of Object.entries(PRIOR_BINDINGS))assert.equal(sha256(priorRead(path)),hash,"unchanged R4 helper/fixture/authority bytes");
 const protectedFiles=protectedF04Metadata(bundle,priorRead);for(const file of protectedFiles)validateProtectedF04File(root,file,priorRead);
 const inherited=validateCurrentR4Successor(root,undefined,priorRead);
 return {inherited,continuedPaths:6,addedSources:4,protectedPredecessorPaths:protectedFiles.length,frozenExternalArtifacts:1510,historicalFiles:2422};
}
// Preserve the inherited financial/evidence union, including every old artifact,
// without freezing unrelated sources merely because they occur in the snapshot.
export function protectedF04Metadata(bundle:PreF04Bundle,read:(path:string)=>Buffer):SourceMetadata[] {
 const byPath=new Map(combinedPreF04Metadata(bundle).map(file=>[file.path,file]));
 const protectedPaths=new Set([...protectedR4Metadata(readPreR4Bundle(),read).map(file=>file.path),...bundle.externalImmutableFiles.map(file=>file.path),...Object.keys(PRIOR_BINDINGS),...Object.keys(R4_ROW_PINS),...Object.keys(R4_ADDED_PINS),...Object.keys(F04_ROW_PINS),"lib/trading/instruments.ts","lib/trading/import/canonical-validation.ts","lib/trading/import/financial-observations.ts"]);
 return [...protectedPaths].sort().map(path=>{const file=byPath.get(path);assert.ok(file,path+": inherited protected metadata");return file;});
}
export function validateProtectedF04File(root:string,file:SourceMetadata,read:(path:string)=>Buffer):void {
 assert.equal(sha256(read(file.path)),file.sha256,`${file.path}: inherited bytes or exact predecessor`);
 const stat=lstatSync(resolve(root,file.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),file.mode,`${file.path}: exact inherited mode`);
}
