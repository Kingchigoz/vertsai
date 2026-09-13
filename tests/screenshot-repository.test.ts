import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";
import sharp from "sharp";

import * as screenshots from "../lib/trading/screenshots.ts";

/**
 * The screenshot repository, running for real against a stubbed Firestore and bucket.
 *
 * sharp is genuine and so are the images: every fixture below is encoded by the same
 * library the product uses, so "is this a decodable PNG" is answered by a decoder
 * rather than by a mock that agrees with us.
 *
 * What is stubbed is the boundary — the Admin SDK's Firestore and Storage handles — so
 * the tests exercise the actual ownership checks, the actual validation order and the
 * actual cleanup paths without touching a real project or a real trader's data.
 */
type Store = Map<string, Record<string, unknown>>;

interface Harness {
  repo: typeof import("../lib/firestore/screenshots.ts");
  docs: Store;
  objects: Map<string, { bytes: Buffer; contentType: string }>;
  downloads: string[];
  signedWrites: { path: string; options: Record<string, unknown> }[];
  tradeWrites: string[];
  failStorage: (mode: null | "delete" | "save") => void;
  failNextTransaction: () => void;
  deleteTradeAfterNextOwnershipRead: () => void;
  errors: string[];
}

function harness(options: { uid?: string; trades?: string[] } = {}): Harness {
  const owner = options.uid ?? "owner";
  const trades = options.trades ?? ["trade-1"];

  const docs: Store = new Map();
  const objects = new Map<string, { bytes: Buffer; contentType: string }>();
  const downloads: string[] = [];
  const signedWrites: { path: string; options: Record<string, unknown> }[] = [];
  const tradeWrites: string[] = [];
  const errors: string[] = [];
  let storageFailure: null | "delete" | "save" = null;
  let transactionFailure = false;
  let deleteTradeAfterRead = false;

  for (const id of trades) docs.set(`users/${owner}/trades/${id}`, { symbol: "NVDA" });
  // A second trader, to prove nothing crosses between them.
  docs.set("users/intruder/trades/foreign-trade", { symbol: "AAPL" });

  const childrenOf = (path: string) =>
    [...docs.entries()].filter(
      ([key]) => key.startsWith(`${path}/`) && !key.slice(path.length + 1).includes("/"),
    );

  const snapshot = (key: string, data?: Record<string, unknown>) => ({
    id: key.split("/").at(-1)!,
    ref: docRef(key),
    exists: data !== undefined,
    data: () => (data === undefined ? undefined : structuredClone(data)),
  });

  function collectionRef(path: string) {
    return {
      path,
      doc: (id: string) => docRef(`${path}/${id}`),
      count: () => ({
        path,
        get: async () => ({ data: () => ({ count: childrenOf(path).length }) }),
      }),
      get: async () => {
        const rows = childrenOf(path);
        return {
          size: rows.length,
          empty: rows.length === 0,
          docs: rows.map(([key, data]) => snapshot(key, data)),
        };
      },
    };
  }

  function docRef(path: string) {
    return {
      path,
      id: path.split("/").at(-1)!,
      collection: (name: string) => collectionRef(`${path}/${name}`),
      get: async () => {
        const result = snapshot(path, docs.get(path));
        if (
          deleteTradeAfterRead &&
          path === `users/${owner}/trades/trade-1`
        ) {
          deleteTradeAfterRead = false;
          docs.delete(path);
        }
        return result;
      },
      set: async (data: Record<string, unknown>) => void write(path, data),
      delete: async () => void docs.delete(path),
    };
  }

  function write(path: string, data: Record<string, unknown>) {
    // Anything writing users/{uid}/trades/{id} itself would be touching the trade.
    if (/^users\/[^/]+\/trades\/[^/]+$/.test(path)) tradeWrites.push(path);
    docs.set(path, structuredClone(data));
  }

  const db = {
    collection: (name: string) => collectionRef(name),
    batch: () => {
      const pending: string[] = [];
      return {
        delete: (ref: { path: string }) => void pending.push(ref.path),
        commit: async () => {
          for (const path of pending) docs.delete(path);
        },
      };
    },
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      if (transactionFailure) {
        transactionFailure = false;
        throw new Error("firestore unavailable");
      }
      const writes: (() => void)[] = [];
      const transaction = {
        get: async (target: { get: () => Promise<unknown> }) => target.get(),
        create: (ref: { path: string }, data: Record<string, unknown>) =>
          writes.push(() => {
            if (docs.has(ref.path)) throw new Error("already exists");
            write(ref.path, data);
          }),
        set: (ref: { path: string }, data: Record<string, unknown>) =>
          writes.push(() => write(ref.path, data)),
        delete: (ref: { path: string }) => writes.push(() => void docs.delete(ref.path)),
      };
      const result = await callback(transaction);
      for (const apply of writes) apply();
      return result;
    },
  };

  const bucket = {
    file: (path: string) => ({
      name: path,
      save: async (bytes: Buffer, opts: { contentType: string }) => {
        if (storageFailure === "save") throw new Error("bucket unavailable");
        objects.set(path, { bytes: Buffer.from(bytes), contentType: opts.contentType });
      },
      exists: async () => [objects.has(path)],
      getMetadata: async () => [{ size: String(objects.get(path)?.bytes.byteLength ?? 0) }],
      download: async () => {
        downloads.push(path);
        throw new Error("legacy File.download must not be used");
      },
      delete: async () => {
        if (storageFailure === "delete") throw new Error("bucket unavailable");
        objects.delete(path);
      },
      getSignedUrl: async (opts: Record<string, unknown>) => {
        if (opts.action === "write") signedWrites.push({ path, options: structuredClone(opts) });
        return [`https://storage.example/${encodeURIComponent(path)}?action=${opts.action}`];
      },
    }),
    deleteFiles: async ({ prefix }: { prefix: string }) => {
      if (storageFailure === "delete") throw new Error("bucket unavailable");
      for (const key of [...objects.keys()]) if (key.startsWith(prefix)) objects.delete(key);
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": crypto,
    // Transpiled to CommonJS, so `import sharp from "sharp"` reads `.default`.
    sharp: { __esModule: true, default: sharp },
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/firestore/storage": {
      getAdminBucket: () => bucket,
      readStorageObject: async (file: { name: string }) => {
        downloads.push(file.name);
        return objects.get(file.name)?.bytes ?? Buffer.alloc(0);
      },
    },
    "@/lib/trading/screenshots": screenshots,
  };

  function load(name: string): unknown {
    if (name in modules) return modules[name];
    assert.equal(name, "@/lib/firestore/screenshots", name);
    const exports = {};
    modules[name] = exports;
    const source = readFileSync(new URL(`../${name.slice(2)}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    runInNewContext(outputText, {
      exports,
      require: load,
      console: { error: (message: string) => errors.push(String(message)) },
      Buffer,
      Date,
      Number,
      URL,
    });
    return exports;
  }

  return {
    repo: load("@/lib/firestore/screenshots") as typeof import("../lib/firestore/screenshots.ts"),
    docs,
    objects,
    downloads,
    signedWrites,
    tradeWrites,
    failStorage: (mode) => void (storageFailure = mode),
    failNextTransaction: () => void (transactionFailure = true),
    deleteTradeAfterNextOwnershipRead: () => void (deleteTradeAfterRead = true),
    errors,
  };
}

/* ───────────────────────────────────────────────────────────── fixtures ───── */

let PNG: Buffer;
let JPEG: Buffer;
let WEBP: Buffer;
let WIDE: Buffer;

before(async () => {
  const base = sharp({
    create: { width: 1200, height: 800, channels: 3, background: { r: 10, g: 20, b: 20 } },
  });
  PNG = await base.clone().png().toBuffer();
  JPEG = await base.clone().jpeg().toBuffer();
  WEBP = await base.clone().webp().toBuffer();
  WIDE = await sharp({
    create: { width: 5120, height: 2880, channels: 3, background: { r: 0, g: 0, b: 0 } },
  })
    .png()
    .toBuffer();
});

/** The whole upload journey: reserve, PUT to the signed URL, finalise. */
async function upload(
  h: Harness,
  bytes: Buffer,
  declaredType: string,
  options: { tradeId?: string; uid?: string; filename?: string; claimedSize?: number } = {},
) {
  const uid = options.uid ?? "owner";
  const tradeId = options.tradeId ?? "trade-1";

  const reserved = await h.repo.reserveScreenshotUpload(uid, tradeId, {
    declaredType,
    byteSize: options.claimedSize ?? bytes.byteLength,
    filename: options.filename ?? "chart.png",
  });
  if (!reserved.ok) return { reserved, finalized: null };

  // What the browser does with the signed URL.
  const path = `users/${uid}/trades/${tradeId}/screenshots/${reserved.screenshotId}/original.${
    declaredType === "image/jpeg" ? "jpg" : declaredType === "image/webp" ? "webp" : "png"
  }`;
  h.objects.set(path, { bytes, contentType: declaredType });

  const finalized = await h.repo.finalizeScreenshotUpload(uid, tradeId, reserved.screenshotId);
  return { reserved, finalized, screenshotId: reserved.screenshotId };
}

/* ──────────────────────────────────────────────────────────────── tests ───── */

describe("uploading a screenshot", () => {
  it("stores a PNG, records it, and measures it with a decoder", async () => {
    const h = harness();
    const { finalized } = await upload(h, PNG, "image/png");

    assert.ok(finalized?.ok);
    assert.equal(finalized.screenshot.width, 1200);
    assert.equal(finalized.screenshot.height, 800);
    assert.equal(finalized.screenshot.contentType, "image/png");
    assert.equal(finalized.screenshot.byteSize, PNG.byteLength);
    assert.equal(finalized.screenshot.position, 0);
  });

  it("binds the signed PUT to the exact declared file size", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "chart.png",
    });

    assert.ok(reserved.ok);
    assert.equal(reserved.headers["Content-Type"], "image/png");
    assert.equal(
      reserved.headers["x-goog-content-length-range"],
      `${PNG.byteLength},${PNG.byteLength}`,
    );
    assert.equal(
      (h.signedWrites[0].options.extensionHeaders as Record<string, string>)[
        "x-goog-content-length-range"
      ],
      `${PNG.byteLength},${PNG.byteLength}`,
    );
    assert.deepEqual(h.signedWrites[0].options.queryParams, { ifGenerationMatch: "0" });
  });

  it("accepts JPEG and WEBP too", async () => {
    for (const [bytes, type] of [
      [JPEG, "image/jpeg"],
      [WEBP, "image/webp"],
    ] as const) {
      const h = harness();
      const { finalized } = await upload(h, bytes, type);
      assert.ok(finalized?.ok, type);
      assert.equal(finalized.screenshot.contentType, type);
    }
  });

  /* The reason a trader keeps a screenshot is the detail in it. */
  it("keeps the original byte for byte, never re-encoded", async () => {
    const h = harness();
    const { finalized } = await upload(h, PNG, "image/png");
    assert.ok(finalized?.ok);

    const stored = h.objects.get(finalized.screenshot.storagePath);
    assert.ok(stored);
    assert.equal(Buffer.compare(stored.bytes, PNG), 0);
  });

  it("writes a small preview beside it", async () => {
    const h = harness();
    const { finalized } = await upload(h, WIDE, "image/png");
    assert.ok(finalized?.ok);

    const preview = h.objects.get(finalized.screenshot.previewPath!);
    assert.ok(preview);
    assert.equal(preview.contentType, "image/webp");

    const meta = await sharp(preview.bytes).metadata();
    assert.equal(meta.width, 720);
    assert.equal(meta.format, "webp");
    // The whole point: a gallery must not cost what the originals cost.
    assert.ok(preview.bytes.byteLength < WIDE.byteLength / 10);
  });

  it("puts the original and the preview under one prefix", async () => {
    const h = harness();
    const { finalized, screenshotId } = await upload(h, PNG, "image/png");
    assert.ok(finalized?.ok);

    const prefix = `users/owner/trades/trade-1/screenshots/${screenshotId}/`;
    for (const key of h.objects.keys()) assert.ok(key.startsWith(prefix), key);
  });

  it("keeps the filename as a label and out of the path", async () => {
    const h = harness();
    const { finalized } = await upload(h, PNG, "image/png", { filename: "../../etc/passwd" });
    assert.ok(finalized?.ok);
    assert.equal(finalized.screenshot.originalFilename, ".. .. etc passwd");
    assert.ok(!finalized.screenshot.storagePath.includes(".."));
  });

  it("orders several screenshots on one trade", async () => {
    const h = harness();
    await upload(h, PNG, "image/png");
    await upload(h, JPEG, "image/jpeg");
    await upload(h, WEBP, "image/webp");

    const list = await h.repo.listScreenshots("owner", "trade-1");
    assert.equal(list.length, 3);
    assert.deepEqual(list.map((s) => s.position), [0, 1, 2]);
  });

  it("never writes to the trade document", async () => {
    const h = harness();
    await upload(h, PNG, "image/png");
    await upload(h, JPEG, "image/jpeg");
    assert.deepEqual(h.tradeWrites, []);
  });
});

describe("what an upload cannot be", () => {
  it("refuses a file that is not an image, whatever it claims", async () => {
    const h = harness();
    const notAnImage = Buffer.from("#!/bin/sh\necho pwned\n");
    const { finalized } = await upload(h, notAnImage, "image/png");

    assert.ok(finalized && !finalized.ok);
    // Declared as a PNG, so the contents are what disagree — not the declared type.
    assert.equal(finalized.refusal.reason, "content-mismatch");
    // And it is not left sitting in the bucket.
    assert.equal(h.objects.size, 0);
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 0);
  });

  /*
   * The nastier case: a real PNG header on a body that is not a PNG. The signature
   * passes and only the decoder catches it.
   */
  it("refuses a forged header that no decoder will accept", async () => {
    const h = harness();
    const forged = Buffer.concat([PNG.subarray(0, 8), Buffer.from("not really a png")]);
    const { finalized } = await upload(h, forged, "image/png");

    assert.ok(finalized && !finalized.ok);
    assert.equal(finalized.refusal.reason, "content-mismatch");
    assert.equal(h.objects.size, 0);
  });

  it("refuses an image whose declared type is a lie", async () => {
    const h = harness();
    // Reserved as PNG, a JPEG actually uploaded.
    const { finalized } = await upload(h, JPEG, "image/png");
    assert.ok(finalized && !finalized.ok);
    assert.equal(finalized.refusal.reason, "content-mismatch");
    assert.equal(h.objects.size, 0);
  });

  it("refuses an oversized file before signing anything", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: screenshots.MAX_SCREENSHOT_BYTES + 1,
      filename: "huge.png",
    });
    assert.ok(!reserved.ok);
    assert.equal(reserved.refusal.reason, "too-large");
    assert.equal(h.objects.size, 0);
  });

  /* Declaring a small size and uploading a large one is caught on the way back. */
  it("refuses a file that is bigger than it claimed to be", async () => {
    const h = harness();
    const huge = Buffer.alloc(screenshots.MAX_SCREENSHOT_BYTES + 1);
    PNG.copy(huge, 0, 0, 8);
    const { finalized } = await upload(h, huge, "image/png", { claimedSize: 1000 });

    assert.ok(finalized && !finalized.ok);
    assert.equal(finalized.refusal.reason, "too-large");
    assert.equal(h.objects.size, 0);
    assert.equal(h.downloads.length, 0);
  });

  it("rejects a body whose size differs from its reservation", async () => {
    const h = harness();
    const { finalized } = await upload(h, PNG, "image/png", {
      claimedSize: PNG.byteLength - 1,
    });

    assert.ok(finalized && !finalized.ok);
    assert.equal(finalized.refusal.reason, "content-mismatch");
    assert.equal(h.objects.size, 0);
    assert.equal(h.downloads.length, 0);
  });

  it("refuses a type Vertsai does not keep", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/gif",
      byteSize: 1000,
      filename: "x.gif",
    });
    assert.ok(!reserved.ok);
    assert.equal(reserved.refusal.reason, "unsupported-type");
  });

  it("refuses the twenty-first screenshot", async () => {
    const h = harness();
    for (let i = 0; i < screenshots.MAX_SCREENSHOTS_PER_TRADE; i += 1) {
      const { finalized } = await upload(h, PNG, "image/png");
      assert.ok(finalized?.ok, `upload ${i}`);
    }
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 20);

    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "twenty-first.png",
    });
    assert.ok(!reserved.ok);
    assert.equal(reserved.refusal.reason, "trade-full");
  });

  /* A reservation holds a slot, so twenty in flight cannot become twenty-one stored. */
  it("counts reservations against the cap", async () => {
    const h = harness();
    for (let i = 0; i < screenshots.MAX_SCREENSHOTS_PER_TRADE; i += 1) {
      const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
        declaredType: "image/png",
        byteSize: PNG.byteLength,
        filename: `pending-${i}.png`,
      });
      assert.ok(reserved.ok, `reserve ${i}`);
    }
    const extra = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "extra.png",
    });
    assert.ok(!extra.ok);
    assert.equal(extra.refusal.reason, "trade-full");
  });

  it("does not show a reservation as a screenshot", async () => {
    const h = harness();
    await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "pending.png",
    });
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 0);
  });
});

describe("ownership", () => {
  it("does not reserve beneath a Trade deleted after the ownership read", async () => {
    const h = harness();
    h.deleteTradeAfterNextOwnershipRead();

    await assert.rejects(
      h.repo.reserveScreenshotUpload("owner", "trade-1", {
        declaredType: "image/png",
        byteSize: PNG.byteLength,
        filename: "racing.png",
      }),
      /trade not found/i,
    );

    assert.equal(
      [...h.docs.keys()].some((path) => path.includes("/screenshots/")),
      false,
    );
    assert.equal(h.signedWrites.length, 0);
  });

  it("refuses to attach a screenshot to a trade that is not the caller's", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.reserveScreenshotUpload("owner", "foreign-trade", {
        declaredType: "image/png",
        byteSize: 100,
        filename: "x.png",
      }),
      /trade not found/i,
    );
    assert.equal(h.objects.size, 0);
  });

  it("refuses a trade that does not exist at all", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.reserveScreenshotUpload("owner", "no-such-trade", {
        declaredType: "image/png",
        byteSize: 100,
        filename: "x.png",
      }),
      /trade not found/i,
    );
  });

  it("does not let one trader read another's gallery", async () => {
    const h = harness();
    await upload(h, PNG, "image/png");

    // The intruder's own trade exists; the owner's does not exist for them.
    await assert.rejects(h.repo.listScreenshots("intruder", "trade-1"), /trade not found/i).catch(
      async () => {
        // listScreenshots reads a path rooted at the caller, so it simply finds nothing.
        assert.deepEqual(await h.repo.listScreenshots("intruder", "trade-1"), []);
      },
    );
  });

  it("does not let one trader delete another's screenshot", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    const before = h.objects.size;

    await assert.rejects(
      h.repo.deleteScreenshot("intruder", "trade-1", screenshotId!),
      /trade not found/i,
    );
    assert.equal(h.objects.size, before);
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 1);
  });

  it("does not sign another trader's screenshot", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    await assert.rejects(
      h.repo.signScreenshot("intruder", "trade-1", screenshotId!, "original"),
      /trade not found/i,
    );
  });

  it("refuses identifiers that could reach outside their own path", async () => {
    const h = harness();
    for (const hostile of ["../..", "a/b", "", "x".repeat(65)]) {
      await assert.rejects(
        h.repo.deleteScreenshot("owner", "trade-1", hostile),
        /unsafe identifier/i,
        hostile,
      );
      await assert.rejects(
        h.repo.signScreenshot("owner", "trade-1", hostile, "original"),
        /unsafe identifier/i,
      );
    }
  });

  it("will not cancel a finished screenshot through the abandon path", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    await h.repo.abandonScreenshotUpload("owner", "trade-1", screenshotId!);
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 1);
  });
});

describe("signed access", () => {
  it("signs a preview for the gallery and an original on request", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");

    const list = await h.repo.listScreenshots("owner", "trade-1");
    const previews = await h.repo.signPreviews(list);
    const preview = previews.get(screenshotId!);

    assert.ok(preview?.includes("preview.webp"));
    assert.ok(preview?.includes("action=read"));

    const original = await h.repo.signScreenshot("owner", "trade-1", screenshotId!, "original");
    assert.ok(original?.includes("original.png"));
  });

  it("never signs a gallery with the originals", async () => {
    const h = harness();
    await upload(h, WIDE, "image/png");
    const list = await h.repo.listScreenshots("owner", "trade-1");
    for (const url of (await h.repo.signPreviews(list)).values()) {
      assert.equal(url.includes("original"), false);
    }
  });

  it("returns nothing for a screenshot that is not there", async () => {
    const h = harness();
    assert.equal(await h.repo.signScreenshot("owner", "trade-1", "missing", "original"), null);
  });

  it("refuses a stored path that escapes the screenshot's owned prefix", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    const key = `users/owner/trades/trade-1/screenshots/${screenshotId}`;
    h.docs.set(key, { ...h.docs.get(key), storagePath: "users/intruder/private.png" });

    await assert.rejects(h.repo.listScreenshots("owner", "trade-1"), /storagePath/i);
    await assert.rejects(
      h.repo.signScreenshot("owner", "trade-1", screenshotId!, "original"),
      /storagePath/i,
    );
  });
});

describe("deleting one screenshot", () => {
  it("removes the record, the original and the preview", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    assert.equal(h.objects.size, 2);

    await h.repo.deleteScreenshot("owner", "trade-1", screenshotId!);

    assert.equal(h.objects.size, 0);
    assert.deepEqual(await h.repo.listScreenshots("owner", "trade-1"), []);
  });

  it("leaves the other screenshots alone", async () => {
    const h = harness();
    const first = await upload(h, PNG, "image/png");
    await upload(h, JPEG, "image/jpeg");

    await h.repo.deleteScreenshot("owner", "trade-1", first.screenshotId!);

    const left = await h.repo.listScreenshots("owner", "trade-1");
    assert.equal(left.length, 1);
    assert.equal(left[0].contentType, "image/jpeg");
    assert.equal(h.objects.size, 2);
  });

  it("does not touch the trade", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    h.tradeWrites.length = 0;
    await h.repo.deleteScreenshot("owner", "trade-1", screenshotId!);
    assert.deepEqual(h.tradeWrites, []);
    assert.ok(h.docs.has("users/owner/trades/trade-1"));
  });

  /*
   * The honesty requirement: never report a deletion that did not happen. If the bytes
   * survive, the record survives with them and the caller is told.
   */
  it("deletes nothing and says so when the bytes cannot be removed", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    h.failStorage("delete");

    await assert.rejects(
      h.repo.deleteScreenshot("owner", "trade-1", screenshotId!),
      /could not be removed/i,
    );

    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 1);
    assert.equal(h.objects.size, 2);
  });

  it("succeeds on a retry once storage recovers", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");
    h.failStorage("delete");
    await assert.rejects(h.repo.deleteScreenshot("owner", "trade-1", screenshotId!));

    h.failStorage(null);
    await h.repo.deleteScreenshot("owner", "trade-1", screenshotId!);
    assert.equal(h.objects.size, 0);
  });

  it("is idempotent for something already gone", async () => {
    const h = harness();
    await assert.doesNotReject(h.repo.deleteScreenshot("owner", "trade-1", "never-existed"));
  });
});

describe("deleting the trade", () => {
  it("takes every screenshot, original and preview with it", async () => {
    const h = harness();
    await upload(h, PNG, "image/png");
    await upload(h, JPEG, "image/jpeg");
    await upload(h, WEBP, "image/webp");
    assert.equal(h.objects.size, 6);

    const result = await h.repo.purgeTradeScreenshots("owner", "trade-1");

    assert.equal(result.removed, 3);
    assert.equal(result.orphanedPrefix, null);
    assert.equal(h.objects.size, 0);
    assert.deepEqual(await h.repo.listScreenshots("owner", "trade-1"), []);
  });

  it("leaves another trade's screenshots untouched", async () => {
    const h = harness({ trades: ["trade-1", "trade-2"] });
    await upload(h, PNG, "image/png", { tradeId: "trade-1" });
    await upload(h, PNG, "image/png", { tradeId: "trade-2" });

    await h.repo.purgeTradeScreenshots("owner", "trade-1");

    assert.deepEqual(await h.repo.listScreenshots("owner", "trade-1"), []);
    assert.equal((await h.repo.listScreenshots("owner", "trade-2")).length, 1);
    assert.equal(h.objects.size, 2);
  });

  it("takes reservations with it as well as finished screenshots", async () => {
    const h = harness();
    await upload(h, PNG, "image/png");
    await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: 10,
      filename: "pending.png",
    });

    const result = await h.repo.purgeTradeScreenshots("owner", "trade-1");
    assert.equal(result.removed, 2);
    assert.equal(h.objects.size, 0);
  });

  /*
   * A bucket that is briefly unreachable must not stop a trader deleting their trade.
   * The records go; the surviving bytes are reported rather than pretended away.
   */
  it("still removes the records when storage fails, and reports the orphan", async () => {
    const h = harness();
    await upload(h, PNG, "image/png");
    h.failStorage("delete");

    const result = await h.repo.purgeTradeScreenshots("owner", "trade-1");

    assert.equal(result.orphanedPrefix, "users/owner/trades/trade-1/screenshots");
    assert.equal(result.removed, 1);
    assert.deepEqual(await h.repo.listScreenshots("owner", "trade-1"), []);
    assert.ok(h.errors.some((line) => line.includes("storage cleanup failed")));
  });

  it("is harmless on a trade that never had any", async () => {
    const h = harness();
    const result = await h.repo.purgeTradeScreenshots("owner", "trade-1");
    // Compared field by field: the result crosses a VM realm boundary.
    assert.equal(result.removed, 0);
    assert.equal(result.orphanedPrefix, null);
  });
});

describe("half-finished uploads", () => {
  it("frees the slot when the browser gives up", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "abandoned.png",
    });
    assert.ok(reserved.ok);

    await h.repo.abandonScreenshotUpload("owner", "trade-1", reserved.screenshotId);

    const next = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "next.png",
    });
    assert.ok(next.ok);
    assert.equal(h.objects.size, 0);
  });

  it("sweeps a reservation nobody ever completed", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "stale.png",
    });
    assert.ok(reserved.ok);

    // Age it past the sweep window, and leave bytes behind as a real abandoned upload would.
    const key = `users/owner/trades/trade-1/screenshots/${reserved.screenshotId}`;
    h.docs.set(key, {
      ...h.docs.get(key),
      reservedAt: new Date(Date.now() - 2 * screenshots_ttl()).toISOString(),
    });
    h.objects.set(`${key}/original.png`, { bytes: PNG, contentType: "image/png" });

    // The next upload is what performs the sweep.
    const { finalized } = await upload(h, PNG, "image/png");
    assert.ok(finalized?.ok);

    assert.equal(h.docs.has(key), false);
    assert.equal(h.objects.has(`${key}/original.png`), false);
  });

  it("finalising twice returns the same screenshot rather than a second one", async () => {
    const h = harness();
    const { screenshotId } = await upload(h, PNG, "image/png");

    const again = await h.repo.finalizeScreenshotUpload("owner", "trade-1", screenshotId!);
    assert.ok(again.ok);
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 1);
  });

  it("does not finalise beneath a Trade deleted while the image is decoded", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "racing.png",
    });
    assert.ok(reserved.ok);

    const prefix = `users/owner/trades/trade-1/screenshots/${reserved.screenshotId}`;
    h.objects.set(`${prefix}/original.png`, { bytes: PNG, contentType: "image/png" });
    h.deleteTradeAfterNextOwnershipRead();

    await assert.rejects(
      h.repo.finalizeScreenshotUpload("owner", "trade-1", reserved.screenshotId),
      /trade not found/i,
    );
    assert.equal(h.objects.size, 0);
    assert.equal(h.docs.has(prefix), false);
  });

  it("keeps an ambiguous finalisation retryable after a Firestore failure", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "retry.png",
    });
    assert.ok(reserved.ok);

    const prefix = `users/owner/trades/trade-1/screenshots/${reserved.screenshotId}`;
    h.objects.set(`${prefix}/original.png`, { bytes: PNG, contentType: "image/png" });
    h.failNextTransaction();

    await assert.rejects(
      h.repo.finalizeScreenshotUpload("owner", "trade-1", reserved.screenshotId),
      /could not record/i,
    );
    assert.equal(h.docs.get(prefix)?.status, "pending");
    assert.ok(h.objects.has(`${prefix}/original.png`));

    const retried = await h.repo.finalizeScreenshotUpload(
      "owner",
      "trade-1",
      reserved.screenshotId,
    );
    assert.ok(retried.ok);
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 1);
  });

  it("refuses to finalise a reservation nothing was uploaded to", async () => {
    const h = harness();
    const reserved = await h.repo.reserveScreenshotUpload("owner", "trade-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "never-sent.png",
    });
    assert.ok(reserved.ok);

    const finalized = await h.repo.finalizeScreenshotUpload(
      "owner",
      "trade-1",
      reserved.screenshotId,
    );
    assert.ok(!finalized.ok);
    assert.equal(finalized.refusal.reason, "empty");
    assert.equal((await h.repo.listScreenshots("owner", "trade-1")).length, 0);
  });
});

function screenshots_ttl(): number {
  return 15 * 60 * 1000;
}
