import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountForm } from "@/components/app/AccountForm";
import { createAccountAction } from "@/app/app/accounts/actions";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { listAccounts } from "@/lib/firestore/accounts";
import { accountsDerivedFrom, seedFundedFrom } from "@/lib/trading/accounts";
import { currencyOptions } from "@/lib/trading/money";
import { TRADE_INTENT, isTradeIntent } from "@/lib/trading/onboarding";
import { timezoneOptions } from "@/lib/trading/timezone";

export const metadata = { title: "Add account" };

/**
 * Create an account — by hand, or continuing from a passed evaluation.
 *
 * `?from=` names an evaluation to carry values across from. It is resolved against the
 * caller's *own* accounts, so an id belonging to another trader simply is not found and
 * the page renders the ordinary blank form. Nothing is disclosed and nothing is
 * pre-filled from a record the caller cannot see.
 *
 * That lookup is a convenience, not the security boundary. The seed only decides what
 * the fields start as; the lineage itself is re-verified server-side in
 * createAccountAction when the form is submitted, against the same checkLineage() rules
 * the manual path goes through. A tampered query string can change what the form looks
 * like and nothing else.
 */
export default async function NewAccountPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; next?: string }>;
}) {
  const { from, next } = await searchParams;

  /*
   * Why the trader is here. One recognised literal, matched and then discarded — the
   * destination is chosen by the server in createAccountAction, never taken from the
   * request, so a hand-edited query string cannot aim the redirect anywhere.
   */
  const continuesToTrade = isTradeIntent(next);

  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Faccounts%2Fnew");

  const accounts = await listAccounts(user.uid);

  // Only a passed evaluation can be named as the source of a funded account, so the
  // picker offers nothing else — and the server re-checks the rule regardless.
  const passedEvaluations = accounts.filter(
    (account) => account.phase === "evaluation_passed",
  );

  // Own accounts only. seedFundedFrom returns null for anything that is not a passed
  // evaluation, so an active or failed evaluation, a funded account or a cash account
  // cannot seed this form even by hand-editing the URL.
  const source = from ? (accounts.find((a) => a.id === from) ?? null) : null;

  // What this evaluation has already led to, so the suggested name continues the series
  // rather than repeating #1 every time.
  const seed = source
    ? seedFundedFrom(source, accountsDerivedFrom(accounts, source.id))
    : null;

  // A Client Component renders once in Node and again in the browser. Resolve the
  // runtime-supported lists here so both renders receive the same serialized snapshot.
  const currencies = currencyOptions();
  const zones = timezoneOptions();

  return (
    <div className="mx-auto w-full max-w-4xl">
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">
          <Link
            href={continuesToTrade ? "/app/trades" : "/app/accounts"}
            className="hover:text-text transition-colors duration-150"
          >
            {continuesToTrade ? "Trades" : "Accounts"}
          </Link>
          <span className="text-faint mx-2" aria-hidden="true">
            ›
          </span>
          New account
        </SectionLabel>

        <h1 className="mt-5 text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
          {seed ? "Add a funded account" : "Add an account"}
        </h1>

        {/* Says where this ends, so creating an account does not feel like a detour. */}
        {continuesToTrade ? (
          <p className="text-muted mt-4 max-w-xl text-small">
            Evaluation, funded or cash — whichever this is. When you save it, Vertsai
            takes you straight back to recording your trade with this account already
            selected.
          </p>
        ) : null}
      </header>

      <AccountForm
        action={createAccountAction}
        passedEvaluations={passedEvaluations}
        seed={seed}
        submitLabel={
          continuesToTrade
            ? "Create account and continue"
            : seed
              ? "Create funded account"
              : "Create account"
        }
        mode="create"
        currencies={currencies}
        zones={zones}
        intent={continuesToTrade ? TRADE_INTENT : undefined}
        cancelHref={continuesToTrade ? "/app/trades/new?restore=1" : "/app/accounts"}
      />
    </div>
  );
}
