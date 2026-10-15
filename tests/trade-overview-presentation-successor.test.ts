// Current release authentication; the complete original file remains unchanged in the sealed Git predecessor.
import { it } from "node:test";
import { validateCurrentRelease, replayOriginal, validateReplayResult } from "./helpers/release-change-successor.ts";
it("current-release authentication plus original whole-file replay: tests/trade-overview-presentation-successor.test.ts", async () => {
  validateCurrentRelease();
  const result = await replayOriginal("tests/trade-overview-presentation-successor.test.ts");
  validateReplayResult(result);
});
