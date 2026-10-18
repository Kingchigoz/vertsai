import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import * as copy from "../lib/support/copy.ts";
import { KbArticleError, approvedArticles, validateArticles } from "../lib/support/kb.ts";
import { APPROVED_ARTICLES } from "../lib/support/kb-articles.ts";
import { KB_SNAPSHOT } from "../lib/support/kb-snapshot.ts";
import { SUPPORT_COLLECTION_NAMES } from "../lib/support/model.ts";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}
const read = (f: string) => readFileSync(f, "utf8");

describe("SUP-001 Sophia screens", () => {
  it("every Sophia screen renders the header with her name, the AI assistant label and Talk to a person", () => {
    const pages = walk("app/app/support").filter((f) => f.endsWith("page.tsx"));
    assert.deepEqual(pages.sort(), ["app/app/support/issues/[issueId]/page.tsx", "app/app/support/page.tsx", "app/app/support/person/page.tsx"]);
    for (const page of pages) assert.match(read(page), /<SophiaHeader\b/, `${page} must render SophiaHeader`);
    const header = read("components/app/support/SophiaHeader.tsx");
    assert.match(header, /\{SOPHIA_NAME\}<\/h1>\s*<SophiaBadge \/>/, "the AI label sits right next to her name");
    assert.match(header, /\{TALK_TO_PERSON\}/);
    assert.doesNotMatch(header, /mailto|email/i);
    assert.match(read("components/app/support/SophiaBadge.tsx"), /\{SOPHIA_AI_LABEL\}/);
    const messages = read("components/app/support/SophiaMessages.tsx");
    assert.match(messages, /: m\.from === "team" \? "Vertsai team" : SOPHIA_NAME\}/, "her replies just say Sophia");
    assert.doesNotMatch(messages, /SophiaBadge/, "the AI tag is shown once, in the header, not on every reply");
    assert.equal(copy.SOPHIA_AI_LABEL, "AI assistant");
    assert.equal(copy.TALK_TO_PERSON, "Talk to a person");
    assert.ok(!Object.hasOwn(copy, "EMAIL_FALLBACK"));
    assert.equal(copy.EMAIL_FALLBACK_LEAD, "If Sophia isn't working, email");
  });

  it("the Ask Sophia button is in the signed-in shell only", () => {
    assert.match(read("app/app/layout.tsx"), /<AskSophiaButton \/>/);
    for (const f of walk("app/(marketing)").concat(walk("app/(auth)"))) assert.doesNotMatch(read(f), /AskSophiaButton/, f);
    assert.doesNotMatch(read("app/layout.tsx"), /AskSophiaButton/);
  });

  it("Settings links to Ask Sophia with the AI badge, and Victoria's fallback line", () => {
    const s = read("app/app/settings/settings-screen.tsx");
    assert.match(s, /href="\/app\/support"/);
    assert.match(s, /\{ASK_SOPHIA\} <SophiaBadge \/>/);
    assert.match(s, /If Sophia isn&apos;t working, email <a href=\{`mailto:\$\{CONTACT_EMAIL\}`\} className="s-link">\{CONTACT_EMAIL\}<\/a>\./);
  });

  it("the knowledge base is the approved KB snapshot, with the empty fallback; only approved, well-formed articles are ever offered", () => {
    assert.deepEqual([...APPROVED_ARTICLES], [...KB_SNAPSHOT.articles]);
    assert.deepEqual(approvedArticles().map((a) => a.id), KB_SNAPSHOT.articles.map((a) => a.id));
    assert.deepEqual(approvedArticles([]), []);
    const ok = { id: "a-1", version: 1, title: "T", body: "B", keywords: [], approved: true, approvedBy: "Ava", approvedAt: "2026-10-17" };
    assert.deepEqual(approvedArticles([ok, { ...ok, id: "a-2", approved: false, approvedBy: "", approvedAt: "" }]).map((a) => a.id), ["a-1"]);
    for (const bad of [{ ...ok, id: "Bad Id" }, { ...ok, version: 0 }, { ...ok, body: "" }, { ...ok, approvedBy: "" }, { ...ok, approved: "yes" }]) {
      assert.throws(() => validateArticles([bad]), KbArticleError);
    }
    assert.throws(() => validateArticles([ok, ok]), /duplicate/);
  });

  it("Firestore rules: every Sophia collection is server only, chats and messages included (Atlas F6)", () => {
    const rules = read("firestore.rules");
    assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;\s*\}/, "deny-all stays");
    for (const c of ["supportChats", "supportMessages", "supportIssues", "supportNotes", "supportAudit", "supportSharedItems", "supportUsage"]) {
      assert.match(rules, new RegExp(`match /${c}/\\{\\w+\\} \\{\\s*allow read, write: if false;\\s*\\}`), c);
    }
    for (const c of SUPPORT_COLLECTION_NAMES) assert.match(rules, new RegExp(`match /${c}/`), `${c} has an explicit rule`);
    const supportBlocks = [...rules.matchAll(/match \/support\w+\/\{\w+\} \{[^}]*\}/g)].map((m) => m[0]).join("\n");
    assert.equal((supportBlocks.match(/allow (read|write|create|update|delete)[^;]*: if (?!false)/g) ?? []).length, 0, "no client grant on any Sophia collection");
  });

  it("no real email address in Sophia's code, tests or docs (placeholders only)", () => {
    const files = [
      ...walk("lib/support"), ...walk("lib/deletion"), ...walk("app/app/support"), ...walk("app/app/admin"), ...walk("components/app/support"),
      "scripts/redelete-after-restore.mts", "docs/runbooks/account-deletion-request.md", "tests/helpers/support-memory.ts",
      ...walk("tests").filter((f) => /tests\/support-[^/]+\.test\.ts$/.test(f)),
    ];
    for (const f of files) {
      for (const m of read(f).matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
        assert.match(m[0], /@example\.test$/i, `${f}: ${m[0]}`);
      }
    }
  });
});
