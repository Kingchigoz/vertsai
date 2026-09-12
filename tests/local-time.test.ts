import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  describeInstant,
  isCalendarDate,
  isClockTime,
  localFieldsOf,
  offsetMinutesAt,
  resolveLocalInstant,
} from "../lib/trading/local-time.ts";

/**
 * A local time is what a trader types. An instant is what gets stored. These are the
 * cases where the two do not correspond one-to-one, which is the only reason this
 * module exists.
 */
const NY = "America/New_York";

function utc(local: ReturnType<typeof resolveLocalInstant>): string {
  assert.ok(local);
  return new Date(local.instant).toISOString();
}

describe("offsets", () => {
  it("reads the zone's real offset, not a fixed one", () => {
    assert.equal(offsetMinutesAt(new Date("2026-01-15T12:00:00Z"), NY), -300);
    assert.equal(offsetMinutesAt(new Date("2026-07-15T12:00:00Z"), NY), -240);
  });

  it("handles zones that are not a whole hour from UTC", () => {
    assert.equal(offsetMinutesAt(new Date("2026-06-01T00:00:00Z"), "Asia/Kathmandu"), 345);
    assert.equal(offsetMinutesAt(new Date("2026-06-01T00:00:00Z"), "Australia/Adelaide"), 570);
    assert.equal(offsetMinutesAt(new Date("2026-12-31T00:00:00Z"), "Pacific/Chatham"), 825);
  });
});

describe("resolving a typed time", () => {
  it("is exact through a standard-time date", () => {
    assert.equal(utc(resolveLocalInstant("2026-01-15", "09:30", NY)), "2026-01-15T14:30:00.000Z");
  });

  it("is exact through a daylight-time date", () => {
    assert.equal(utc(resolveLocalInstant("2026-07-15", "09:30", NY)), "2026-07-15T13:30:00.000Z");
  });

  it("records the offset that actually applied, not a constant", () => {
    assert.equal(resolveLocalInstant("2026-01-15", "09:30", NY)?.instant, "2026-01-15T09:30:00-05:00");
    assert.equal(resolveLocalInstant("2026-07-15", "09:30", NY)?.instant, "2026-07-15T09:30:00-04:00");
  });

  it("keeps sub-hour offsets exact", () => {
    assert.equal(
      resolveLocalInstant("2026-06-01", "12:00", "Asia/Kathmandu")?.instant,
      "2026-06-01T12:00:00+05:45",
    );
    assert.equal(utc(resolveLocalInstant("2026-06-01", "12:00", "Asia/Kathmandu")), "2026-06-01T06:15:00.000Z");
  });

  /*
   * 02:30 on 8 March 2026 is not a time in New York — the clocks go straight from 02:00
   * to 03:00. Anything that silently accepted it would put the fill an hour from where
   * the trader said it was, and could file it on the wrong trading day.
   */
  it("says so when the typed time does not exist", () => {
    const result = resolveLocalInstant("2026-03-08", "02:30", NY);
    assert.equal(result?.shifted, true);
    assert.equal(result?.localTime, "03:30");
    assert.equal(result?.instant, "2026-03-08T03:30:00-04:00");
  });

  it("does not flag the hour either side of the gap", () => {
    assert.equal(resolveLocalInstant("2026-03-08", "01:30", NY)?.shifted, false);
    assert.equal(resolveLocalInstant("2026-03-08", "03:30", NY)?.shifted, false);
  });

  /* 01:30 on 1 November 2026 happens twice. The earlier one is used, and it is said. */
  it("says so when the typed time happens twice, and takes the first", () => {
    const result = resolveLocalInstant("2026-11-01", "01:30", NY);
    assert.equal(result?.ambiguous, true);
    assert.equal(result?.instant, "2026-11-01T01:30:00-04:00");
    assert.equal(utc(result), "2026-11-01T05:30:00.000Z");
  });

  it("does not flag the hour either side of the repeat", () => {
    assert.equal(resolveLocalInstant("2026-11-01", "00:30", NY)?.ambiguous, false);
    assert.equal(resolveLocalInstant("2026-11-01", "02:30", NY)?.ambiguous, false);
  });

  it("refuses input that is not a date and a time", () => {
    assert.equal(resolveLocalInstant("", "09:30", NY), null);
    assert.equal(resolveLocalInstant("2026-02-30", "09:30", NY), null);
    assert.equal(resolveLocalInstant("2026-03-08", "24:00", NY), null);
    assert.equal(resolveLocalInstant("2026-03-08", "9:30", NY), null);
  });

  it("accepts a leap day and rejects one that is not", () => {
    assert.ok(resolveLocalInstant("2028-02-29", "09:30", NY));
    assert.equal(resolveLocalInstant("2026-02-29", "09:30", NY), null);
  });
});

describe("round trip", () => {
  it("brings a stored instant back as the fields that produced it", () => {
    for (const [date, time] of [
      ["2026-01-15", "09:30"],
      ["2026-07-15", "16:00"],
      ["2026-11-01", "23:59"],
      ["2026-12-31", "00:00"],
    ] as const) {
      const resolved = resolveLocalInstant(date, time, NY);
      assert.ok(resolved);
      assert.deepEqual(localFieldsOf(resolved.instant, NY), { date, time });
    }
  });

  it("re-expresses an instant in whatever zone it is asked about", () => {
    // Midnight UTC on the 1st is still the previous evening in New York.
    assert.deepEqual(localFieldsOf("2026-06-01T00:00:00Z", NY), {
      date: "2026-05-31",
      time: "20:00",
    });
  });

  it("returns empty fields rather than throwing on an unparseable instant", () => {
    assert.deepEqual(localFieldsOf("not an instant", NY), { date: "", time: "" });
  });

  it("formats from the instant itself", () => {
    assert.equal(
      describeInstant(Date.parse("2026-07-15T13:30:00Z"), NY).instant,
      "2026-07-15T09:30:00-04:00",
    );
  });
});

describe("field shapes", () => {
  it("accepts real dates and clock times only", () => {
    assert.equal(isCalendarDate("2026-06-01"), true);
    assert.equal(isCalendarDate("2026-6-1"), false);
    assert.equal(isCalendarDate("2026-13-01"), false);
    assert.equal(isCalendarDate(null), false);

    assert.equal(isClockTime("00:00"), true);
    assert.equal(isClockTime("23:59"), true);
    assert.equal(isClockTime("23:60"), false);
    assert.equal(isClockTime(""), false);
  });
});
