// Append-only current authentication; the complete released test is replayed unchanged.
import { it } from "node:test";
import { runReleasedTest } from "./helpers/import-integration-successor.ts";
it("current integration authentication plus complete released controls: tests/release-change-successor.test.ts", async () => {
  await runReleasedTest("tests/release-change-successor.test.ts");
});
