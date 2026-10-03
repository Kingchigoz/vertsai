import Link from "next/link";
import { Plus } from "lucide-react";

import type { FirstAction } from "@/app/app/finance/finance-tabs";
import { ButtonLink } from "@/components/ui/Button";
import type { CapitalKind } from "@/lib/trading/accounts";
import { FINANCE_CATEGORY_LABELS, categoriesFor } from "@/lib/trading/finance";

const EMPTY_BODY: Record<CapitalKind, string> = {
  evaluation:
    "Add the evaluation you bought: its fee, when it started and how it ends. The resets, activation and other costs of this challenge are recorded alongside it.",
  funded:
    "Record each payout when the firm pays you, and the activation, reset and tool costs this account carries. Finance then shows what it has really earned you.",
  cash: "Record the capital you deposit into this account and the money you withdraw from it, then decide where each withdrawal goes. Platform, data and tool expenses are recorded here too.",
};

/**
 * An account with no Finance records, inside the normal workspace. Not the illustrated
 * first-run: the trader is already using Finance, and this account simply has nothing yet.
 * It says what is recorded here — this kind of account's own categories — and offers the
 * one first action that fits it.
 *
 * Everything it shows is the account's name and kind, which the workspace already knows, so
 * Overview's loading screen draws this same card for an account it knows to be empty and the
 * screen that arrives is the one already there.
 */
export function AccountEmpty({ accountName, kind, first }: { accountName: string; kind: CapitalKind; first: FirstAction }) {
  const tracked = categoriesFor(kind).map((c) => FINANCE_CATEGORY_LABELS[c]);
  return (
    <section
      aria-labelledby="account-empty-title"
      className="bg-surface border-line grid gap-6 rounded-2xl border px-5 py-6 sm:px-7 sm:py-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] lg:gap-10"
    >
      <div className="min-w-0">
        <h2 id="account-empty-title" className="text-text text-[1.25rem] leading-snug font-semibold tracking-[-0.015em] text-balance">
          Nothing recorded on {accountName} yet
        </h2>
        <p className="text-muted mt-2 max-w-[60ch] text-[0.9375rem] leading-relaxed">{EMPTY_BODY[kind]}</p>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
          <ButtonLink href={first.href} variant="primary" size="md" className="max-sm:h-11">
            <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
            {first.label}
          </ButtonLink>
          {first.secondary ? (
            <Link
              href={first.secondary.href}
              className="text-muted hover:text-text focus-visible:outline-accent rounded text-small font-medium underline decoration-line-strong underline-offset-4 transition-colors duration-150 hover:decoration-current focus-visible:outline-2 max-sm:inline-flex max-sm:min-h-11 max-sm:items-center"
            >
              {first.secondary.label}
            </Link>
          ) : null}
        </div>
      </div>
      <div className="border-line min-w-0 max-lg:border-t max-lg:pt-5 lg:border-l lg:pl-10">
        <h3 className="text-text text-small font-medium">Recorded on this account</h3>
        <ul className="text-muted mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-[0.875rem]">
          {tracked.map((label) => (
            <li key={label} className="flex min-w-0 items-center gap-2">
              <span aria-hidden="true" className="bg-line-strong size-1.5 shrink-0 rounded-full" />
              <span className="truncate" title={label}>{label}</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
