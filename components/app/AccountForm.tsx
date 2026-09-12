"use client";

import { useActionState, useState } from "react";
import Link from "next/link";

import { Field, Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  CAPITAL_KIND_MEANING,
  PROP_PHASES,
  PROP_PHASE_LABELS,
  PROP_STARTING_PHASES,
  deriveCapitalKind,
  type AccountCategory,
  type AccountFormState,
  type FundedAccountSeed,
  type PropPhase,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { MARKETS, MARKET_SPECS } from "@/lib/trading/markets";
import { currencyOptions, DEFAULT_CURRENCY } from "@/lib/trading/money";
import { cn } from "@/lib/cn";

/**
 * Create and edit an account.
 *
 * The form is one component for both because the fields are identical and a second
 * near-copy is how two forms drift apart. Category drives everything below it: a cash
 * account never sees a phase, a prop account never sees a broker.
 *
 * The live capital-kind line under the category toggle is the important part of this
 * screen. It tells the trader, before they save, whether the money in this account will
 * count as earnings — which is the one thing about an account that is easy to get wrong
 * and expensive to discover later.
 *
 * Validation is duplicated nowhere: the server is the only authority, and the errors it
 * returns are rendered against the fields they belong to.
 */
export function AccountForm({
  action,
  account,
  passedEvaluations,
  submitLabel,
  mode,
  seed,
  cancelHref = "/app/accounts",
}: {
  action: (state: AccountFormState, formData: FormData) => Promise<AccountFormState>;
  account?: TradingAccount;
  /** Evaluations marked passed — the only legal lineage sources. */
  passedEvaluations: TradingAccount[];
  submitLabel: string;
  /**
   * Creation offers only the phases an account can begin in; editing offers all of
   * them, because Passed, Failed and Closed are outcomes reached later.
   */
  mode: "create" | "edit";
  /**
   * Defaults carried over from a passed evaluation, when the trader arrived here from
   * that evaluation's overview. Every value is editable; the seed only decides what the
   * fields start as. It is never trusted — the server re-verifies the source lineage on
   * submit, against the caller's own accounts.
   */
  seed?: FundedAccountSeed | null;
  /** Where Cancel returns to — the list when creating, the overview when editing. */
  cancelHref?: string;
}) {
  const [state, formAction, pending] = useActionState(action, {
    errors: {},
    message: null,
  });

  /*
   * One place where the form's starting values are decided, so editing an account and
   * seeding a new one from an evaluation cannot drift apart. An account wins over a
   * seed because the two are never both present.
   */
  const initial = {
    category: account?.category ?? seed?.category ?? ("prop" as AccountCategory),
    name: account?.name ?? seed?.suggestedName ?? "",
    propFirm: account?.propFirm ?? seed?.propFirm ?? "",
    broker: account?.broker ?? "",
    accountSizeMinor: account?.accountSizeMinor ?? seed?.accountSizeMinor ?? null,
    startingBalanceMinor: account?.startingBalanceMinor ?? null,
    phase: account?.phase ?? seed?.phase ?? ("" as PropPhase | ""),
    currency: account?.currency ?? seed?.currency ?? DEFAULT_CURRENCY,
    markets: account?.markets ?? seed?.markets ?? null,
    sourceAccountId: account?.sourceAccountId ?? seed?.sourceAccountId ?? "",
  };

  const [category, setCategory] = useState<AccountCategory>(initial.category);

  /*
   * Empty on create, and deliberately so. Nothing is pre-selected, because a
   * pre-selected phase is a guess the trader might not notice they accepted — and the
   * phase is what decides whether this account's money counts as real.
   */
  const [phase, setPhase] = useState<PropPhase | "">(initial.phase);

  const phaseOptions = mode === "create" ? PROP_STARTING_PHASES : PROP_PHASES;

  const capitalKind =
    category === "cash"
      ? deriveCapitalKind({ category: "cash" })
      : phase === ""
        ? null
        : deriveCapitalKind({ category: "prop", phase });

  const isFunded = category === "prop" && phase.startsWith("funded_");

  /*
   * The account's reporting currency — unrelated to a Forex instrument's base/quote
   * pair, which belongs to the trade, not to the account it was booked in.
   */
  const currencies = currencyOptions();

  return (
    <form action={formAction} className="max-w-2xl">
      {state.message ? (
        <p
          role="alert"
          className="border-line bg-surface text-muted mb-8 rounded-xl border px-4 py-3 text-small"
        >
          {state.message}
        </p>
      ) : null}

      {/*
       * Where these values came from. Stated plainly, because a form that silently
       * fills itself in is a form a trader stops reading — and every one of these
       * fields is still theirs to change.
       */}
      {seed ? (
        <div className="border-accent/30 bg-accent/[0.05] mb-9 rounded-xl border p-5">
          <SectionLabel tone="accent">Continuing from an evaluation</SectionLabel>
          <p className="mt-3 text-[1.0625rem] leading-snug">{seed.sourceLabel}</p>
          <p className="text-muted mt-2.5 text-small">
            Its firm, size, currency and markets are filled in below, and it is already
            selected as the evaluation this account came from. Change anything that does
            not match the real funded account. The evaluation itself is not altered.
          </p>
        </div>
      ) : null}

      {/* ── what kind of account ── */}
      <fieldset>
        <legend className="label text-faint mb-4">Account type</legend>

        <div className="grid gap-3 sm:grid-cols-2">
          {(["cash", "prop"] as const).map((value) => (
            <label
              key={value}
              className={cn(
                "cursor-pointer rounded-xl border px-4 py-3.5 transition-colors duration-150",
                category === value
                  ? "border-accent/45 bg-accent/[0.07]"
                  : "border-line bg-surface hover:border-line-strong",
              )}
            >
              <input
                type="radio"
                name="category"
                value={value}
                checked={category === value}
                onChange={() => setCategory(value)}
                className="sr-only"
              />
              <span className="block text-[1.0625rem]">
                {value === "cash" ? "Personal / Cash" : "Prop firm"}
              </span>
              <span className="text-faint mt-1 block text-small">
                {value === "cash"
                  ? "Your own capital, at a broker."
                  : "A firm's capital, under their rules."}
              </span>
            </label>
          ))}
        </div>

        <p
          className={cn(
            "mt-4 border-l-2 py-1 pl-4 text-small",
            capitalKind ? "border-line text-muted" : "border-accent/50 text-text",
          )}
        >
          {capitalKind
            ? CAPITAL_KIND_MEANING[capitalKind]
            : "Choose a phase below. Vertsai will not assume whether this account holds real money."}
        </p>
      </fieldset>

      {/* ── identity ── */}
      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        {category === "prop" ? (
          <Field id="propFirm" label="Prop firm" hint={state.errors.propFirm}>
            <Input
              id="propFirm"
              name="propFirm"
              defaultValue={initial.propFirm}
              placeholder="Trade The Pool"
              autoComplete="off"
            />
          </Field>
        ) : (
          <Field id="broker" label="Broker (optional)" hint={state.errors.broker}>
            <Input
              id="broker"
              name="broker"
              defaultValue={initial.broker}
              autoComplete="off"
            />
          </Field>
        )}

        <Field
          id="name"
          label={category === "prop" ? "Account name" : "Account name"}
          hint={state.errors.name ?? "How you will recognise it: 25K Evaluation #1"}
        >
          <Input
            id="name"
            name="name"
            defaultValue={initial.name}
            placeholder={category === "prop" ? "25K Evaluation #1" : "Personal"}
            autoComplete="off"
            required
          />
        </Field>

        {category === "prop" ? (
          <>
            <Field id="accountSize" label="Account size" hint={state.errors.accountSize}>
              <Input
                id="accountSize"
                name="accountSize"
                inputMode="decimal"
                defaultValue={
                  initial.accountSizeMinor != null
                    ? String(initial.accountSizeMinor / 100)
                    : ""
                }
                placeholder="25000"
              />
            </Field>

            <Field
              id="phase"
              label="Current phase"
              hint={
                state.errors.phase ??
                (mode === "create"
                  ? "Passed, failed and closed are set later, as they happen."
                  : undefined)
              }
            >
              <select
                id="phase"
                name="phase"
                value={phase}
                required
                aria-invalid={state.errors.phase ? true : undefined}
                onChange={(event) => setPhase(event.target.value as PropPhase)}
                className={cn(
                  "bg-surface text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150",
                  state.errors.phase ? "border-accent/60" : "border-line",
                )}
              >
                <option value="" disabled>
                  Choose a phase…
                </option>
                {phaseOptions.map((value) => (
                  <option key={value} value={value}>
                    {PROP_PHASE_LABELS[value]}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : (
          <Field
            id="startingBalance"
            label="Starting balance (optional)"
            hint={state.errors.startingBalance}
          >
            <Input
              id="startingBalance"
              name="startingBalance"
              inputMode="decimal"
              defaultValue={
                initial.startingBalanceMinor != null
                  ? String(initial.startingBalanceMinor / 100)
                  : ""
              }
              placeholder="10000"
            />
          </Field>
        )}

        <Field id="currency" label="Currency" hint={state.errors.currency}>
          <select
            id="currency"
            name="currency"
            defaultValue={initial.currency}
            className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150"
          >
            <optgroup label="Common">
              {currencies.common.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </optgroup>
            <optgroup label="All currencies">
              {currencies.others.map((code) => (
                <option key={code} value={code}>
                  {code}
                </option>
              ))}
            </optgroup>
          </select>
        </Field>
      </div>

      {/* ── markets ── */}
      <fieldset className="mt-10">
        <legend className="label text-faint mb-1">Markets traded</legend>
        {state.errors.markets ? (
          <p className="text-muted mb-3 text-small">{state.errors.markets}</p>
        ) : (
          <p className="text-faint mb-3 text-small">Choose every market you trade here.</p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {MARKETS.map((market) => (
            <label
              key={market}
              className="border-line bg-surface hover:border-line-strong flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors duration-150"
            >
              <input
                type="checkbox"
                name="markets"
                value={market}
                defaultChecked={initial.markets ? initial.markets.includes(market) : market === "stocks"}
                className="accent-accent mt-1 size-4 shrink-0"
              />
              <span className="min-w-0">
                <span className="block text-small">{MARKET_SPECS[market].label}</span>
                <span className="text-faint block text-xs">
                  {MARKET_SPECS[market].summary}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {/* ── lineage ── */}
      {isFunded ? (
        <fieldset className="border-line mt-10 border-t pt-8">
          <legend className="sr-only">Lineage</legend>
          <SectionLabel as="p" className="mb-3 block">
            Came from an evaluation
          </SectionLabel>

          <p className="text-faint mb-4 max-w-lg text-small">
            Linking records which evaluation led here. The evaluation keeps its own
            trades, its own statistics and its own history — nothing is moved or
            rewritten, so you can still ask what your evaluations looked like years from
            now.
          </p>

          {passedEvaluations.length === 0 ? (
            <p className="text-muted text-small">
              No passed evaluations yet. Mark one as{" "}
              <span className="text-text">Evaluation — Passed</span> and it will appear
              here.
            </p>
          ) : (
            <Field id="sourceAccountId" label="Evaluation" hint={state.errors.sourceAccountId}>
              <select
                id="sourceAccountId"
                name="sourceAccountId"
                defaultValue={initial.sourceAccountId}
                className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150"
              >
                <option value="">Not linked</option>
                {passedEvaluations.map((evaluation) => (
                  <option key={evaluation.id} value={evaluation.id}>
                    {evaluation.propFirm ? `${evaluation.propFirm} — ` : ""}
                    {evaluation.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </fieldset>
      ) : (
        <input type="hidden" name="sourceAccountId" value="" />
      )}

      <div className="mt-10 flex flex-wrap items-center gap-4">
        <Button type="submit" variant="primary" size="lg" disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
        <Link
          href={cancelHref}
          className="text-muted hover:text-text text-small transition-colors duration-150"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}
