import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  InvalidInstantError,
  civilTimeAt,
  computeTradingDay,
} from "../lib/trading/trading-day.ts";

const NY = "America/New_York";
const day = computeTradingDay;

describe("trading day — the default midnight boundary", () => {
  it("uses the local calendar day, not the UTC one", () => {
    // 23:30 on the 10th in New York is already the 11th in UTC.
    assert.equal(day("2026-03-11T03:30:00Z", NY), "2026-03-10");
    assert.equal(day("2026-03-10T14:30:00Z", NY), "2026-03-10");
  });

  it("rolls over at local midnight", () => {
    // New York is on EDT (UTC-4) by 11 March, so midnight local is 04:00Z.
    assert.equal(day("2026-03-11T03:59:00Z", NY), "2026-03-10"); // 23:59 EDT
    assert.equal(day("2026-03-11T04:00:00Z", NY), "2026-03-11"); // 00:00 EDT
  });

  it("differs between accounts in different zones for the same instant", () => {
    const instant = "2026-03-10T16:30:00Z";
    assert.equal(day(instant, NY), "2026-03-10"); // 12:30
    assert.equal(day(instant, "Asia/Tokyo"), "2026-03-11"); // 01:30 next day
    assert.equal(day(instant, "Europe/London"), "2026-03-10"); // 16:30
    assert.equal(day(instant, "UTC"), "2026-03-10");
    assert.equal(day(instant, "Australia/Sydney"), "2026-03-11"); // 03:30 next day
  });
});

describe("trading day — daylight saving", () => {
  it("is right either side of the spring-forward gap", () => {
    // 2026-03-08, New York jumps 02:00 → 03:00. Both instants are on the 8th.
    assert.equal(day("2026-03-08T06:30:00Z", NY), "2026-03-08"); // 01:30 EST
    assert.equal(day("2026-03-08T07:30:00Z", NY), "2026-03-08"); // 03:30 EDT
  });

  it("is right for both passes of the fall-back hour", () => {
    // 2026-11-01, 01:30 happens twice in New York. Storing instants makes it
    // unambiguous — a local wall-clock time could not tell these apart.
    assert.equal(day("2026-11-01T05:30:00Z", NY), "2026-11-01"); // 01:30 EDT
    assert.equal(day("2026-11-01T06:30:00Z", NY), "2026-11-01"); // 01:30 EST
  });

  it("does not shift the date across a DST change", () => {
    // The evening before and the morning after a transition stay on their own days.
    assert.equal(day("2026-03-08T04:30:00Z", NY), "2026-03-07"); // 23:30 on the 7th
    assert.equal(day("2026-03-08T13:00:00Z", NY), "2026-03-08"); // 09:00 on the 8th
  });

  it("handles a southern-hemisphere transition", () => {
    // Sydney moves off DST on 2026-04-05.
    assert.equal(day("2026-04-04T15:30:00Z", "Australia/Sydney"), "2026-04-05");
    assert.equal(day("2026-04-05T15:30:00Z", "Australia/Sydney"), "2026-04-06");
  });
});

describe("trading day — a custom session boundary", () => {
  it("puts an evening session on the next day", () => {
    const boundary = 17 * 60; // 17:00 local
    assert.equal(day("2026-03-10T20:59:00Z", NY, boundary), "2026-03-10"); // 16:59
    assert.equal(day("2026-03-10T21:00:00Z", NY, boundary), "2026-03-11"); // 17:00
    assert.equal(day("2026-03-11T04:00:00Z", NY, boundary), "2026-03-11"); // 23:00
    assert.equal(day("2026-03-11T12:00:00Z", NY, boundary), "2026-03-11"); // 08:00
  });

  it("carries a Sunday evening open into Monday's session", () => {
    // Sunday 2026-03-08, 18:00 New York.
    assert.equal(day("2026-03-08T22:00:00Z", NY, 18 * 60), "2026-03-09");
  });

  it("rolls a month and a year correctly", () => {
    assert.equal(day("2026-03-31T22:00:00Z", NY, 17 * 60), "2026-04-01");
    assert.equal(day("2026-12-31T22:00:00Z", NY, 17 * 60), "2027-01-01");
  });

  it("treats midnight as no roll-forward at all", () => {
    for (const instant of ["2026-03-10T05:00:00Z", "2026-03-10T16:00:00Z"]) {
      assert.equal(day(instant, NY, 0), day(instant, NY));
    }
  });

  it("handles a leap day", () => {
    assert.equal(day("2028-02-29T15:00:00Z", NY), "2028-02-29");
    assert.equal(day("2028-02-29T22:00:00Z", NY, 17 * 60), "2028-03-01");
  });
});

describe("trading day — invalid input", () => {
  it("refuses a malformed instant", () => {
    assert.throws(() => day("not-a-date", NY), InvalidInstantError);
    assert.throws(() => day("", NY), InvalidInstantError);
  });

  it("refuses an impossible boundary", () => {
    for (const boundary of [-1, 1440, 1.5]) {
      assert.throws(() => day("2026-03-10T14:00:00Z", NY, boundary), /boundary/);
    }
  });

  it("reads the local wall clock at an instant", () => {
    const civil = civilTimeAt(new Date("2026-03-10T14:30:00Z"), NY);
    assert.deepEqual(civil, { year: 2026, month: 3, day: 10, hour: 10, minute: 30 });
  });

  it("normalises a midnight rendered as hour 24", () => {
    const civil = civilTimeAt(new Date("2026-03-11T04:00:00Z"), NY);
    assert.equal(civil.hour, 0, "some ICU versions render midnight as 24");
    assert.equal(civil.day, 11);
  });
});
