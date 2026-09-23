import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as calendarEntries from "../lib/trading/calendar-entries.ts";
import * as markets from "../lib/trading/markets.ts";
import * as executions from "../lib/trading/executions.ts";
import * as tradingDay from "../lib/trading/trading-day.ts";

type Data = Record<string, unknown>;

function harness(seed: Record<string, Data> = {}) {
  const store = new Map(Object.entries(seed).map(([path, data]) => [path, structuredClone(data)]));
  const queryLimits: number[] = [];

  function ref(
    path: string,
    filters: unknown[][] = [],
    ordering: [string, "asc" | "desc"] | null = null,
    maximum: number | null = null,
  ) {
    return {
      path,
      collection: (name: string) => ref(`${path}/${name}`),
      doc: (id: string) => ref(`${path}/${id}`),
      where: (...filter: unknown[]) => ref(path, [...filters, filter], ordering, maximum),
      orderBy: (field: string, direction: "asc" | "desc") => ref(path, filters, [field, direction], maximum),
      limit: (value: number) => {
        queryLimits.push(value);
        return ref(path, filters, ordering, value);
      },
      set: async (data: Data) => store.set(path, structuredClone(data)),
      /* Firestore's update() merges named fields and leaves the rest of the document. */
      update: async (data: Data) => {
        const current = store.get(path);
        if (current === undefined) throw new Error(`no document to update at ${path}`);
        store.set(path, structuredClone({ ...current, ...data }));
      },
      delete: async () => store.delete(path),
      get: async () => {
        const direct = store.get(path);
        const matches = [...store.entries()]
          .filter(([key, data]) => {
            if (!key.startsWith(`${path}/`) || key.slice(path.length + 1).includes("/")) return false;
            return filters.every(([field, operator, expected]) => {
              const held = data[String(field)];
              if (operator === ">=") return typeof held === "string" && held >= String(expected);
              if (operator === "<=") return typeof held === "string" && held <= String(expected);
              return held === expected;
            });
          })
          .sort(([, a], [, b]) => {
            if (!ordering) return 0;
            const [field, direction] = ordering;
            const left = String(a[field]);
            const right = String(b[field]);
            const compared = left === right ? 0 : left < right ? -1 : 1;
            return direction === "asc" ? compared : -compared;
          })
          .slice(0, maximum ?? undefined);
        const snapshot = (key: string, data: Data | undefined) => ({
          id: key.split("/").at(-1)!,
          exists: data !== undefined,
          data: () => data && structuredClone(data),
        });
        return {
          ...snapshot(path, direct),
          docs: matches.map(([key, data]) => snapshot(key, data)),
        };
      },
    };
  }

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": { randomUUID: () => "generated-id" },
    "@/lib/firestore/admin": { getAdminDb: () => ({ collection: (name: string) => ref(name) }) },
    "@/lib/firestore/accounts": {
      /*
       * This trader owns two accounts. Both being owned is the point: a cross-account test
       * that used an unowned id would only re-prove ownership, never the account boundary.
       */
      getAccount: async (uid: string, accountId: string) =>
        uid === "owner" && (accountId === "account-1" || accountId === "account-2")
          ? { id: accountId }
          : null,
    },
    "@/lib/firestore/trades": {
      /*
       * Mirrors getTrade(): resolves only this trader's own trades, and refuses a
       * malformed one by throwing exactly as the real repository does.
       */
      getTrade: async (uid: string, tradeId: string) => {
        if (uid !== "owner") return null;
        if (tradeId === "trade-malformed") throw new Error("malformed trade document");
        if (tradeId === "trade-1") return { id: "trade-1", accountId: "account-1" };
        if (tradeId === "trade-2") return { id: "trade-2", accountId: "account-2" };
        return null;
      },
    },
    "@/lib/trading/calendar-entries": calendarEntries,
    "@/lib/trading/markets": markets,
    "@/lib/trading/executions": executions,
    "@/lib/trading/trading-day": tradingDay,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/calendar.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      if (name in modules) return modules[name];
      throw new Error(`Unexpected module: ${name}`);
    },
  });

  return {
    repo: exports as typeof import("../lib/firestore/calendar.ts"),
    store,
    queryLimits,
  };
}

const validEvent = {
  accountId: "account-1",
  date: "2026-03-04",
  time: null,
  title: "Desk review",
  category: "personal" as const,
  market: null,
  markets: null,
  description: null,
  link: null,
  tradeIds: [] as string[],
};

/** The editable half of an event — what an edit may send, with no account in it. */
const eventEdit = (over: Data = {}) =>
  ({
    date: validEvent.date,
    time: validEvent.time,
    title: validEvent.title,
    category: validEvent.category,
    market: validEvent.market,
    markets: validEvent.markets,
    description: validEvent.description,
    link: validEvent.link,
    tradeIds: validEvent.tradeIds,
    ...over,
  }) as calendarEntries.EventEdit;

const storedEvent = (over: Data = {}): Data => ({
  ...validEvent,
  createdAt: "2026-03-01T10:00:00.000Z",
  updatedAt: "2026-03-01T10:00:00.000Z",
  ...over,
});

describe("Calendar persistence", () => {
  it("validates direct repository writes and roots them beneath the authenticated uid", async () => {
    const h = harness();
    await h.repo.createEvent("owner", validEvent);
    assert.equal(h.store.has("users/owner/calendarEvents/generated-id"), true);

    await assert.rejects(
      h.repo.createEvent("owner", { ...validEvent, title: "" }),
      /Give the event a name/u,
    );
  });

  it("proves a linked note's account ownership again at the repository boundary", async () => {
    const h = harness();
    await h.repo.createNote("owner", {
      date: "2026-03-04",
      body: "Waited for confirmation.",
      accountId: "account-1",
      eventId: null,
      tradeIds: [],
    });
    assert.equal(h.store.has("users/owner/calendarNotes/generated-id"), true);

    await assert.rejects(
      h.repo.createNote("owner", {
        date: "2026-03-04",
        body: "Not mine.",
        accountId: "account-9",
        eventId: null,
        tradeIds: [],
      }),
      /Choose one of your accounts/u,
    );
  });

  it("reports the entry ceiling instead of silently presenting a complete month", async () => {
    const seed: Record<string, Data> = {};
    for (let index = 0; index <= 500; index += 1) {
      seed[`users/owner/calendarEvents/event-${String(index).padStart(3, "0")}`] = storedEvent();
    }
    const h = harness(seed);
    const page = await h.repo.listEvents("owner", "account-1", "2026-03-01", "2026-03-31");

    assert.equal(page.entries.length, 500);
    assert.equal(page.truncated, true);
    assert.equal(h.queryLimits.at(-1), 501);
  });

  it("fails closed on reversed ranges and malformed stored timestamps", async () => {
    const reversed = harness();
    await assert.rejects(
      reversed.repo.listEvents("owner", "account-1", "2026-03-31", "2026-03-01"),
      /invalid date range/u,
    );

    const malformed = harness({
      "users/owner/calendarEvents/bad": storedEvent({ createdAt: "yesterday" }),
    });
    await assert.rejects(
      malformed.repo.listEvents("owner", "account-1", "2026-03-01", "2026-03-31"),
      /createdAt/u,
    );
  });

  it("cannot delete another user's entry even when its document id is known", async () => {
    const path = "users/stranger/calendarEvents/shared-id";
    const h = harness({ [path]: storedEvent() });
    await h.repo.deleteEvent("owner", "shared-id");
    assert.equal(h.store.has(path), true);
  });
});

/*
 * ─── Editing, deleting, and who is allowed to ──────────────────────────────────────
 *
 * Update and delete are the two operations that can destroy a record, so the questions
 * that matter are the boring ones: does an edit stay the same document, can it reach
 * another trader's document, and does a link survive contact with an id its owner made up.
 */
describe("editing a Calendar entry", () => {
  const seeded = () =>
    harness({
      "users/owner/calendarEvents/event-1": storedEvent(),
      "users/owner/calendarNotes/note-1": {
        date: "2026-03-04",
        body: "Original.",
        accountId: null,
        tradeIds: [],
        createdAt: "2026-03-01T10:00:00.000Z",
        updatedAt: "2026-03-01T10:00:00.000Z",
      },
      "users/other/calendarEvents/event-9": storedEvent({ title: "Someone else's." }),
      "users/other/calendarNotes/note-9": {
        date: "2026-03-04",
        body: "Someone else's.",
        accountId: null,
        tradeIds: [],
        createdAt: "2026-03-01T10:00:00.000Z",
        updatedAt: "2026-03-01T10:00:00.000Z",
      },
    });

  it("edits an event in place, keeping its id and the moment it was written", async () => {
    const h = seeded();
    const changed = await h.repo.updateEvent(
      "owner",
      "event-1",
      eventEdit({ title: "Renamed", date: "2026-03-06" }),
    );

    assert.equal(changed, true);
    const after = h.store.get("users/owner/calendarEvents/event-1") as Data;
    assert.equal(after.title, "Renamed");
    assert.equal(after.date, "2026-03-06");
    assert.equal(after.createdAt, "2026-03-01T10:00:00.000Z", "createdAt is not rewritten");
    assert.notEqual(after.updatedAt, "2026-03-01T10:00:00.000Z", "updatedAt moves on");
    assert.equal(h.store.size, 4, "no second document was minted");
  });

  it("edits a note in place", async () => {
    const h = seeded();
    const changed = await h.repo.updateNote("owner", "note-1", {
      date: "2026-03-04",
      body: "Edited.",
      tradeIds: [],
    });

    assert.equal(changed, true);
    const after = h.store.get("users/owner/calendarNotes/note-1") as Data;
    assert.equal(after.body, "Edited.");
    assert.equal(after.createdAt, "2026-03-01T10:00:00.000Z");
  });

  /*
   * The uid is the first path segment, so another trader's document is simply not
   * addressable from this uid. This asserts the consequence rather than the mechanism.
   */
  it("cannot reach another trader's entry by naming its id", async () => {
    const h = seeded();

    assert.equal(await h.repo.updateEvent("owner", "event-9", eventEdit()), false);
    assert.equal(
      (h.store.get("users/other/calendarEvents/event-9") as Data).title,
      "Someone else's.",
    );

    assert.equal(
      await h.repo.updateNote("owner", "note-9", {
        date: "2026-03-04",
        body: "Hijacked.",
        tradeIds: [],
      }),
      false,
    );
    assert.equal((h.store.get("users/other/calendarNotes/note-9") as Data).body, "Someone else's.");

    await h.repo.deleteEvent("owner", "event-9");
    await h.repo.deleteNote("owner", "note-9");
    assert.equal(h.store.has("users/other/calendarEvents/event-9"), true);
    assert.equal(h.store.has("users/other/calendarNotes/note-9"), true);
  });

  it("reports a missing entry rather than recreating it", async () => {
    const h = seeded();
    assert.equal(await h.repo.updateEvent("owner", "event-gone", eventEdit()), false);
    assert.equal(h.store.has("users/owner/calendarEvents/event-gone"), false);
  });

  it("refuses an unsafe id outright", async () => {
    const h = seeded();
    for (const bad of ["../other/calendarEvents/event-9", "", "a/b"]) {
      await assert.rejects(h.repo.updateEvent("owner", bad, eventEdit()), /Unsafe identifier/u);
      await assert.rejects(h.repo.getEvent("owner", bad), /Unsafe identifier/u);
    }
  });

  it("still refuses invalid content on an edit", async () => {
    const h = seeded();
    await assert.rejects(
      h.repo.updateEvent("owner", "event-1", eventEdit({ title: "" })),
      /Give the event a name/u,
    );
    assert.equal((h.store.get("users/owner/calendarEvents/event-1") as Data).title, "Desk review");
  });

  it("reads one entry back and returns null for one that is not there", async () => {
    const h = seeded();
    assert.equal((await h.repo.getEvent("owner", "event-1"))?.title, "Desk review");
    assert.equal(await h.repo.getEvent("owner", "event-gone"), null);
    assert.equal(await h.repo.getNote("owner", "note-9"), null, "another trader's note is absent");
  });
});

describe("linking a note to real trades", () => {
  const draft = (over: Partial<calendarEntries.NoteDraft> = {}): calendarEntries.NoteDraft => ({
    date: "2026-03-04",
    body: "Hesitated on the first setup.",
    accountId: "account-1",
    eventId: null,
    tradeIds: [],
    ...over,
  });

  /** What an edit sends: the same note, minus the account it may not change. */
  const edit = (over: Partial<calendarEntries.NoteEdit> = {}): calendarEntries.NoteEdit => {
    const note = draft();
    return { date: note.date, body: note.body, tradeIds: note.tradeIds, ...over };
  };

  it("stores a link to a trade the trader owns", async () => {
    const h = harness();
    await h.repo.createNote("owner", draft({ tradeIds: ["trade-1"] }));
    const stored = h.store.get("users/owner/calendarNotes/generated-id") as Data;
    assert.deepEqual(stored.tradeIds, ["trade-1"]);
  });

  /* The whole point of proving ownership by reading: an invented id resolves to nothing. */
  it("refuses a trade id that does not resolve to one of their trades", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.createNote("owner", draft({ tradeIds: ["trade-someone-else"] })),
      /Link only your own trades/u,
    );
    assert.equal(h.store.size, 0);
  });

  /*
   * Both accounts are this trader's own, so this is purely about the account boundary:
   * trade-2 is theirs, and is still refused because it is not this note's account's trade.
   */
  it("refuses a trade belonging to a different account than the note names", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.createNote("owner", draft({ accountId: "account-1", tradeIds: ["trade-2"] })),
      /Link only your own trades/u,
    );

    /* And the mirror image: the same trade is linkable from a note on its own account. */
    await h.repo.createNote("owner", draft({ accountId: "account-2", tradeIds: ["trade-2"] }));
    const stored = h.store.get("users/owner/calendarNotes/generated-id") as Data;
    assert.deepEqual([...(stored.tradeIds as string[])], ["trade-2"]);
  });

  it("treats a malformed trade document as unlinkable rather than crashing", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.createNote("owner", draft({ tradeIds: ["trade-malformed"] })),
      /Link only your own trades/u,
    );
  });

  it("refuses an unsafe trade id", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.createNote("owner", draft({ tradeIds: ["../../trades/x"] })),
      /Link only your own trades/u,
    );
  });

  it("caps how many trades one note may name", async () => {
    const h = harness();
    const many = Array.from({ length: 21 }, (_, i) => `trade-${i}`);
    await assert.rejects(h.repo.createNote("owner", draft({ tradeIds: many })), /at most 20/u);
  });

  it("changes and clears links on edit without touching the trades", async () => {
    const h = harness({
      "users/owner/calendarNotes/note-1": {
        date: "2026-03-04",
        body: "Original.",
        accountId: null,
        tradeIds: ["trade-1"],
        createdAt: "2026-03-01T10:00:00.000Z",
        updatedAt: "2026-03-01T10:00:00.000Z",
      },
    });

    await h.repo.updateNote("owner", "note-1", edit({ tradeIds: ["trade-1"] }));
    assert.deepEqual((h.store.get("users/owner/calendarNotes/note-1") as Data).tradeIds, ["trade-1"]);

    await h.repo.updateNote("owner", "note-1", edit({ tradeIds: [] }));
    assert.deepEqual((h.store.get("users/owner/calendarNotes/note-1") as Data).tradeIds, []);

    /* Deleting the note removes the note. Nothing in trades is addressed at all. */
    await h.repo.deleteNote("owner", "note-1");
    assert.equal([...h.store.keys()].some((key) => key.includes("/trades/")), false);
  });

  /*
   * A trade deleted after a note linked to it leaves a dangling id. Reading the note must
   * still succeed — the link is resolved for display, and a link that no longer resolves
   * is reported there rather than making the note itself unreadable.
   */
  it("reads a note whose linked trade has since been deleted", async () => {
    const h = harness({
      "users/owner/calendarNotes/note-1": {
        date: "2026-03-04",
        body: "Kept.",
        accountId: null,
        tradeIds: ["trade-since-deleted"],
        createdAt: "2026-03-01T10:00:00.000Z",
        updatedAt: "2026-03-01T10:00:00.000Z",
      },
    });

    const note = await h.repo.getNote("owner", "note-1");
    assert.deepEqual([...(note?.tradeIds ?? [])], ["trade-since-deleted"]);
  });

  it("refuses a stored note whose links are not a bounded array of safe ids", async () => {
    for (const tradeIds of ["trade-1", [{}], [""], Array.from({ length: 21 }, () => "trade-1")]) {
      const h = harness({
        "users/owner/calendarNotes/note-1": {
          date: "2026-03-04",
          body: "Kept.",
          accountId: null,
          tradeIds,
          createdAt: "2026-03-01T10:00:00.000Z",
          updatedAt: "2026-03-01T10:00:00.000Z",
        },
      });
      await assert.rejects(h.repo.getNote("owner", "note-1"), /tradeIds/u);
    }
  });

  /* A note written before links existed has no field at all; that is not corruption. */
  it("treats a note stored before links existed as having none", async () => {
    const h = harness({
      "users/owner/calendarNotes/note-1": {
        date: "2026-03-04",
        body: "Older note.",
        accountId: null,
        createdAt: "2026-03-01T10:00:00.000Z",
        updatedAt: "2026-03-01T10:00:00.000Z",
      },
    });
    assert.deepEqual([...((await h.repo.getNote("owner", "note-1"))?.tradeIds ?? [])], []);
  });
});

/*
 * ─── The account boundary ──────────────────────────────────────────────────────────
 *
 * The selected account is the entire context of the Calendar, so an event or note belongs
 * to one account the way a trade does. These are the tests that would fail if that boundary
 * were ever applied in the page instead of in the query: every one of them asserts about
 * what the repository *returns*, never about what a component chooses to render.
 */
describe("Calendar entries belong to one account", () => {
  const storedNote = (over: Data = {}): Data => ({
    date: "2026-03-04",
    body: "Kept.",
    accountId: "account-1",
    tradeIds: [],
    createdAt: "2026-03-01T10:00:00.000Z",
    updatedAt: "2026-03-01T10:00:00.000Z",
    ...over,
  });

  const month = ["2026-03-01", "2026-03-31"] as const;

  it("writes the account a new event was created under", async () => {
    const h = harness();
    await h.repo.createEvent("owner", { ...validEvent, accountId: "account-2" });
    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.equal(stored.accountId, "account-2");
  });

  it("writes the account a new note was created under", async () => {
    const h = harness();
    await h.repo.createNote("owner", {
      date: "2026-03-04",
      body: "Followed the plan.",
      accountId: "account-2",
      eventId: null,
      tradeIds: [],
    });
    const stored = h.store.get("users/owner/calendarNotes/generated-id") as Data;
    assert.equal(stored.accountId, "account-2");
  });

  /* The repository proves the account itself rather than trusting the caller's word. */
  it("refuses an event against an account this trader does not own", async () => {
    const h = harness();
    await assert.rejects(
      h.repo.createEvent("owner", { ...validEvent, accountId: "account-9" }),
      /Choose one of your accounts/u,
    );
    assert.equal(h.store.size, 0);
  });

  it("returns only the selected account's events", async () => {
    const h = harness({
      "users/owner/calendarEvents/a": storedEvent({ accountId: "account-1", title: "Mine" }),
      "users/owner/calendarEvents/b": storedEvent({ accountId: "account-2", title: "Other" }),
    });

    const first = await h.repo.listEvents("owner", "account-1", ...month);
    assert.deepEqual(first.entries.map((entry) => entry.title), ["Mine"]);

    /* Switching account switches the dataset, rather than adding to it. */
    const second = await h.repo.listEvents("owner", "account-2", ...month);
    assert.deepEqual(second.entries.map((entry) => entry.title), ["Other"]);
  });

  it("returns only the selected account's notes", async () => {
    const h = harness({
      "users/owner/calendarNotes/a": storedNote({ accountId: "account-1", body: "Mine." }),
      "users/owner/calendarNotes/b": storedNote({ accountId: "account-2", body: "Other." }),
    });

    const first = await h.repo.listNotes("owner", "account-1", ...month);
    assert.deepEqual(first.entries.map((entry) => entry.body), ["Mine."]);

    const second = await h.repo.listNotes("owner", "account-2", ...month);
    assert.deepEqual(second.entries.map((entry) => entry.body), ["Other."]);
  });

  it("refuses an unsafe account id before a query is built", async () => {
    const h = harness();
    for (const unsafe of ["", "a/b", "../../other"]) {
      await assert.rejects(h.repo.listEvents("owner", unsafe, ...month), /Unsafe identifier/u);
      await assert.rejects(h.repo.listNotes("owner", unsafe, ...month), /Unsafe identifier/u);
    }
  });

  /*
   * ─── Editing never moves a record between accounts ───────────────────────────────
   *
   * The edit types carry no account, so this asserts the consequence at the document: the
   * stored value is untouched by an edit that changes everything else about the record.
   */
  it("keeps an event on its own account through an edit", async () => {
    const h = harness({
      "users/owner/calendarEvents/event-1": storedEvent({ accountId: "account-2" }),
    });

    await h.repo.updateEvent("owner", "event-1", eventEdit({ title: "Renamed" }));

    const after = h.store.get("users/owner/calendarEvents/event-1") as Data;
    assert.equal(after.title, "Renamed");
    assert.equal(after.accountId, "account-2", "the account is not the edit's to change");
  });

  it("keeps a note on its own account through an edit", async () => {
    const h = harness({
      "users/owner/calendarNotes/note-1": storedNote({ accountId: "account-2" }),
    });

    await h.repo.updateNote("owner", "note-1", {
      date: "2026-03-05",
      body: "Edited.",
      tradeIds: [],
    });

    const after = h.store.get("users/owner/calendarNotes/note-1") as Data;
    assert.equal(after.body, "Edited.");
    assert.equal(after.accountId, "account-2");
  });

  /*
   * An edit proves links against the note's *stored* account, not against anything the
   * submission says. So a note on account-2 may link that account's trade, and a note on
   * account-1 may not — whatever arrives in the form.
   */
  it("proves an edit's links against the account the note is already on", async () => {
    const h = harness({
      "users/owner/calendarNotes/note-1": storedNote({ accountId: "account-1" }),
      "users/owner/calendarNotes/note-2": storedNote({ accountId: "account-2" }),
    });

    await assert.rejects(
      h.repo.updateNote("owner", "note-1", {
        date: "2026-03-04",
        body: "Kept.",
        tradeIds: ["trade-2"],
      }),
      /Link only your own trades/u,
    );

    await h.repo.updateNote("owner", "note-2", {
      date: "2026-03-04",
      body: "Kept.",
      tradeIds: ["trade-2"],
    });
    assert.deepEqual(
      [...((h.store.get("users/owner/calendarNotes/note-2") as Data).tradeIds as string[])],
      ["trade-2"],
    );
  });

  /*
   * ─── Records written before any of this existed ──────────────────────────────────
   *
   * They have no account. They must still parse — a page that crashes on an old document
   * is worse than one that omits it — and they must never be adopted by whichever account
   * happens to be selected. Both halves are asserted here.
   */
  it("reads a legacy event that has no account without crashing", async () => {
    const legacy = storedEvent();
    delete legacy.accountId;
    const h = harness({ "users/owner/calendarEvents/old": legacy });

    const event = await h.repo.getEvent("owner", "old");
    assert.equal(event?.accountId, null);
    assert.equal(event?.title, "Desk review");
  });

  it("reads a legacy note stored with a null account without crashing", async () => {
    const h = harness({
      "users/owner/calendarNotes/old": storedNote({ accountId: null }),
    });

    const note = await h.repo.getNote("owner", "old");
    assert.equal(note?.accountId, null);
    assert.equal(note?.body, "Kept.");
  });

  it("leaves unassigned legacy records out of every account's calendar", async () => {
    const legacyEvent = storedEvent({ title: "Before accounts" });
    delete legacyEvent.accountId;

    const h = harness({
      "users/owner/calendarEvents/old": legacyEvent,
      "users/owner/calendarEvents/new": storedEvent({ accountId: "account-1" }),
      "users/owner/calendarNotes/old": storedNote({ accountId: null, body: "Before accounts." }),
      "users/owner/calendarNotes/new": storedNote({ accountId: "account-1" }),
    });

    for (const accountId of ["account-1", "account-2"]) {
      const events = await h.repo.listEvents("owner", accountId, ...month);
      const notes = await h.repo.listNotes("owner", accountId, ...month);
      assert.equal(events.entries.some((entry) => entry.title === "Before accounts"), false);
      assert.equal(notes.entries.some((entry) => entry.body === "Before accounts."), false);
    }
  });

  /* A migration is a separate, deliberate piece of work — an edit is not a migration. */
  it("does not assign an account to a legacy event by editing it", async () => {
    const legacy = storedEvent();
    delete legacy.accountId;
    const h = harness({ "users/owner/calendarEvents/old": legacy });

    await h.repo.updateEvent("owner", "old", eventEdit({ title: "Renamed" }));

    const after = h.store.get("users/owner/calendarEvents/old") as Data;
    assert.equal("accountId" in after, false, "still unassigned, still awaiting a migration");
  });
});

/*
 * ─── Events written before description and link existed ────────────────────────────
 *
 * They have neither field. They must read cleanly — the panel omits those sections — and
 * nothing here writes a null into an old document to tidy it up.
 */
describe("an event stored before it could carry a description or a link", () => {
  it("reads without either field", async () => {
    const legacy = storedEvent();
    delete legacy.description;
    delete legacy.link;
    const h = harness({ "users/owner/calendarEvents/old": legacy });

    const event = await h.repo.getEvent("owner", "old");
    assert.equal(event?.description, null);
    assert.equal(event?.link, null);
    assert.equal(event?.title, "Desk review");
  });

  /* A link that somehow reached storage unsafe never reaches an href. */
  it("refuses to read back a stored link that is not http or https", async () => {
    const h = harness({
      "users/owner/calendarEvents/bad": storedEvent({ link: "javascript:alert(1)" }),
    });
    await assert.rejects(h.repo.getEvent("owner", "bad"), /link/u);
  });

  it("stores both when they are given", async () => {
    const h = harness();
    await h.repo.createEvent("owner", {
      ...validEvent,
      description: "Context for this one.",
      link: "https://example.test/notes",
    });
    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.equal(stored.description, "Context for this one.");
    assert.equal(stored.link, "https://example.test/notes");
  });
});

/*
 * ─── An event and the records that point at it ─────────────────────────────────────
 *
 * Two relationships, both stored as ids and both proved the same way: the referenced
 * document must resolve under this uid, and it must sit on the same account. Two accounts
 * belonging to one person are still two accounts, which is what most of these assert.
 */
describe("linking an event to notes and trades", () => {
  const storedNote = (over: Data = {}): Data => ({
    date: "2026-03-04",
    body: "Kept.",
    accountId: "account-1",
    eventId: null,
    tradeIds: [],
    createdAt: "2026-03-01T10:00:00.000Z",
    updatedAt: "2026-03-01T10:00:00.000Z",
    ...over,
  });

  const seeded = () =>
    harness({
      "users/owner/calendarEvents/event-1": storedEvent({ accountId: "account-1" }),
      "users/owner/calendarEvents/event-b": storedEvent({ accountId: "account-2" }),
      "users/other/calendarEvents/event-9": storedEvent({ accountId: "account-1" }),
    });

  /* ── Note → Event ─────────────────────────────────────────────────────────── */

  it("stores a note against an event of its own account", async () => {
    const h = seeded();
    await h.repo.createNote("owner", {
      date: "2026-03-04",
      body: "Stood aside for the release.",
      accountId: "account-1",
      eventId: "event-1",
      tradeIds: [],
    });

    const stored = h.store.get("users/owner/calendarNotes/generated-id") as Data;
    assert.equal(stored.eventId, "event-1");
    assert.equal(stored.accountId, "account-1");
  });

  it("refuses a note pointing at an event of a different account", async () => {
    const h = seeded();
    await assert.rejects(
      h.repo.createNote("owner", {
        date: "2026-03-04",
        body: "Wrong calendar.",
        accountId: "account-1",
        eventId: "event-b",
        tradeIds: [],
      }),
      /Link only to an event on this account/u,
    );
    assert.equal(h.store.has("users/owner/calendarNotes/generated-id"), false);
  });

  it("refuses a note pointing at another trader's event, and at one that is not there", async () => {
    const h = seeded();
    for (const eventId of ["event-9", "event-missing", "../../other/event"]) {
      await assert.rejects(
        h.repo.createNote("owner", {
          date: "2026-03-04",
          body: "Not mine.",
          accountId: "account-1",
          eventId,
          tradeIds: [],
        }),
        /Link only to an event on this account/u,
      );
    }
  });

  it("keeps a note on its event through an edit", async () => {
    const h = harness({
      "users/owner/calendarNotes/note-1": storedNote({ eventId: "event-1" }),
    });

    await h.repo.updateNote("owner", "note-1", {
      date: "2026-03-05",
      body: "Edited.",
      tradeIds: [],
    });

    const after = h.store.get("users/owner/calendarNotes/note-1") as Data;
    assert.equal(after.body, "Edited.");
    assert.equal(after.eventId, "event-1", "an edit does not move a note between events");
  });

  it("reads a note written before notes could name an event", async () => {
    const legacy = storedNote();
    delete legacy.eventId;
    const h = harness({ "users/owner/calendarNotes/old": legacy });

    const note = await h.repo.getNote("owner", "old");
    assert.equal(note?.eventId, null);
    assert.equal(note?.body, "Kept.");
  });

  /* ── Event → Trade ────────────────────────────────────────────────────────── */

  it("stores trade links on an event of the same account", async () => {
    const h = seeded();
    await h.repo.createEvent("owner", { ...validEvent, tradeIds: ["trade-1"] });
    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.deepEqual([...(stored.tradeIds as string[])], ["trade-1"]);
  });

  /* trade-2 is this trader's own, on account-2 — owned, and still not linkable here. */
  it("refuses a trade belonging to a different account than the event", async () => {
    const h = seeded();
    await assert.rejects(
      h.repo.createEvent("owner", { ...validEvent, tradeIds: ["trade-2"] }),
      /Link only your own trades/u,
    );

    await assert.rejects(
      h.repo.updateEvent("owner", "event-1", eventEdit({ tradeIds: ["trade-2"] })),
      /Link only your own trades/u,
    );
  });

  it("refuses a trade that does not resolve to one of this trader's", async () => {
    const h = seeded();
    await assert.rejects(
      h.repo.createEvent("owner", { ...validEvent, tradeIds: ["trade-someone-else"] }),
      /Link only your own trades/u,
    );
  });

  it("changes and clears an event's trade links on edit", async () => {
    const h = seeded();
    await h.repo.updateEvent("owner", "event-1", eventEdit({ tradeIds: ["trade-1"] }));
    assert.deepEqual(
      [...((h.store.get("users/owner/calendarEvents/event-1") as Data).tradeIds as string[])],
      ["trade-1"],
    );

    await h.repo.updateEvent("owner", "event-1", eventEdit({ tradeIds: [] }));
    assert.deepEqual(
      [...((h.store.get("users/owner/calendarEvents/event-1") as Data).tradeIds as string[])],
      [],
    );

    /* Nothing was written to a trade to record any of this. */
    assert.equal([...h.store.keys()].some((key) => key.includes("/trades/")), false);
  });

  it("caps how many trades one event may name", async () => {
    const h = seeded();
    const many = Array.from({ length: 21 }, (_, i) => `trade-${i}`);
    await assert.rejects(
      h.repo.createEvent("owner", { ...validEvent, tradeIds: many }),
      /at most 20/u,
    );
  });

  it("reads an event written before it could name trades", async () => {
    const legacy = storedEvent({ accountId: "account-1" });
    delete legacy.tradeIds;
    const h = harness({ "users/owner/calendarEvents/old": legacy });

    const event = await h.repo.getEvent("owner", "old");
    assert.deepEqual([...(event?.tradeIds ?? [])], []);
    assert.equal(event?.title, "Desk review");
  });

  /*
   * A trade deleted after an event linked to it leaves an id behind. Reading the event
   * must still succeed — the panel resolves what it can and reports the rest.
   */
  it("reads an event whose linked trade has since been deleted", async () => {
    const h = harness({
      "users/owner/calendarEvents/event-1": storedEvent({
        accountId: "account-1",
        tradeIds: ["trade-since-deleted"],
      }),
    });

    const event = await h.repo.getEvent("owner", "event-1");
    assert.deepEqual([...(event?.tradeIds ?? [])], ["trade-since-deleted"]);
  });

  it("refuses a stored link list that is not a bounded array of safe ids", async () => {
    for (const tradeIds of ["trade-1", [{}], [""], Array.from({ length: 21 }, () => "trade-1")]) {
      const h = harness({
        "users/owner/calendarEvents/event-1": storedEvent({ accountId: "account-1", tradeIds }),
      });
      await assert.rejects(h.repo.getEvent("owner", "event-1"), /tradeIds/u);
    }
  });
});

/*
 * ─── The note an event used to carry itself ────────────────────────────────────────
 *
 * Events had a free-text `notes` field before a note could name the event it was written
 * about. It is out of the workflow now — nothing writes it and nothing shows it — but the
 * documents that have one are still out there, and they must read, and an edit must leave
 * what they hold exactly where it is.
 */
describe("an event stored with its own legacy note", () => {
  it("reads without complaint", async () => {
    const h = harness({
      "users/owner/calendarEvents/old": storedEvent({ notes: "written before notes moved" }),
    });

    const event = await h.repo.getEvent("owner", "old");
    assert.equal(event?.notes, "written before notes moved");
    assert.equal(event?.title, "Desk review");
  });

  it("keeps it through an edit rather than erasing or rewriting it", async () => {
    const h = harness({
      "users/owner/calendarEvents/old": storedEvent({
        accountId: "account-1",
        notes: "written before notes moved",
      }),
    });

    await h.repo.updateEvent("owner", "old", eventEdit({ title: "Renamed" }));

    const after = h.store.get("users/owner/calendarEvents/old") as Data;
    assert.equal(after.title, "Renamed");
    assert.equal(after.notes, "written before notes moved", "an edit does not touch it");
  });

  /* A new event has no such field at all — there is nothing in the draft to write. */
  it("is never created on a new event", async () => {
    const h = harness();
    await h.repo.createEvent("owner", { ...validEvent, tradeIds: [] });

    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.equal("notes" in stored, false);
    assert.equal(stored.description, null, "description is the field that survived");
  });
});

/*
 * ─── The ranking an event used to carry ────────────────────────────────────────────
 *
 * Importance is out of the product, but documents written while it existed still hold one.
 * They must read, an edit must leave the value alone, and a new event must be valid
 * without one — which is the part that would break loudly if parsing still required it.
 */
describe("an event stored with a legacy importance", () => {
  it("reads it back rather than refusing the document", async () => {
    const h = harness({
      "users/owner/calendarEvents/old": storedEvent({ importance: "high" }),
    });

    const event = await h.repo.getEvent("owner", "old");
    assert.equal(event?.importance, "high");
    assert.equal(event?.title, "Desk review");
  });

  it("still refuses a stored value that was never one of the three", async () => {
    const h = harness({
      "users/owner/calendarEvents/bad": storedEvent({ importance: "critical" }),
    });
    await assert.rejects(h.repo.getEvent("owner", "bad"), /importance/u);
  });

  it("leaves it untouched through an edit", async () => {
    const h = harness({
      "users/owner/calendarEvents/old": storedEvent({
        accountId: "account-1",
        importance: "medium",
      }),
    });

    await h.repo.updateEvent("owner", "old", eventEdit({ title: "Renamed" }));

    const after = h.store.get("users/owner/calendarEvents/old") as Data;
    assert.equal(after.title, "Renamed");
    assert.equal(after.importance, "medium");
  });

  it("creates a new event without one, and reads it as absent", async () => {
    const h = harness();
    await h.repo.createEvent("owner", { ...validEvent, tradeIds: [] });

    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.equal("importance" in stored, false);
    assert.equal((await h.repo.getEvent("owner", "generated-id"))?.importance, null);
  });
});

/*
 * ─── The asset class an event is about ─────────────────────────────────────────────
 *
 * Structured, from the product's own registry, and separate from the free text beside it.
 * Absent on everything written before the field, which must read rather than refuse.
 */
describe("an event's market", () => {
  it("stores one of the product's markets", async () => {
    const h = harness();
    await h.repo.createEvent("owner", { ...validEvent, market: "futures", tradeIds: [] });

    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.equal(stored.market, "futures");
  });

  it("reads an event written before the field as having none", async () => {
    const legacy = storedEvent();
    delete legacy.market;
    const h = harness({ "users/owner/calendarEvents/old": legacy });

    assert.equal((await h.repo.getEvent("owner", "old"))?.market, null);
  });

  /* Free text never becomes a market: a stored "trh" is not one of the six. */
  it("refuses a stored value the registry never issued", async () => {
    const h = harness({
      "users/owner/calendarEvents/bad": storedEvent({ market: "trh" }),
    });
    await assert.rejects(h.repo.getEvent("owner", "bad"), /market/u);
  });

  it("changes and clears it on an edit", async () => {
    const h = harness({
      "users/owner/calendarEvents/e": storedEvent({ accountId: "account-1", market: "stocks" }),
    });

    await h.repo.updateEvent("owner", "e", eventEdit({ market: "crypto" }));
    assert.equal((h.store.get("users/owner/calendarEvents/e") as Data).market, "crypto");

    await h.repo.updateEvent("owner", "e", eventEdit({ market: null }));
    assert.equal((h.store.get("users/owner/calendarEvents/e") as Data).market, null);
  });

  /* The free-text field is untouched by any of this. */
  it("keeps market and the free-text symbols apart", async () => {
    const h = harness();
    await h.repo.createEvent("owner", {
      ...validEvent,
      market: "options",
      markets: "SPY, QQQ",
      tradeIds: [],
    });

    const stored = h.store.get("users/owner/calendarEvents/generated-id") as Data;
    assert.equal(stored.market, "options");
    assert.equal(stored.markets, "SPY, QQQ");
  });
});
