import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {lstatSync, readFileSync} from "node:fs";
import {homedir} from "node:os";
import {resolve} from "node:path";

// Only the four operator-externalized archives can leave the repository.
// Older tracked checkpoint archives retain their existing readers and paths.
export const EXTERNAL_CHECKPOINT_ARCHIVES: Readonly<Record<string,string>> = {
  ".agent/trades-r8-successor/history/pre-r8-sources.json.gz": "1824e14508519e482bb169642e4fc9a64e92fd7304badd7a5e057ae59716eaf6",
  ".agent/trades-f12-successor/history/df9bf5f5d8f81c93dcf5f1b8b6385b6b26435ec53d068339524a6561f49bca2d.json.gz": "df9bf5f5d8f81c93dcf5f1b8b6385b6b26435ec53d068339524a6561f49bca2d",
  ".agent/accounts-grid-successor/history/pre-accounts-grid-sources.json.gz": "e598c783263094248205af5630c642d30fcf532d35d909f5f8eed69893b059a3",
  ".agent/accounts-name-successor/history/pre-accounts-name-sources.json.gz": "c8fa2b07ede643092453beeb1724031bdd1fff0c292f17d307b7d143cfe1dba7",
};
interface ArchiveLocations {checkpointDir?: string; homeDir?: string}
function present(path:string):boolean {
  try {lstatSync(path); return true;}
  catch (error) {if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error;}
}
export function checkpointArtifactPath(root:string, path:string, locations:ArchiveLocations = {}):string {
  if (!Object.hasOwn(EXTERNAL_CHECKPOINT_ARCHIVES,path)) return resolve(root,path);
  const checkpointDir=locations.checkpointDir ?? process.env.VERTSAI_CHECKPOINT_DIR;
  const candidates=[resolve(root,path), ...(checkpointDir ? [resolve(checkpointDir,path)] : []), resolve(locations.homeDir ?? homedir(),"Developer/vertsai-checkpoints",path)];
  const selected=candidates.find(present);
  assert.ok(selected, `${path}: missing checkpoint archive; searched ${candidates.join(", ")}`);
  return selected;
}
export function readCheckpointArchive(root:string,path:string,expectedSha256:string,locations:ArchiveLocations = {}):Buffer {
  assert.equal(expectedSha256,EXTERNAL_CHECKPOINT_ARCHIVES[path],`${path}: original archive SHA256 pin`);
  const selected=checkpointArtifactPath(root,path,locations), stat=lstatSync(selected);
  assert.ok(stat.isFile() && !stat.isSymbolicLink(),`${path}: checkpoint archive must be a regular file`);
  const bytes=readFileSync(selected);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),expectedSha256,`${path}: checkpoint archive SHA256 mismatch at ${selected}`);
  return bytes;
}
export function readCheckpointArtifact(root:string,path:string):Buffer {
  return Object.hasOwn(EXTERNAL_CHECKPOINT_ARCHIVES,path)
    ? readCheckpointArchive(root,path,EXTERNAL_CHECKPOINT_ARCHIVES[path])
    : readFileSync(resolve(root,path));
}
