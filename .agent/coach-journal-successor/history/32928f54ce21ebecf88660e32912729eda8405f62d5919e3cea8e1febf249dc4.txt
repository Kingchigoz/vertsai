"use server";

import { saveTradeJournal } from "@/lib/firestore/trade-journals";
import { getSessionUser } from "@/lib/auth/session";
import { readCoachId, readStyle } from "@/lib/coach";
import { createAccount, getAccount, listAccounts } from "@/lib/firestore/accounts";
import { saveCoachProfile } from "@/lib/firestore/coach";
import { saveReview } from "@/lib/firestore/reviews";
import { createSetup } from "@/lib/firestore/setups";
import { createTrade } from "@/lib/firestore/trades";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";
import { validateAccountInput } from "@/lib/trading/accounts";
import { validateSetupInput } from "@/lib/trading/playbook";
import { validateReviewInput } from "@/lib/trading/review";
import { buildTradeEntry } from "@/lib/trading/trade-entry";

/**
 * Dev-only: the synthetic QA target for Vertsai Coach.
 *
 * Everything is created through the same validators and repository functions the product's own
 * forms use (Add Account, Add Trade, the trade review, Playbook), so the trades, results and
 * reviews are exactly what Vertsai would have stored had a trader typed them in. Every name and
 * every word of free text says it is synthetic. Refuses anywhere but development against
 * vertsai-dev, needs a verified session, and will not create the account twice.
 */

const QA_ACCOUNT_NAME = "QA Coach (synthetic)";
const TAG = "(synthetic QA)";

function refusal(): string | null {
  if (process.env.NODE_ENV !== "development" || process.env.VERTSAI_ENV !== "development") return "Dev only.";
  if (process.env.FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID) return "Not vertsai-dev.";
  return null;
}

type Plan = "yes" | "partly" | "no";
interface SyntheticTrade {
  day: string;
  time: string;
  minutes: number;
  symbol: "SYNA" | "SYNB";
  direction: "long" | "short";
  /** Result in cents on 100 shares; the trade engine derives the stored figure from the prices. */
  pnlCents: number;
  open?: boolean;
  setup?: boolean;
  postTrade?: string;
  review?: { plan: Plan; execution: "clean" | "okay" | "poor"; factors: string[]; mindset?: string; differently?: string; wentWell?: string };
}

const yes = (execution: "clean" | "okay" = "clean", wentWell?: string) => ({ plan: "yes" as const, execution, factors: ["none"], wentWell });
const revenge = (mindset: string) => ({ plan: "no" as const, execution: "poor" as const, factors: ["revenge", "impatience"], mindset, differently: `Stop after the first loss and step away ${TAG}` });

/** Ten synthetic sessions: early-loss overtrading, disciplined days, an impulsive re-entry, recoveries. */
const TRADES: SyntheticTrade[] = [
  /* Wed 23 Sep: a disciplined winning day. */
  { day: "2026-09-23", time: "09:42", minutes: 18, symbol: "SYNA", direction: "long", pnlCents: 12000, setup: true, review: yes("clean", `Waited for the opening range break ${TAG}`) },
  { day: "2026-09-23", time: "10:31", minutes: 22, symbol: "SYNB", direction: "long", pnlCents: 8500, setup: true, review: yes() },
  /* Thu 24 Sep: early planned loss, then five unplanned trades. */
  { day: "2026-09-24", time: "09:38", minutes: 9, symbol: "SYNA", direction: "long", pnlCents: -9000, setup: true, review: yes("okay") },
  { day: "2026-09-24", time: "09:51", minutes: 4, symbol: "SYNA", direction: "short", pnlCents: -6000, review: revenge(`Wanted the first loss back immediately ${TAG}`) },
  { day: "2026-09-24", time: "10:02", minutes: 6, symbol: "SYNB", direction: "long", pnlCents: 4000, review: revenge(`Chasing ${TAG}`) },
  { day: "2026-09-24", time: "10:14", minutes: 5, symbol: "SYNA", direction: "short", pnlCents: -11000, review: revenge(`Doubled down out of frustration ${TAG}`) },
  { day: "2026-09-24", time: "10:26", minutes: 7, symbol: "SYNB", direction: "short", pnlCents: -7500, review: revenge(`Tilted ${TAG}`) },
  { day: "2026-09-24", time: "11:05", minutes: 8, symbol: "SYNA", direction: "long", pnlCents: 3000, review: revenge(`Trying to finish green ${TAG}`) },
  /* Fri 25 Sep: an early planned loss, and they stopped: a disciplined loss. */
  { day: "2026-09-25", time: "09:45", minutes: 11, symbol: "SYNB", direction: "long", pnlCents: -7000, setup: true, postTrade: `Stopped for the day after this, per plan ${TAG}`, review: yes("clean", `Took the stop and walked away ${TAG}`) },
  /* Mon 28 Sep: early planned loss, then overtrading. */
  { day: "2026-09-28", time: "09:40", minutes: 10, symbol: "SYNA", direction: "long", pnlCents: -8000, setup: true, review: yes("okay") },
  { day: "2026-09-28", time: "09:56", minutes: 3, symbol: "SYNA", direction: "short", pnlCents: -9500, review: revenge(`Revenge entry ${TAG}`) },
  { day: "2026-09-28", time: "10:08", minutes: 6, symbol: "SYNB", direction: "long", pnlCents: -6000, review: revenge(`No setup ${TAG}`) },
  { day: "2026-09-28", time: "10:20", minutes: 9, symbol: "SYNB", direction: "short", pnlCents: 5000, review: revenge(`Got lucky ${TAG}`) },
  { day: "2026-09-28", time: "10:41", minutes: 6, symbol: "SYNA", direction: "long", pnlCents: -12000, review: revenge(`Size too big ${TAG}`) },
  { day: "2026-09-28", time: "11:12", minutes: 5, symbol: "SYNA", direction: "short", pnlCents: -4000, review: revenge(`Couldn't stop ${TAG}`) },
  /* Tue 29 Sep: a planned winning day, one unreviewed trade. */
  { day: "2026-09-29", time: "09:44", minutes: 25, symbol: "SYNB", direction: "long", pnlCents: 15000, setup: true, review: yes("clean") },
  { day: "2026-09-29", time: "10:35", minutes: 12, symbol: "SYNA", direction: "long", pnlCents: -4500, setup: true, review: yes("okay") },
  { day: "2026-09-29", time: "11:20", minutes: 20, symbol: "SYNB", direction: "long", pnlCents: 9000, setup: true },
  /* Wed 30 Sep: planned trades, one impulsive re-entry two minutes after a stop. */
  { day: "2026-09-30", time: "09:41", minutes: 15, symbol: "SYNA", direction: "long", pnlCents: 6250, setup: true, review: yes() },
  { day: "2026-09-30", time: "10:05", minutes: 1, symbol: "SYNA", direction: "short", pnlCents: -5000, setup: true, review: yes("okay") },
  { day: "2026-09-30", time: "10:07", minutes: 4, symbol: "SYNA", direction: "short", pnlCents: -13750, postTrade: `Re-entered two minutes after the stop at double size ${TAG}`, review: { plan: "no", execution: "poor", factors: ["revenge", "poor-sizing"], mindset: `I was sure it was going lower and wanted the loss back ${TAG}` } },
  { day: "2026-09-30", time: "11:20", minutes: 18, symbol: "SYNB", direction: "long", pnlCents: 4000, setup: true, review: yes("clean", `Reset and took a clean setup ${TAG}`) },
  /* Thu 1 Oct: early loss, a pause, a planned recovery. */
  { day: "2026-10-01", time: "09:39", minutes: 8, symbol: "SYNB", direction: "short", pnlCents: -5500, setup: true, review: yes("okay") },
  { day: "2026-10-01", time: "10:30", minutes: 24, symbol: "SYNA", direction: "long", pnlCents: 11000, setup: true, review: yes("clean", `Waited 30 minutes before the next setup ${TAG}`) },
  /* Fri 2 Oct: early loss, overtrading again; the last three never reviewed. */
  { day: "2026-10-02", time: "09:43", minutes: 9, symbol: "SYNA", direction: "long", pnlCents: -7000, setup: true, review: yes("okay") },
  { day: "2026-10-02", time: "09:58", minutes: 4, symbol: "SYNA", direction: "short", pnlCents: -8500, review: revenge(`Same as last Monday ${TAG}`) },
  { day: "2026-10-02", time: "10:11", minutes: 6, symbol: "SYNB", direction: "long", pnlCents: -10000 },
  { day: "2026-10-02", time: "10:25", minutes: 7, symbol: "SYNB", direction: "short", pnlCents: 3500 },
  { day: "2026-10-02", time: "10:52", minutes: 5, symbol: "SYNA", direction: "long", pnlCents: -6000 },
  /* Mon 5 Oct: early loss, a 15-minute pause, one planned trade: the disciplined recovery. */
  { day: "2026-10-05", time: "09:40", minutes: 10, symbol: "SYNB", direction: "long", pnlCents: -5000, setup: true, review: yes("okay") },
  { day: "2026-10-05", time: "10:12", minutes: 21, symbol: "SYNA", direction: "long", pnlCents: 9500, setup: true, postTrade: `Walked away for 15 minutes after the first loss ${TAG}`, review: yes("clean", `The pause worked ${TAG}`) },
  /* Tue 6 Oct: one position still open. */
  { day: "2026-10-06", time: "09:47", minutes: 0, symbol: "SYNA", direction: "long", pnlCents: 0, setup: true, open: true },
];

const pad = (n: number) => String(n).padStart(2, "0");
const addMinutes = (time: string, minutes: number) => {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + minutes;
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
};

export interface SeedResult {
  ok: boolean;
  message: string;
  accountId?: string;
  setupId?: string | null;
  tradeIds?: string[];
  reviewed?: number;
  errors?: string[];
}

export async function seedCoachQa(): Promise<SeedResult> {
  const refused = refusal();
  if (refused) return { ok: false, message: refused };
  const user = await getSessionUser();
  if (!user) return { ok: false, message: "Not signed in." };
  const uid = user.uid;

  const existing = (await listAccounts(uid)).find((a) => a.name === QA_ACCOUNT_NAME);
  if (existing) return { ok: false, message: `${QA_ACCOUNT_NAME} already exists (${existing.id}); nothing created.`, accountId: existing.id };

  const accountCheck = validateAccountInput({
    name: QA_ACCOUNT_NAME,
    category: "cash",
    markets: ["stocks"],
    currency: "USD",
    broker: `QA Broker ${TAG}`,
    startingBalance: "25000",
    propFirm: "",
    accountSize: "",
    phase: "",
    sourceAccountId: "",
    timezone: "America/New_York",
    dayBoundary: "",
    externalIds: [],
    rules: { profitTarget: "", maxLoss: "", dailyLossLimit: "", minTradingDays: "" },
  } as Parameters<typeof validateAccountInput>[0]);
  if (!accountCheck.ok) return { ok: false, message: "Account refused by validation.", errors: Object.values(accountCheck.errors).map(String) };
  const accountId = await createAccount(uid, accountCheck.draft, null);
  const account = (await getAccount(uid, accountId))!;

  const errors: string[] = [];
  let setupId: string | null = null;
  const setupCheck = validateSetupInput({
    name: `QA Opening Range ${TAG}`,
    market: "stocks",
    direction: "both",
    description: `Synthetic setup for Coach QA ${TAG}`,
    rules: { conditions: [{ id: "", text: `First 15-minute range is clear ${TAG}` }], entry: [{ id: "", text: `Break of the range with volume ${TAG}` }], invalidation: [{ id: "", text: `Back inside the range ${TAG}` }] },
    details: { setupType: "", tradingStyle: "", timeframes: [], bestConditions: [], avoidWhen: [], notes: "" },
  } as unknown as Parameters<typeof validateSetupInput>[0]);
  if (setupCheck.ok) setupId = await createSetup(uid, setupCheck.draft);
  else errors.push(`setup: ${Object.values(setupCheck.errors).join("; ")}`);

  const tradeIds: string[] = [];
  let reviewed = 0;
  for (const t of TRADES) {
    const entry = 50;
    const exitPrice = t.direction === "long" ? entry + t.pnlCents / 10000 : entry - t.pnlCents / 10000;
    const built = buildTradeEntry(
      {
        accountId,
        setupId: t.setup && setupId ? setupId : "",
        market: "stocks",
        symbol: t.symbol,
        direction: t.direction,
        mode: "simple",
        entryDate: t.day,
        entryTime: t.time,
        entryPrice: entry.toFixed(4),
        quantity: "100",
        stillOpen: Boolean(t.open),
        exitDate: t.open ? "" : t.day,
        exitTime: t.open ? "" : addMinutes(t.time, t.minutes),
        exitPrice: t.open ? "" : exitPrice.toFixed(4),
        fills: [],
        fees: "0",
        instrument: {},
      } as Parameters<typeof buildTradeEntry>[0],
      account,
    );
    if (!built.ok) {
      errors.push(`${t.day} ${t.time}: ${built.message ?? JSON.stringify(built.errors)}`);
      continue;
    }
    const tradeId = await createTrade(uid, built.input);
    tradeIds.push(tradeId);
    if(t.postTrade)await saveTradeJournal(uid,tradeId,{expectedRevision:null,preTrade:null,duringTrade:null,postTrade:t.postTrade,keyTakeaway:null});
    if (t.review) {
      const review = validateReviewInput({
        adherence: t.review.plan,
        execution: t.review.execution,
        factors: t.review.factors,
        wentWell: t.review.wentWell ?? "",
        differently: t.review.differently ?? "",
        mindset: t.review.mindset ?? "",
      });
      if (!review.ok) errors.push(`review ${t.day} ${t.time}: ${review.message}`);
      else {
        await saveReview(uid, tradeId, review.draft, null);
        reviewed += 1;
      }
    }
  }
  return { ok: errors.length === 0, message: `Created ${QA_ACCOUNT_NAME} with ${tradeIds.length} trades and ${reviewed} reviews.`, accountId, setupId, tradeIds, reviewed, errors };
}

/**
 * Sets the coach brief to a synthetic QA brief: a QA name, no personal note, and the chosen
 * coach and style. Through the same repository function setup uses. The original brief is
 * backed up and restored outside the app.
 */
export async function setQaBrief(coach: unknown, style: unknown): Promise<{ ok: boolean; message: string }> {
  const refused = refusal();
  if (refused) return { ok: false, message: refused };
  const user = await getSessionUser();
  if (!user) return { ok: false, message: "Not signed in." };
  const coachId = readCoachId(coach);
  const styleId = readStyle(style);
  if (!coachId || !styleId) return { ok: false, message: "Unknown coach or style." };
  await saveCoachProfile(user.uid, { coachId, style: styleId, preferredName: "QA Trader", note: null });
  return { ok: true, message: `Brief set: ${coachId}, ${styleId}, "QA Trader", no note.` };
}
