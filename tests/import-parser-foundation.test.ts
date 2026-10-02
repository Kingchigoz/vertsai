import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { CSV_LIMITS, readCsv } from "../lib/trading/import/csv.ts";

describe("strict bounded generic CSV foundation", () => {
  it("supports quoted multiline values, escaped quotes, BOM and physical line references", () => {
    const result = readCsv('\ufeffa,b\r\n"one\r\ntwo","say ""yes"""\r\n\r\nx,y\r\n');
    assert.ok(result.ok); if (!result.ok) return;
    assert.equal(result.table.rows[0]!.cells[0], "one\r\ntwo");
    assert.equal(result.table.rows[0]!.cells[1], 'say "yes"');
    assert.equal(result.table.rows[1]!.line, 5);
  });
  it("rejects malformed quoting, inconsistent widths, duplicate named columns and binary text", () => {
    for (const [text, reason] of [
      ['a,b\n"unterminated,x', "malformed-quotes"], ['a,b\nx"y,z', "malformed-quotes"],
      ['a,b\n"x"junk,y', "malformed-quotes"], ['a,b\nx,y,z', "row-width"],
      ['a,a\nx,y', "duplicate-header"], ['a,b\nx,\0', "invalid-text"],
    ]) { const result = readCsv(text!, ","); assert.ok(!result.ok); if (!result.ok) assert.equal(result.reason, reason); }
  });
  it("enforces every parser dimension at the boundary", () => {
    for (const [key, value, text] of [
      ["bytes", 7, "a,b\nx,y"], ["records", 1, "a,b\nx,y"], ["columns", 2, "a,b\nx,y"],
      ["cellChars", 1, "a,b\nx,y"], ["cells", 4, "a,b\nx,y"],
    ] as const) {
      const limits = { ...CSV_LIMITS, [key]: value };
      assert.ok(readCsv(text, ",", limits).ok, key);
      const tooSmall = { ...limits, [key]: value - 1 };
      const rejected = readCsv(text, ",", tooSmall);
      assert.ok(!rejected.ok, key); if (!rejected.ok) assert.equal(rejected.reason, "resource-limit");
    }
  });
  it("bounds actual UTF-8 bytes and scanning work without logging row contents", () => {
    const oversized = readCsv("a,b\n" + "é".repeat(CSV_LIMITS.bytes / 2));
    assert.ok(!oversized.ok); if (!oversized.ok) assert.equal(oversized.reason, "resource-limit");
    const text = "a,b\n" + "x,y\n".repeat(1000), result = readCsv(text);
    assert.ok(result.ok); assert.equal(result.metrics.records, 1001);
    assert.ok(result.metrics.scannedChars <= text.length * 5);
  });
  it("never gives magic object keys prototype semantics", () => {
    const result = readCsv("__proto__,constructor\nx,y"); assert.ok(result.ok);
    if (result.ok) { assert.equal(result.table.rows[0]!.fields.__proto__, "x"); assert.equal(result.table.rows[0]!.fields.constructor, "y"); }
  });
});
