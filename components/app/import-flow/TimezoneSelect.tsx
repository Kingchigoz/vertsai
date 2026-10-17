"use client";
import { useMemo } from "react";

/*
 * Every timezone the browser knows, the trader's own first, then the common trading ones.
 * A plain select keeps it accessible on every device; typing the first letters jumps to a city.
 */
const COMMON: readonly (readonly [string, string])[] = [
  ["America/New_York", "New York (Eastern time)"], ["America/Chicago", "Chicago (Central time)"], ["UTC", "UTC"], ["Europe/London", "London"],
  ["America/Los_Angeles", "Los Angeles (Pacific time)"], ["Europe/Berlin", "Frankfurt and Central Europe"], ["Asia/Tokyo", "Tokyo"], ["Asia/Hong_Kong", "Hong Kong"], ["Australia/Sydney", "Sydney"],
];
const offset = (tz: string) => { try { return new Intl.DateTimeFormat("en-GB", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date()).find(p => p.type === "timeZoneName")?.value ?? ""; } catch { return ""; } };
const city = (tz: string) => tz.split("/").slice(1).join(", ").replaceAll("_", " ") || tz;

export function TimezoneSelect({ id, value, onChange, className }: { id: string; value: string; onChange(value: string): void; className: string }) {
  const options = useMemo(() => {
    const all = typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : COMMON.map(([tz]) => tz);
    const mine = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return { all, mine };
  }, []);
  return <select id={id} className={className} value={value} onChange={event => onChange(event.target.value)}>
    <option value="" disabled>Choose the timezone</option>
    {options.mine && <optgroup label="Your timezone"><option value={options.mine}>{city(options.mine)}, {offset(options.mine)}</option></optgroup>}
    <optgroup label="Common for trading">{COMMON.map(([tz, label]) => <option key={tz} value={tz}>{label}, {offset(tz)}</option>)}</optgroup>
    <optgroup label={`Every timezone (${options.all.length})`}>{options.all.map(tz => <option key={tz} value={tz}>{city(tz)} ({tz.split("/")[0]!.replaceAll("_", " ")}), {offset(tz)}</option>)}</optgroup>
  </select>;
}

export const timezoneLabel = (tz: string) => COMMON.find(([value]) => value === tz)?.[1].replace(/ \(.*\)$/, "") ?? city(tz);
