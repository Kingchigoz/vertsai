import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as room from "../lib/coach-room.ts";

/*
 * The real conversation repository, run against an in-memory stand-in for the Admin SDK:
 * documents, single-field ordered lists and transactions. No credentials, no database.
 */
type Data = Record<string, unknown>;

function harness() {
  const store = new Map<string, Data>();
  const queries: { path: string; orderBy: string | null; select: string[] | null }[] = [];
  let auto = 0;

  function snapshot(path: string) {
    const data = store.get(path);
    return {
      id: path.split("/").at(-1)!,
      exists: data !== undefined,
      data: () => (data ? structuredClone(data) : undefined),
      get: (field: string) => data?.[field],
    };
  }

  type State = { orderBy: [string, "asc" | "desc"] | null; limit: number | null; select: string[] | null; where: [string, unknown][] };
  const field = (data: Data | undefined, path: string) => path.split(".").reduce<unknown>((value, key) => (value as Data | undefined)?.[key], data);
  function query(path: string, state: State) {
    const api = {
      where: (fieldPath: string, op: string, value: unknown) => {
        assert.equal(op, "==", "equality only: anything else would need a composite index");
        return query(path, { ...state, where: [...state.where, [fieldPath, value]] });
      },
      select: (...fields: string[]) => query(path, { ...state, select: fields }),
      orderBy: (field: string, direction: "asc" | "desc" = "asc") => query(path, { ...state, orderBy: [field, direction] }),
      limit: (n: number) => query(path, { ...state, limit: n }),
      get: async () => {
        queries.push({ path, orderBy: state.orderBy?.[0] ?? null, select: state.select });
        const prefix = `${path}/`;
        let docs = [...store.keys()]
          .filter((key) => key.startsWith(prefix) && !key.slice(prefix.length).includes("/"))
          .filter((key) => state.where.every(([f, v]) => field(store.get(key), f) === v))
          .map(snapshot);
        if (state.orderBy) {
          const [field, direction] = state.orderBy;
          docs.sort((a, b) => String(a.get(field)).localeCompare(String(b.get(field))) * (direction === "desc" ? -1 : 1));
        }
        if (state.limit !== null) docs = docs.slice(0, state.limit);
        if (state.select) {
          const fields = state.select;
          docs = docs.map((doc) => ({ ...doc, data: () => Object.fromEntries(fields.map((f) => [f, doc.get(f)])) }));
        }
        return { docs };
      },
    };
    return api;
  }

  function doc(path: string) {
    return {
      path,
      id: path.split("/").at(-1)!,
      collection: (name: string) => collection(`${path}/${name}`),
      get: async () => snapshot(path),
      set: async (data: Data, options?: { merge?: boolean }) => {
        store.set(path, options?.merge ? { ...store.get(path), ...structuredClone(data) } : structuredClone(data));
      },
      update: async (data: Data) => {
        assert.ok(store.has(path), `update of missing ${path}`);
        store.set(path, { ...store.get(path), ...structuredClone(data) });
      },
      delete: async () => void store.delete(path),
    };
  }

  function collection(path: string) {
    return {
      ...query(path, { orderBy: null, limit: null, select: null, where: [] }),
      doc: (id?: string) => doc(`${path}/${id ?? `auto${++auto}`}`),
    };
  }

  const db = {
    collection,
    runTransaction: async <T,>(fn: (t: unknown) => Promise<T>) => {
      const writes: (() => Promise<void>)[] = [];
      const transaction = {
        get: (target: { get: () => Promise<unknown> }) => target.get(),
        set: (ref: ReturnType<typeof doc>, data: Data, options?: { merge?: boolean }) => writes.push(() => ref.set(data, options)),
        update: (ref: ReturnType<typeof doc>, data: Data) => writes.push(() => ref.update(data)),
      };
      const result = await fn(transaction);
      for (const write of writes) await write();
      return result;
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": { randomUUID: () => `uuid${++auto}` },
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/coach-room": room,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/coach-conversations.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    Date,
    Error,
    console,
  });
  return { repo: exports as typeof import("../lib/firestore/coach-conversations.ts"), store, queries };
}

const question = { id: "q1", role: "coach" as const, origin: "written" as const, text: "What were you seeing?", at: "2026-10-05T00:00:00.000Z" };

describe("coaching conversations", () => {
  it("live beneath the trader's own uid, one document each, messages inside", async () => {
    const h = harness();
    const id = await h.repo.createConversation("owner", {
      coachId: "female",
      subject: { kind: "trade", tradeId: "t1" },
      title: "GRML short, Tue 29 Sep",
      facts: { headline: "GRML short", sections: [], gaps: [] },
      messages: [question],
    });
    assert.deepEqual([...h.store.keys()], [`users/owner/coachConversations/${id}`]);
    const stored = h.store.get(`users/owner/coachConversations/${id}`)!;
    assert.equal(stored.messageCount, 1);
    assert.equal(stored.preview, "What were you seeing?");
    assert.equal(typeof stored.factsAt, "string", "dated when Vertsai computed the facts");
    assert.equal((await h.repo.getConversation("owner", id))?.messages[0].origin, "written");
    assert.equal(await h.repo.getConversation("someone-else", id), null);
  });

  it("refuses ids that could leave the trader's own documents", async () => {
    const h = harness();
    assert.equal(await h.repo.getConversation("owner", "../other/coachConversations/x"), null);
    await assert.rejects(h.repo.listConversations("a/b"));
  });

  it("adds messages only to the conversation the caller last saw", async () => {
    const h = harness();
    const id = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "open" }, title: "Hi", facts: null, messages: [] });
    const reply = h.repo.newMessage("trader", "trader", "First");
    const after = await h.repo.appendMessages("owner", id, 0, [reply]);
    assert.equal(after.messages.length, 1);
    await assert.rejects(h.repo.appendMessages("owner", id, 0, [h.repo.newMessage("trader", "trader", "Stale")]), (error: Error) => error.constructor.name === "ConversationChangedError");
    assert.equal(h.store.get(`users/owner/coachConversations/${id}`)!.messageCount, 1);
  });

  it("finds the conversation already had about a trade, day or week, and only that one", async () => {
    const h = harness();
    const trade = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "trade", tradeId: "t1" }, title: "T", facts: null, messages: [] });
    await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "trade", tradeId: "t2" }, title: "U", facts: null, messages: [] });
    const day = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "day", accountId: "a", tradingDay: "2026-09-21" }, title: "D", facts: null, messages: [] });
    assert.equal(await h.repo.findConversation("owner", { kind: "trade", tradeId: "t1" }), trade);
    assert.equal(await h.repo.findConversation("owner", { kind: "trade", tradeId: "t3" }), null);
    assert.equal(await h.repo.findConversation("owner", { kind: "day", accountId: "a", tradingDay: "2026-09-21" }), day);
    assert.equal(await h.repo.findConversation("owner", { kind: "day", accountId: "b", tradingDay: "2026-09-21" }), null);
    assert.equal(await h.repo.findConversation("someone-else", { kind: "trade", tradeId: "t1" }), null);
    assert.equal(await h.repo.findConversation("owner", { kind: "prepare" }), null, "each session ahead is its own conversation");
  });

  it("lists the history newest first, by one field and without the messages", async () => {
    const h = harness();
    const a = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "open" }, title: "First", facts: null, messages: [] });
    await new Promise((r) => setTimeout(r, 5));
    await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "prepare" }, title: "Second", facts: null, messages: [] });
    await new Promise((r) => setTimeout(r, 5));
    await h.repo.appendMessages("owner", a, 0, [h.repo.newMessage("trader", "trader", "Back to this")]);
    const list = await h.repo.listConversations("owner");
    assert.deepEqual(list.map((c) => c.title), ["First", "Second"]);
    assert.equal(list[0].preview, "Back to this");
    const listed = h.queries.at(-1)!;
    assert.equal(listed.orderBy, "updatedAt");
    assert.ok(listed.select && !listed.select.includes("messages"), "the messages are not read for the list");
  });
});

describe("commitments", () => {
  it("hold at most three active at once", async () => {
    const h = harness();
    for (const text of ["One", "Two", "Three"]) await h.repo.createCommitment("owner", text, null);
    await assert.rejects(h.repo.createCommitment("owner", "Four", null), (error: Error) => error.constructor.name === "CommitmentLimitError");
    const [first] = await h.repo.listActiveCommitments("owner");
    assert.equal(await h.repo.setCommitmentStatus("owner", first.id, "kept"), true);
    assert.equal(await h.repo.setCommitmentStatus("owner", first.id, "released"), false, "a settled commitment stays settled");
    await h.repo.createCommitment("owner", "Four", "conv1");
    assert.deepEqual((await h.repo.listActiveCommitments("owner")).map((c) => c.text).sort(), ["Four", "One", "Three", "Two"].filter((t) => t !== first.text).sort());
  });
});

describe("the daily reply count", () => {
  it("counts the model's replies per trader per day", async () => {
    const h = harness();
    assert.equal(await h.repo.repliesToday("owner"), 0);
    await h.repo.countReply("owner");
    await h.repo.countReply("owner");
    assert.equal(await h.repo.repliesToday("owner"), 2);
    assert.ok([...h.store.keys()].every((key) => /^users\/owner\/coachUsage\/\d{4}-\d{2}-\d{2}$/.test(key)));
  });
});
