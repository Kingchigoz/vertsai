import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { describe, it } from "node:test";

/**
 * Add and Edit trade are focused forms: a narrow 768px column, but drawn in the shared
 * AppPage frame and starting at its left edge, so their heading lines up with Trades,
 * Calendar and Finance. Each loading screen uses the same frame as its page, so nothing
 * moves when the form arrives.
 */
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (path: string) => readFileSync(join(root, path), "utf8");

const FILES = [
  "app/app/trades/new/page.tsx",
  "app/app/trades/new/loading.tsx",
  "app/app/trades/[tradeId]/edit/page.tsx",
  "app/app/trades/[tradeId]/edit/loading.tsx",
];

describe("trade forms sit in the AppPage frame, left-aligned", () => {
  for (const path of FILES) {
    it(path, () => {
      const source = read(path);
      assert.match(source, /import \{ AppPage \} from "@\/components\/layout\/AppPage";/);
      assert.match(source, /<AppPage>\s*<div className="w-full max-w-3xl[ "]/, "the form column is AppPage's first child");
      assert.equal(source.includes("mx-auto"), false, "the column is not centred inside the frame");
    });
  }
});
