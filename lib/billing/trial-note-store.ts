import "server-only";

import { STYLES, coachById, type CoachId } from "@/lib/coach";
import { getAdminDb } from "@/lib/firestore/admin";
import { listAccounts } from "@/lib/firestore/accounts";
import { readMonthTrades } from "@/lib/firestore/calendar-month";
import { getCoachProfile } from "@/lib/firestore/coach";
import { getDisplayNamePreference } from "@/lib/firestore/preferences";
import { DAY_NOTE_MODEL } from "@/lib/home/day-note-model";
import { currentStoredInsights } from "@/lib/insights/store";
import { currencyExponent } from "@/lib/trading/money";

import { readStoredTrialNote, trialDays, trialFacts, trialNoteVersion, weekResults, type StoredTrialNote, type TrialFacts, type TrialTrade } from "./trial-note";

/** Where the coach's trial note is kept, beside the billing record: once per trader. */
export const trialNoteDoc = (uid: string) => getAdminDb().collection("users").doc(uid).collection("billing").doc("trialNote");

/** At most this many accounts are read for the trial week (a trial rarely has more). */
const ACCOUNTS_READ = 12;

export interface TrialScreenData {
  coachId: CoachId;
  /** First name for the coach's sign-off. */
  firstName: string;
  /** Every trade the trader has, and their accounts: "Your 128 trades across 3 accounts". */
  kept: { trades: number; accounts: number };
  /** The trial week in the main currency (the one most of the week's trades are in); null with no trades. */
  week: { startMs: number; results: (number | null)[]; symbol: string } | null;
  /** What Insights found (titles, most important first); empty when nothing is current. */
  findings: string[];
  /** The facts the note is written from, and their version; null with no trades (no note is asked for). */
  facts: TrialFacts | null;
  version: string | null;
  /** The note already written, if any. */
  stored: StoredTrialNote | null;
}

const currencySymbol = (currency: string) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).formatToParts(0).find((p) => p.type === "currency")?.value ?? `${currency} `;

/** The seven days the screen looks back on: the trial week, or the last week before a subscription ended. */
export function lookBackStart(reason: "trial_ended" | "subscription_ended", trialEndsAtMs: number, nowMs: number): number {
  return reason === "trial_ended" ? trialEndsAtMs - 7 * 86_400_000 : nowMs - 7 * 86_400_000;
}

/** The screen's data for an ended trial or subscription, looking back on the right seven days from now. */
export function readEndedScreen(uid: string, fallbackName: string | null, reason: "trial_ended" | "subscription_ended", trialEndsAtMs: number): Promise<TrialScreenData> {
  return readTrialScreen(uid, fallbackName, lookBackStart(reason, trialEndsAtMs, Date.now()));
}

/**
 * Everything the trial-ended screen draws, read on the server for a trader whose trial (or
 * subscription) has ended, for the seven days from `startMs` (lookBackStart). Reads only;
 * nothing is written and no model is called here.
 */
export async function readTrialScreen(uid: string, fallbackName: string | null, startMs: number): Promise<TrialScreenData> {
  const days = trialDays(startMs);
  const [accounts, profile, displayName, count, storedSnap] = await Promise.all([
    listAccounts(uid),
    getCoachProfile(uid).catch(() => null),
    getDisplayNamePreference(uid).catch(() => null),
    getAdminDb().collection("users").doc(uid).collection("trades").count().get().then((s) => s.data().count).catch(() => 0),
    trialNoteDoc(uid).get().catch(() => null),
  ]);
  const coach = coachById(profile?.coachId ?? null) ?? coachById("female")!;
  const firstName = (profile?.preferredName ?? displayName ?? fallbackName ?? "").trim().split(/\s+/)[0] || "there";

  /* The trial week's trades, account by account, each with its own clock and currency. */
  const read = await Promise.all(
    accounts.slice(0, ACCOUNTS_READ).map(async (account) => {
      const month = await readMonthTrades(uid, account.id, days[0]!, days[6]!).catch(() => null);
      const trades: TrialTrade[] = month?.status === "complete"
        ? month.trades.map((t) => ({ id: t.id, accountId: t.accountId, status: t.status, openedAt: t.openedAt, closedAt: t.closedAt, netPnlMinor: t.netPnlMinor, tradingDay: t.tradingDay, timezone: account.timezone }))
        : [];
      return { currency: account.currency, trades };
    }),
  );

  /* The main currency: the one most of the week's trades are in, so results can be added up honestly. */
  const byCurrency = new Map<string, TrialTrade[]>();
  for (const { currency, trades } of read) byCurrency.set(currency, [...(byCurrency.get(currency) ?? []), ...trades]);
  const [mainCurrency, mainTrades] = [...byCurrency.entries()].sort((a, b) => b[1].length - a[1].length)[0] ?? [null, []];

  const findings =
    accounts.length > 0
      ? await currentStoredInsights(uid, { kind: "all" }, accounts)
          .then((stored) => [...(stored?.report.insights ?? [])].sort((a, b) => b.importance - a.importance).map((i) => i.title).slice(0, 5))
          .catch(() => [])
      : [];

  const week =
    mainCurrency && mainTrades.length
      ? {
          startMs: Date.parse(`${days[0]}T00:00:00Z`),
          results: weekResults(days, mainTrades).map((minor) => (minor === null ? null : minor / 10 ** currencyExponent(mainCurrency))),
          symbol: currencySymbol(mainCurrency),
        }
      : null;

  const facts = mainTrades.length
    ? trialFacts({
        days,
        trades: mainTrades,
        coach: { name: coach.displayName, style: STYLES.find((s) => s.id === profile?.style)?.clause ?? null },
        name: profile?.preferredName ?? null,
        findings,
      })
    : null;

  return {
    coachId: coach.id,
    firstName,
    kept: { trades: count, accounts: accounts.length },
    week,
    findings,
    facts,
    version: facts ? trialNoteVersion(facts, DAY_NOTE_MODEL) : null,
    stored: readStoredTrialNote(storedSnap?.exists ? storedSnap.data() : null),
  };
}
