import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EXTENSIONS,
  MAX_SCREENSHOTS_PER_TRADE,
  MAX_SCREENSHOT_BYTES,
  checkUpload,
  describeRefusal,
  formatBytes,
  isSafeId,
  isScreenshotType,
  nextPosition,
  originalPath,
  previewPath,
  previewSize,
  safeFilename,
  screenshotPrefix,
  sniffImageType,
  sortScreenshots,
  tradeScreenshotPrefix,
  type TradeScreenshot,
} from "../lib/trading/screenshots.ts";

/**
 * What a screenshot is allowed to be, decided without a network or a database.
 *
 * The security-relevant half of this file is the sniffing and the path building. A
 * browser's Content-Type and a file's extension are both chosen by whoever sent the
 * request; the signature the encoder wrote is not, and no string a caller supplies is
 * ever allowed to reach a storage path.
 */
const png = (extra: number[] = []) =>
  new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...extra]);
const jpeg = () => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]);
const webp = () =>
  new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);

describe("what a file actually is", () => {
  it("recognises the three supported formats by signature", () => {
    assert.equal(sniffImageType(png()), "image/png");
    assert.equal(sniffImageType(jpeg()), "image/jpeg");
    assert.equal(sniffImageType(webp()), "image/webp");
  });

  it("accepts every JPEG variant, which differ after the third byte", () => {
    for (const marker of [0xe0, 0xe1, 0xdb, 0xee]) {
      assert.equal(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, marker])), "image/jpeg");
    }
  });

  /* A RIFF container that is not WEBP — an AVI, say — must not pass as an image. */
  it("does not mistake other RIFF containers for WEBP", () => {
    const avi = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x41, 0x56, 0x49, 0x20]);
    assert.equal(sniffImageType(avi), null);
  });

  it("refuses formats Vertsai does not keep, however valid", () => {
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
    const bmp = new Uint8Array([0x42, 0x4d, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0, 0, 0, 0, 0, 0, 0]);
    const svg = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'>");
    for (const bytes of [gif, bmp, pdf, svg]) assert.equal(sniffImageType(bytes), null);
  });

  it("refuses an executable, whatever it is called", () => {
    const elf = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]);
    const script = new TextEncoder().encode("#!/bin/sh\nrm -rf /\n");
    assert.equal(sniffImageType(elf), null);
    assert.equal(sniffImageType(script), null);
  });

  it("refuses a truncated signature rather than guessing", () => {
    assert.equal(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e])), null);
    assert.equal(sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46])), null);
    assert.equal(sniffImageType(new Uint8Array()), null);
  });
});

describe("what is refused before anything is stored", () => {
  const base = { byteSize: 1024, declaredType: "image/png", head: png(), existingCount: 0 };

  it("accepts an ordinary screenshot", () => {
    assert.equal(checkUpload(base), null);
  });

  it("refuses an empty file", () => {
    assert.deepEqual(checkUpload({ ...base, byteSize: 0 }), { reason: "empty" });
  });

  it("accepts exactly the limit and refuses one byte more", () => {
    assert.equal(checkUpload({ ...base, byteSize: MAX_SCREENSHOT_BYTES }), null);
    assert.deepEqual(checkUpload({ ...base, byteSize: MAX_SCREENSHOT_BYTES + 1 }), {
      reason: "too-large",
      byteSize: MAX_SCREENSHOT_BYTES + 1,
      limit: MAX_SCREENSHOT_BYTES,
    });
  });

  it("refuses a type Vertsai does not keep", () => {
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0, 0, 0, 0, 0, 0]);
    assert.deepEqual(checkUpload({ ...base, declaredType: "image/gif", head: gif }), {
      reason: "unsupported-type",
      declared: "image/gif",
    });
  });

  /*
   * The case the whole sniffing exercise exists for: a supported Content-Type on a file
   * that is not an image at all.
   */
  it("refuses a disguised file whose contents are not an image", () => {
    const script = new TextEncoder().encode("#!/bin/sh\necho pwned\n");
    assert.deepEqual(checkUpload({ ...base, declaredType: "image/png", head: script }), {
      reason: "content-mismatch",
      declared: "image/png",
      actual: null,
    });
  });

  it("refuses a real image whose declared type is a lie", () => {
    assert.deepEqual(checkUpload({ ...base, declaredType: "image/png", head: jpeg() }), {
      reason: "content-mismatch",
      declared: "image/png",
      actual: "image/jpeg",
    });
  });

  it("refuses once the trade is full, before reading a byte", () => {
    assert.deepEqual(
      checkUpload({ ...base, existingCount: MAX_SCREENSHOTS_PER_TRADE }),
      { reason: "trade-full", limit: MAX_SCREENSHOTS_PER_TRADE },
    );
  });

  it("allows the twentieth and refuses the twenty-first", () => {
    assert.equal(checkUpload({ ...base, existingCount: MAX_SCREENSHOTS_PER_TRADE - 1 }), null);
    assert.ok(checkUpload({ ...base, existingCount: MAX_SCREENSHOTS_PER_TRADE }));
  });

  it("checks the cap before the size, so a full trade is cheap to refuse", () => {
    const refusal = checkUpload({
      ...base,
      existingCount: MAX_SCREENSHOTS_PER_TRADE,
      byteSize: MAX_SCREENSHOT_BYTES * 10,
    });
    assert.equal(refusal?.reason, "trade-full");
  });

  it("explains every refusal in words a trader can act on", () => {
    for (const refusal of [
      { reason: "empty" },
      { reason: "too-large", byteSize: 20_000_000, limit: MAX_SCREENSHOT_BYTES },
      { reason: "unsupported-type", declared: "image/gif" },
      { reason: "content-mismatch", declared: "image/png", actual: null },
      { reason: "content-mismatch", declared: "image/png", actual: "image/jpeg" },
      { reason: "trade-full", limit: MAX_SCREENSHOTS_PER_TRADE },
    ] as const) {
      const message = describeRefusal(refusal);
      assert.ok(message.length > 10, refusal.reason);
      assert.equal(/undefined|NaN|\[object/.test(message), false, message);
    }
  });
});

describe("storage paths", () => {
  it("roots every object at the owner and the trade", () => {
    assert.equal(
      screenshotPrefix("uid1", "trade1", "shot1"),
      "users/uid1/trades/trade1/screenshots/shot1",
    );
    assert.equal(tradeScreenshotPrefix("uid1", "trade1"), "users/uid1/trades/trade1/screenshots");
  });

  it("names the original by its real type and the preview as webp", () => {
    const prefix = screenshotPrefix("uid1", "trade1", "shot1");
    assert.equal(originalPath(prefix, "image/png"), `${prefix}/original.png`);
    assert.equal(originalPath(prefix, "image/jpeg"), `${prefix}/original.jpg`);
    assert.equal(originalPath(prefix, "image/webp"), `${prefix}/original.webp`);
    assert.equal(previewPath(prefix), `${prefix}/preview.webp`);
  });

  it("puts a screenshot's files under one prefix, so removal takes all of them", () => {
    const prefix = screenshotPrefix("uid1", "trade1", "shot1");
    assert.ok(originalPath(prefix, "image/png").startsWith(`${prefix}/`));
    assert.ok(previewPath(prefix).startsWith(`${prefix}/`));
  });

  /*
   * The ids are server-generated, so this can never fire in the product. It is the
   * backstop that makes that claim enforceable rather than merely true today.
   */
  it("refuses to build a path from anything that could escape it", () => {
    for (const hostile of [
      "..",
      "../..",
      "a/b",
      "a\\b",
      "",
      "/etc/passwd",
      "users/other",
      "shot?x=1",
      "shot#frag",
      "shot%2F..",
      "a".repeat(65),
      "sh ot",
      null,
      undefined,
      42,
      {},
    ]) {
      assert.throws(
        () => screenshotPrefix("uid1", "trade1", hostile as string),
        /unsafe identifier/i,
        String(hostile),
      );
      assert.throws(() => screenshotPrefix("uid1", hostile as string, "shot1"), /unsafe identifier/i);
      assert.throws(() => screenshotPrefix(hostile as string, "trade1", "shot1"), /unsafe identifier/i);
    }
  });

  it("accepts the id shapes Firestore and crypto actually produce", () => {
    for (const id of [
      "aBc123",
      "550e8400-e29b-41d4-a716-446655440000",
      "_-Xy9",
      "a".repeat(64),
    ]) {
      assert.equal(isSafeId(id), true, id);
    }
  });
});

describe("the filename is decoration, never a path", () => {
  it("keeps something a trader would recognise", () => {
    assert.equal(safeFilename("NVDA 2026-07-15 entry.png"), "NVDA 2026-07-15 entry.png");
  });

  it("strips separators so it can never read as a path", () => {
    assert.equal(safeFilename("../../etc/passwd"), ".. .. etc passwd");
    assert.equal(safeFilename("C:\\charts\\nvda.png"), "C: charts nvda.png");
    assert.ok(!safeFilename("a/b/c")?.includes("/"));
  });

  it("removes control characters", () => {
    assert.equal(safeFilename("chart\u0000\u001f\u007f.png"), "chart.png");
  });

  it("caps the length and refuses what is left of nothing", () => {
    assert.equal(safeFilename("x".repeat(500))?.length, 120);
    assert.equal(safeFilename("   "), null);
    assert.equal(safeFilename(""), null);
    assert.equal(safeFilename(null), null);
    assert.equal(safeFilename(42), null);
  });
});

describe("previews", () => {
  it("shrinks a large capture and keeps its shape", () => {
    // A 5K multi-monitor TradingView capture.
    const size = previewSize(5120, 2880);
    assert.equal(size.width, 720);
    assert.equal(Math.abs(size.width / size.height - 5120 / 2880) < 0.01, true);
  });

  it("shrinks by the longest edge, whichever it is", () => {
    assert.equal(previewSize(1000, 4000).height, 720);
    assert.equal(previewSize(4000, 1000).width, 720);
  });

  it("never upscales a small screenshot", () => {
    assert.deepEqual(previewSize(300, 200), { width: 300, height: 200 });
  });

  it("never produces a zero dimension on an extreme ratio", () => {
    const size = previewSize(20000, 3);
    assert.ok(size.width >= 1 && size.height >= 1);
  });
});

describe("ordering", () => {
  const shot = (id: string, position: number, createdAt: string): TradeScreenshot => ({
    id,
    tradeId: "t1",
    storagePath: `p/${id}`,
    previewPath: null,
    contentType: "image/png",
    byteSize: 1,
    width: 1,
    height: 1,
    originalFilename: null,
    position,
    createdAt,
  });

  it("appends after whatever is already there", () => {
    assert.equal(nextPosition([]), 0);
    assert.equal(nextPosition([{ position: 0 }, { position: 1 }]), 2);
  });

  it("appends after a gap rather than filling it", () => {
    assert.equal(nextPosition([{ position: 0 }, { position: 7 }]), 8);
  });

  it("orders by position", () => {
    const sorted = sortScreenshots([
      shot("c", 2, "2026-01-01T00:00:00Z"),
      shot("a", 0, "2026-01-01T00:00:00Z"),
      shot("b", 1, "2026-01-01T00:00:00Z"),
    ]);
    assert.deepEqual(sorted.map((s) => s.id), ["a", "b", "c"]);
  });

  /* Two screenshots sharing a position must not shuffle between page loads. */
  it("breaks ties deterministically", () => {
    const input = [
      shot("z", 0, "2026-01-02T00:00:00Z"),
      shot("y", 0, "2026-01-01T00:00:00Z"),
      shot("x", 0, "2026-01-01T00:00:00Z"),
    ];
    const once = sortScreenshots(input).map((s) => s.id);
    const twice = sortScreenshots([...input].reverse()).map((s) => s.id);
    assert.deepEqual(once, twice);
    assert.deepEqual(once, ["x", "y", "z"]);
  });

  it("does not mutate what it was given", () => {
    const input = [shot("b", 1, "2026-01-01T00:00:00Z"), shot("a", 0, "2026-01-01T00:00:00Z")];
    sortScreenshots(input);
    assert.equal(input[0].id, "b");
  });
});

describe("the declared surface", () => {
  it("supports exactly PNG, JPEG and WEBP", () => {
    assert.equal(isScreenshotType("image/png"), true);
    assert.equal(isScreenshotType("image/jpeg"), true);
    assert.equal(isScreenshotType("image/webp"), true);
    for (const type of ["image/gif", "image/svg+xml", "image/avif", "application/pdf", "", null]) {
      assert.equal(isScreenshotType(type), false, String(type));
    }
    assert.deepEqual(Object.keys(EXTENSIONS).sort(), [
      "image/jpeg",
      "image/png",
      "image/webp",
    ]);
  });

  it("states the limits the product promises", () => {
    assert.equal(MAX_SCREENSHOT_BYTES, 15 * 1024 * 1024);
    assert.equal(MAX_SCREENSHOTS_PER_TRADE, 20);
    assert.equal(formatBytes(MAX_SCREENSHOT_BYTES), "15.0 MB");
  });
});
