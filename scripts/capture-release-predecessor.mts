import assert from "node:assert/strict";
import { resolve } from "node:path";
import { captureOriginal, RELEASE_PINS } from "../tests/helpers/release-change-successor.ts";
const [file, output] = process.argv.slice(2);
assert.equal(process.argv.length, 4, "Usage: node --experimental-strip-types scripts/capture-release-predecessor.mts tests/<original>.test.ts /tmp/<capture>.json");
assert.ok(Object.hasOwn(RELEASE_PINS.originals, file), "exact single original file required");
assert.ok(resolve(output).startsWith("/tmp/"), "bootstrap captures belong outside the sealed current tree");
await captureOriginal(file, resolve(output));
process.stdout.write(`Captured actual original whole-file replay: ${file}\n`);
