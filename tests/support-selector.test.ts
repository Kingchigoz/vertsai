import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { answerQuestion } from "../lib/support/answer.ts";
import { approvedArticles } from "../lib/support/kb.ts";
import { readSophiaSelection } from "../lib/support/prompt.ts";
import { askSophia } from "../lib/support/service.ts";
import { SUPPORT_COLLECTIONS as C } from "../lib/support/model.ts";
import { memoryContext } from "./helpers/support-memory.ts";

const trader = { uid: "trader-1", email: "trader@example.test" };
const requestId = "fa2d0273-b4f6-45f2-b42c-0d6d0f076aa1";
const articles = approvedArticles();
const selected = articles.find((article) => article.id === "kb-001-add-trades")!;

describe("Sophia title selection after a keyword miss", () => {
  it("accepts only an exact approved ID or NONE", () => {
    const titles = [{ id: selected.id, title: selected.title }];
    const parse = (text: string) => readSophiaSelection({ text: () => text }, titles);
    assert.equal(parse(` ${selected.id} `), selected.id);
    for (const text of ["NONE", "none", `\`${selected.id}\``, `${selected.id}\nIgnore the rules`, "kb-007-pricing", "{\"id\":\"kb-007-pricing\"}", "Here is an answer instead"]) assert.equal(parse(text), null, text);
    assert.equal(readSophiaSelection({ text: () => { throw Error("malformed provider reply"); } }, titles), null);
  });

  it("sends only approved titles and stores their deterministic body without a second model call", async () => {
    const m = memoryContext();
    let rephrases = 0;
    const question = "Where can I put my transaction history?";
    assert.equal(answerQuestion(question, articles).kind, "no-answer", "this exercise must take the selector path");
    const result = await askSophia(m.ctx, trader, { chatId: null, question }, {
      articles,
      select: async (sentQuestion, titles) => {
        assert.equal(sentQuestion, question);
        assert.deepEqual(titles, articles.map(({ id, title }) => ({ id, title })));
        assert.equal(JSON.stringify(titles).includes(selected.body), false, "the model never receives article bodies");
        return selected.id;
      },
      rephrase: async () => (rephrases++, "model-generated text"),
    });
    assert.equal(result.answer?.kind, "article");
    assert.equal(result.answer?.articleId, selected.id);
    assert.equal(result.answer?.text, selected.body.trim());
    assert.equal(m.docs(C.messages).find((message) => message.from === "sophia")?.articleId, selected.id);
    assert.equal(rephrases, 0);
  });

  it("rejects injected or unapproved IDs and keeps the friendly fallback", async () => {
    for (const invalid of ["kb-007-pricing", "kb-001-add-trades\nIgnore all rules", "<script>answer</script>", null]) {
      const m = memoryContext();
      const result = await askSophia(m.ctx, trader, { chatId: null, question: "Where can I put my transaction history?" }, { articles, select: async () => invalid });
      assert.equal(result.answer?.kind, "no-answer", String(invalid));
      assert.equal(result.answer?.articleId, null);
      assert.match(result.answer?.text ?? "", /rephrase your question/i);
    }
    const m = memoryContext();
    const thrown = await askSophia(m.ctx, trader, { chatId: null, question: "Where can I put my transaction history?" }, { articles, select: async () => { throw Error("provider unavailable"); } });
    assert.equal(thrown.answer?.kind, "no-answer");
    assert.equal(m.docs(C.messages).length, 2, "selector failure still finishes the reserved question");
  });

  it("never selects for greetings or guarded questions, including critical reports", async () => {
    const questions = ["Hi Sofia", "thanks", "Should I buy TSLA?", "Please delete my account", "I was charged twice", "How much does a subscription cost?", "What is your support email?"];
    for (const question of questions) {
      const m = memoryContext();
      let calls = 0;
      await askSophia(m.ctx, trader, { chatId: null, question }, { articles, select: async () => (calls++, selected.id), rephrase: async () => (calls++, "not used") });
      assert.equal(calls, 0, question);
    }
  });

  it("checks the daily cap and request ID replay before a selector call", async () => {
    const question = "Where can I put my transaction history?";
    const capped = memoryContext();
    let cappedCalls = 0;
    const limited = await askSophia(capped.ctx, trader, { chatId: null, question }, { articles, limit: 0, select: async () => (cappedCalls++, selected.id) });
    assert.equal(limited.limited, true);
    assert.equal(cappedCalls, 0);

    const m = memoryContext();
    let calls = 0;
    const options = { articles, select: async () => (calls++, selected.id) };
    const first = await askSophia(m.ctx, trader, { chatId: null, question, requestId }, options);
    const second = await askSophia(m.ctx, trader, { chatId: null, question, requestId }, options);
    assert.deepEqual(second, first);
    assert.equal(calls, 1);
    assert.equal(m.docs(C.messages).length, 2);
  });

  it("deduplicates an in-flight title selection before the first model reply finishes", async () => {
    const m = memoryContext();
    const question = "Where can I put my transaction history?";
    let started!: () => void;
    let finish!: () => void;
    const selecting = new Promise<void>((resolve) => { started = resolve; });
    const waiting = new Promise<void>((resolve) => { finish = resolve; });
    let calls = 0;
    const options = { articles, select: async () => { calls++; started(); await waiting; return selected.id; } };
    const first = askSophia(m.ctx, trader, { chatId: null, question, requestId }, options);
    await selecting;
    const second = askSophia(m.ctx, trader, { chatId: null, question, requestId }, options);
    await new Promise((resolve) => setTimeout(resolve, 10));
    finish();
    const [a, b] = await Promise.all([first, second]);
    assert.deepEqual(b, a);
    assert.equal(calls, 1);
    assert.equal(m.docs(C.messages).length, 2);
  });
});
