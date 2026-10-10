import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Closed prospective terminal layer. Raw hashing always hashes actual file bytes. */
export const HISTORICAL_PROJECTIONS: Readonly<Record<string, string>> = {
  "app/app/calendar/page.tsx": "f9e886119cd5c31e22331af16f7b0a2f9d3b0d863c62b948e6604e3f8951466f",
  "components/app/CalendarMonthGrid.tsx": "2882b24d168c1b1dd9bb864c0f7ecc70ccac8055b62ab2badb8adacfc1b48c3a",
  "lib/coach-facts.ts": "97528bdd7e69c659a222d1b670268ead68d31a2c47e40371b2eaf89b88c54b1b",
  "lib/firestore/coach-context.ts": "d80561452d58eb72b2d741532fede0420723e9e0087a6e332b2f1df45bd0f79e",
  "app/app/insights/page.tsx": "abb20e29c9e1e9bf98c79f2b66252fbf19210369be9e267e2a29fab4e1fe3474",
  "tests/helpers/import-phase-5.ts": "a8d38178349fdb8baeb853c7cc8177721f75d5bb8c5a8825b2aaf64aaeb6b466",
  "tests/import-phase-6-hashes.test.ts": "27eabda856385cee171c7443c90a966d7c17465fe7987ef483e3bb8be39f0808"
};
const PINNED_INVENTORY = "e242c8164a25a309ce7d0b8598deb746874dbf15a944a3a5dfdb0c91f350aae6";
const PINNED_CONTRACT = "5a0bd7a62afd99d3a78d7cfa4e65d4b3fb8ef7dee843489fb3c97535adc8fb31";
const PINNED_CLASSIFICATION = "cdbc4f3f2eb6a376ddefd257817c783632fc1d3a30c7825c8aff00291170375e";
export interface Reconstruction { prefixBytes: number; suffixBytes: number; oldMiddle: string; newMiddle: string }
export interface BoundaryRow { path: string; old: string; new: string; archive: string; archiveSha256: string; reconstruction: Reconstruction }
export interface BoundaryManifest { supersessions: Record<string, BoundaryRow> }
export interface BoundaryAuthority { historical: Record<string, BoundaryRow> }
export const rawCheckpointHash = (path: string, root = process.cwd()): string => createHash("sha256").update(readFileSync(resolve(root, path))).digest("hex");
const bytesHash = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
export function validateCheckpointDocuments(manifest: BoundaryManifest, authority: BoundaryAuthority): void {
  assert.deepEqual(Object.keys(manifest.supersessions).sort(), Object.keys(HISTORICAL_PROJECTIONS).sort(), "exact seven historical projections");
  assert.deepEqual(authority.historical, manifest.supersessions, "authority and manifest agree");
  for (const [path, row] of Object.entries(manifest.supersessions)) {
    assert.equal(row.path, path);
    assert.equal(row.old, HISTORICAL_PROJECTIONS[path], `${path}: authentic terminal old hash`);
    assert.equal(row.archiveSha256, row.old);
    assert.equal(row.archive, `.agent/importer/dependency-boundary-history/${row.old}.txt`);
    assert.match(row.new, /^[a-f0-9]{64}$/u);
    assert.notEqual(row.new, row.old);
    assert.ok(Number.isSafeInteger(row.reconstruction.prefixBytes) && row.reconstruction.prefixBytes >= 0);
    assert.ok(Number.isSafeInteger(row.reconstruction.suffixBytes) && row.reconstruction.suffixBytes >= 0);
  }
}
export function inverseCheckpointProjection(current: Buffer, reconstruction: Reconstruction): Buffer {
  const {prefixBytes, suffixBytes} = reconstruction;
  assert.ok(prefixBytes + suffixBytes <= current.length);
  const end = current.length - suffixBytes;
  assert.deepEqual(current.subarray(prefixBytes, end), Buffer.from(reconstruction.newMiddle, "base64"), "exact forward middle");
  return Buffer.concat([current.subarray(0, prefixBytes), Buffer.from(reconstruction.oldMiddle, "base64"), current.subarray(end)]);
}
/** Requires this checkpoint's authority even for unchanged paths. A root argument is for isolated negative controls. */
export function currentCheckpointHash(path: string, acceptedPhase6Hash: unknown, root = process.cwd()): unknown {
  const manifest = JSON.parse(readFileSync(resolve(root, "tests/fixtures/import-checkpoint-boundary-hashes.json"), "utf8")) as BoundaryManifest;
  const authority = JSON.parse(readFileSync(resolve(root, ".agent/importer/DEPENDENCY_BOUNDARY_AUTHORITY.json"), "utf8")) as BoundaryAuthority;
  validateCheckpointDocuments(manifest, authority);
  assert.equal(rawCheckpointHash(".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json", root), PINNED_INVENTORY);
  assert.equal(rawCheckpointHash(".agent/importer/DEPENDENCY_BOUNDARY_CONTRACT.md", root), PINNED_CONTRACT);
  assert.equal(rawCheckpointHash(".agent/importer/DEPENDENCY_BOUNDARY_CLASSIFICATION.json", root), PINNED_CLASSIFICATION);
  const inventory = JSON.parse(readFileSync(resolve(root, ".agent/importer/PHASE_6_ACCEPTED_INVENTORY.json"), "utf8")) as {count: number; files: Record<string, string>};
  assert.equal(inventory.count, 285);
  assert.equal(Object.keys(inventory.files).length, 285);
  assert.equal(inventory.files[path], acceptedPhase6Hash, `${path}: accepted inventory terminal hash`);
  const row = manifest.supersessions[path];
  if (!row) return acceptedPhase6Hash;
  assert.equal(acceptedPhase6Hash, row.old, `${path}: supplied historical hash`);
  const archive = readFileSync(resolve(root, row.archive));
  assert.equal(bytesHash(archive), row.old, `${path}: authentic archived running source`);
  const current = readFileSync(resolve(root, path));
  assert.equal(bytesHash(current), row.new, `${path}: current running source`);
  assert.deepEqual(inverseCheckpointProjection(current, row.reconstruction), archive, `${path}: reversible projection`);
  return row.new;
}
