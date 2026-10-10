"use server";

import { getSessionUser } from "@/lib/auth/session";
import { createAccount, getAccount, listAccounts } from "@/lib/firestore/accounts";
import { createSetup } from "@/lib/firestore/setups";
import { createTrade } from "@/lib/firestore/trades";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";
import { validateAccountInput } from "@/lib/trading/accounts";
import { validateSetupInput } from "@/lib/trading/playbook";
import { buildTradeEntry } from "@/lib/trading/trade-entry";

/**
 * Dev-only: the synthetic QA target for Vertsai Insights.
 *
 * Three months of weekday sessions with patterns planted on purpose, so the populated Insights
 * screen can be verified against findings whose truth is known: the trade right after a loss
 * does worse, Tuesdays do worse, the QA setup does better, and the last five sessions are green.
 * Everything else is noise from a fixed seed, so the history is the same every time it is made.
 *
 * A second account (seedInsightsQaSecond), in CAD, is there for All accounts: the trade after a
 * loss does worse there too (the same pattern in two accounts, in two currencies), and Fridays do
 * better (a finding of its own).
 *
 * Created through the same validators and repository functions the product's own forms use, so
 * every trade is stored exactly as a typed-in one would be. Every name says it is synthetic.
 * Refuses anywhere but development against vertsai-dev, needs a verified session, and will not
 * create the account twice. Listed for removal in docs/insights-qa-data.md.
 */

const QA_ACCOUNT_NAME = "QA Insights (synthetic)";
const TAG = "(synthetic QA)";
const FIRST_DAY = "2026-07-06";
const LAST_DAY = "2026-10-06";

function refusal(): string | null {
  if (process.env.NODE_ENV !== "development" || process.env.VERTSAI_ENV !== "development") return "Dev only.";
  if (process.env.FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== DEVELOPMENT_PROJECT_ID) return "Not vertsai-dev.";
  return null;
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

interface Planned {
  day: string;
  open: number;
  hold: number;
  symbol: string;
  direction: "long" | "short";
  setup: boolean;
  pnlCents: number;
}

type Variant = "primary" | "second";

function plan(variant: Variant): Planned[] {
  const second = variant === "second";
  const r = rng(second ? 20261008 : 20261007);
  const trades: Planned[] = [];
  const days: string[] = [];
  for (let d = new Date(`${FIRST_DAY}T00:00:00Z`); d.toISOString().slice(0, 10) <= LAST_DAY; d.setUTCDate(d.getUTCDate() + 1)) {
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) days.push(d.toISOString().slice(0, 10));
  }
  days.forEach((day, n) => {
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    const tuesday = !second && weekday === 2;
    const friday = second && weekday === 5;
    const closing = !second && n >= days.length - 5;
    const count = closing ? 2 : 2 + Math.floor(r() * 4);
    let lastLost: boolean = false;
    for (let i = 0; i < count; i += 1) {
      const setup = !second && r() < 0.4;
      let win: number = 0.5 + (setup ? 0.17 : 0) - (tuesday ? 0.17 : 0) + (friday ? 0.2 : 0) - (lastLost ? 0.24 : 0);
      if (closing) win = 1;
      const won: boolean = r() < win;
      const size = won ? 6000 + Math.round(r() * 8000) : 5000 + Math.round(r() * 6000);
      const pnlCents: number = won ? size : -size;
      trades.push({
        day,
        open: 9 * 60 + 35 + i * 28 + Math.floor(r() * 6),
        hold: 4 + Math.floor(r() * 14),
        symbol: ["SYNA", "SYNB", "SYNC"][Math.floor(r() * 3)]!,
        direction: r() < 0.5 ? "long" : "short",
        setup,
        pnlCents,
      });
      lastLost = pnlCents < 0;
    }
  });
  return trades;
}

export interface SeedResult {
  ok: boolean;
  message: string;
  accountId?: string;
  setupId?: string | null;
  trades?: number;
  errors?: string[];
}

export async function seedInsightsQa(): Promise<SeedResult> {
  return seed("primary");
}

export async function seedInsightsQaSecond(): Promise<SeedResult> {
  return seed("second");
}

const SECOND_ACCOUNT_NAME = "QA Insights CAD (synthetic)";

async function seed(variant: Variant): Promise<SeedResult> {
  const refused = refusal();
  if (refused) return { ok: false, message: refused };
  const user = await getSessionUser();
  if (!user) return { ok: false, message: "Not signed in." };
  const uid = user.uid;
  const name = variant === "second" ? SECOND_ACCOUNT_NAME : QA_ACCOUNT_NAME;

  const existing = (await listAccounts(uid)).find((a) => a.name === name);
  if (existing) return { ok: false, message: `${name} already exists (${existing.id}); nothing created.`, accountId: existing.id };

  const accountCheck = validateAccountInput({
    name,
    category: "cash",
    markets: ["stocks"],
    currency: variant === "second" ? "CAD" : "USD",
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
  const setupCheck = variant === "second" ? null : validateSetupInput({
    name: `QA Pullback ${TAG}`,
    market: "stocks",
    direction: "both",
    description: `Synthetic setup for Insights QA ${TAG}`,
    rules: { conditions: [{ id: "", text: `Trend established ${TAG}` }], entry: [{ id: "", text: `First pullback holds ${TAG}` }], invalidation: [{ id: "", text: `Pullback breaks structure ${TAG}` }] },
    details: { setupType: "", tradingStyle: "", timeframes: [], bestConditions: [], avoidWhen: [], notes: "" },
  } as unknown as Parameters<typeof validateSetupInput>[0]);
  if (setupCheck?.ok) setupId = await createSetup(uid, setupCheck.draft);
  else if (setupCheck) errors.push(`setup: ${Object.values(setupCheck.errors).join("; ")}`);

  let created = 0;
  for (const t of plan(variant)) {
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
        entryTime: clock(t.open),
        entryPrice: entry.toFixed(4),
        quantity: "100",
        stillOpen: false,
        exitDate: t.day,
        exitTime: clock(t.open + t.hold),
        exitPrice: exitPrice.toFixed(4),
        fills: [],
        fees: "0",
        instrument: {},
      } as Parameters<typeof buildTradeEntry>[0],
      account,
    );
    if (!built.ok) {
      errors.push(`${t.day} ${clock(t.open)}: ${built.message ?? JSON.stringify(built.errors)}`);
      continue;
    }
    await createTrade(uid, built.input);
    created += 1;
  }
  return { ok: errors.length === 0, message: `Created ${name} with ${created} trades.`, accountId, setupId, trades: created, errors };
}
