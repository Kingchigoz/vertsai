import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";

import ts from "typescript";

interface FakeResponse {
  ok: boolean;
  status: number;
  headers: { get: (name: string) => string | null };
  body: { cancel: () => Promise<void> } | null;
  arrayBuffer: () => Promise<ArrayBuffer>;
}

function response(
  bytes: Buffer,
  options: { status?: number; contentLength?: string | null; onCancel?: () => void } = {},
): FakeResponse {
  const status = options.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name) =>
        name.toLowerCase() === "content-length"
          ? (options.contentLength ?? String(bytes.byteLength))
          : null,
    },
    body: {
      cancel: async () => {
        options.onCancel?.();
      },
    },
    arrayBuffer: async () =>
      bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
  };
}

function loadReader(fetchImpl: (url: string) => Promise<FakeResponse>) {
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/storage.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });

  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      if (name === "server-only") return {};
      if (name === "node:crypto") return crypto;
      if (name === "firebase-admin/storage") return { getStorage: () => assert.fail("unused") };
      if (name === "@/lib/auth/admin") return { getAdminApp: () => assert.fail("unused") };
      assert.fail(`unexpected dependency ${name}`);
    },
    fetch: fetchImpl,
    Buffer,
    Date,
    Number,
    RegExp,
    Error,
  });

  return exports as typeof import("../lib/firestore/storage.ts");
}

function fileHarness() {
  const generations: unknown[] = [];
  let signed = 0;
  const bucket = {
    file: (name: string, options?: { generation?: unknown }) => {
      generations.push(options?.generation);
      return {
        name,
        bucket,
        getSignedUrl: async () => {
          signed += 1;
          return ["https://storage.example/immutable-object"];
        },
      };
    },
  };
  const file = { name: "users/owner/setups/setup/examples/example/original.png", bucket };
  return { file, generations, signedCount: () => signed };
}

describe("the server-side object reader", () => {
  it("pins the read to one object generation and verifies its bytes", async () => {
    const bytes = Buffer.from("a complete image body");
    const h = fileHarness();
    let calls = 0;
    const reader = loadReader(async () => {
      calls += 1;
      return response(bytes);
    });

    const result = await reader.readStorageObject(h.file as never, {
      generation: "1700000000000001",
      expectedBytes: bytes.byteLength,
      expectedMd5: crypto.createHash("md5").update(bytes).digest("base64"),
    });

    assert.equal(Buffer.compare(result, bytes), 0);
    assert.deepEqual(h.generations, ["1700000000000001"]);
    assert.equal(h.signedCount(), 1);
    assert.equal(calls, 1);
  });

  it("retries transient failures with fresh responses and one reusable signed URL", async () => {
    const bytes = Buffer.from("eventually complete");
    const h = fileHarness();
    let calls = 0;
    const reader = loadReader(async () => {
      calls += 1;
      if (calls === 1) throw new Error("connection reset");
      if (calls === 2) return response(Buffer.alloc(0), { status: 503 });
      return response(bytes);
    });

    const result = await reader.readStorageObject(h.file as never, {
      generation: "2",
      expectedBytes: bytes.byteLength,
    });

    assert.equal(Buffer.compare(result, bytes), 0);
    assert.equal(calls, 3);
    assert.equal(h.signedCount(), 1);
  });

  it("cancels a non-retryable response and fails immediately", async () => {
    const h = fileHarness();
    let calls = 0;
    let cancelled = 0;
    const reader = loadReader(async () => {
      calls += 1;
      return response(Buffer.alloc(0), { status: 404, onCancel: () => (cancelled += 1) });
    });

    await assert.rejects(
      reader.readStorageObject(h.file as never, { generation: "3", expectedBytes: 10 }),
      /returned 404/i,
    );
    assert.equal(calls, 1);
    assert.equal(cancelled, 1);
  });

  it("cancels a response whose body read fails before retrying", async () => {
    const bytes = Buffer.from("complete after retry");
    const h = fileHarness();
    let calls = 0;
    let cancelled = 0;
    const reader = loadReader(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          ...response(Buffer.from("partial"), { contentLength: String(bytes.byteLength) }),
          body: { cancel: async () => void (cancelled += 1) },
          arrayBuffer: async () => {
            throw new Error("stream interrupted");
          },
        };
      }
      return response(bytes);
    });

    const result = await reader.readStorageObject(h.file as never, {
      generation: "4",
      expectedBytes: bytes.byteLength,
    });

    assert.equal(Buffer.compare(result, bytes), 0);
    assert.equal(calls, 2);
    assert.equal(cancelled, 1);
  });

  it("rejects a malformed generation before signing or reading", async () => {
    const h = fileHarness();
    const reader = loadReader(async () => assert.fail("must not fetch"));

    await assert.rejects(
      reader.readStorageObject(h.file as never, { generation: "latest", expectedBytes: 10 }),
      /invalid object generation/i,
    );
    assert.equal(h.signedCount(), 0);
  });
});
