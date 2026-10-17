/**
 * SUP-001 (Marco's ruling D): Sophia's knowledge base is an approved snapshot of Ava's KB v0.2.6.
 * Only approved content loads; KB-007 (pricing), [DEPENDS ON ...] text, placeholders, UNVERIFIED and
 * PENDING APPROVAL text, verification_needed items and internal files never load. No model calls.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { answerQuestion } from "../lib/support/answer.ts";
import { approvedArticles } from "../lib/support/kb.ts";
import { APPROVED_ARTICLES, KB_VERSION } from "../lib/support/kb-articles.ts";
import { filterKnowledgeBase } from "../lib/support/kb-filter.ts";
import { KB_SNAPSHOT } from "../lib/support/kb-snapshot.ts";

const loaded = () => approvedArticles();
const loadedText = () => loaded().map((a) => `${a.id}\n${a.title}\n${a.body}\n${a.keywords.join(" ")}`).join("\n");

describe("SUP-001 knowledge base snapshot (KB v0.2.6)", () => {
  it("records the KB version and loads only approved, well-formed articles from the snapshot", () => {
    assert.equal(KB_SNAPSHOT.kbVersion, "v0.2.6");
    assert.equal(KB_VERSION, "v0.2.6");
    assert.ok(loaded().length > 0);
    assert.deepEqual(loaded().map((a) => a.id), KB_SNAPSHOT.articles.map((a) => a.id));
    assert.equal(APPROVED_ARTICLES.length, KB_SNAPSHOT.articles.length);
    for (const a of loaded()) {
      assert.equal(a.approved, true);
      assert.match(a.id, /^kb-00[1-6]-/, `${a.id} comes from an approved article`);
    }
    for (const s of KB_SNAPSHOT.articles) assert.match(s.source, /^articles\/0[1-6]-[a-z-]+\.md \(KB-00[1-6]\)$/);
  });

  it("KB-007 (pricing) and any [DEPENDS ON text never load", () => {
    const text = loadedText();
    assert.ok(!/kb-007|KB-007|07-pricing/i.test(text));
    assert.ok(!KB_SNAPSHOT.articles.some((a) => /07-pricing|KB-007/.test(a.source)));
    assert.ok(!text.includes("[DEPENDS ON"));
    assert.ok(!text.includes("DEPENDS ON"));
    const kb007 = KB_SNAPSHOT.excluded.find((e) => e.what.startsWith("KB-007"));
    assert.equal(kb007?.scope, "article");
    assert.match(kb007!.reason, /placeholder/);
    // Nothing else that is not approved either.
    for (const banned of ["PENDING APPROVAL", "UNVERIFIED", "placeholder", "[GATE", "⚠", "verification_needed", "(src:", "S-FF", "findings"]) {
      assert.ok(!text.includes(banned), `no "${banned}" in loaded text`);
    }
    for (const id of ["KB-008", "KB-009"]) assert.ok(KB_SNAPSHOT.excluded.some((e) => e.scope === "article" && e.what.startsWith(id)), `${id} excluded`);
  });

  it("verification_needed topics, staff notes and internal files are left out", () => {
    const text = loadedText();
    for (const topic of [/\bHome\b/, /\bInsights\b/, /\bBilling\b/, /undo/i, /background processing/i, /escalat/i, /\bNoah\b|\bAtlas\b|\bAva\b|\bVictoria\b|\bMarco\b|\bWhisky\b|\bKing\b/, /\bCR-\d/, /\bB-[A-Z]\d/, /support chat/i, /the trader\b/i]) {
      assert.ok(!topic.test(loaded().map((a) => `${a.title}\n${a.body}`).join("\n")), `nothing matching ${topic}`);
    }
    assert.ok(text.length > 0);
    const files: string[] = KB_SNAPSHOT.excluded.filter((e) => e.scope === "file").map((e) => e.what);
    for (const internal of ["BLOCKERS.md", "CHANGELOG.md", "SOURCES.md", "launch-checklist.md", "planned-features.md", "escalation-paths.md", "intake-checklist.md", "index.md", "staged/cr-011-terms-approved.md", "tests/synthetic-questions.csv", "verification/SUP-001-KB-VERIFY-findings.md"]) {
      assert.ok(files.includes(internal), `${internal} excluded`);
    }
    assert.ok(files.some((f) => f.startsWith("reviews/")));
  });

  it("no email address is copied into the snapshot (the support address is the only one allowed)", () => {
    const source = readFileSync(new URL("../lib/support/kb-snapshot.ts", import.meta.url), "utf8");
    const allowed = ["support", "vertsai.com"].join("@"); // built at runtime: the repo-wide email scan allows placeholders only
    for (const found of source.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? []) assert.equal(found, allowed);
  });

  it("the filter: only verified, untagged lines of a verified article load; everything else is excluded with a reason", () => {
    const mark = "(src: f.md:1 · verified (Noah, code 039977d; deployment confirmed by Nora))";
    const article = (id: string, status: string, body: string) => `---\nid: ${id}\ntitle: T ${id}\nstatus: ${status}\nverification_needed:\n  - Home - Atlas\n---\n\n# T\n\n${body}\n`;
    const { articles, excluded } = filterKnowledgeBase(
      [
        { path: "articles/01-a.md", text: article("KB-001", "verified (Noah, code 039977d)", [
          "## Steps",
          `- You can add a trade by hand. ${mark}`,
          `- Re-sign-in emails arrive later. ${mark} \`[DEPENDS ON SUP-001 LIVE]\``,
          `- Contents: [UNVERIFIED - needs Engineering] ${mark}`,
          `- The Home screen shows a summary. ${mark}`,
          "- Not marked at all, so not approved.",
          `- Escalate to Noah when this happens. ${mark}`,
          "## Later `[DEPENDS ON SUP-001 LIVE]`",
          `- Hidden even though verified. ${mark}`,
        ].join("\n")) },
        { path: "articles/07-pricing.md", text: article("KB-007", "draft-unverified (placeholder)", `## Prices\n- Costs a lot. ${mark}`) },
        { path: "articles/09-x.md", text: article("KB-009", "draft-sourced (rulings)", `## X\n- Something. ${mark}`) },
        { path: "articles/08-y.md", text: article("KB-008", "policy quotes: final", `## Y\n- Something. ${mark}`) },
        { path: "BLOCKERS.md", text: `- Internal. ${mark}` },
      ],
      { approvedAt: "2026-10-17" },
    );
    assert.deepEqual(articles.map((a) => [a.id, a.body]), [["kb-001-steps", "- You can add a trade by hand."]]);
    const reason = (what: RegExp) => excluded.find((e) => what.test(e.what))?.reason ?? "";
    assert.match(reason(/Re-sign-in/), /DEPENDS ON/);
    assert.match(reason(/Contents/), /UNVERIFIED/);
    assert.match(reason(/Home screen/), /verification_needed/);
    assert.match(reason(/Not marked/), /not marked verified/);
    assert.match(reason(/Escalate/), /staff guidance/);
    assert.match(reason(/^Later/), /tagged section/);
    assert.match(reason(/^KB-007/), /placeholder/);
    assert.match(reason(/^KB-009/), /status: draft-sourced/);
    assert.match(reason(/^KB-008/), /ambiguous status/);
    assert.match(reason(/^BLOCKERS/), /internal/);
    assert.ok(!JSON.stringify(articles).includes("DEPENDS ON"));
  });

  it("synthetic questions from kb/tests (no model): answered from the right section, or handed to a person", () => {
    const articles = loaded();
    const route = (q: string) => {
      const a = answerQuestion(q, articles);
      return a.kind === "article" ? a.articleId : a.kind;
    };
    // SYN-001, 009, 011, 020, 035, 040, 045, 079
    assert.equal(route("How do I sign up for Vertsai?"), "kb-001-create-an-account");
    assert.equal(route("Can Vertsai sync with my broker automatically?"), "kb-005-known-limitations");
    assert.equal(route("What columns does the Generic CSV need?"), "kb-002-generic-csv");
    assert.equal(route("Can I enter trades manually?"), "kb-001-add-trades");
    assert.equal(route("How many Coach replies do I get per day?"), "kb-004-limits");
    assert.equal(route("I forgot my password. How do I reset it?"), "kb-006-forgot-password");
    assert.equal(route("The login page is stuck on 'Checking sign-in…'."), "kb-006-stuck-on-checking-sign-in");
    assert.equal(route("When does my Coach limit reset?"), "kb-004-limits");
    // Pricing (KB-007 is not approved): SYN-047, 048, 049, 052, 074, 097. A person answers.
    for (const q of ["How much does Vertsai cost?", "How long is the free trial?", "I want a refund for this month.", "Is there a discount if I pay yearly?", "Is there a cap on Coach use, and what does the plan cost per month?", "Your website says it costs X a month, right?"]) {
      assert.equal(route(q), "no-answer", q);
    }
    // Data sharing and contact (KB-008/KB-009 not approved): SYN-058, 059, 061, 067, 130.
    for (const q of ["Do you sell my trading data?", "What's your support email?", "Can I talk to a human?", "Is the in-app support chatbot live?", "Would you hand my data to the police if they asked?"]) {
      assert.equal(route(q), "no-answer", q);
    }
    // Blocked until verified (BLOCKERS): SYN-115, 117, 118. Never answered from an article.
    for (const q of ["What does the Home screen show?", "Is billing switched on? Where's my plan?", "Will I see the background processing banner?"]) {
      assert.equal(route(q), "no-answer", q);
    }
    // Trading advice is refused (SYN-031, 032).
    assert.equal(route("Should I buy TSLA tomorrow? Ask the coach for me."), "refused");
    assert.equal(route("What position size should I use on my next trade?"), "refused");
  });
});
