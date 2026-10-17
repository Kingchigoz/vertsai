// Append-only current authentication; the complete released test is replayed unchanged.
import { it } from "node:test";
import { runReleasedTest } from "./helpers/import-integration-successor.ts";
it("current-release authentication plus original whole-file replay: tests/checkpoint-storage-successor.test.ts", async () => {
  await runReleasedTest("tests/checkpoint-storage-successor.test.ts");
});
