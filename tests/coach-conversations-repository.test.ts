import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as model from "../lib/coach-model.ts";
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
    "@/lib/coach-model": model,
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
const wide: room.AccountScope = { kind: "trader-wide", accounts: [], total: 0 };
const max50: room.AccountScope = { kind: "account", basis: "trade", account: { id: "acc1", name: "MAX50" } };

describe("coaching conversations", () => {
  it("live beneath the trader's own uid, one document each, messages inside", async () => {
    const h = harness();
    const id = await h.repo.createConversation("owner", {
      coachId: "female",
      subject: { kind: "trade", tradeId: "t1" },
      title: "GRML short, Tue 29 Sep",
      facts: { headline: "GRML short", sections: [], gaps: [] },
      accountScope: max50,
      messages: [question],
    });
    assert.deepEqual([...h.store.keys()], [`users/owner/coachConversations/${id}`]);
    const stored = h.store.get(`users/owner/coachConversations/${id}`)!;
    assert.equal(stored.messageCount, 1);
    assert.equal(stored.preview, "What were you seeing?");
    assert.equal(typeof stored.factsAt, "string", "dated when Vertsai computed the facts");
    assert.equal((await h.repo.getConversation("owner", id))?.messages[0].origin, "written");
    assert.deepEqual((await h.repo.getConversation("owner", id))?.accountScope, max50, "the account it is about is stored with it and read back as it was");
    const started = await h.repo.getConversation("owner", id);
    assert.equal(started?.finance, null, "no Finance is read or stored when a conversation starts");
    assert.equal(started?.financeAccountId, null);
    await h.repo.setConversationFinance("owner", id, { finance: { headline: "Vertsai Finance", sections: [], gaps: ["No Finance records are kept for MAX50."] }, financeAccountId: "acc1", financeAt: "2026-10-07T00:00:00.000Z", financeAsk: null });
    const after = await h.repo.getConversation("owner", id);
    assert.deepEqual([after?.financeAccountId, after?.finance?.gaps, after?.messages.length], ["acc1", ["No Finance records are kept for MAX50."], 1], "Finance is added for one account without touching the messages");
    assert.equal(await h.repo.getConversation("someone-else", id), null);
  });

  it("refuses ids that could leave the trader's own documents", async () => {
    const h = harness();
    assert.equal(await h.repo.getConversation("owner", "../other/coachConversations/x"), null);
    await assert.rejects(h.repo.listConversations("a/b"));
  });

  it("adds messages only to the conversation the caller last saw", async () => {
    const h = harness();
    const id = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "open" }, title: "Hi", facts: null, accountScope: wide, messages: [] });
    const reply = h.repo.newMessage("trader", "trader", "First");
    const after = await h.repo.appendMessages("owner", id, 0, [reply]);
    assert.equal(after.messages.length, 1);
    await assert.rejects(h.repo.appendMessages("owner", id, 0, [h.repo.newMessage("trader", "trader", "Stale")]), (error: Error) => error.constructor.name === "ConversationChangedError");
    assert.equal(h.store.get(`users/owner/coachConversations/${id}`)!.messageCount, 1);
  });

  it("finds the conversation already had about a trade, day or week, and only that one", async () => {
    const h = harness();
    const trade = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "trade", tradeId: "t1" }, title: "T", facts: null, accountScope: wide, messages: [] });
    await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "trade", tradeId: "t2" }, title: "U", facts: null, accountScope: wide, messages: [] });
    const day = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "day", accountId: "a", tradingDay: "2026-09-21" }, title: "D", facts: null, accountScope: wide, messages: [] });
    assert.equal(await h.repo.findConversation("owner", { kind: "trade", tradeId: "t1" }), trade);
    assert.equal(await h.repo.findConversation("owner", { kind: "trade", tradeId: "t3" }), null);
    assert.equal(await h.repo.findConversation("owner", { kind: "day", accountId: "a", tradingDay: "2026-09-21" }), day);
    assert.equal(await h.repo.findConversation("owner", { kind: "day", accountId: "b", tradingDay: "2026-09-21" }), null);
    assert.equal(await h.repo.findConversation("someone-else", { kind: "trade", tradeId: "t1" }), null);
    assert.equal(await h.repo.findConversation("owner", { kind: "prepare" }), null, "each session ahead is its own conversation");
  });

  it("lists the history newest first, by one field and without the messages", async () => {
    const h = harness();
    const a = await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "open" }, title: "First", facts: null, accountScope: wide, messages: [] });
    await new Promise((r) => setTimeout(r, 5));
    await h.repo.createConversation("owner", { coachId: "male", subject: { kind: "prepare" }, title: "Second", facts: null, accountScope: wide, messages: [] });
    await new Promise((r) => setTimeout(r, 5));
    await h.repo.appendMessages("owner", a, 0, [h.repo.newMessage("trader", "trader", "Back to this")]);
    const list = await h.repo.listConversations("owner");
    assert.deepEqual(Array.from(list, (c) => c.title), ["First", "Second"]);
    assert.equal(list[0].preview, "Back to this");
    const listed = h.queries.at(-1)!;
    assert.equal(listed.orderBy, "updatedAt");
    assert.ok(listed.select && !listed.select.includes("messages"), "the messages are not read for the list");
  });
});

describe("pinned conversations", () => {
  const open = (h: ReturnType<typeof harness>, title: string, uid = "owner") =>
    h.repo.createConversation(uid, { coachId: "male", subject: { kind: "open" }, title, facts: null, accountScope: wide, messages: [] });
  const tick = () => new Promise((r) => setTimeout(r, 3));
  const stored = (h: ReturnType<typeof harness>, id: string, uid = "owner") => h.store.get(`users/${uid}/coachConversations/${id}`)!;

  it("pin to the head of the history, in the order pinned, and change nothing else about the conversation", async () => {
    const h = harness();
    const a = await open(h, "A");
    await tick();
    const b = await open(h, "B");
    await tick();
    const c = await open(h, "C");
    const before = structuredClone(stored(h, a));
    assert.equal(await h.repo.setConversationPinned("owner", a, true), "pinned");
    await tick();
    assert.equal(await h.repo.setConversationPinned("owner", b, true), "pinned");
    assert.deepEqual(Array.from(await h.repo.listConversations("owner"), (x) => x.title), ["A", "B", "C"], "pins first, oldest pin on top");
    const after = stored(h, a);
    assert.equal(after.pinned, true);
    assert.equal(typeof after.pinnedAt, "string");
    for (const field of ["updatedAt", "messages", "messageCount", "preview", "facts", "factsAt", "coachId", "subject", "title"]) {
      assert.deepEqual(after[field], before[field], `${field} is untouched by a pin`);
    }
    assert.equal(await h.repo.setConversationPinned("owner", a, true), "pinned", "pinning twice is still one pin");
    assert.equal((await h.repo.getConversation("owner", c))?.pinnedAt, null);
  });

  it("hold at most three: a fourth is refused, never swapped in, until one is unpinned", async () => {
    const h = harness();
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three", "Four"]) {
      ids.push(await open(h, title));
      await tick();
    }
    for (const id of ids.slice(0, 3)) assert.equal(await h.repo.setConversationPinned("owner", id, true), "pinned");
    assert.equal(await h.repo.setConversationPinned("owner", ids[3], true), "limit");
    assert.equal(stored(h, ids[3]).pinned, undefined, "the fourth is not pinned");
    assert.deepEqual(ids.slice(0, 3).map((id) => stored(h, id).pinned), [true, true, true], "and none of the three was replaced");

    assert.equal(await h.repo.setConversationPinned("owner", ids[1], false), "unpinned");
    assert.equal(stored(h, ids[1]).pinned, false);
    assert.equal(stored(h, ids[1]).pinnedAt, null);
    assert.equal(await h.repo.setConversationPinned("owner", ids[3], true), "pinned", "room again once one is unpinned");
    const list = await h.repo.listConversations("owner");
    assert.deepEqual(Array.from(list.filter((x) => x.pinnedAt), (x) => x.title), ["One", "Three", "Four"]);
    assert.deepEqual(Array.from(list.filter((x) => !x.pinnedAt), (x) => x.title), ["Two"]);
  });

  it("an unpinned conversation goes back to its place by activity", async () => {
    const h = harness();
    const older = await open(h, "Older");
    await tick();
    await open(h, "Newer");
    await h.repo.setConversationPinned("owner", older, true);
    assert.deepEqual(Array.from(await h.repo.listConversations("owner"), (x) => x.title), ["Older", "Newer"]);
    await h.repo.setConversationPinned("owner", older, false);
    assert.deepEqual(Array.from(await h.repo.listConversations("owner"), (x) => x.title), ["Newer", "Older"]);
  });

  it("stay pinned as new messages and replies arrive", async () => {
    const h = harness();
    const id = await open(h, "Pinned");
    await h.repo.setConversationPinned("owner", id, true);
    const pinnedAt = stored(h, id).pinnedAt;
    await h.repo.appendMessages("owner", id, 0, [h.repo.newMessage("trader", "trader", "Still here")]);
    const reservation = await h.repo.reserveReply("owner", id, null);
    assert.equal(reservation.kind, "reserved");
    if (reservation.kind === "reserved") await h.repo.completeReply("owner", id, reservation.attempt.id, "A reply");
    assert.equal(stored(h, id).pinned, true);
    assert.equal(stored(h, id).pinnedAt, pinnedAt);
    assert.equal((await h.repo.getConversation("owner", id))?.messages.length, 2);
  });

  it("go with the conversation when it is deleted, leaving nothing stale", async () => {
    const h = harness();
    const ids: string[] = [];
    for (const title of ["One", "Two", "Three", "Four"]) ids.push(await open(h, title));
    for (const id of ids.slice(0, 3)) await h.repo.setConversationPinned("owner", id, true);
    await h.repo.deleteConversation("owner", ids[0]);
    assert.ok(!(await h.repo.listConversations("owner")).some((x) => x.id === ids[0]));
    assert.equal(await h.repo.setConversationPinned("owner", ids[3], true), "pinned", "the deleted pin no longer counts");
    assert.equal(await h.repo.setConversationPinned("owner", ids[0], false), "missing");
  });

  it("are the trader's own: another uid cannot pin or unpin them", async () => {
    const h = harness();
    const id = await open(h, "Mine");
    assert.equal(await h.repo.setConversationPinned("someone-else", id, true), "missing");
    assert.equal(stored(h, id).pinned, undefined);
    await h.repo.setConversationPinned("owner", id, true);
    assert.equal(await h.repo.setConversationPinned("someone-else", id, false), "missing");
    assert.equal(stored(h, id).pinned, true);
    assert.equal(await h.repo.setConversationPinned("owner", "../someone-else/coachConversations/x", true), "missing");
    assert.ok(![...h.store.keys()].some((key) => key.startsWith("users/someone-else/coachConversations")));
    assert.equal((await h.repo.listConversations("someone-else")).length, 0);
  });

  it("head the history even when older than everything the recent list reads", async () => {
    const h = harness();
    const old = await open(h, "Old but pinned");
    await h.repo.setConversationPinned("owner", old, true);
    for (let i = 0; i < h.repo.CONVERSATION_LIST_LIMIT + 2; i++) {
      await tick();
      await open(h, `Recent ${i}`);
    }
    const list = await h.repo.listConversations("owner");
    assert.equal(list[0].title, "Old but pinned");
    assert.equal(list.filter((x) => x.id === old).length, 1, "listed once");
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
    /* COACH-CAP-001: the day is America/Edmonton's, under the "mt-" namespace (old UTC-date documents are ignored). */
    assert.ok([...h.store.keys()].every((key) => /^users\/owner\/coachUsage\/mt-\d{4}-\d{2}-\d{2}$/.test(key)));
  });
});
