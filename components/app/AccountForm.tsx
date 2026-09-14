"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";

import { Checkbox } from "@/components/ui/Checkbox";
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
import {
  currencyExponent,
  capitalToString,
  DEFAULT_CURRENCY,
  retargetAmountText,
  type CurrencyOptions,
} from "@/lib/trading/money";
import {
  DRAWDOWN_TYPES,
  DRAWDOWN_LABELS,
  type EvaluationRules,
  rulesDescription,
  rulesLabel,
  rulesPhrase,
} from "@/lib/trading/evaluation-rules";
import {
  DEFAULT_TIMEZONE,
  formatDayBoundary,
  type TimezoneOptions,
} from "@/lib/trading/timezone";
import { COMMON_PROVIDERS, slugifyProvider, type ExternalAccountId } from "@/lib/trading/external-ids";
import { TRADE_INTENT } from "@/lib/trading/onboarding";
import {
  allowedPhasesFrom,
  FROZEN_FIELD_REASONS,
  hasTrades,
  UNUSED,
  type AccountUsage,
} from "@/lib/trading/account-lifecycle";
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
const AMOUNT_FIELDS = [
  "accountSize",
  "startingBalance",
  "profitTarget",
  "maxLoss",
  "dailyLossLimit",
] as const;

type AmountField = (typeof AMOUNT_FIELDS)[number];

export function AccountForm({
  action,
  account,
  passedEvaluations,
  submitLabel,
  mode,
  seed,
  usage = UNUSED,
  cancelHref = "/app/accounts",
  intent,
  currencies,
  zones,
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
  /**
   * What the account has been used for. Once it owns a trade, the fields that decide how
   * its history is interpreted stop being editable — changing them would not update the
   * past, it would silently reinterpret it.
   */
  usage?: AccountUsage;
  /** Where Cancel returns to — the list when creating, the overview when editing. */
  cancelHref?: string;
  /**
   * What the trader was doing when they arrived. Submitted so the server can finish
   * the journey rather than stranding them on the accounts list. A single literal,
   * never a destination — see TRADE_INTENT.
   */
  intent?: typeof TRADE_INTENT;
  /**
   * Runtime-supported values are resolved by the Server Component and serialized with
   * this form. Safari and Node can carry different ICU/CLDR data, so asking both
   * environments independently would make the first client render disagree with the
   * server HTML.
   */
  currencies: CurrencyOptions;
  zones: TimezoneOptions;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(action, {
    errors: {},
    message: null,
  });

  const hasFieldErrors = Object.values(state.errors).some(Boolean);
  const hasAdvancedErrors = Object.entries(state.errors).some(
    ([field, message]) =>
      !!message &&
      (field === "timezone" ||
        field === "dayBoundary" ||
        field === "externalIds" ||
        field.startsWith("rules.")),
  );
  const visibleMessage =
    state.message === "Check the highlighted fields." && !hasFieldErrors
      ? null
      : state.message;

  /*
   * A failed Server Action does not navigate, so move the trader to the first actual
   * field error. Advanced settings is opened by hasAdvancedErrors before this runs.
   */
  useEffect(() => {
    if (!hasFieldErrors) return;

    const invalid = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not([type="hidden"])',
    );
    if (!invalid) return;

    invalid.focus({ preventScroll: true });
    invalid.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hasFieldErrors, state.errors]);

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
    startingBalanceMinor:
      account?.startingBalanceMinor ?? seed?.startingBalanceMinor ?? null,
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
  /* Frozen only once trades exist; before that an account can simply be corrected. */
  const frozen = hasTrades(usage);

  /*
   * Editing offers only the phases within the same capital kind. An evaluation becomes a
   * funded account by creating one, not by changing a dropdown, so the illegal option is
   * never presented rather than being presented and refused.
   */
  const editablePhases =
    mode === "edit" && account?.phase ? allowedPhasesFrom(account.phase) : phaseOptions;

  const [externalIds, setExternalIds] = useState<ExternalAccountId[]>(
    account?.externalIds?.length ? account.externalIds : [],
  );

  /*
   * Rules belong to every prop account, not only an evaluation. A funded trader is held
   * to a drawdown limit as surely as a challenge trader is, and for longer — they simply
   * had nowhere to write it down. One structure, named for the account it is on.
   */
  const ruleCapitalKind =
    category === "prop" && phase !== "" && capitalKind !== "cash"
      ? capitalKind
      : null;
  const hasRules = ruleCapitalKind !== null;
  const ruleHeading = ruleCapitalKind ? rulesLabel(ruleCapitalKind) : "";
  const ruleDescription = ruleCapitalKind ? rulesDescription(ruleCapitalKind) : "";
  const rules: EvaluationRules | null = account?.rules ?? null;
  const accountNameExample =
    category === "cash" ? "Personal" : isFunded ? "50K Funded #1" : "25K Evaluation #1";
  const dayBoundaryValue = formatDayBoundary(
    account?.dayBoundaryMinutes ?? 0,
  ).replace("Midnight (00:00)", "00:00");
  /* Currency-aware: 1250 is 12.50 in USD, 1250 in JPY and 1.250 in KWD. */
  const major = (minor: number | null | undefined, code: string) =>
    minor == null ? "" : capitalToString(minor, code);

  /*
   * Currency is controlled, because every monetary field on this form means something
   * different depending on it. An uncontrolled select would leave "25000.00" on screen
   * after switching to JPY — a currency with no cents — which is misleading even though
   * submission would eventually reject it.
   */
  const [currency, setCurrency] = useState(initial.currency);

  /*
   * The monetary fields are controlled for the same reason: changing the currency has to
   * be able to inspect what was typed and decide honestly what happens to it.
   */
  const [amounts, setAmounts] = useState<Record<AmountField, string>>({
    accountSize: major(initial.accountSizeMinor, initial.currency),
    startingBalance: major(initial.startingBalanceMinor, initial.currency),
    profitTarget: major(account?.rules?.profitTargetMinor, initial.currency),
    maxLoss: major(account?.rules?.maxLossMinor, initial.currency),
    dailyLossLimit: major(account?.rules?.dailyLossLimitMinor, initial.currency),
  });

  /** Fields whose typed value cannot be represented in the currently selected currency. */
  const [unrepresentable, setUnrepresentable] = useState<AmountField[]>([]);

  const setAmount = (field: AmountField, value: string) => {
    setAmounts((current) => ({ ...current, [field]: value }));
    setUnrepresentable((current) => current.filter((f) => f !== field));
  };

  /**
   * Changing the currency never changes what an amount is worth.
   *
   * Each typed value is either rewritten in the new currency's terms when it survives
   * exactly — "25000.00" in USD becomes "25000" in JPY — or left untouched and flagged
   * when it does not. Rounding 25000.50 to 25000 or 25001 would change the trader's
   * money without telling them, so the form refuses to and asks instead.
   */
  const changeCurrency = (next: string) => {
    setCurrency(next);

    const rewritten: Record<string, string> = {};
    const flagged: AmountField[] = [];

    for (const field of AMOUNT_FIELDS) {
      const result = retargetAmountText(amounts[field], next);
      if (result.kind === "rescaled") rewritten[field] = result.text;
      else if (result.kind === "needs-attention") flagged.push(field);
    }

    setAmounts((current) => ({ ...current, ...rewritten }));
    setUnrepresentable(flagged);
  };

  const exponent = currencyExponent(currency);
  const amountError = (field: AmountField, fallback?: string) =>
    unrepresentable.includes(field)
      ? `${currency} has ${exponent === 0 ? "no decimal places" : `${exponent} decimal places`}, so this amount cannot be stored exactly. Edit it before saving.`
      : fallback;

  return (
    <form ref={formRef} action={formAction} className="max-w-2xl">
      {intent ? <input type="hidden" name="intent" value={intent} /> : null}
      {frozen ? (
        <>
          {/* Disabled controls are not successful form controls, so carry their
              immutable values explicitly for server validation. The repository still
              re-resolves the Account and enforces the freeze transactionally. */}
          <input type="hidden" name="category" value={category} />
          <input type="hidden" name="currency" value={currency} />
          <input type="hidden" name="timezone" value={account?.timezone ?? DEFAULT_TIMEZONE} />
          <input type="hidden" name="dayBoundary" value={dayBoundaryValue} />
        </>
      ) : null}
      {visibleMessage ? (
        <p
          role="alert"
          className={cn(
            "mb-8 rounded-xl border px-4 py-3 text-small",
            hasFieldErrors
              ? "border-error/60 bg-error/[0.06] text-text"
              : "border-line bg-surface text-muted",
          )}
        >
          {visibleMessage}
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
      <fieldset
        aria-invalid={state.errors.category ? true : undefined}
        aria-describedby={state.errors.category ? "category-error" : undefined}
        tabIndex={state.errors.category ? -1 : undefined}
      >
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
                state.errors.category && "border-error/80",
              )}
            >
              <input
                type="radio"
                name="category"
                value={value}
                checked={category === value}
                disabled={frozen}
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

        {state.errors.category ? (
          <p id="category-error" className="text-error mt-4 text-small">
            {state.errors.category}
          </p>
        ) : (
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
        )}
      </fieldset>

      {/* ── identity ── */}
      <div className="mt-10 grid gap-6 sm:grid-cols-2">
        {category === "prop" ? (
          <Field id="propFirm" label="Prop firm" error={state.errors.propFirm}>
            <Input
              id="propFirm"
              name="propFirm"
              defaultValue={initial.propFirm}
              placeholder="Trade The Pool"
              autoComplete="off"
            />
          </Field>
        ) : (
          <Field id="broker" label="Broker (optional)" error={state.errors.broker}>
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
          error={state.errors.name}
          hint={`How you will recognise it: ${accountNameExample}`}
        >
          <Input
            id="name"
            name="name"
            defaultValue={initial.name}
            placeholder={accountNameExample}
            autoComplete="off"
            required
          />
        </Field>

        {category === "prop" ? (
          <>
            <Field
              id="accountSize"
              label="Account size"
              error={amountError("accountSize", state.errors.accountSize)}
            >
              <Input
                id="accountSize"
                name="accountSize"
                inputMode="decimal"
                value={amounts.accountSize}
                onChange={(event) => setAmount("accountSize", event.target.value)}
                aria-invalid={unrepresentable.includes("accountSize") ? true : undefined}
                placeholder="25000"
              />
            </Field>

            <Field
              id="phase"
              label="Current phase"
              error={state.errors.phase}
              hint={
                mode === "create"
                  ? isFunded
                    ? "Closed is set later, if it happens."
                    : phase.startsWith("evaluation_")
                      ? "Passed and failed are set later, as they happen."
                      : "Passed, failed and closed are set later, as they happen."
                  : undefined
              }
            >
              <select
                id="phase"
                name="phase"
                value={phase}
                required
                aria-invalid={state.errors.phase ? true : undefined}
                onChange={(event) => setPhase(event.target.value as PropPhase)}
                className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150"
              >
                <option value="" disabled>
                  Choose a phase…
                </option>
                {editablePhases.map((value) => (
                  <option key={value} value={value}>
                    {PROP_PHASE_LABELS[value]}
                  </option>
                ))}
              </select>
            </Field>
          </>
        ) : null}

        <Field
          id="startingBalance"
          label="Starting balance"
          error={amountError("startingBalance", state.errors.startingBalance)}
          hint={
            /*
             * The prop wording is about drawdown, which is what the number is for there.
             * On a cash account nobody measures drawdown against it, so saying so would
             * be describing a relationship that does not exist — it is simply what the
             * account opened with, and every balance figure is measured from it.
             */
            category === "prop"
              ? "The balance drawdown is measured from, if it differs from the account size."
              : "What this account held when you started trading it."
          }
        >
          <Input
            id="startingBalance"
            name="startingBalance"
            inputMode="decimal"
            value={amounts.startingBalance}
            onChange={(event) => setAmount("startingBalance", event.target.value)}
            aria-invalid={unrepresentable.includes("startingBalance") ? true : undefined}
            placeholder="10000"
            required
          />
        </Field>

        <Field id="currency" label="Currency" error={state.errors.currency}>
          <select
            id="currency"
            name="currency"
            value={currency}
            onChange={(event) => changeCurrency(event.target.value)}
            disabled={frozen}
            className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150 disabled:opacity-55"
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
      <fieldset
        className="mt-10"
        aria-invalid={state.errors.markets ? true : undefined}
        aria-describedby={state.errors.markets ? "markets-error" : "markets-hint"}
        tabIndex={state.errors.markets ? -1 : undefined}
      >
        <legend className="label text-faint mb-1">Markets traded</legend>
        {state.errors.markets ? (
          <p id="markets-error" className="text-error mb-3 text-small">
            {state.errors.markets}
          </p>
        ) : (
          <p id="markets-hint" className="text-faint mb-3 text-small">
            Choose every market you trade here.
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          {MARKETS.map((market) => (
            <label
              key={market}
              className={cn(
                "bg-surface hover:border-line-strong flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition-colors duration-150",
                state.errors.markets ? "border-error/80" : "border-line",
              )}
            >
              <Checkbox
                name="markets"
                value={market}
                defaultChecked={initial.markets ? initial.markets.includes(market) : market === "stocks"}
                className="mt-1"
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

      {/*
       * Advanced settings.
       *
       * Everything in here has a sensible default, so an account can be created without
       * opening it: the timezone seeds from a default, the trading day starts at
       * midnight, and rules and identifiers are optional. Collapsing it on create keeps
       * the first-run path to the fields a trader actually has to decide, without
       * removing anything or implying the settings are risky.
       *
       * Editing leaves it open, because by then the trader came looking for exactly
       * these.
       */}
      <details
        open={mode === "edit" || hasAdvancedErrors}
        className="border-line group mt-10 rounded-xl border open:pb-2"
      >
        <summary className="hover:text-text flex cursor-pointer items-center justify-between gap-4 px-5 py-4 text-[1.0625rem] transition-colors duration-150 [&::-webkit-details-marker]:hidden">
          <span>
            Advanced settings
            <span className="text-faint ml-2 text-small">
              {/* Cash accounts have no rules, so they are not offered any. */}
              Timezone, trading day
              {ruleCapitalKind ? `, ${rulesPhrase(ruleCapitalKind)}` : ""},
              broker identifiers
            </span>
          </span>
          <span
            aria-hidden="true"
            className="text-faint shrink-0 transition-transform duration-200 group-open:rotate-180"
          >
            ▾
          </span>
        </summary>

        <div className="px-5">
        {/* ── the trading day ── */}
        <fieldset className="border-line mt-10 border-t pt-8">
          <legend className="sr-only">Trading day</legend>
          <SectionLabel as="p" className="mb-1 block">
            Trading day
          </SectionLabel>
          <p className="text-faint mb-5 max-w-lg text-small">
            Which day a trade belongs to. A firm defines its own trading day, so this lives
            on the account rather than on you.
            {frozen ? ` ${FROZEN_FIELD_REASONS.timezone}` : ""}
          </p>

          <div className="grid gap-6 sm:grid-cols-2">
            <Field id="timezone" label="Timezone" error={state.errors.timezone}>
              <select
                id="timezone"
                name="timezone"
                defaultValue={account?.timezone ?? DEFAULT_TIMEZONE}
                disabled={frozen}
                className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150 disabled:opacity-55"
              >
                <optgroup label="Common">
                  {zones.common.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="All timezones">
                  {zones.others.map((zone) => (
                    <option key={zone} value={zone}>
                      {zone}
                    </option>
                  ))}
                </optgroup>
              </select>
            </Field>

            <Field
              id="dayBoundary"
              label="Trading day starts at"
              error={state.errors.dayBoundary}
              hint="Local time. Leave at 00:00 unless your firm uses an evening session."
            >
              <Input
                id="dayBoundary"
                name="dayBoundary"
                defaultValue={dayBoundaryValue}
                placeholder="00:00"
                disabled={frozen}
                className="disabled:opacity-55"
              />
            </Field>
          </div>
        </fieldset>

        {/* ── broker identifiers ── */}
        <fieldset
          className={cn(
            "mt-10 border-t pt-8",
            state.errors.externalIds ? "border-error/80" : "border-line",
          )}
          aria-invalid={state.errors.externalIds ? true : undefined}
          aria-describedby={state.errors.externalIds ? "externalIds-error" : undefined}
          tabIndex={state.errors.externalIds ? -1 : undefined}
        >
          <legend className="sr-only">Broker identifiers</legend>
          <SectionLabel as="p" className="mb-1 block">
            Broker identifiers (optional)
          </SectionLabel>
          <p className="text-faint mb-5 max-w-lg text-small">
            The account number your broker or prop firm uses. A future CSV import reads
            this to route each row to the right account instead of asking you to choose.
            Type the firm&apos;s name as you know it — Vertsai stores a tidied version.
          </p>

          {state.errors.externalIds ? (
            <p id="externalIds-error" className="text-error mb-4 text-small">
              {state.errors.externalIds}
            </p>
          ) : null}

          <div className="space-y-3">
            {externalIds.map((id, index) => {
              const slug = slugifyProvider(id.provider);
              const showSlug = slug !== "" && slug !== id.provider.trim();

              return (
                <div key={index}>
                  <div className="flex flex-wrap items-center gap-3">
                    <Input
                      name="externalIdProvider"
                      aria-label={`Provider ${index + 1}`}
                      value={id.provider}
                      onChange={(event) =>
                        setExternalIds(
                          externalIds.map((row, i) =>
                            i === index ? { ...row, provider: event.target.value } : row,
                          ),
                        )
                      }
                      list="vertsai-providers"
                      placeholder="Trade The Pool"
                      autoComplete="off"
                      aria-invalid={state.errors.externalIds ? true : undefined}
                      aria-describedby={
                        state.errors.externalIds ? "externalIds-error" : undefined
                      }
                      className={cn(
                        "min-w-0 flex-1",
                        state.errors.externalIds &&
                          "aria-invalid:border-error aria-invalid:hover:border-error aria-invalid:focus:border-error",
                      )}
                    />
                    <Input
                      name="externalIdValue"
                      aria-label={`Account number ${index + 1}`}
                      value={id.value}
                      onChange={(event) =>
                        setExternalIds(
                          externalIds.map((row, i) =>
                            i === index ? { ...row, value: event.target.value } : row,
                          ),
                        )
                      }
                      placeholder="123456"
                      autoComplete="off"
                      aria-invalid={state.errors.externalIds ? true : undefined}
                      aria-describedby={
                        state.errors.externalIds ? "externalIds-error" : undefined
                      }
                      className={cn(
                        "min-w-0 flex-1",
                        state.errors.externalIds &&
                          "aria-invalid:border-error aria-invalid:hover:border-error aria-invalid:focus:border-error",
                      )}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setExternalIds(externalIds.filter((_, i) => i !== index))
                      }
                      className="text-muted hover:text-text shrink-0 text-small transition-colors duration-150"
                    >
                      Remove
                    </button>
                  </div>

                  {/* Type a firm's real name; this is what gets stored. */}
                  {showSlug ? (
                    <p className="text-faint mt-1.5 text-xs">
                      Stored as <span className="font-mono">{slug}</span>
                    </p>
                  ) : null}
                </div>
              );
            })}
          </div>

          <datalist id="vertsai-providers">
            {COMMON_PROVIDERS.map((provider) => (
              <option key={provider} value={provider} />
            ))}
          </datalist>

          <button
            type="button"
            onClick={() => setExternalIds([...externalIds, { provider: "", value: "" }])}
            className="text-muted hover:text-accent mt-4 text-small transition-colors duration-150"
          >
            + Add an identifier
          </button>
        </fieldset>

        {/* ── prop rules, evaluation or funded ── */}
        {hasRules ? (
          <fieldset className="border-line mt-10 border-t pt-8">
            <legend className="sr-only">{ruleHeading}</legend>
            <SectionLabel as="p" className="mb-1 block">
              {ruleHeading} (optional)
            </SectionLabel>
            <p className="text-faint mb-5 max-w-lg text-small">
              {ruleDescription}
            </p>

            <div className="grid gap-6 sm:grid-cols-2">
              <Field
                id="rules.profitTarget"
                label="Profit target"
                error={amountError("profitTarget", state.errors["rules.profitTarget"])}
              >
                <Input
                  id="rules.profitTarget"
                  name="rules.profitTarget"
                  inputMode="decimal"
                  value={amounts.profitTarget}
                  onChange={(event) => setAmount("profitTarget", event.target.value)}
                  aria-invalid={unrepresentable.includes("profitTarget") ? true : undefined}
                  placeholder="3000"
                />
              </Field>

              <Field
                id="rules.maxLoss"
                label="Maximum loss"
                error={amountError("maxLoss", state.errors["rules.maxLoss"])}
              >
                <Input
                  id="rules.maxLoss"
                  name="rules.maxLoss"
                  inputMode="decimal"
                  value={amounts.maxLoss}
                  onChange={(event) => setAmount("maxLoss", event.target.value)}
                  aria-invalid={unrepresentable.includes("maxLoss") ? true : undefined}
                  placeholder="2000"
                />
              </Field>

              <Field
                id="rules.dailyLossLimit"
                label="Daily loss limit"
                error={amountError(
                  "dailyLossLimit",
                  state.errors["rules.dailyLossLimit"],
                )}
              >
                <Input
                  id="rules.dailyLossLimit"
                  name="rules.dailyLossLimit"
                  inputMode="decimal"
                  value={amounts.dailyLossLimit}
                  onChange={(event) => setAmount("dailyLossLimit", event.target.value)}
                  aria-invalid={unrepresentable.includes("dailyLossLimit") ? true : undefined}
                  placeholder="1000"
                />
              </Field>

              <Field
                id="rules.minTradingDays"
                label="Minimum trading days"
                error={state.errors["rules.minTradingDays"]}
              >
                <Input
                  id="rules.minTradingDays"
                  name="rules.minTradingDays"
                  inputMode="numeric"
                  defaultValue={rules?.minTradingDays ?? ""}
                  placeholder="5"
                />
              </Field>

              <Field
                id="rules.drawdownType"
                label="Drawdown type"
                error={state.errors["rules.drawdownType"]}
                className="sm:col-span-2"
              >
                <select
                  id="rules.drawdownType"
                  name="rules.drawdownType"
                  defaultValue={rules?.drawdownType ?? ""}
                  className="bg-surface border-line text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150"
                >
                  <option value="">Not specified</option>
                  {DRAWDOWN_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {DRAWDOWN_LABELS[type]}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </fieldset>
        ) : null}
        </div>
      </details>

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
            <Field
              id="sourceAccountId"
              label="Evaluation"
              error={state.errors.sourceAccountId}
            >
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
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={pending || unrepresentable.length > 0}
        >
          {pending ? "Saving…" : submitLabel}
        </Button>

        {unrepresentable.length > 0 ? (
          <p className="text-muted text-small">
            One amount does not fit {currency}. Correct it above to continue.
          </p>
        ) : null}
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
