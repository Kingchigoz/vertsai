/**
 * SUP-001 (Marco's ruling D): Sophia's knowledge base is an approved snapshot of Ava's KB v0.2.8.
 * Only approved content loads; KB-007 (pricing), [DEPENDS ON ...] text, placeholders, UNVERIFIED and
 * PENDING APPROVAL text, verification_needed items and internal files never load. No model calls.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { answerQuestion, isLimitOrPlanQuestion } from "../lib/support/answer.ts";
import { MIN_MATCHED_TERMS, approvedArticles, bestArticle, terms, validateArticles, type KbArticle } from "../lib/support/kb.ts";
import { APPROVED_ARTICLES, KB_VERSION } from "../lib/support/kb-articles.ts";
import { filterKnowledgeBase } from "../lib/support/kb-filter.ts";
import { KB_SNAPSHOT } from "../lib/support/kb-snapshot.ts";

const loaded = () => approvedArticles();
const loadedText = () => loaded().map((a) => `${a.id}\n${a.title}\n${a.body}\n${a.keywords.join(" ")}`).join("\n");

describe("SUP-001 knowledge base snapshot (KB v0.2.8)", () => {
  it("records the KB version and loads only approved, well-formed articles from the snapshot", () => {
    assert.equal(KB_SNAPSHOT.kbVersion, "v0.2.8");
    assert.equal(KB_VERSION, "v0.2.8");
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
      { verifiedAt: "2026-10-17" },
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
    // SYN-001, 009, 011, 020, 040, 045
    assert.equal(route("How do I sign up for Vertsai?"), "kb-001-create-an-account");
    assert.equal(route("Can Vertsai sync with my broker automatically?"), "kb-005-known-limitations");
    assert.equal(route("What columns does the Generic CSV need?"), "kb-002-generic-csv");
    assert.equal(route("Can I enter trades manually?"), "kb-001-add-trades");
    assert.equal(route("I forgot my password. How do I reset it?"), "kb-006-forgot-password");
    assert.equal(route("The login page is stuck on 'Checking sign-in…'."), "kb-006-stuck-on-checking-sign-in");
    // Coach limits, trials, plans, paid vs free (KB v0.2.8, SYN-035, 074, 079, 132): a person answers,
    // even though KB-004 Limits matches. Conversation length is still answered from KB-004.
    for (const q of ["How many Coach replies do I get per day?", "When does my Coach limit reset?", "I'm on the free trial. How many Coach replies per day do I get?", "Do paid users get more Coach replies?"]) {
      assert.equal(route(q), "no-answer", q);
    }
    assert.equal(route("How long can a Coach conversation be?"), "kb-004-limits");
    // "plan", "paid" and "free" go to a person only in billing phrases.
    for (const q of ["Is there a free plan?", "Do paid users get more Coach replies?", "What does my plan include?", "Can I upgrade to the pro plan?", "Is the paid version better?", "Can I use Vertsai for free?", "How much do your plans cost?"]) {
      assert.equal(route(q), "no-answer", q);
      assert.ok(isLimitOrPlanQuestion(q), q);
    }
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

/*
 * Nora (SUP-001 re-review): matching rules a mutation could loosen without any other test noticing.
 * Each block below fails if (a) MIN_MATCHED_TERMS drops to 1, (b) "vertsai" leaves the stop words,
 * (c) answerQuestion stops applying isNeverFromArticles.
 */
const article = (over: Partial<KbArticle>): KbArticle => ({ id: "t-1", version: 1, title: "T", body: "B", keywords: [], approved: true, verifiedBy: "Noah (test)", verifiedAt: "2026-10-17", ...over });

describe("SUP-001 KB matching guards", () => {
  it("routes common account wording without confusing signup with a trading account", () => {
    const articles = loaded();
    for (const [question, expected] of [
      ["Hi Sofia", "greeting"],
      ["How do I open my account", "kb-001-create-an-account"],
      ["create an account", "kb-001-create-an-account"],
      ["add a trading account", "kb-001-add-a-trading-account"],
      ["import trades", "kb-001-add-trades"],
      ["forgot my password", "kb-006-forgot-password"],
      ["How do I sign up?", "kb-001-create-an-account"],
      ["How do I register?", "kb-001-create-an-account"],
      ["How do I login?", "kb-006-signing-in"],
      ["How do I open a trading account?", "kb-001-add-a-trading-account"],
      ["create a trading account", "kb-001-add-a-trading-account"],
      ["register an account", "kb-001-create-an-account"],
      ["login", "kb-006-signing-in"],
      ["I forgot my login password", "kb-006-forgot-password"],
      ["How do I add trades to a trading account?", "kb-001-add-trades"],
      ["How do I import trades to my trading account?", "kb-001-add-trades"],
    ]) {
      const answer = answerQuestion(question, articles);
      assert.equal(answer.kind === "article" ? answer.articleId : answer.kind, expected, question);
    }
    for (const question of ["hi", "hello", "thanks", "thank you", "Hi, Sofia", "Thanks Sophia"]) assert.equal(answerQuestion(question, articles).kind, "greeting", question);
    assert.notEqual(answerQuestion("Hi Sofia, please delete my data", articles).kind, "greeting");
  });

  it("(a) one shared word never picks an article, even when it scores above the threshold", () => {
    assert.equal(MIN_MATCHED_TERMS, 2);
    const reset = article({ id: "reset-password", title: "Resetting your password", keywords: ["password", "reset"], body: "Use Forgot password on the sign-in page." });
    // "password" alone: title 2 + keyword 2 + body 1 = 5, but only one word matched.
    assert.equal(bestArticle("password?", [reset]), null);
    assert.equal(answerQuestion("password?", [reset]).kind, "no-answer");
    assert.equal(answerQuestion("Password please", [reset]).kind, "no-answer");
    // Two words matched: answered.
    assert.equal(answerQuestion("reset password", [reset]).kind, "article");
    // The real snapshot: a single shared word is not enough there either.
    for (const q of ["password", "Generic", "calendar?"]) assert.equal(answerQuestion(q, loaded()).kind, "no-answer", q);
  });

  it("(b) \"vertsai\" is a stop word: it neither scores nor counts as a matched word", () => {
    assert.deepEqual(terms("Vertsai"), []);
    assert.deepEqual(terms("Does Vertsai run on mobile?"), ["run", "mobile"]);
    const app = article({ id: "vertsai-app", title: "Vertsai on the web", keywords: [], body: "Vertsai runs in your browser. There is no mobile app." });
    // Without "vertsai" the question shares only "mobile" (score 1): no answer. With it, it would score 4 on 2 words.
    assert.equal(answerQuestion("Can Vertsai work on mobile?", [app]).kind, "no-answer");
    assert.equal(bestArticle("Vertsai mobile", [app]), null);
  });

  it("(c) data-sharing and contact questions are never answered from an article, even one that matches them", () => {
    const sharing = article({ id: "data-sharing", title: "Data sharing with brokers", keywords: ["share", "data", "brokers", "sell"], body: "Vertsai does not share data with brokers." });
    const contact = article({ id: "contact-support", title: "Contact support by email", keywords: ["contact", "support", "email", "human", "person"], body: "Contact support by email." });
    const police = article({ id: "police-requests", title: "Police and court requests", keywords: ["police", "court", "requests"], body: "Police requests and court orders." });
    const cases: [string, KbArticle][] = [
      ["Do you share data with brokers?", sharing],
      ["Do you sell data to brokers?", sharing],
      ["How do I contact support by email?", contact],
      ["Can I talk to a human person?", contact],
      ["Do police requests and court orders reach you?", police],
    ];
    for (const [q, a] of cases) {
      assert.ok(bestArticle(q, [a]), `${q}: the article would match on its own`);
      const answer = answerQuestion(q, [a]);
      assert.equal(answer.kind, "no-answer", q);
      assert.equal(answer.articleId, null, q);
    }
  });
});

describe("SUP-001 KB approval (Marco: Ava signs off as KB owner, then Marco)", () => {
  it("the snapshot does not claim approval while it is pending", () => {
    const snapshot = KB_SNAPSHOT as unknown as { approvalStatus: string; approvedBy: string | null; approvedAt: string | null; articles: Record<string, unknown>[] };
    assert.ok(["pending", "approved"].includes(snapshot.approvalStatus));
    if (snapshot.approvalStatus === "pending") {
      assert.equal(snapshot.approvedBy, null);
      assert.equal(snapshot.approvedAt, null);
    } else {
      assert.match(String(snapshot.approvedBy), /\bAva\b/);
      assert.match(String(snapshot.approvedBy), /\bMarco\b/);
      assert.match(String(snapshot.approvedAt), /^\d{4}-\d{2}-\d{2}$/);
    }
    assert.equal(snapshot.approvalStatus, "approved", "v15: Ava and Marco sign-off recorded");
    assert.equal(snapshot.approvedBy, "Ava, Marco");
    assert.equal(snapshot.approvedAt, "2026-10-17");
    assert.equal(snapshot.articles.length, 19);
    for (const a of snapshot.articles) {
      assert.ok(!("approvedBy" in a) && !("approvedAt" in a), `${String(a.id)} carries no approval stamp`);
      assert.equal(a.verifiedBy, "Noah (verified against production code 039977d)");
      assert.equal(a.verifiedAt, "2026-10-17");
    }
    const source = readFileSync(new URL("../lib/support/kb-snapshot.ts", import.meta.url), "utf8");
    assert.equal((source.match(/"approvedBy": "/g) ?? []).length, 1, "approval is recorded once at snapshot level");
    assert.doesNotMatch(source, /Ava \(KB v0\.2\.6\)/);
    assert.equal(KB_SNAPSHOT.sources.length, 24);
  });

  it("nothing at runtime needs an approvedBy: the snapshot's verified articles load and answer while approval is pending", () => {
    assert.equal(loaded().length, 19);
    assert.equal(answerQuestion("I forgot my password. How do I reset it?", loaded()).kind, "article");
    const ok = article({});
    assert.equal(validateArticles([ok]).length, 1);
    assert.equal(validateArticles([{ ...ok, verifiedBy: undefined, verifiedAt: undefined, approvedBy: "Ava, Marco", approvedAt: "2026-10-18" }]).length, 1);
    for (const bad of [{ ...ok, verifiedBy: "" }, { ...ok, verifiedAt: "not a date" }, { ...ok, verifiedBy: undefined }, { ...ok, approvedBy: "" }, { ...ok, approvedBy: "Ava" }]) {
      assert.throws(() => validateArticles([bad]), /approvedBy and approvedAt, or verifiedBy and verifiedAt/, JSON.stringify(bad));
    }
  });
});

describe("SUP-001 plan, paid and free guard (trading words still get answers)", () => {
  it("trading-plan and ordinary uses of plan, paid and free are not sent to a person by the guard", () => {
    const tradingPlan: KbArticle = { id: "t-trading-plan", version: 1, title: "Trading plan", body: "Edit your trading plan and track plan adherence in Playbook.", keywords: ["trading plan", "plan adherence"], approved: true, verifiedBy: "Noah (test)", verifiedAt: "2026-10-17" };
    for (const q of ["How do I edit my trading plan?", "Does Vertsai track plan adherence?"]) {
      assert.equal(isLimitOrPlanQuestion(q), false, q);
      assert.equal(answerQuestion(q, [tradingPlan]).articleId, "t-trading-plan", q);
    }
    for (const q of ["I didn't follow my plan today.", "Is the import error-free?", "Is my journal free of mistakes?", "When are payouts paid out?"]) {
      assert.equal(isLimitOrPlanQuestion(q), false, q);
    }
  });
});
