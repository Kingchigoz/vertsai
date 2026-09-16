"use client";

import { useActionState, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { MAX_DEVELOPMENT_TITLE, MEASURABLE_FACTORS } from "@/lib/trading/development";
import {
  EMPTY_DEVELOPMENT_FORM_STATE,
  factorChoices,
  measureChoices,
  measureConsequence,
  measureFromForm,
  type DevelopmentFormState,
  type MeasureChoiceValue,
} from "@/lib/trading/development-presentation";
import { parseMeasure } from "@/lib/trading/development";
import { accountDisplayName, type TradingAccount } from "@/lib/trading/accounts";

/**
 * Deciding what to work on.
 *
 * ─── Their words first, and the machinery second ───────────────────────────────────
 *
 * The one required field is the sentence the trader writes themselves. Everything after it
 * is an offer. A form that asked for a measure first would make the trader shop from a list
 * of thirteen behaviours Vertsai happens to count and then justify the choice — which is the
 * product deciding what matters and the trader agreeing, rather than the other way round.
 *
 * ─── Why four options and not sixteen ──────────────────────────────────────────────
 *
 * The first trader to use this asked "is this multiple choice?", and they were right to. A
 * review asks three questions; the third has a vocabulary of thirteen words. Laying all
 * sixteen out as equal boxes presented a vocabulary as though it were a menu, and sixteen
 * equal boxes is the shape of a thing you tick several of.
 *
 * Now the third question keeps its vocabulary inside itself: four options, and picking the
 * third asks which word — from the same list, in the same order, that a review offers after
 * a trade. The shape of the control now matches the shape of the question, so nothing has to
 * be explained about how many things may be chosen.
 *
 * ─── "This one is mine to judge" is a choice, not a skip ───────────────────────────
 *
 * One of four is a choice. One of sixteen, alone at the top of a list nobody else is in, is
 * a way out. It carries a consequence sentence of exactly the same weight as the others, so
 * a trader can see what it does rather than infer what it fails to do. A trader may be
 * working on something real that no review answer reflects — the L-shape example is exactly
 * that — and a form that made them feel they had failed a step would push them toward
 * whichever supported answer was nearest. That would be the product inventing a proxy
 * through the interface rather than through the code.
 *
 * ─── The consequence is shown before it is chosen ──────────────────────────────────
 *
 * Under the options, one sentence saying what Vertsai will actually do, updating as the
 * choice moves. A sentence has one subject, so it settles the multiple-choice question
 * without a word of instruction — and it is the one place the loop gets named at the moment
 * it is genuinely the next thing on the trader's mind: reviews, from today, are what move
 * this.
 *
 * ─── No number is promised before there is one ─────────────────────────────────────
 *
 * This screen never shows what the baseline would be. The authoritative figure is captured
 * when the trader actually starts, and a provisional one shown beforehand would be a number
 * a trader remembered and Vertsai then quietly contradicted.
 */
export function DevelopmentForm({
  accounts,
  action,
}: {
  accounts: readonly TradingAccount[];
  action: (state: DevelopmentFormState, formData: FormData) => Promise<DevelopmentFormState>;
}) {
  const [state, formAction, pending] = useActionState(action, EMPTY_DEVELOPMENT_FORM_STATE);
  const [where, setWhere] = useState<"all" | "account">("all");
  /*
   * State here drives the sentence below, never the controls.
   *
   * The radios are uncontrolled, so the browser owns which one is chosen and the form keeps
   * working with no JavaScript at all — exactly as the rest of this product's forms do. A
   * controlled group would fight the browser in that case and submit an answer the trader
   * could see was not the one they clicked.
   */
  const [watching, setWatching] = useState<MeasureChoiceValue>("adherence");
  const [factor, setFactor] = useState<string>(MEASURABLE_FACTORS[0]);
  const factorRadio = useRef<HTMLInputElement>(null);

  const choices = measureChoices();
  const factors = factorChoices(MEASURABLE_FACTORS);

  /*
   * What the trader will be told, from the same function the page will use. Parsed through
   * the domain so a sentence can never describe a measure Vertsai would refuse.
   */
  const chosen = parseMeasure(measureFromForm(watching, factor));
  const consequence = measureConsequence(chosen === undefined ? null : chosen);

  return (
    <form action={formAction} className="max-w-[46rem]">
      {/* ─────────────────────────────────────────────────────────── their words */}
      <section aria-labelledby="what">
        <h2
          id="what"
          className="text-[clamp(1.25rem,2vw,1.5rem)] leading-snug font-light tracking-[-0.022em]"
        >
          What are you working on?
        </h2>
        <p className="text-muted mt-3 max-w-[54ch] text-small">
          In your own words. This is the thing you will come back to, so write it the way you
          would say it to yourself before the open.
        </p>

        <label htmlFor="title" className="sr-only">
          What are you working on?
        </label>
        <textarea
          id="title"
          name="title"
          rows={2}
          maxLength={MAX_DEVELOPMENT_TITLE}
          required
          placeholder="Execute my L Shape without hesitation."
          aria-describedby={state.errors.title ? "title-error" : undefined}
          aria-invalid={state.errors.title ? true : undefined}
          className={cn(
            "bg-surface text-text placeholder:text-faint mt-6 w-full resize-none rounded-xl border px-4 py-3.5 text-body transition-colors duration-150 outline-none",
            state.errors.title
              ? "border-error"
              : "border-line hover:border-line-strong focus:border-accent/60",
          )}
        />
        {state.errors.title ? (
          <p id="title-error" role="alert" className="text-error mt-2 text-small">
            {state.errors.title}
          </p>
        ) : null}
      </section>

      {/* ──────────────────────────────────────────────────────── an offer to count */}
      <fieldset className="border-line mt-12 border-t pt-12">
        <legend className="sr-only">Which one of your review answers would show this?</legend>

        <p
          aria-hidden="true"
          className="text-[clamp(1.25rem,2vw,1.5rem)] leading-snug font-light tracking-[-0.022em]"
        >
          Which one of your review answers would show this?
        </p>
        <p className="text-muted mt-3 max-w-[56ch] text-small">
          After every trade you answer three questions. Vertsai can follow one of those
          answers for you — or none of them, if this is something only you can judge.
        </p>

        {/*
         * One column, four rows. A grid of equal boxes is the shape of a thing you tick
         * several of; a single column of rows with one lit is the shape of a choice.
         *
         * Lit by :has(:checked) rather than by state, so the row a trader clicked is the row
         * that looks chosen whether or not any JavaScript ran.
         */}
        <div className="border-line mt-8 overflow-hidden rounded-xl border">
          {choices.map((choice, index) => (
            <div
              key={choice.value}
              className={cn(
                "has-checked:bg-surface hover:bg-surface/40 transition-colors duration-150",
                index > 0 ? "border-line border-t" : null,
              )}
            >
              <label className="flex cursor-pointer items-start gap-3.5 p-4 sm:p-5">
                <input
                  ref={choice.picksFactor ? factorRadio : undefined}
                  type="radio"
                  name="watching"
                  value={choice.value}
                  defaultChecked={choice.value === "adherence"}
                  onChange={() => setWatching(choice.value)}
                  className="accent-accent mt-1 size-4 shrink-0"
                />
                <span className="min-w-0 flex-1">
                  <span className="text-text block text-body">{choice.name}</span>
                  <span className="text-faint mt-1 block text-small">{choice.meaning}</span>
                </span>
              </label>

              {/*
               * The thirteen words, kept inside the option they belong to and outside its
               * label — a select is itself labelable, and nesting one inside another label
               * is not something a browser has to make sense of.
               *
               * Choosing a word is choosing this option, so the radio follows rather than
               * leaving a trader with a word picked and nothing following it.
               */}
              {choice.picksFactor ? (
                <div className="pr-4 pb-4 pl-[3.1rem] sm:pr-5 sm:pb-5 sm:pl-[3.6rem]">
                  <label htmlFor="factor" className="sr-only">
                    Which one did you notice?
                  </label>
                  <select
                    id="factor"
                    name="factor"
                    defaultValue={MEASURABLE_FACTORS[0]}
                    onChange={(event) => {
                      setFactor(event.target.value);
                      if (factorRadio.current) factorRadio.current.checked = true;
                      setWatching("factor");
                    }}
                    className="bg-bg border-line text-text hover:border-line-strong focus:border-accent/60 h-10 w-full max-w-[16rem] rounded-lg border px-3 text-small transition-colors duration-150"
                  >
                    {factors.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          ))}
        </div>

        {/*
         * What happens, in one sentence, before it is chosen. This is what settles "is this
         * multiple choice?" without instructing anybody: a sentence has one subject.
         */}
        <p
          aria-live="polite"
          className="border-accent/40 text-muted mt-6 max-w-[62ch] border-l-2 py-1 pl-5 text-small"
        >
          {consequence}
        </p>

        {state.errors.measure ? (
          <p role="alert" className="text-error mt-4 text-small">
            {state.errors.measure}
          </p>
        ) : null}
      </fieldset>

      {/* ─────────────────────────────────────────────────────────────────── where */}
      <fieldset className="border-line mt-12 border-t pt-12">
        <legend className="sr-only">Where are you working on this?</legend>

        <p
          aria-hidden="true"
          className="text-[clamp(1.25rem,2vw,1.5rem)] leading-snug font-light tracking-[-0.022em]"
        >
          Where are you working on this?
        </p>

        <div className="mt-8 grid gap-2 sm:grid-cols-2">
          <label className={box(where === "all")}>
            <input
              type="radio"
              name="where"
              value="all"
              checked={where === "all"}
              onChange={() => setWhere("all")}
              className="accent-accent mt-0.5 size-4 shrink-0"
            />
            <span className="min-w-0">
              <span className="block text-small">Across all your trading</span>
              <span className="text-faint mt-1 block text-small">
                Every account you trade counts toward it.
              </span>
            </span>
          </label>

          <label className={box(where === "account")}>
            <input
              type="radio"
              name="where"
              value="account"
              checked={where === "account"}
              onChange={() => setWhere("account")}
              disabled={accounts.length === 0}
              className="accent-accent mt-0.5 size-4 shrink-0"
            />
            <span className="min-w-0">
              <span className="block text-small">In one account</span>
              <span className="text-faint mt-1 block text-small">
                Reviews on your other accounts will not count toward it.
              </span>
            </span>
          </label>
        </div>

        {where === "account" && accounts.length > 0 ? (
          <div className="mt-4">
            <label htmlFor="accountId" className="label text-faint block">
              Which account
            </label>
            <select
              id="accountId"
              name="accountId"
              className="bg-surface border-line text-text hover:border-line-strong focus:border-accent/60 mt-3 h-11 w-full max-w-sm rounded-xl border px-3 text-small transition-colors duration-150"
            >
              {accounts.map((account) => (
                <option key={account.id} value={account.id}>
                  {accountDisplayName(account)}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {state.errors.scope ? (
          <p role="alert" className="text-error mt-4 text-small">
            {state.errors.scope}
          </p>
        ) : null}
      </fieldset>

      {/* ───────────────────────────────────────────────────────── what happens next */}
      <div className="border-line mt-12 border-t pt-10">
        <p className="text-muted max-w-[58ch] text-small">
          When you start, Vertsai records what your reviews said beforehand. That becomes your
          before, and nothing you record afterwards will move it.
        </p>
        <p className="text-faint mt-3 max-w-[58ch] text-small">
          What you choose above stays fixed for as long as this is running. You can reword it
          whenever you like.
        </p>

        {state.message ? (
          <p role="alert" className="text-error mt-6 text-small">
            {state.message}
          </p>
        ) : null}

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button type="submit" variant="primary" size="lg" disabled={pending}>
            {pending ? "Starting…" : "Start"}
          </Button>
          <ButtonLink href="/app/development" variant="ghost" size="lg">
            Cancel
          </ButtonLink>
        </div>
      </div>
    </form>
  );
}

function box(active: boolean): string {
  return cn(
    "flex cursor-pointer items-start gap-3 rounded-xl border p-4 transition-colors duration-150",
    active ? "border-accent/50 bg-surface" : "border-line hover:border-line-strong",
  );
}
