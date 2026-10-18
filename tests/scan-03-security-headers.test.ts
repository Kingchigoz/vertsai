import assert from "node:assert/strict";
import { it } from "node:test";

import nextConfig from "../next.config.ts";

it("applies exactly the four SCAN-03 security headers to every route", async () => {
  assert.equal(typeof nextConfig.headers, "function");
  assert.ok(nextConfig.headers);
  const rules = await nextConfig.headers();

  assert.deepEqual(rules, [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      ],
    },
  ]);
});

it("preserves the existing server action, stale time, and logging options", () => {
  assert.equal(nextConfig.experimental?.serverActions?.bodySizeLimit, "2200kb");
  assert.equal(nextConfig.experimental?.staleTimes?.dynamic, 300);
  assert.ok(nextConfig.logging && typeof nextConfig.logging === "object");
  assert.equal(nextConfig.logging.serverFunctions, false);
});
