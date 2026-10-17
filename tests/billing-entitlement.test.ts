import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DAY_MS,
  TRIAL_DAYS,
  isAlwaysOpen,
  normaliseTrialEmail,
  noticeToShow,
  resolveAccess,
  type SubscriptionFacts,
} from "../lib/billing/entitlement.ts";

const START = Date.UTC(2026, 9, 1, 15, 30); // an account made mid-afternoon
const at = (days: number, extraMs = 0) => START + days * DAY_MS + extraMs;
const sub = (over: Partial<SubscriptionFacts> = {}): SubscriptionFacts => ({
  status: "active",
  currentPeriodEndMs: at(37),
  cancelAtPeriodEnd: false,
  cancelAtMs: null,
  ...over,
});

describe("the seven-day trial, no card", () => {
  it("agrees with the price page", () => {
    const pricing = readFileSync(new URL("../lib/pricing.ts", import.meta.url), "utf8");
    assert.match(pricing, new RegExp(`days:\\s*${TRIAL_DAYS},`));
  });

  it("is open from the moment the account exists", () => {
    const access = resolveAccess({ trialStartedAtMs: START, nowMs: START, subscription: null });
    assert.equal(access.kind, "trial");
    assert.equal(access.hasPaidAccess, true);
    assert.equal(access.kind === "trial" && access.day, 1);
  });

  it("reminds on day 3 to import trades and try insights", () => {
    const access = resolveAccess({ trialStartedAtMs: START, nowMs: at(2, 1), subscription: null });
    assert.equal(access.kind === "trial" && access.day, 3);
    assert.equal(access.kind === "trial" && access.reminder, "day3");
  });

  it("warns on day 6 that the trial ends tomorrow", () => {
    const access = resolveAccess({ trialStartedAtMs: START, nowMs: at(5, 1), subscription: null });
    assert.equal(access.kind === "trial" && access.day, 6);
    assert.equal(access.kind === "trial" && access.reminder, "day6");
  });

  it("says nothing on the other days", () => {
    for (const d of [0, 1, 3, 4, 6]) {
      const access = resolveAccess({ trialStartedAtMs: START, nowMs: at(d, 1), subscription: null });
      assert.equal(access.kind === "trial" && access.reminder, null, `day ${d + 1}`);
    }
  });

  it("stays open for seven full days, to the last millisecond", () => {
    const last = resolveAccess({ trialStartedAtMs: START, nowMs: at(7) - 1, subscription: null });
    assert.equal(last.kind, "trial");
    assert.equal(last.kind === "trial" && last.day, 7);
  });

  it("locks the paid screens the instant day 7 ends", () => {
    const after = resolveAccess({ trialStartedAtMs: START, nowMs: at(7), subscription: null });
    assert.equal(after.kind, "expired");
    assert.equal(after.hasPaidAccess, false);
    assert.equal(after.kind === "expired" && after.reason, "trial_ended");
  });

  it("does not count a clock behind the account's creation as a negative day", () => {
    const early = resolveAccess({ trialStartedAtMs: START, nowMs: START - 5000, subscription: null });
    assert.equal(early.kind === "trial" && early.day, 1);
  });
});

describe("a subscription", () => {
  it("opens the product whether or not the trial is over", () => {
    for (const now of [at(1), at(40)]) {
      const access = resolveAccess({ trialStartedAtMs: START, nowMs: now, subscription: sub() });
      assert.equal(access.kind, "subscribed");
      assert.equal(access.hasPaidAccess, true);
    }
  });

  it("reads a portal cancel that sets cancel_at without cancel_at_period_end (flexible billing)", () => {
    const access = resolveAccess({
      trialStartedAtMs: START,
      nowMs: at(20),
      subscription: sub({ cancelAtPeriodEnd: false, cancelAtMs: at(37) }),
    });
    assert.equal(access.kind, "subscribed");
    assert.equal(access.kind === "subscribed" && access.cancelAtPeriodEnd, true, "shown as ending");
    assert.equal(access.kind === "subscribed" && access.cancelAtMs, at(37));
    assert.equal(access.hasPaidAccess, true, "still open until Stripe ends it");
  });

  it("stays open after a cancel until the paid month ends (Stripe keeps it active)", () => {
    const access = resolveAccess({
      trialStartedAtMs: START,
      nowMs: at(30),
      subscription: sub({ cancelAtPeriodEnd: true }),
    });
    assert.equal(access.kind === "subscribed" && access.cancelAtPeriodEnd, true);
  });

  it("stays open while a failed card is retried, and says so", () => {
    const access = resolveAccess({
      trialStartedAtMs: START,
      nowMs: at(40),
      subscription: sub({ status: "past_due" }),
    });
    assert.equal(access.kind, "payment_issue");
    assert.equal(access.hasPaidAccess, true);
  });

  for (const status of ["canceled", "unpaid", "incomplete", "incomplete_expired", "paused"] as const) {
    it(`closes when it is ${status} and the trial is over`, () => {
      const access = resolveAccess({ trialStartedAtMs: START, nowMs: at(40), subscription: sub({ status }) });
      assert.equal(access.kind, "expired");
      assert.equal(access.kind === "expired" && access.reason, "subscription_ended");
    });
  }

  it("does not take away trial days from someone whose first payment is still incomplete", () => {
    const access = resolveAccess({
      trialStartedAtMs: START,
      nowMs: at(2),
      subscription: sub({ status: "incomplete" }),
    });
    assert.equal(access.kind, "trial");
  });
});

describe("screens that stay open after the trial", () => {
  it("keeps billing and settings (account, export, deletion) reachable", () => {
    assert.equal(isAlwaysOpen("/app/billing"), false, "billing lives inside Settings");
    assert.equal(isAlwaysOpen("/app/settings"), true);
    assert.equal(isAlwaysOpen("/app/settings/export"), true);
  });

  it("closes everything else, including look-alike paths", () => {
    for (const path of ["/app", "/app/trades", "/app/ai-coach", "/app/settingsx", "/app/billing-old"]) {
      assert.equal(isAlwaysOpen(path), false, path);
    }
  });
});

describe("days left and the once-only reminders", () => {
  it("counts today: 7 on day 1, 1 on the last day", () => {
    const first = resolveAccess({ trialStartedAtMs: START, nowMs: START, subscription: null });
    const last = resolveAccess({ trialStartedAtMs: START, nowMs: at(7) - 1, subscription: null });
    assert.equal(first.kind === "trial" && first.daysLeft, 7);
    assert.equal(last.kind === "trial" && last.daysLeft, 1);
  });

  it("shows today's reminder until it is dismissed, then never again", () => {
    const day3 = resolveAccess({ trialStartedAtMs: START, nowMs: at(2, 1), subscription: null });
    assert.equal(noticeToShow(day3, {}), "day3");
    assert.equal(noticeToShow(day3, { day3: at(2, 5) }), null);
  });

  it("dismissing day 3 does not hide day 6", () => {
    const day6 = resolveAccess({ trialStartedAtMs: START, nowMs: at(5, 1), subscription: null });
    assert.equal(noticeToShow(day6, { day3: at(2, 5) }), "day6");
  });

  it("shows nothing to a subscriber or after the trial", () => {
    const paid = resolveAccess({ trialStartedAtMs: START, nowMs: at(2, 1), subscription: sub() });
    const over = resolveAccess({ trialStartedAtMs: START, nowMs: at(8), subscription: null });
    assert.equal(noticeToShow(paid, {}), null);
    assert.equal(noticeToShow(over, {}), null);
  });
});

describe("one trial per person", () => {
  it("folds case, plus-tags and Gmail dots into one address", () => {
    const one = "placeholderuser@gmail.com";
    for (const variant of [
      "PlaceholderUser@Gmail.com",
      "placeholder.user@gmail.com",
      "p.l.a.c.e.h.o.l.d.e.r.user+again@googlemail.com",
      "  placeholderuser+2@gmail.com ",
    ]) {
      assert.equal(normaliseTrialEmail(variant), one, variant);
    }
  });

  it("keeps dots outside Gmail, where they can be different people", () => {
    assert.equal(normaliseTrialEmail("Placeholder.Other+x@Outlook.com"), "placeholder.other@outlook.com");
    assert.notEqual(normaliseTrialEmail("placeholder.other@outlook.com"), normaliseTrialEmail("placeholderother@outlook.com"));
  });

  it("leaves malformed input alone rather than inventing an address", () => {
    assert.equal(normaliseTrialEmail("not-an-email"), "not-an-email");
    assert.equal(normaliseTrialEmail("+tag@gmail.com"), "+tag@gmail.com");
  });
});
