import type { LucideIcon } from "lucide-react";
import { BookOpen, LineChart, Wallet } from "lucide-react";

/**
 * What a trader has to do before Vertsai can tell them anything.
 *
 * The product has one hard dependency and it is not obvious from the outside: a trade
 * belongs to an account. Not as a filing convenience — the account is what decides
 * whose capital was at risk, which currency the figures are in and which trading day
 * the fills land on. A trade cannot exist without one, so the first screen a new trader
 * sees has to say so rather than inviting them into a form that will refuse them.
 *
 * Hence the order: account, then trade, then setup. The previous order asked for a
 * trade first and was simply wrong about the product.
 *
 * This is onboarding, not a permanent fixture. Once a trader has an account and a
 * trade, the rail has nothing left to teach and Home stops showing it — a dashboard
 * that keeps instructing someone who has been using it for a month is a dashboard that
 * has stopped paying attention.
 */
export type OnboardingStage = "no-accounts" | "no-trades" | "underway";

export interface OnboardingFacts {
  hasAccounts: boolean;
  hasTrades: boolean;
}

/**
 * Trades are only reachable through an account, so "trades but no accounts" is not a
 * state the product can produce. If it ever appears, the missing account is the
 * blocking problem and the trader is sent to fix that first.
 */
export function onboardingStage({ hasAccounts, hasTrades }: OnboardingFacts): OnboardingStage {
  if (!hasAccounts) return "no-accounts";
  if (!hasTrades) return "no-trades";
  return "underway";
}

/** Whether the getting-started rail still has something to say. */
export function showsStartHere(stage: OnboardingStage): boolean {
  return stage !== "underway";
}

export interface OnboardingCall {
  label: string;
  href: string;
}

/**
 * The one action Home leads with.
 *
 * Always the next thing that is actually possible. Offering "add your first trade" to
 * someone with no account is an invitation to a refusal, and the refusal would be
 * correct — which makes the invitation the bug.
 */
export function primaryCall(stage: OnboardingStage): OnboardingCall {
  switch (stage) {
    case "no-accounts":
      return { label: "Create your first account", href: "/app/accounts/new" };
    case "no-trades":
      return { label: "Add your first trade", href: "/app/trades/new" };
    case "underway":
      return { label: "Add a trade", href: "/app/trades/new" };
  }
}

/** The Playbook path is never removed; a trader may write a setup at any point. */
export const SECONDARY_CALL: OnboardingCall = {
  label: "Define a setup",
  href: "/app/playbook",
};

export interface OnboardingStep {
  icon: LucideIcon;
  title: string;
  body: string;
  href: string;
  /** True once the trader has done it. Drawn as complete rather than removed. */
  done: boolean;
}

export function onboardingSteps(facts: OnboardingFacts): OnboardingStep[] {
  return [
    {
      icon: Wallet,
      title: "Create an account",
      body: "Evaluation, funded or cash — give your trades somewhere to belong.",
      href: "/app/accounts/new",
      done: facts.hasAccounts,
    },
    {
      icon: LineChart,
      title: "Record a trade",
      body: "What you did, and the account you traded from.",
      href: "/app/trades/new",
      done: facts.hasTrades,
    },
    {
      /*
       * Never marked done. A playbook is not a box to tick — a trader adds to it for
       * as long as they trade — and claiming it complete after one setup would be the
       * product telling a lie about its own subject.
       */
      icon: BookOpen,
      title: "Write a setup",
      body: "Your rules, in your words, before the pressure.",
      href: "/app/playbook",
      done: false,
    },
  ];
}

/* ────────────────────────────────────────────────── returning from a detour ───── */

/**
 * Where account creation should go when it finishes.
 *
 * A trader who reached the account form from Trades wanted a trade, not an account —
 * the account was an obstacle. Dropping them on the accounts list afterwards makes
 * them find their way back and start again, so the flow continues into Add Trade with
 * the account they just made already chosen.
 *
 * ─── Why this is one word and not a URL ────────────────────────────────────────────
 *
 * A `?next=` carrying a path is an open redirect waiting to happen, and even confined
 * to same-origin it lets a caller aim a successful POST at any route it likes. This
 * carries a single literal instead. The server matches it and picks the destination
 * itself, so the worst a tampered value can do is nothing at all.
 */
export const TRADE_INTENT = "trade";

export function isTradeIntent(value: unknown): boolean {
  return value === TRADE_INTENT;
}

/** Where a trade-intent account creation lands, given the account it just made. */
export function accountCreatedReturn(accountId: string): string {
  return `/app/trades/new?account=${encodeURIComponent(accountId)}&restore=1`;
}
