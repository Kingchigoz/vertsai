import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as coachDomain from "../lib/coach.ts";

/*
 * The real Coach repository, run against an in-memory stand-in for the Admin SDK. No
 * credentials and no live database are involved.
 */
type Data = Record<string, unknown>;

function harness(initial: Record<string, Data> = {}) {
  const store = new Map<string, Data>(Object.entries(initial).map(([path, data]) => [path, structuredClone(data)]));
  const paths: string[] = [];

  function ref(path: string) {
    return {
      path,
      collection: (name: string) => ref(`${path}/${name}`),
      doc: (id: string) => ref(`${path}/${id}`),
      get: async () => {
        paths.push(path);
        const data = store.get(path);
        return { exists: data !== undefined, data: () => (data ? structuredClone(data) : undefined) };
      },
      set: async (data: Data, options?: { merge?: boolean }) => {
        paths.push(path);
        store.set(path, options?.merge ? { ...store.get(path), ...structuredClone(data) } : structuredClone(data));
      },
    };
  }
  const db = { collection: (name: string) => ref(name) };

  const modules: Record<string, unknown> = {
    "server-only": {},
    /* React's per-request cache, as an identity in a test that has no request. */
    react: { cache: <T,>(fn: T) => fn },
    "@/lib/firestore/admin": { getAdminDb: () => db },
    "@/lib/coach": coachDomain,
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/firestore/coach.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    Date,
  });
  const repo = exports as typeof import("../lib/firestore/coach.ts");
  return { repo, store, paths, doc: () => store.get("users/owner/preferences/coach") };
}

describe("the coach preference document", () => {
  it("lives beneath the trader's own uid, beside their other preferences", async () => {
    const h = harness();
    await h.repo.chooseCoach("owner", "female");
    assert.deepEqual([...h.store.keys()], ["users/owner/preferences/coach"]);
    assert.deepEqual(h.paths, ["users/owner/preferences/coach"]);
  });

  it("stores the coach's id, never its name or artwork", async () => {
    const h = harness();
    await h.repo.chooseCoach("owner", "male");
    const doc = h.doc()!;
    assert.equal(doc.coachId, "male");
    assert.equal(doc.version, 1);
    assert.equal(typeof doc.updatedAt, "string");
    assert.doesNotMatch(JSON.stringify(doc), /Theo|Nora|\.png|tagline|displayName/);
  });

  it("merges each stage in, leaving the others as they were", async () => {
    const h = harness();
    await h.repo.chooseCoach("owner", "male");
    await h.repo.saveCoachProfile("owner", { preferredName: "Ama", experience: "new", goal: "learn" });
    await h.repo.saveCoachProfile("owner", { focus: ["exits"] });
    const profile = await h.repo.getCoachProfile("owner");
    assert.equal(profile.coachId, "male");
    assert.equal(profile.preferredName, "Ama");
    assert.deepEqual([...profile.focus], ["exits"]);
    assert.equal(profile.completedAt, null);
  });

  it("writes only the known preference fields", async () => {
    const h = harness();
    await h.repo.saveCoachProfile("owner", { preferredName: "Ama", email: "a@b.c", trades: [1], completedAt: "x" } as never);
    assert.deepEqual(Object.keys(h.doc()!).sort(), ["preferredName", "updatedAt", "version"]);
  });

  it("keeps the first confirmation through later edits", async () => {
    const h = harness();
    const first = "2026-09-30T08:00:00.000Z";
    await h.repo.completeCoachProfile("owner", { ...coachDomain.EMPTY_PROFILE, completedAt: null });
    const stamped = h.doc()!.completedAt as string;
    assert.ok(stamped);
    await h.repo.completeCoachProfile("owner", { ...coachDomain.EMPTY_PROFILE, completedAt: first });
    assert.equal(h.doc()!.completedAt, first, "an existing confirmation is never replaced");
  });

  it("reads anything it does not recognise as unanswered", async () => {
    const h = harness({ "users/owner/preferences/coach": { coachId: "Theo", focus: "exits", style: 4, note: 9 } });
    const profile = await h.repo.getCoachProfile("owner");
    assert.equal(profile.coachId, null);
    assert.deepEqual([...profile.focus], []);
    assert.equal(profile.style, null);
    assert.equal(profile.note, null);
  });

  it("reads a trader with no document as someone who has not started", async () => {
    const profile = await harness().repo.getCoachProfile("owner");
    assert.deepEqual({ ...profile, focus: [...profile.focus] }, coachDomain.EMPTY_PROFILE);
  });
});
