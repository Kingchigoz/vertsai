import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";
import sharp from "sharp";

import * as playbook from "../lib/trading/playbook.ts";
import * as screenshots from "../lib/trading/screenshots.ts";

/**
 * A setup's examples, running over the real shared image pipeline.
 *
 * The point of these is that Playbook did not get its own upload system. The engine
 * beneath is the one Trades uses — same validation, same signed-URL reservation, same
 * cleanup — and what is tested here is that it lands in the right place, carries the
 * fields Playbook owns, and cannot reach across to another trader or to a trade.
 */
function harness(setups: string[] = ["setup-1"]) {
  const docs = new Map<string, Record<string, unknown>>();
  const objects = new Map<string, { bytes: Buffer; contentType: string }>();

  for (const id of setups) docs.set(`users/owner/setups/${id}`, { name: "Main Pattern" });
  docs.set("users/intruder/setups/foreign-setup", { name: "Theirs" });
  // A trade with a screenshot, to prove the two never reach each other.
  docs.set("users/owner/trades/trade-1", { symbol: "NVDA" });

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

  function collectionRef(path: string, filters: Array<[string, unknown]> = [], maximum = Infinity) {
    return {
      path,
      doc: (id: string) => docRef(`${path}/${id}`),
      where: (field: string, _op: string, value: unknown) => collectionRef(path, [...filters, [field, value]], maximum),
      limit: (value: number) => collectionRef(path, filters, value),
      count: () => ({ get: async () => ({ data: () => ({ count: childrenOf(path).length }) }) }),
      get: async () => {
        const rows = childrenOf(path).filter(([, data]) => filters.every(([field, value]) => data[field] === value)).slice(0, maximum);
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
      get: async () => snapshot(path, docs.get(path)),
      set: async (data: Record<string, unknown>) => void docs.set(path, structuredClone(data)),
      update: async (data: Record<string, unknown>) =>
        void docs.set(path, { ...structuredClone(docs.get(path) ?? {}), ...structuredClone(data) }),
      delete: async () => void docs.delete(path),
    };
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
      const writes: (() => void)[] = [];
      const transaction = {
        get: async (target: { get: () => Promise<unknown> }) => target.get(),
        create: (ref: { path: string }, data: Record<string, unknown>) =>
          writes.push(() => void docs.set(ref.path, structuredClone(data))),
        set: (ref: { path: string }, data: Record<string, unknown>) =>
          writes.push(() => void docs.set(ref.path, structuredClone(data))),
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
      save: async (bytes: Buffer, opts: { contentType: string }) =>
        void objects.set(path, { bytes: Buffer.from(bytes), contentType: opts.contentType }),
      exists: async () => [objects.has(path)],
      getMetadata: async () => [{ size: String(objects.get(path)?.bytes.byteLength ?? 0) }],
      download: async () => {
        throw new Error("legacy File.download must not be used");
      },
      delete: async () => void objects.delete(path),
      getSignedUrl: async (opts: { action: string }) => [
        `https://storage.example/${encodeURIComponent(path)}?action=${opts.action}`,
      ],
    }),
    deleteFiles: async ({ prefix }: { prefix: string }) => {
      for (const key of [...objects.keys()]) if (key.startsWith(prefix)) objects.delete(key);
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": crypto,
    sharp: { __esModule: true, default: sharp },
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/firestore/storage": {
      getAdminBucket: () => bucket,
      readStorageObject: async (file: { name: string }) =>
        objects.get(file.name)?.bytes ?? Buffer.alloc(0),
    },
    "@/lib/trading/screenshots": screenshots,
    "@/lib/trading/playbook": playbook,
  };

  function load(name: string): unknown {
    if (name in modules) return modules[name];
    assert.ok(
      ["@/lib/firestore/screenshots", "@/lib/firestore/setup-examples"].includes(name),
      `unexpected dependency ${name}`,
    );
    const exports = {};
    modules[name] = exports;
    const source = readFileSync(new URL(`../${name.slice(2)}.ts`, import.meta.url), "utf8");
    const { outputText } = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    });
    runInNewContext(outputText, {
      exports,
      require: load,
      console: { error: () => {} },
      Buffer,
      Date,
      Number,
      URL,
    });
    return exports;
  }

  return {
    examples: load("@/lib/firestore/setup-examples") as typeof import("../lib/firestore/setup-examples.ts"),
    screenshots: load("@/lib/firestore/screenshots") as typeof import("../lib/firestore/screenshots.ts"),
    docs,
    objects,
  };
}

let PNG: Buffer;

before(async () => {
  PNG = await sharp({
    create: { width: 900, height: 600, channels: 3, background: { r: 8, g: 20, b: 20 } },
  })
    .png()
    .toBuffer();
});

/** Reserve, PUT to the signed URL, finalise — the whole journey. */
async function upload(
  h: ReturnType<typeof harness>,
  options: {
    setupId?: string;
    uid?: string;
    classification?: string;
    caption?: string;
    bytes?: Buffer;
  } = {},
) {
  const uid = options.uid ?? "owner";
  const setupId = options.setupId ?? "setup-1";
  const bytes = options.bytes ?? PNG;

  const reserved = await h.examples.reserveSetupExampleUpload(uid, setupId, {
    declaredType: "image/png",
    byteSize: bytes.byteLength,
    filename: "chart.png",
    classification: options.classification ?? "textbook",
    caption: options.caption ?? "",
  });
  if (!reserved.ok) return { reserved, finalized: null, id: null };

  h.objects.set(
    `users/${uid}/setups/${setupId}/examples/${reserved.screenshotId}/original.png`,
    { bytes, contentType: "image/png" },
  );

  const finalized = await h.examples.finalizeSetupExampleUpload(uid, setupId, reserved.screenshotId);
  return { reserved, finalized, id: reserved.screenshotId };
}

describe("adding an example to a setup", () => {
  it("stores it beneath the setup, not the trade", async () => {
    const h = harness();
    const { id } = await upload(h);

    const prefix = `users/owner/setups/setup-1/examples/${id}/`;
    for (const key of h.objects.keys()) assert.ok(key.startsWith(prefix), key);
    assert.ok(h.docs.has(`users/owner/setups/setup-1/examples/${id}`));
  });

  it("keeps the original untouched and writes a preview beside it", async () => {
    const h = harness();
    const { id } = await upload(h);

    const original = h.objects.get(`users/owner/setups/setup-1/examples/${id}/original.png`);
    const preview = h.objects.get(`users/owner/setups/setup-1/examples/${id}/preview.webp`);

    assert.ok(original);
    assert.equal(Buffer.compare(original.bytes, PNG), 0);
    assert.equal(preview?.contentType, "image/webp");
  });

  it("carries the classification and caption Playbook owns", async () => {
    const h = harness();
    await upload(h, { classification: "valid-didnt-work", caption: "  Buyers reclaimed.  " });

    const [example] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(example.classification, "valid-didnt-work");
    assert.equal(example.caption, "Buyers reclaimed.");
  });

  it("measures the image with a decoder rather than trusting the caller", async () => {
    const h = harness();
    await upload(h);
    const [example] = await h.examples.listSetupExamples("owner", "setup-1");

    assert.equal(example.width, 900);
    assert.equal(example.height, 600);
    assert.equal(example.byteSize, PNG.byteLength);
  });

  it("falls back to the neutral label rather than refusing an unknown one", async () => {
    const h = harness();
    await upload(h, { classification: "excellent" });

    const [example] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(example.classification, "textbook");
  });

  it("holds four examples in order with independent labels and captions", async () => {
    const h = harness();
    await upload(h, { caption: "first", classification: "textbook" });
    await upload(h, { caption: "second", classification: "valid-didnt-work" });
    await upload(h, { caption: "third", classification: "textbook" });
    await upload(h, { caption: "fourth", classification: "valid-didnt-work" });

    const examples = await h.examples.listSetupExamples("owner", "setup-1");
    assert.deepEqual(examples.map((e) => e.caption), ["first", "second", "third", "fourth"]);
    assert.deepEqual(
      examples.map((e) => e.classification),
      ["textbook", "valid-didnt-work", "textbook", "valid-didnt-work"],
    );
    assert.deepEqual(examples.map((e) => e.position), [0, 1, 2, 3]);

    await h.examples.deleteSetupExample("owner", "setup-1", examples[1].id);
    const remaining = await h.examples.listSetupExamples("owner", "setup-1");
    assert.deepEqual(remaining.map((e) => e.caption), ["first", "third", "fourth"]);
  });

  /* The shared engine's validation, reached through Playbook's door. */
  it("refuses something that is not an image, and leaves nothing behind", async () => {
    const h = harness();
    const { finalized } = await upload(h, { bytes: Buffer.from("#!/bin/sh\necho no\n") });

    assert.ok(finalized && !finalized.ok);
    assert.equal(h.objects.size, 0);
    assert.deepEqual(await h.examples.listSetupExamples("owner", "setup-1"), []);
  });

  it("refuses an oversized file before signing anything", async () => {
    const h = harness();
    const reserved = await h.examples.reserveSetupExampleUpload("owner", "setup-1", {
      declaredType: "image/png",
      byteSize: screenshots.MAX_SCREENSHOT_BYTES + 1,
      filename: "huge.png",
      classification: "textbook",
      caption: "",
    });

    assert.ok(!reserved.ok);
    assert.equal(reserved.refusal.reason, "too-large");
    assert.equal(h.objects.size, 0);
  });

  it("caps how many one setup holds", async () => {
    const h = harness();
    for (let i = 0; i < playbook.MAX_EXAMPLES_PER_SETUP; i += 1) {
      const { finalized } = await upload(h);
      assert.ok(finalized?.ok, `upload ${i}`);
    }

    const extra = await h.examples.reserveSetupExampleUpload("owner", "setup-1", {
      declaredType: "image/png",
      byteSize: PNG.byteLength,
      filename: "one-too-many.png",
      classification: "textbook",
      caption: "",
    });
    assert.ok(!extra.ok);
    assert.equal(extra.refusal.reason, "trade-full");
  });
});

describe("ownership", () => {
  it("refuses to attach an example to a setup that is not the caller's", async () => {
    const h = harness();
    await assert.rejects(
      h.examples.reserveSetupExampleUpload("owner", "foreign-setup", {
        declaredType: "image/png",
        byteSize: 100,
        filename: "x.png",
        classification: "textbook",
        caption: "",
      }),
      /setup not found/i,
    );
    assert.equal(h.objects.size, 0);
  });

  it("does not let one trader delete another's example", async () => {
    const h = harness();
    const { id } = await upload(h);

    await assert.rejects(
      h.examples.deleteSetupExample("intruder", "setup-1", id!),
      /setup not found/i,
    );
    assert.equal((await h.examples.listSetupExamples("owner", "setup-1")).length, 1);
  });

  it("does not sign another trader's example", async () => {
    const h = harness();
    const { id } = await upload(h);
    await assert.rejects(
      h.examples.signSetupExample("intruder", "setup-1", id!, "original"),
      /setup not found/i,
    );
  });

  it("refuses ids that could reach outside their own path", async () => {
    const h = harness();
    for (const hostile of ["../..", "a/b", "", "x".repeat(65)]) {
      await assert.rejects(
        h.examples.deleteSetupExample("owner", "setup-1", hostile),
        /unsafe identifier/i,
        hostile,
      );
    }
  });
});

describe("relabelling an example", () => {
  it("changes the classification and caption, and nothing else", async () => {
    const h = harness();
    const { id } = await upload(h, { classification: "textbook", caption: "first thought" });
    const [before] = await h.examples.listSetupExamples("owner", "setup-1");

    const result = await h.examples.updateSetupExample("owner", "setup-1", id!, {
      classification: "valid-didnt-work",
      caption: "Actually it just did not work.",
    });
    assert.ok(result.ok);

    const [after] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(after.classification, "valid-didnt-work");
    assert.equal(after.caption, "Actually it just did not work.");
    // The image itself is untouched.
    assert.equal(after.storagePath, before.storagePath);
    assert.equal(after.byteSize, before.byteSize);
    assert.equal(after.width, before.width);
    assert.equal(h.objects.size, 2);
  });

  it("clears a caption when it is emptied", async () => {
    const h = harness();
    const { id } = await upload(h, { caption: "something" });

    await h.examples.updateSetupExample("owner", "setup-1", id!, {
      classification: "textbook",
      caption: "   ",
    });

    const [example] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(example.caption, null);
  });

  it("refuses a classification it does not know", async () => {
    const h = harness();
    const { id } = await upload(h);

    const result = await h.examples.updateSetupExample("owner", "setup-1", id!, {
      classification: "brilliant",
      caption: "",
    });
    assert.equal(result.ok, false);
  });

  it("refuses a caption past its limit", async () => {
    const h = harness();
    const { id } = await upload(h);

    const result = await h.examples.updateSetupExample("owner", "setup-1", id!, {
      classification: "textbook",
      caption: "x".repeat(playbook.MAX_EXAMPLE_CAPTION + 1),
    });
    assert.equal(result.ok, false);
  });
});

describe("removing examples", () => {
  it("takes the record, the original and the preview", async () => {
    const h = harness();
    const { id } = await upload(h);
    assert.equal(h.objects.size, 2);

    await h.examples.deleteSetupExample("owner", "setup-1", id!);

    assert.equal(h.objects.size, 0);
    assert.deepEqual(await h.examples.listSetupExamples("owner", "setup-1"), []);
  });

  it("leaves the setup's other examples alone", async () => {
    const h = harness();
    const first = await upload(h, { caption: "keep" });
    await upload(h, { caption: "drop" });

    await h.examples.deleteSetupExample("owner", "setup-1", first.id!);

    const left = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(left.length, 1);
    assert.equal(left[0].caption, "drop");
    assert.equal(h.objects.size, 2);
  });

  it("purges every example when the setup is deleted", async () => {
    const h = harness();
    await upload(h);
    await upload(h);
    assert.equal(h.objects.size, 4);

    const result = await h.examples.purgeSetupExamples("owner", "setup-1");

    assert.equal(result.removed, 2);
    assert.equal(result.orphanedPrefix, null);
    assert.equal(h.objects.size, 0);
  });

  it("leaves another setup's examples untouched", async () => {
    const h = harness(["setup-1", "setup-2"]);
    await upload(h, { setupId: "setup-1" });
    await upload(h, { setupId: "setup-2" });

    await h.examples.purgeSetupExamples("owner", "setup-1");

    assert.deepEqual(await h.examples.listSetupExamples("owner", "setup-1"), []);
    assert.equal((await h.examples.listSetupExamples("owner", "setup-2")).length, 1);
  });

  /*
   * The two galleries share an engine but never a path. Purging a setup must not reach
   * a trade's screenshots, and the prefixes are what guarantee it.
   */
  it("cannot reach a trade's screenshots", async () => {
    const h = harness();
    await upload(h);
    h.objects.set("users/owner/trades/trade-1/screenshots/s1/original.png", {
      bytes: PNG,
      contentType: "image/png",
    });

    await h.examples.purgeSetupExamples("owner", "setup-1");

    assert.ok(h.objects.has("users/owner/trades/trade-1/screenshots/s1/original.png"));
  });
});

describe("signed access", () => {
  it("keeps missing previews visible through a placeholder and never signs the original", async () => {
    const h = harness();
    const { id } = await upload(h);
    const record = h.docs.get(`users/owner/setups/setup-1/examples/${id}`)!;
    record.previewPath = null;
    const examples = await h.examples.listSetupExamples("owner", "setup-1");
    const previews = await h.examples.signSetupExamplePreviews(examples);
    assert.equal(previews.has(id!), true, "the existing Playbook route retains this evidence");
    assert.ok(previews.get(id!)?.startsWith("data:image/svg+xml,"));
    assert.match(decodeURIComponent(previews.get(id!)!), /Preview unavailable/);
    assert.equal(previews.get(id!)?.includes("original.png"), false);
  });
  it("signs previews for the gallery and the original on request", async () => {
    const h = harness();
    const { id } = await upload(h);

    const examples = await h.examples.listSetupExamples("owner", "setup-1");
    const previews = await h.examples.signSetupExamplePreviews(examples);

    assert.ok(previews.get(id!)?.includes("preview.webp"));
    const original = await h.examples.signSetupExample("owner", "setup-1", id!, "original");
    assert.ok(original?.includes("original.png"));
  });

  it("never signs a gallery with the originals", async () => {
    const h = harness();
    await upload(h);
    const examples = await h.examples.listSetupExamples("owner", "setup-1");

    for (const url of (await h.examples.signSetupExamplePreviews(examples)).values()) {
      assert.equal(url.includes("original"), false);
    }
  });
});


describe("what a setup shows for itself in the list", () => {
  it("counts its examples and picks a cover", async () => {
    const h = harness();
    await upload(h, { classification: "valid-didnt-work", caption: "lost" });
    await upload(h, { classification: "textbook", caption: "textbook" });

    const summaries = await h.examples.summariseSetupExamples("owner", ["setup-1"]);
    const summary = summaries.get("setup-1");

    assert.equal(summary?.count, 2);
    assert.equal(summary?.cover?.caption, "textbook");
  });

  it("uses a losing example as the cover when that is all there is", async () => {
    const h = harness();
    await upload(h, { classification: "valid-didnt-work", caption: "only one" });

    const summary = (await h.examples.summariseSetupExamples("owner", ["setup-1"])).get("setup-1");
    assert.equal(summary?.count, 1);
    assert.equal(summary?.cover?.caption, "only one");
  });

  /* A setup with no charts keeps the card it always had. */
  it("reports no cover for a setup with no examples", async () => {
    const h = harness();
    const summary = (await h.examples.summariseSetupExamples("owner", ["setup-1"])).get("setup-1");

    assert.equal(summary?.count, 0);
    assert.equal(summary?.cover, null);
  });

  it("summarises several setups without mixing them up", async () => {
    const h = harness(["setup-1", "setup-2"]);
    await upload(h, { setupId: "setup-1", caption: "one" });
    await upload(h, { setupId: "setup-2", caption: "two" });
    await upload(h, { setupId: "setup-2", caption: "three" });

    const summaries = await h.examples.summariseSetupExamples("owner", ["setup-1", "setup-2"]);
    assert.equal(summaries.get("setup-1")?.count, 1);
    assert.equal(summaries.get("setup-2")?.count, 2);
    assert.equal(summaries.get("setup-1")?.cover?.caption, "one");
  });

  it("never reaches another trader's setup", async () => {
    const h = harness();
    await upload(h);

    const summaries = await h.examples.summariseSetupExamples("intruder", ["setup-1"]);
    // The setup is not the intruder's, so it summarises to nothing rather than leaking.
    assert.equal(summaries.get("setup-1")?.count, 0);
    assert.equal(summaries.get("setup-1")?.cover, null);
  });

  it("signs only the covers, not the whole gallery", async () => {
    const h = harness();
    await upload(h);
    await upload(h);

    const summary = (await h.examples.summariseSetupExamples("owner", ["setup-1"])).get("setup-1");
    const urls = await h.examples.signSetupExamplePreviews([summary!.cover!]);

    assert.equal(urls.size, 1);
    assert.ok(urls.get(summary!.cover!.id)?.includes("preview.webp"));
  });
});


describe("relabelling from the card", () => {
  /*
   * The behaviour the card's toggle depends on: the label changes on the record that
   * already exists, and the image is not involved.
   */
  it("changes the label without touching the image", async () => {
    const h = harness();
    const { id } = await upload(h, { classification: "textbook" });
    const objectsBefore = new Map(h.objects);

    await h.examples.updateSetupExample("owner", "setup-1", id!, {
      classification: "valid-didnt-work",
      caption: "",
    });

    const [example] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(example.classification, "valid-didnt-work");
    assert.equal(h.objects.size, objectsBefore.size);
    for (const [key, value] of objectsBefore) {
      assert.equal(Buffer.compare(h.objects.get(key)!.bytes, value.bytes), 0, key);
    }
  });

  it("carries the caption through a relabel rather than clearing it", async () => {
    const h = harness();
    const { id } = await upload(h, { caption: "Perfect confirmation." });

    await h.examples.updateSetupExample("owner", "setup-1", id!, {
      classification: "valid-didnt-work",
      caption: "Perfect confirmation.",
    });

    const [example] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(example.caption, "Perfect confirmation.");
  });

  it("labels each screenshot independently", async () => {
    const h = harness();
    const first = await upload(h, { caption: "one" });
    await upload(h, { caption: "two" });

    await h.examples.updateSetupExample("owner", "setup-1", first.id!, {
      classification: "valid-didnt-work",
      caption: "one",
    });

    const examples = await h.examples.listSetupExamples("owner", "setup-1");
    assert.deepEqual(
      examples.map((e) => [e.caption, e.classification]),
      [
        ["one", "valid-didnt-work"],
        ["two", "textbook"],
      ],
    );
  });

  it("keeps a new upload at textbook until it is relabelled", async () => {
    const h = harness();
    await upload(h);

    const [example] = await h.examples.listSetupExamples("owner", "setup-1");
    assert.equal(example.classification, "textbook");
  });
});
