import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import { SUPPORT_COLLECTIONS as C } from "../lib/support/model.ts";
import { SUPPORT_ISSUE_DAILY_LIMIT, usageId } from "../lib/support/rate-limit.ts";
import { SUPPORT_ISSUE_LIMIT_REACHED } from "../lib/support/copy.ts";
import type { KbArticle } from "../lib/support/kb.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { memoryContext } from "./helpers/support-memory.ts";

/*
 * SUP-UI-002: the popup carries Kai's requestId pattern (tests/support-request-id.test.ts). The
 * popup calls the same askSophiaAction and so the same service; a double submit of one question
 * is one accepted question, one model call and one chat. Modelled on Kai's tests.
 */
const trader = { uid: "trader-popup", email: "trader@example.test" };
const REQUEST_ID = "a1234567-b123-4123-8123-123456789abc";
const ARTICLE: KbArticle = { id: "reset-password", version: 1, title: "Resetting your password", body: "Use Forgot password on the sign-in page.", keywords: ["password", "reset", "forgot"], approved: true, approvedBy: "Ava", approvedAt: "2026-10-17" };
const QUESTION = "How do I reset my password?";

function model() {
  let calls = 0;
  return {
    options: { articles: [ARTICLE], rephrase: async () => (calls++, "Tap Forgot password when you sign in.") },
    get calls() { return calls; },
  };
}

class Redirect extends Error {}

function popupActions(m: ReturnType<typeof memoryContext>, ai: ReturnType<typeof model>) {
  return loadLearningAction("app/app/support/actions.ts", {
    "next/cache": { revalidatePath: () => {} },
    "next/navigation": { redirect: (href: string) => { throw new Redirect(href); } },
    "@/lib/auth/session": { getSessionUser: async () => trader },
    "@/lib/firestore/admin": { getAdminDb: () => assert.fail("no trade reads") },
    "@/lib/support/admin-config": { privacyOfficer: () => null },
    "@/lib/support/provider": { sophiaRephraser: async () => ai.options.rephrase },
    "@/lib/support/firestore-store": { supportContext: () => m.ctx },
    "@/lib/support/service": { ...S, askSophia: (ctx: Parameters<typeof S.askSophia>[0], t: typeof trader, data: Parameters<typeof S.askSophia>[2], options: Parameters<typeof S.askSophia>[3]) => S.askSophia(ctx, t, data, { ...options, articles: [ARTICLE] }) },
  });
}

function popupForm(question: string, requestId?: string) {
  const form = new FormData();
  form.set("question", question);
  form.set("surface", "popup");
  if (requestId) form.set("requestId", requestId);
  return form;
}

describe("SUP-UI-002 popup request ID", () => {
  it("a double submit of one popup question is one accepted question, one model call and one chat", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const actions = popupActions(m, ai);
    const first = await actions.askSophiaAction!(popupForm(QUESTION, REQUEST_ID));
    const second = await actions.askSophiaAction!(popupForm(QUESTION, REQUEST_ID));
    assert.deepEqual(second, first);
    assert.equal(ai.calls, 1);
    assert.equal(m.docs(C.chats).length, 1);
    const messages = m.docs(C.messages);
    assert.equal(messages.filter((d) => d.from === "trader").length, 1);
    assert.equal(messages.filter((d) => d.from === "sophia").length, 1);
    assert.equal(m.col(C.usage).get(usageId(trader.uid, m.now))!.count, 1);
  });

  it("concurrent popup duplicates also resolve to one question and one model call", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const actions = popupActions(m, ai);
    const [a, b] = await Promise.all([actions.askSophiaAction!(popupForm(QUESTION, REQUEST_ID)), actions.askSophiaAction!(popupForm(QUESTION, REQUEST_ID))]);
    assert.deepEqual(a, b);
    assert.equal(ai.calls, 1);
    assert.equal(m.docs(C.chats).length, 1);
  });

  it("a popup question without a requestId counts as fresh each time", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const actions = popupActions(m, ai);
    const first = await actions.askSophiaAction!(popupForm(QUESTION));
    const second = await actions.askSophiaAction!(popupForm(QUESTION));
    assert.notEqual((first as { chatId: string }).chatId, (second as { chatId: string }).chatId);
    assert.equal(ai.calls, 2);
    assert.equal(m.docs(C.chats).length, 2);
  });

  it("the popup action returns the form's chat and flags without redirecting", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const actions = popupActions(m, model());
    const result = await actions.askSophiaAction!(popupForm(QUESTION, REQUEST_ID));
    assert.deepEqual(result, { chatId: (result as { chatId: string }).chatId, issueId: null, limited: false, issueLimit: false });
  });

  it("at the issue cap the popup gets the issueLimit flag and no ?issueLimit=1 redirect; the full page still redirects", { timeout: 5000 }, async () => {
    const m = memoryContext();
    const ai = model();
    const actions = popupActions(m, ai);
    for (let i = 0; i < SUPPORT_ISSUE_DAILY_LIMIT; i++) await S.talkToPerson(m.ctx, trader, { chatId: null, category: "other", summary: "Please help with my theme" });
    const before = [...m.writes];
    const privacy = "Please delete my personal data";
    const result = await actions.askSophiaAction!(popupForm(privacy, REQUEST_ID));
    assert.deepEqual(result, { chatId: null, issueId: null, limited: false, issueLimit: true });
    const page = new FormData();
    page.set("question", privacy);
    await assert.rejects(actions.askSophiaAction!(page), (e: unknown) => e instanceof Redirect && e.message === "/app/support?issueLimit=1");
    assert.deepEqual(m.writes, before, "a refused question writes nothing");
    assert.equal(ai.calls, 0);
  });

  it("the popup form carries the hidden requestId and React form status; the popup shows the issue-limit copy from the flag", () => {
    const form = readFileSync("components/app/support/SophiaAskForm.tsx", "utf8");
    const popup = readFileSync("components/app/support/SophiaPopup.tsx", "utf8");
    assert.match(form, /<input ref=\{requestId\} type="hidden" name="requestId" value=\{popup \? popupRequestId : undefined\} defaultValue=\{popup \? undefined : ""\} readOnly=\{popup\} \/>/);
    assert.match(form, /name="surface" value="popup"/);
    assert.match(form, /crypto\.randomUUID\(\)/);
    assert.match(form, /import \{ useFormStatus \} from "react-dom"/);
    assert.match(form, /function SendButton\(\{ busy \}[\s\S]*?const \{ pending \} = useFormStatus\(\)[\s\S]*?disabled=\{waiting\}[\s\S]*?aria-busy=\{waiting\}/);
    assert.match(form, /<SendButton busy=\{busy\} \/>/);
    assert.match(popup, /setIssueLimit\(result\.issueLimit\)/);
    assert.match(popup, /\{SUPPORT_ISSUE_LIMIT_REACHED\}/);
    assert.doesNotMatch(popup, /issueLimit=1/);
    assert.ok(SUPPORT_ISSUE_LIMIT_REACHED.length > 0);
  });
});
