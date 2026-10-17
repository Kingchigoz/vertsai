/**
 * SUP-001 F6 (Atlas): supportChats and supportMessages are deny-all for client reads and writes,
 * owners included, like every other Sophia collection. The server (Admin SDK, not subject to these
 * rules) is the only reader: traders still see their own chats, messages and issues through it.
 *
 * In the style of the repository's rules tests (read firestore.rules), plus a small evaluator for
 * the rule forms used on the Sophia collections, so "the owner is refused" is checked as a decision.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import * as S from "../lib/support/service.ts";
import { SUPPORT_COLLECTION_NAMES } from "../lib/support/model.ts";
import { memoryContext } from "./helpers/support-memory.ts";

const RULES = readFileSync("firestore.rules", "utf8");
type Op = "get" | "list" | "create" | "update" | "delete";
const OPS: Op[] = ["get", "list", "create", "update", "delete"];
const COVERS: Record<string, Op[]> = { read: ["get", "list"], write: ["create", "update", "delete"], get: ["get"], list: ["list"], create: ["create"], update: ["update"], delete: ["delete"] };

/** Evaluates one condition: `false`, `true`, or `&&` of `a == b` / `a != b` over request.auth, resource.data and null. */
function condition(expr: string, env: { auth: { uid: string } | null; data: Record<string, unknown> | null }): boolean {
  const value = (term: string): unknown => {
    const t = term.trim();
    if (t === "null") return null;
    if (t === "true") return true;
    if (t === "false") return false;
    if (t === "request.auth") return env.auth;
    if (t === "request.auth.uid") return env.auth?.uid ?? assert.fail("request.auth.uid with no auth is an error, so denied");
    if (t.startsWith("resource.data.")) return env.data?.[t.slice("resource.data.".length)];
    throw new Error(`unsupported term ${t}`);
  };
  return expr.split("&&").every((part) => {
    const p = part.trim();
    if (p === "true" || p === "false") return p === "true";
    const m = /^(.+?)\s*(==|!=)\s*(.+)$/.exec(p);
    if (!m) throw new Error(`unsupported condition ${p}`);
    try {
      return m[2] === "==" ? value(m[1]!) === value(m[3]!) : value(m[1]!) !== value(m[3]!);
    } catch {
      return false;
    }
  });
}

/** Whether a client request is allowed on a Sophia collection, per firestore.rules. */
function allowed(collection: string, op: Op, env: { auth: { uid: string } | null; data: Record<string, unknown> | null }): boolean {
  const block = new RegExp(`match /${collection}/\\{\\w+\\} \\{([^}]*)\\}`).exec(RULES);
  assert.ok(block, `${collection} has an explicit rule`);
  for (const m of block[1]!.matchAll(/allow ([a-z, ]+):\s*if ([^;]+);/g)) {
    const ops = m[1]!.split(",").flatMap((o) => COVERS[o.trim()] ?? assert.fail(`unknown op ${o}`));
    if (ops.includes(op) && condition(m[2]!, env)) return true;
  }
  return false; // nothing allows it (the catch-all is deny-all)
}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

const owner = { auth: { uid: "trader-1" }, data: { uid: "trader-1", chatId: "c1" } };

describe("SUP-001 F6: Firestore rules for Sophia's collections", () => {
  it("supportChats and supportMessages refuse the owner for every read and write", () => {
    for (const c of ["supportChats", "supportMessages"]) {
      assert.match(RULES, new RegExp(`match /${c}/\\{\\w+\\} \\{\\s*allow read, write: if false;\\s*\\}`), c);
      for (const op of OPS) {
        assert.equal(allowed(c, op, owner), false, `${c} ${op} by the owner`);
        assert.equal(allowed(c, op, { auth: { uid: "someone-else" }, data: owner.data }), false, `${c} ${op} by another trader`);
        assert.equal(allowed(c, op, { auth: null, data: owner.data }), false, `${c} ${op} signed out`);
      }
    }
  });

  it("the other Sophia collections stay server only (owner refused too), and the catch-all stays deny-all", () => {
    assert.match(RULES, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/);
    for (const c of SUPPORT_COLLECTION_NAMES) for (const op of OPS) assert.equal(allowed(c, op, owner), false, `${c} ${op}`);
    // The evaluator itself grants what an owner-read rule would grant, so the refusals above are real.
    assert.equal(condition("request.auth != null && resource.data.uid == request.auth.uid", owner), true);
    assert.equal(condition("request.auth != null && resource.data.uid == request.auth.uid", { auth: { uid: "x" }, data: owner.data }), false);
  });

  it("no client code reads Sophia's collections: only approved server and export modules name them", () => {
    const names = [...SUPPORT_COLLECTION_NAMES];
    const files = ["app", "components", "lib", "hooks"].flatMap((d) => { try { return walk(d); } catch { return []; } }).filter((f) => /\.(ts|tsx|js|jsx|mjs|mts)$/.test(f));
    for (const f of files) {
      const src = readFileSync(f, "utf8");
      const client = /^\s*["']use client["']/m.test(src) || /from "firebase\/firestore"/.test(src);
      if (client) {
        for (const n of names) assert.ok(!src.includes(n), `${f} (client) names ${n}`);
        assert.ok(!/@\/lib\/(?:support\/(?:service|firestore-store|store|deletion|deletion-log)|privacy\/export)\b/.test(src), `${f} (client) imports a support data module`);
      }
      if (names.some((n) => src.includes(`"${n}"`))) {
        assert.ok(/^lib\/(support|deletion)\//.test(f) || f === "lib/privacy/export.ts", `${f} names a support collection`);
      }
    }
    assert.match(readFileSync("lib/support/firestore-store.ts", "utf8"), /^import "server-only";/m);
    assert.match(readFileSync("lib/support/firestore-store.ts", "utf8"), /firebase-admin\/firestore/);
  });

  it("traders still read their own chats, messages and issues, through the server (owner checked there)", async () => {
    const m = memoryContext();
    const trader = { uid: "trader-1", email: "trader@example.test" };
    const r = await S.askSophia(m.ctx, trader, { chatId: null, question: "hello there" }, { articles: [] });
    const chat = await S.traderChatView(m.ctx, trader.uid, r.chatId!);
    assert.ok(chat.messages.length >= 2, "own messages visible");
    await assert.rejects(S.traderChatView(m.ctx, "trader-2", r.chatId!), "another trader is refused");
    const issue = await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "please help with an import" });
    assert.equal((await S.listTraderIssues(m.ctx, trader.uid)).length, 1);
    assert.equal((await S.traderIssueView(m.ctx, trader.uid, issue.id)).issue.id, issue.id);
    assert.equal((await S.listTraderIssues(m.ctx, "trader-2")).length, 0);
    await assert.rejects(S.traderIssueView(m.ctx, "trader-2", issue.id));
  });
});
