import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";
import * as crypto from "node:crypto";

import * as markets from "../lib/trading/markets.ts";
import * as playbook from "../lib/trading/playbook.ts";
import * as executions from "../lib/trading/executions.ts";

/**
 * The setup repository, running for real against a stubbed Firestore.
 *
 * What is exercised is the actual ownership model — every path rooted at a uid — the
 * actual revision handling, and the actual rule-identity rules. Only the Admin SDK
 * boundary is replaced, so no real project or trader's data is touched.
 */
type Store = Map<string, Record<string, unknown>>;

function harness(seed: Record<string, Record<string, unknown>> = {}) {
  const docs: Store = new Map(Object.entries(seed));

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

  function collectionRef(path: string, filters: unknown[][] = []) {
    return {
      path,
      doc: (id = `generated-${docs.size + 1}`) => docRef(`${path}/${id}`),
      where: (...filter: unknown[]) => collectionRef(path, [...filters, filter]),
      limit: () => collectionRef(path, filters),
      get: async () => {
        const fieldValue = (data: Record<string, unknown>, field: string) =>
          field.split(".").reduce<unknown>(
            (value, key) =>
              typeof value === "object" && value !== null
                ? (value as Record<string, unknown>)[key]
                : undefined,
            data,
          );
        const rows = childrenOf(path).filter(([, data]) =>
          filters.every(([field, , value]) => fieldValue(data, String(field)) === value),
        );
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
      delete: async () => void docs.delete(path),
    };
  }

  const db = {
    collection: (name: string) => collectionRef(name),
    recursiveDelete: async (target: { path: string }) => {
      for (const path of [...docs.keys()]) {
        if (path === target.path || path.startsWith(`${target.path}/`)) docs.delete(path);
      }
    },
    runTransaction: async (callback: (transaction: unknown) => Promise<unknown>) => {
      const writes: (() => void)[] = [];
      const transaction = {
        get: async (target: { get: () => Promise<unknown> }) => target.get(),
        set: (ref: { path: string }, data: Record<string, unknown>) =>
          writes.push(() => void docs.set(ref.path, structuredClone(data))),
        update: (ref: { path: string }, data: Record<string, unknown>) =>
          writes.push(() =>
            void docs.set(ref.path, { ...structuredClone(docs.get(ref.path) ?? {}), ...structuredClone(data) }),
          ),
        delete: (ref: { path: string }) => writes.push(() => void docs.delete(ref.path)),
      };
      const result = await callback(transaction);
      for (const apply of writes) apply();
      return result;
    },
  };

  const modules: Record<string, unknown> = {
    "server-only": {},
    "node:crypto": crypto,
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/trading/markets": markets,
    "@/lib/trading/playbook": playbook,
    "@/lib/trading/executions": executions,
  };

  const source = readFileSync(new URL("../lib/firestore/setups.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected dependency ${name}`);
      return modules[name];
    },
    console: { error: () => {} },
  });

  return { repo: exports as typeof import("../lib/firestore/setups.ts"), docs };
}

const draft = (overrides: Partial<playbook.SetupDraft> = {}): playbook.SetupDraft => ({
  name: "Main Pattern",
  market: "stocks",
  direction: "short",
  description: null,
  rules: {
    ...playbook.emptyRules(),
    conditions: [
      { id: "", text: "Extended move" },
      { id: "", text: "Weakness at resistance" },
    ],
    entry: [{ id: "", text: "Wait for confirmation" }],
  },
  ...overrides,
});

const stored = (id: string, overrides: Record<string, unknown> = {}) => ({
  revision: 1,
  name: "Stored Setup",
  market: "stocks",
  direction: "long",
  description: null,
  status: "active",
  rules: { conditions: [{ id: "r1", text: "A condition" }] },
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  archivedAt: null,
  ...overrides,
  __id: id,
});

describe("creating a setup", () => {
  it("stores it beneath its owner", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    assert.ok([...h.docs.keys()].some((key) => key === `users/owner/setups/${id}`));
  });

  it("starts active, at revision one", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const setup = await h.repo.getSetup("owner", id);

    assert.equal(setup?.status, "active");
    assert.equal(setup?.revision, 1);
    assert.equal(setup?.archivedAt, null);
  });

  /* A rule with no id is new, and the repository is what names it. */
  it("gives every rule a durable identity", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const setup = await h.repo.getSetup("owner", id);

    const ids = setup!.rules.conditions.map((rule) => rule.id);
    assert.equal(ids.length, 2);
    for (const ruleId of ids) assert.equal(playbook.isRuleId(ruleId), true);
    assert.equal(new Set(ids).size, 2);
  });

  it("keeps each rule separate and in order", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const setup = await h.repo.getSetup("owner", id);

    assert.deepEqual(
      setup!.rules.conditions.map((rule) => rule.text),
      ["Extended move", "Weakness at resistance"],
    );
    assert.equal(setup!.rules.entry.length, 1);
    assert.equal(setup!.rules.exit.length, 0);
  });

  it("never issues the same rule id twice, across sections", async () => {
    const h = harness();
    const id = await h.repo.createSetup(
      "owner",
      draft({
        rules: {
          ...playbook.emptyRules(),
          conditions: [{ id: "shared", text: "one" }],
          entry: [{ id: "shared", text: "two" }],
        },
      }),
    );

    const setup = await h.repo.getSetup("owner", id);
    assert.notEqual(setup!.rules.conditions[0].id, setup!.rules.entry[0].id);
  });
});

describe("reading setups", () => {
  it("returns nothing for a setup that is not the caller's", async () => {
    const h = harness({ "users/other/setups/theirs": stored("theirs") });
    assert.equal(await h.repo.getSetup("owner", "theirs"), null);
  });

  it("returns nothing for an id that could not be one", async () => {
    const h = harness();
    for (const id of ["../../etc", "a/b", "", "x".repeat(65)]) {
      assert.equal(await h.repo.getSetup("owner", id), null, id);
    }
  });

  it("lists only the caller's own", async () => {
    const h = harness({
      "users/owner/setups/mine": stored("mine"),
      "users/other/setups/theirs": stored("theirs"),
    });

    const setups = await h.repo.listSetups("owner");
    assert.deepEqual(setups.map((setup) => setup.id), ["mine"]);
  });

  it("filters by status without hiding the rest from the other view", async () => {
    const h = harness({
      "users/owner/setups/a": stored("a", { status: "active" }),
      "users/owner/setups/b": stored("b", { status: "archived", archivedAt: "2026-02-01T00:00:00.000Z" }),
    });

    assert.deepEqual((await h.repo.listSetups("owner", { status: "active" })).map((s) => s.id), ["a"]);
    assert.deepEqual((await h.repo.listSetups("owner", { status: "archived" })).map((s) => s.id), ["b"]);
    assert.equal((await h.repo.listSetups("owner")).length, 2);
  });

  it("is empty for a trader who has written nothing", async () => {
    const h = harness();
    assert.deepEqual(await h.repo.listSetups("owner"), []);
  });

  it("refuses a stored document that disagrees with itself", async () => {
    for (const broken of [
      { market: "gold" },
      { direction: "sideways" },
      { status: "deleted" },
      { revision: 0 },
      { name: "" },
      { rules: { conditions: [{ text: "no id" }] } },
      { rules: { conditions: [{ id: "r1", text: "  " }] } },
    ]) {
      const h = harness({ "users/owner/setups/s": stored("s", broken) });
      await assert.rejects(h.repo.getSetup("owner", "s"), /invalid or missing field/i, JSON.stringify(broken));
    }
  });
});

describe("editing a setup", () => {
  it("keeps the same setup, one revision on", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const before = await h.repo.getSetup("owner", id);

    await h.repo.updateSetup("owner", id, draft({ name: "Renamed" }), before!.revision);
    const after = await h.repo.getSetup("owner", id);

    assert.equal(after!.id, id);
    assert.equal(after!.name, "Renamed");
    assert.equal(after!.revision, before!.revision + 1);
    assert.equal(after!.createdAt, before!.createdAt);
    // One setup, not two.
    assert.equal((await h.repo.listSetups("owner")).length, 1);
  });

  /* Rewording is not replacing: the id a trade will point at must survive an edit. */
  it("keeps a rule's identity when its wording changes", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const before = await h.repo.getSetup("owner", id);
    const ruleId = before!.rules.conditions[0].id;

    await h.repo.updateSetup(
      "owner",
      id,
      draft({
        rules: {
          ...playbook.emptyRules(),
          conditions: [{ id: ruleId, text: "Extended move, clarified" }],
        },
      }),
      before!.revision,
    );

    const after = await h.repo.getSetup("owner", id);
    assert.equal(after!.rules.conditions[0].id, ruleId);
    assert.equal(after!.rules.conditions[0].text, "Extended move, clarified");
  });

  it("names a rule added during an edit", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const before = await h.repo.getSetup("owner", id);

    await h.repo.updateSetup(
      "owner",
      id,
      draft({
        rules: {
          ...playbook.emptyRules(),
          conditions: [
            { id: before!.rules.conditions[0].id, text: "Extended move" },
            { id: "", text: "Failed reclaim" },
          ],
        },
      }),
      before!.revision,
    );

    const after = await h.repo.getSetup("owner", id);
    assert.equal(playbook.isRuleId(after!.rules.conditions[1].id), true);
    assert.notEqual(after!.rules.conditions[1].id, after!.rules.conditions[0].id);
  });

  it("stores a reorder as the new order", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const before = await h.repo.getSetup("owner", id);
    const [first, second] = before!.rules.conditions;

    await h.repo.updateSetup(
      "owner",
      id,
      draft({ rules: { ...playbook.emptyRules(), conditions: [second, first] } }),
      before!.revision,
    );

    const after = await h.repo.getSetup("owner", id);
    assert.deepEqual(after!.rules.conditions.map((r) => r.id), [second.id, first.id]);
  });

  it("stores a removal", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const before = await h.repo.getSetup("owner", id);

    await h.repo.updateSetup(
      "owner",
      id,
      draft({ rules: { ...playbook.emptyRules(), conditions: [before!.rules.conditions[0]] } }),
      before!.revision,
    );

    assert.equal((await h.repo.getSetup("owner", id))!.rules.conditions.length, 1);
  });

  /* A second tab must not silently overwrite work it never saw. */
  it("refuses a save built on a stale revision", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    await h.repo.updateSetup("owner", id, draft({ name: "First" }), 1);
    await assert.rejects(
      h.repo.updateSetup("owner", id, draft({ name: "Second" }), 1),
      /changed since it was read/i,
    );

    assert.equal((await h.repo.getSetup("owner", id))!.name, "First");
  });

  it("refuses a revision that is not one", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    for (const revision of [0, -1, 1.5, Number.NaN]) {
      await assert.rejects(h.repo.updateSetup("owner", id, draft(), revision), /revision/i);
    }
  });

  it("refuses a setup that is not the caller's", async () => {
    const h = harness({ "users/other/setups/theirs": stored("theirs") });
    await assert.rejects(h.repo.updateSetup("owner", "theirs", draft(), 1), /not found/i);
    // And theirs is untouched.
    assert.equal((h.docs.get("users/other/setups/theirs") as { name: string }).name, "Stored Setup");
  });

  it("refuses an unsafe id before it reaches a path", async () => {
    const h = harness();
    await assert.rejects(h.repo.updateSetup("owner", "../../etc", draft(), 1), /unsafe identifier/i);
  });

  /* Retiring a setup is its own act, never something an edit form does by omission. */
  it("cannot change status", async () => {
    const h = harness({ "users/owner/setups/s": stored("s", { status: "archived", archivedAt: "2026-02-01T00:00:00.000Z" }) });
    await h.repo.updateSetup("owner", "s", draft(), 1);

    const after = await h.repo.getSetup("owner", "s");
    assert.equal(after!.status, "archived");
    assert.equal(after!.archivedAt, "2026-02-01T00:00:00.000Z");
  });
});

describe("archiving", () => {
  it("retires a setup without destroying any of it", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    await h.repo.setSetupStatus("owner", id, "archived");
    const archived = await h.repo.getSetup("owner", id);

    assert.equal(archived!.status, "archived");
    assert.ok(archived!.archivedAt);
    // Everything it held is still there.
    assert.equal(archived!.rules.conditions.length, 2);
    assert.equal(archived!.name, "Main Pattern");
  });

  it("brings one back, and clears the date", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    await h.repo.setSetupStatus("owner", id, "archived");
    await h.repo.setSetupStatus("owner", id, "active");

    const restored = await h.repo.getSetup("owner", id);
    assert.equal(restored!.status, "active");
    assert.equal(restored!.archivedAt, null);
  });

  it("moves the revision, so an open form cannot save over it", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    await h.repo.setSetupStatus("owner", id, "archived");
    assert.equal((await h.repo.getSetup("owner", id))!.revision, 2);
  });

  it("does nothing when it is already in that state", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    await h.repo.setSetupStatus("owner", id, "active");
    assert.equal((await h.repo.getSetup("owner", id))!.revision, 1);
  });

  it("refuses another trader's setup", async () => {
    const h = harness({ "users/other/setups/theirs": stored("theirs") });
    await assert.rejects(h.repo.setSetupStatus("owner", "theirs", "archived"), /not found/i);
    assert.equal((h.docs.get("users/other/setups/theirs") as { status: string }).status, "active");
  });
});

describe("permanent deletion", () => {
  it("removes the setup", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());

    await h.repo.deleteSetup("owner", id);
    assert.equal(await h.repo.getSetup("owner", id), null);
  });

  it("leaves other setups alone", async () => {
    const h = harness();
    const keep = await h.repo.createSetup("owner", draft({ name: "Keep" }));
    const drop = await h.repo.createSetup("owner", draft({ name: "Drop" }));

    await h.repo.deleteSetup("owner", drop);
    assert.equal((await h.repo.listSetups("owner")).map((s) => s.id).join(), keep);
  });

  it("refuses a setup while one of the owner's trades references it", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    h.docs.set("users/owner/trades/trade-1", {
      setup: { setupId: id, revision: 1, associatedAt: "2026-01-02T00:00:00.000Z" },
    });

    await assert.rejects(
      h.repo.deleteSetup("owner", id),
      (error: Error) => error.constructor.name === "SetupInUseError",
    );
    assert.ok(await h.repo.getSetup("owner", id));
  });

  it("cannot reach another trader's", async () => {
    const h = harness({ "users/other/setups/theirs": stored("theirs") });
    await h.repo.deleteSetup("owner", "theirs");
    assert.ok(h.docs.has("users/other/setups/theirs"));
  });

  it("is harmless for something already gone", async () => {
    const h = harness();
    await assert.doesNotReject(h.repo.deleteSetup("owner", "never-existed"));
  });

  it("can remove the deleted setup's lazy revision snapshots without touching Trades", async () => {
    const h = harness({
      "users/owner/setups/s/revisions/1": { revision: 1 },
      "users/owner/trades/t": { setup: null },
    });

    await h.repo.purgeSetupRevisions("owner", "s");
    assert.equal(h.docs.has("users/owner/setups/s/revisions/1"), false);
    assert.ok(h.docs.has("users/owner/trades/t"));
  });

  it("cannot purge revision history while its setup still exists", async () => {
    const h = harness({
      "users/owner/setups/s": stored("s"),
      "users/owner/setups/s/revisions/1": { revision: 1 },
    });

    await assert.rejects(h.repo.purgeSetupRevisions("owner", "s"), /before purging/);
    assert.ok(h.docs.has("users/owner/setups/s/revisions/1"));
  });
});

/*
 * The Playbook's descriptive fields: additive, forgiving on read, and never part of the
 * definition a trade is bound to.
 */
/* The repository runs in its own VM context, so its objects are compared as plain data. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

describe("the Playbook's descriptive fields", () => {
  const details: playbook.SetupDetails = {
    setupType: "Breakout",
    tradingStyle: "Day Trade",
    timeframes: ["5m", "15m"],
    bestConditions: ["High volume"],
    avoidWhen: ["Choppy"],
    notes: "Works best early.",
  };

  it("reads a setup saved before they existed as empty, not as an error", async () => {
    const h = harness({ "users/owner/setups/old": stored("old") });
    const setup = await h.repo.getSetup("owner", "old");
    assert.deepEqual(plain(setup?.details), playbook.EMPTY_SETUP_DETAILS);
    assert.equal(setup?.favorite, false);
  });

  it("stores them on create and reads them back", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft({ details }));
    const setup = await h.repo.getSetup("owner", id);
    assert.deepEqual(plain(setup?.details), details);
    assert.equal(setup?.favorite, false);
  });

  it("keeps them through an edit that did not send them", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft({ details }));
    await h.repo.updateSetup("owner", id, draft({ name: "Renamed" }), 1);
    assert.deepEqual(plain((await h.repo.getSetup("owner", id))?.details), details);
  });

  it("drops a stored value that no longer fits instead of failing the read", async () => {
    const h = harness({
      "users/owner/setups/s": stored("s", { timeframes: ["7m", "5m"], bestConditions: ["", "  Trending  "], setupType: 12 }),
    });
    const setup = await h.repo.getSetup("owner", "s");
    assert.deepEqual(plain(setup?.details?.timeframes), ["5m"]);
    assert.deepEqual(plain(setup?.details?.bestConditions), ["Trending"]);
    assert.equal(setup?.details?.setupType, null);
  });

  it("stars a setup without moving its revision or its updated time", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const before = await h.repo.getSetup("owner", id);
    await h.repo.setSetupFavorite("owner", id, true);
    const after = await h.repo.getSetup("owner", id);
    assert.equal(after?.favorite, true);
    assert.equal(after?.revision, before?.revision);
    assert.equal(after?.updatedAt, before?.updatedAt);
  });

  it("leaves them out of the definition a trade is frozen against", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft({ details }));
    const setup = (await h.repo.getSetup("owner", id))!;
    const frozen = playbook.freezeSetup(setup, "2026-01-01T00:00:00.000Z") as unknown as Record<string, unknown>;
    for (const field of ["details", "favorite", "setupType", "notes", "timeframes"]) {
      assert.equal(field in frozen, false, field);
    }
  });
});

/* Editing a setup's words never touches the screenshots stored beneath it. */
describe("editing a setup that has screenshots", () => {
  it("leaves every stored screenshot record exactly as it was", async () => {
    const h = harness();
    const id = await h.repo.createSetup("owner", draft());
    const shot = {
      status: "ready",
      storagePath: `users/owner/setups/${id}/examples/e1/original.png`,
      contentType: "image/png",
      extra: { classification: "textbook", caption: null },
    };
    h.docs.set(`users/owner/setups/${id}/examples/e1`, { ...shot });

    await h.repo.updateSetup("owner", id, draft({ name: "Renamed", details: { ...playbook.EMPTY_SETUP_DETAILS, notes: "New note" } }), 1);

    assert.deepEqual(plain(h.docs.get(`users/owner/setups/${id}/examples/e1`)), shot);
    assert.equal((await h.repo.getSetup("owner", id))?.name, "Renamed");
  });
});

/*
 * The repository enforces the setup type's limit itself, and reads older, longer types as
 * they were stored, without rewriting them.
 */
describe("the setup type's limit in storage", () => {
  it("refuses to store a type over the limit even without validation", async () => {
    const h = harness();
    const details = { ...playbook.EMPTY_SETUP_DETAILS, setupType: "x".repeat(playbook.MAX_SETUP_TYPE + 1) };
    await assert.rejects(() => h.repo.createSetup("owner", draft({ details })), /longer than 20 characters/);
    const id = await h.repo.createSetup("owner", draft());
    await assert.rejects(() => h.repo.updateSetup("owner", id, draft({ details }), 1), /longer than 20 characters/);
  });

  it("stores a type at the limit", async () => {
    const h = harness();
    const setupType = "x".repeat(playbook.MAX_SETUP_TYPE);
    const id = await h.repo.createSetup("owner", draft({ details: { ...playbook.EMPTY_SETUP_DETAILS, setupType } }));
    assert.equal((await h.repo.getSetup("owner", id))?.details?.setupType, setupType);
  });

  it("reads an older, longer type as it was, and viewing it writes nothing", async () => {
    const legacy = "Failed breakdown reclaim at prior low";
    const h = harness({ "users/owner/setups/old": stored("old", { setupType: legacy }) });
    const before = plain(h.docs.get("users/owner/setups/old"));
    const setup = await h.repo.getSetup("owner", "old");
    await h.repo.listSetups("owner");
    assert.equal(setup?.details?.setupType, legacy);
    assert.deepEqual(plain(h.docs.get("users/owner/setups/old")), before);
  });
});

/* The description and condition tags are held to their limits by the repository too. */
describe("the description and tag limits in storage", () => {
  it("refuses a description over 80 characters on create and on update", async () => {
    const h = harness();
    await assert.rejects(() => h.repo.createSetup("owner", draft({ description: "d".repeat(81) })), /longer than 80 characters/);
    const id = await h.repo.createSetup("owner", draft({ description: "d".repeat(80) }));
    await assert.rejects(() => h.repo.updateSetup("owner", id, draft({ description: "d".repeat(81) }), 1), /longer than 80/);
  });

  it("refuses a condition tag over 20 characters", async () => {
    const h = harness();
    const details = { ...playbook.EMPTY_SETUP_DETAILS, avoidWhen: ["x".repeat(21)] };
    await assert.rejects(() => h.repo.createSetup("owner", draft({ details })), /longer than 20 characters/);
  });

  it("reads an older, longer description and tags as they were, and viewing writes nothing", async () => {
    const description = "d".repeat(400);
    const tag = "Failed breakdown reclaim at prior low";
    const h = harness({ "users/owner/setups/old": stored("old", { description, bestConditions: [tag] }) });
    const before = plain(h.docs.get("users/owner/setups/old"));
    const setup = await h.repo.getSetup("owner", "old");
    assert.equal(setup?.description, description);
    assert.deepEqual(plain(setup?.details?.bestConditions), [tag]);
    assert.deepEqual(plain(h.docs.get("users/owner/setups/old")), before);
  });
});
