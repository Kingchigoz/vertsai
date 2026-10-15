"use client";

import { Briefcase, GraduationCap, User } from "lucide-react";

import { cn } from "@/lib/cn";
import { MARKET_SPECS, type Market } from "@/lib/trading/markets";
import styles from "./AccountPro.module.css";

/** What the form currently says, read straight from its fields. Display only. */
export interface AccountDraft {
  category: string;
  phase: string;
  name: string;
  firm: string;
  accountSize: string;
  startingBalance: string;
  currency: string;
  profitTarget: string;
  maxLoss: string;
  dailyLoss: string;
  minDays: string;
  markets: string[];
}

/** Reads the draft from the form element itself, so no field has to be rewired to feed it. */
export function readDraft(form: HTMLFormElement): AccountDraft {
  const data = new FormData(form);
  const text = (key: string) => String(data.get(key) ?? "").trim();
  return {
    category: text("category"),
    phase: text("phase"),
    name: text("name"),
    firm: text("propFirm") || text("broker"),
    accountSize: text("accountSize"),
    startingBalance: text("startingBalance"),
    currency: text("currency") || "USD",
    profitTarget: text("rules.profitTarget"),
    maxLoss: text("rules.maxLoss"),
    dailyLoss: text("rules.dailyLossLimit"),
    minDays: text("rules.minTradingDays"),
    markets: data.getAll("markets").map(String),
  };
}

function amount(value: string, currency: string): string | null {
  const number = Number(value.replace(/,/g, ""));
  if (!value || !Number.isFinite(number)) return null;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      maximumFractionDigits: Number.isInteger(number) ? 0 : 2,
    }).format(number);
  } catch {
    return null;
  }
}

/**
 * The card this account will be on Your accounts, drawn live from the form as the trader
 * types. A new account has no trades, so it shows what it opens with and, for a prop account
 * with a target, a dial at the start of its sweep. Nothing here is saved or computed for real.
 */
export function AccountFormPreview({ draft, editing = false }: { draft: AccountDraft; editing?: boolean }) {
  const prop = draft.category === "prop";
  const funded = prop && draft.phase.startsWith("funded");
  const kind = !prop ? "Personal" : funded ? "Funded" : "Evaluation";
  const Icon = !prop ? User : funded ? Briefcase : GraduationCap;
  const avatar = !prop
    ? "text-caution border-caution/50 bg-caution/10"
    : funded
      ? "text-accent border-accent/50 bg-accent/10"
      : "text-text border-line-strong bg-surface-raised";
  const badge = !prop
    ? "border-caution/40 text-caution bg-caution/10"
    : funded
      ? "border-accent/40 text-accent bg-accent/10"
      : "border-line-strong text-muted bg-surface-raised";

  const opening = amount(draft.startingBalance, draft.currency) ?? amount(draft.accountSize, draft.currency);
  const target = prop ? amount(draft.profitTarget, draft.currency) : null;
  const rules = prop
    ? [
        { term: "Daily loss", value: amount(draft.dailyLoss, draft.currency) },
        { term: "Max loss", value: amount(draft.maxLoss, draft.currency) },
        { term: editing ? "Min days" : "Days", value: draft.minDays ? (editing ? draft.minDays : `0 / ${draft.minDays}`) : null },
      ]
    : [];
  const hasRules = rules.some((rule) => rule.value);

  const R = 170;
  const arc = `M${200 - R},200 A${R},${R} 0 0 1 ${200 + R},200`;

  return (
    <div>
      <p className="text-muted text-small leading-none">Preview</p>
      <p className="text-faint mt-2 text-small leading-snug">
        {editing
          ? "Your settings at a glance. Live balance and progress are on the account page."
          : "How this account will look on Your accounts."}
      </p>

      <div className={cn(styles.card, "mt-4 flex min-h-[15rem] flex-col p-6")}>
        <div className="flex items-start justify-between gap-3">
          <span className="flex min-w-0 items-center gap-3">
            <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border", avatar)}>
              <Icon className="size-5" strokeWidth={2} aria-hidden="true" />
            </span>
            <span className="min-w-0">
              <span className={cn("block truncate text-[1rem] font-semibold tracking-[-0.01em]", !draft.name && "text-faint")}>
                {draft.name || "Account name"}
              </span>
              <span className="text-muted block truncate text-small">{draft.firm || draft.currency}</span>
            </span>
          </span>
          <span className={cn("label inline-flex shrink-0 items-center rounded-full border px-2.5 py-1", badge)}>{kind}</span>
        </div>

        <div className="mt-6">
          <p className="text-muted text-small leading-none">{editing ? "Opening balance" : "Balance"}</p>
          <p className={cn("mt-2.5 text-[1.875rem] leading-none font-semibold tracking-[-0.03em] tabular-nums", !opening && "text-faint")}>
            {opening ?? "—"}
          </p>
          {editing ? null : <p className="text-faint mt-2.5 text-small leading-none">No trades yet</p>}
        </div>

        {target && editing ? (
          <div className="mt-6">
            <p className="text-faint text-[0.75rem] leading-none">Profit target</p>
            <p className="text-text mt-2 text-[1.25rem] leading-none font-semibold tabular-nums">{target}</p>
          </div>
        ) : target ? (
          <div className="mt-6 flex items-end gap-4">
            <svg viewBox="-20 -10 440 220" className="block h-[4.5rem] w-auto shrink-0 overflow-visible" aria-hidden="true">
              <path d={arc} fill="none" className="stroke-line-strong" strokeWidth="26" strokeLinecap="round" />
              <line x1="200" y1="200" x2={200 - R + 40} y2="200" stroke="var(--color-text)" strokeWidth="10" strokeLinecap="round" />
              <circle cx="200" cy="200" r="20" fill="var(--color-surface-raised)" stroke="var(--color-accent)" strokeWidth="7" />
            </svg>
            <div className="min-w-0 pb-0.5">
              <p className="text-[1.375rem] leading-none font-semibold tracking-[-0.02em] tabular-nums">0%</p>
              <p className="text-muted mt-1.5 flex flex-wrap gap-x-1 text-small leading-none tabular-nums">
                <span className="whitespace-nowrap">{target}</span>
                <span className="whitespace-nowrap">to target</span>
              </p>
            </div>
          </div>
        ) : null}

        <div className="min-h-5 flex-1" aria-hidden="true" />
        {!hasRules ? (
          /* An account without firm rules shows what it trades in, so the card is never half empty. */
          <dl className="border-line grid grid-cols-2 gap-4 border-t pt-4">
            <div className="min-w-0">
              <dt className="text-faint text-[0.75rem] leading-none">Currency</dt>
              <dd className="text-text mt-2 truncate text-[0.9375rem] leading-none font-medium">{draft.currency}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-faint text-[0.75rem] leading-none">Markets</dt>
              <dd className="text-text mt-2 truncate text-[0.9375rem] leading-none font-medium">
                {(draft.markets ?? []).length > 0
                  ? (draft.markets ?? []).map((market) => MARKET_SPECS[market as Market]?.label ?? market).join(", ")
                  : <span className="text-faint">—</span>}
              </dd>
            </div>
          </dl>
        ) : null}
        {hasRules ? (
          <dl className="border-line grid grid-cols-3 gap-4 border-t pt-4">
            {rules.map((rule) => (
              <div key={rule.term} className="min-w-0">
                <dt className="text-faint text-[0.75rem] leading-none">{rule.term}</dt>
                <dd className="text-text mt-2 truncate text-[0.9375rem] leading-none font-medium tabular-nums">
                  {rule.value ?? <span className="text-faint">—</span>}
                </dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>
    </div>
  );
}
