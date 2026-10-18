import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import * as S from "../lib/support/service.ts";
import { criticalReportCategory } from "../lib/support/answer.ts";
import { SOPHIA_HANDOFF_OFFER, SOPHIA_CRITICAL_HANDOFF } from "../lib/support/copy.ts";
import { SOPHIA_DAILY_LIMIT, SOPHIA_TIME_ZONE, sophiaDay } from "../lib/support/rate-limit.ts";
import { mountainDate } from "../lib/time/mountain-day.ts";
import { memoryContext } from "./helpers/support-memory.ts";

const T = { uid: "trader-limit", email: "trader@example.test" };

async function exhaustDailyLimit(m: ReturnType<typeof memoryContext>) {
  for (let i = 0; i < SOPHIA_DAILY_LIMIT; i++) {
    const r = await S.askSophia(m.ctx, T, { chatId: null, question: `how does the calendar work ${i}` }, { articles: [] });
    assert.equal(r.limited, false, `message ${i + 1} is within the limit`);
  }
}

describe("SUP-001 Sophia daily limit (Marco: 20 per trader per day, midnight America/Edmonton)", () => {
  it("20 messages a day; the 21st is limited; it resets at midnight Mountain time (DST included)", async () => {
    assert.equal(SOPHIA_DAILY_LIMIT, 20);
    assert.equal(SOPHIA_TIME_ZONE, "America/Edmonton");
    const m = memoryContext(new Date("2026-10-17T05:30:00Z")); // 11:30 PM MDT, Oct 16
    await exhaustDailyLimit(m);
    assert.equal((await S.askSophia(m.ctx, T, { chatId: null, question: "one more" }, { articles: [] })).limited, true);
    m.at(new Date("2026-10-17T05:59:59Z")); // 11:59:59 PM MDT
    assert.equal((await S.askSophia(m.ctx, T, { chatId: null, question: "still today" }, { articles: [] })).limited, true);
    m.at(new Date("2026-10-17T06:00:00Z")); // midnight MDT
    assert.equal((await S.askSophia(m.ctx, T, { chatId: null, question: "new day" }, { articles: [] })).limited, false);
    assert.equal(mountainDate(new Date("2026-11-02T06:59:59Z")), "2026-11-01", "11:59 PM MST after the DST change");
    assert.equal(mountainDate(new Date("2026-11-02T07:00:00Z")), "2026-11-02");
    assert.equal(sophiaDay(new Date("2026-10-17T06:00:00Z")), "sophia-mt-2026-10-17");
  });

  it("at the limit the handoff still shows and works: Talk to a person is never counted or refused", async () => {
    const m = memoryContext();
    await exhaustDailyLimit(m);
    assert.equal((await S.askSophia(m.ctx, T, { chatId: null, question: "why is my import slow" }, { articles: [] })).limited, true);
    const issue = await S.talkToPerson(m.ctx, T, { chatId: null, category: "importing trades", summary: "My import is slow and Sophia hit her limit" });
    assert.equal(issue.status, "recorded");
    assert.equal(m.docs("supportUsage")[0]!.count, SOPHIA_DAILY_LIMIT, "the handoff did not use a message");
    const page = readFileSync("app/app/support/page.tsx", "utf8");
    const limited = page.slice(page.indexOf("{params.limited ? ("), page.indexOf(") : null}", page.indexOf("{params.limited ? (")));
    assert.match(limited, /\{SOPHIA_HANDOFF_OFFER\}/);
    assert.match(limited, /href=\{live \? `\/app\/support\/person/);
    assert.equal(SOPHIA_HANDOFF_OFFER, "I can pass this to a person on our team.");
  });

  it("at the limit a critical report (security, payment, data exposure, locked out) always goes through as an urgent issue", async () => {
    const cases: [string, string][] = [
      ["I think my account was hacked", "security"],
      ["I can see another trader's trades in my account", "security"],
      ["I was charged twice this month", "payment failure"],
      ["I'm locked out of my account", "login failure"],
    ];
    for (const [question, category] of cases) {
      assert.equal(criticalReportCategory(question), category, question);
      const m = memoryContext();
      await exhaustDailyLimit(m);
      const r = await S.askSophia(m.ctx, T, { chatId: null, question }, { articles: [] });
      assert.ok(r.issueId, `${question} reached a person`);
      const issue = m.col("supportIssues").get(r.issueId!)!;
      assert.deepEqual([issue.category, issue.urgent], [category, true]);
      assert.equal((await S.listQueue(m.ctx, "incident")).rows.length, 1, "in the Incident Response queue");
      assert.ok(m.docs("supportMessages").some((x) => x.issueId === r.issueId && x.from === "sophia" && x.text === SOPHIA_CRITICAL_HANDOFF));
      assert.equal(m.docs("supportUsage")[0]!.count, SOPHIA_DAILY_LIMIT, "not counted");
      const fresh = memoryContext();
      const below = await S.askSophia(fresh.ctx, T, { chatId: null, question }, { articles: [] });
      assert.ok(below.issueId && fresh.col("supportIssues").get(below.issueId)!.urgent, "and below the limit too");
      assert.equal(fresh.docs("supportUsage").length, 0, "never counted");
    }
    assert.equal(criticalReportCategory("how do I change my theme"), null);
  });
});
