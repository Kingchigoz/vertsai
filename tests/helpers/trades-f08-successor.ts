import assert from "node:assert/strict";
import {lstatSync,readFileSync} from "node:fs";
import {resolve} from "node:path";
import {sha256} from "./trades-checkpoint-history.ts";
import {inverseSuccessorProjection} from "./trades-checkpoint-successor.ts";
import {validateCurrentF04Successor,protectedF04Metadata,F04_ROW_PINS,F04_ADDED_PINS} from "./trades-f04-successor.ts";
import {readPreF04Bundle} from "./trades-f04-history.ts";
import {readPreF08Bundle,combinedPreF08Metadata,PRE_F08_PIN,type SourceMetadata} from "./trades-f08-history.ts";
export interface F08Row {path:string;old:string;current:string;oldArchive:string;newArchive:string;diff:string;diffSha256:string;reconstruction:{prefixBytes:number;suffixBytes:number;oldMiddle:string;newMiddle:string}}
export interface F08Manifest {version:number;profile:string;priorProfile:string;priorHistory:{path:string;sha256:string;treeSha256:string};rows:Record<string,F08Row>;addedSources:Record<string,string>;selfHashExcluded:boolean;acceptanceStatus:string}
export const F08_ROW_PINS:Record<string,{old:string;current:string;diffSha256:string}>={
  "lib/trading/tradingview-symbols.ts": {
    "old": "d097309618a6501d95607711cc83650c720545760de455ef503bf4f800d40014",
    "current": "c21a1bf9e81e5d35fe999a4a9d37923d5c5f5860e23a41e0a16088225eac177c",
    "diffSha256": "7d291565e8b0cd53999c9ae0b841246e9401f7b985fd116fdfb2265735f0fd64"
  },
  "components/app/trades/TradingViewChart.tsx": {
    "old": "01dd0f0e9d8c0385cf19f1d4dde47e1444c71b51f9d212929ec6331178b72677",
    "current": "2a7f70a89b0a7af13b32eb13d236ca0a7d569439d6796ec94cf529b5d2ff6ee4",
    "diffSha256": "d984234f1f6cfdd0ee22218971f911696ccaa3c1a4aa0028643a2dac1c4df3b4"
  },
  "components/app/trades/TradeChartPanel.tsx": {
    "old": "cc33767d574647dd41c2bd020ab4720d32f154caa7bc49c02dbacf84500016fe",
    "current": "66b87d19cbfafbdc9d0d34c2c6e0b565751b2d0e09809f34bd7b43b33aac6bd5",
    "diffSha256": "715dd3a01b0ccfc27d8cf25e9bbf9e90a48fafac81a5c5aa0e356ab57483d09a"
  },
  "docs/trades-rebuild-contract.md": {
    "old": "8e4cc6f9320b4cc5af32390dc4479392928caa9bdf86a6ab42a17cfdb587e9dd",
    "current": "f9ab3f5230204f21cc7538760ee31595f334cccc1643ca2927dd310059dfa21f",
    "diffSha256": "a6e189ceb6385b96101ca06d242799b8b618d6ef56e9bb69e6fb349e7051a54f"
  },
  "tests/tradingview-symbols.test.ts": {
    "old": "627237731bd4a7b1e80cacc4dca7cbc0a87e72e1528fe4d3a2a1460ce07272de",
    "current": "5d2965353751c676ed16f5e53ffa3585d150b8d396c931cc36e58226abbd8b30",
    "diffSha256": "8e34ba5a26bfea0612ef5acde3659a5ae7c72ea643114bae9a595316e051f87f"
  },
  "tests/trades-f04-successor.test.ts": {
    "old": "fbbaa486ed5bcd0e61c7874d5b8c6a8a427761ede5aca05e6d15a3767605bc9b",
    "current": "2c336692126c1ca4557d53e750114bac7e56368ad9808c563b7c23af44fbbbba",
    "diffSha256": "6acbdfd6c2114e35772617ca52aa776e8ab68b9c1eef7f85aee81af94693a2ce"
  }
};
export const F08_ADDED_PINS:Record<string,string>={
  "tests/tradingview-futures-f08.test.ts": "6580cb93c1e960dd6ea20a98d8189e9e32eccaec4a878d3ff4e2fd38ccb3bce1",
  "tests/trades-f08-successor.test.ts": "b216bf34c99e675bb873b9cf0fa1681e87e8e779733a384270cb5d609241348e",
  "docs/trades-f08-checkpoint.md": "d3c0b8ff48060b61547a3b8ce714def00b7402eaac47ed45f45af088e1551ab7"
};
const PARENT_PINS:Record<string,string>={
  "tests/helpers/trades-f04-successor.ts": "241c56c6df1aecacae123dc856792d63464b186015904ab008de20fe51eea50a",
  "tests/helpers/trades-f04-history.ts": "4fa69c7030080930ccc7a900f7ab221285d865ca7f5a613d3c54c0b9816a6cc3",
  "tests/fixtures/trades-f04-successor-hashes.json": "049861e0d6967daddb40d286d5e741e82ba9453c3fbcc5bace116dafa6cf32cc",
  ".agent/trades-f04-successor/AUTHORITY.json": "049861e0d6967daddb40d286d5e741e82ba9453c3fbcc5bace116dafa6cf32cc"
};
const ROOT=".agent/trades-f08-successor/",FIXTURE="tests/fixtures/trades-f08-successor-hashes.json";
export function validateF08Documents(manifest:F08Manifest,authority:F08Manifest):void {assert.deepEqual(manifest,authority);assert.equal(manifest.version,1);assert.equal(manifest.profile,"CURRENT_TRADES_F08_SUCCESSOR");assert.equal(manifest.priorProfile,"PRE_TRADES_F08_SUCCESSOR_HISTORY");assert.deepEqual(manifest.priorHistory,{path:PRE_F08_PIN.package,sha256:PRE_F08_PIN.packageSha256,treeSha256:PRE_F08_PIN.treeSha256});assert.equal(manifest.selfHashExcluded,true);assert.equal(manifest.acceptanceStatus,"code-candidate-review-pending");assert.deepEqual(Object.keys(manifest.rows).sort(),Object.keys(F08_ROW_PINS).sort(),"closed F08 continuation scope");assert.deepEqual(manifest.addedSources,F08_ADDED_PINS,"closed F08 additions");for(const [path,pin]of Object.entries(F08_ROW_PINS)){const row=manifest.rows[path];assert.equal(row.path,path);for(const k of ["old","current","diffSha256"] as const)assert.equal(row[k],pin[k]);assert.equal(row.oldArchive,ROOT+"history/"+pin.old+".txt");assert.equal(row.newArchive,ROOT+"history/"+pin.current+".txt");assert.equal(row.diff,ROOT+"diffs/"+pin.diffSha256+".diff");}}
export function validateF08Row(path:string,row:F08Row,read:(path:string)=>Buffer):Buffer {const pin=F08_ROW_PINS[path];assert.ok(pin,"closed F08 row");assert.equal(row.path,path);for(const k of ["old","current","diffSha256"] as const)assert.equal(row[k],pin[k]);const actual=read(path),old=read(row.oldArchive);assert.equal(sha256(actual),pin.current,"actual current F08 source bytes before projection");assert.equal(sha256(old),pin.old,"authentic preF08 predecessor bytes");assert.deepEqual(actual,read(row.newArchive));assert.equal(sha256(read(row.diff)),pin.diffSha256,"exact registered F08 diff");assert.deepEqual(inverseSuccessorProjection(actual,row.reconstruction),old,"exact F08 predecessor inverse");return old;}
export function protectedF08Metadata(read:(path:string)=>Buffer):SourceMetadata[] {const bundle=readPreF08Bundle(),byPath=new Map(combinedPreF08Metadata(bundle).map(f=>[f.path,f]));const paths=new Set([...protectedF04Metadata(readPreF04Bundle(),read).map(f=>f.path),...bundle.externalImmutableFiles.map(f=>f.path),...Object.keys(F04_ROW_PINS),...Object.keys(F04_ADDED_PINS),...Object.keys(PARENT_PINS),...Object.keys(F08_ROW_PINS)]);return [...paths].sort().map(path=>{const f=byPath.get(path);assert.ok(f,path+": authentic inherited protection");return f;});}
export function validateProtectedF08File(root:string,f:SourceMetadata,read:(path:string)=>Buffer):void {assert.equal(sha256(read(f.path)),f.sha256,f.path+": protected predecessor bytes");const stat=lstatSync(resolve(root,f.path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),f.mode,f.path+": exact protected mode");}
export function validateCurrentF08Successor(root=process.cwd(),supplied?:F08Manifest,read=(path:string)=>readFileSync(resolve(root,path))) {const manifest=supplied??JSON.parse(read(FIXTURE).toString()) as F08Manifest,authority=supplied??JSON.parse(read(ROOT+"AUTHORITY.json").toString()) as F08Manifest;validateF08Documents(manifest,authority);const bundle=readPreF08Bundle(),metadata=new Map(combinedPreF08Metadata(bundle).map(f=>[f.path,f])),predecessors=new Map<string,Buffer>();
 // Check every actual new source byte and mode before projecting any predecessor.
 for(const [path,row]of Object.entries(manifest.rows)){assert.equal(row.old,metadata.get(path)?.sha256);predecessors.set(path,validateF08Row(path,row,read));const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),metadata.get(path)!.mode,path+": exact current mode");}for(const [path,pin]of Object.entries(F08_ADDED_PINS)){assert.equal(metadata.has(path),false);assert.equal(sha256(read(path)),pin,"actual F08 added source bytes");const stat=lstatSync(resolve(root,path));assert.ok(stat.isFile()&&!stat.isSymbolicLink());assert.equal((stat.mode&0o777).toString(8),"644",path+": exact added mode");}
 const prior=(path:string)=>Buffer.from(predecessors.get(path)??read(path));for(const [path,pin]of Object.entries(PARENT_PINS))assert.equal(sha256(prior(path)),pin,"unchanged F04 helper/authority/fixture");const files=protectedF08Metadata(prior);for(const f of files)validateProtectedF08File(root,f,prior);const inherited=validateCurrentF04Successor(root,undefined,prior);return {inherited,continuedPaths:6,addedSources:3,protectedPredecessorPaths:files.length,historicalFiles:2526,frozenExternalArtifacts:1607};}
