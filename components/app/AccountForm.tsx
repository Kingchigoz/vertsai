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
import {
  currencyExponent,
  currencyOptions,
  DEFAULT_CURRENCY,
  minorToString,
  retargetAmountText,
} from "@/lib/trading/money";
import {
  DRAWDOWN_TYPES,
  DRAWDOWN_LABELS,
  type EvaluationRules,
} from "@/lib/trading/evaluation-rules";
import {
  DEFAULT_TIMEZONE,
  formatDayBoundary,
  timezoneOptions,
} from "@/lib/trading/timezone";
import { COMMON_PROVIDERS, slugifyProvider, type ExternalAccountId } from "@/lib/trading/external-ids";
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
  const zones = timezoneOptions();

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

  const isEvaluation = category === "prop" && phase.startsWith("evaluation_");
  const rules: EvaluationRules | null = account?.rules ?? null;
  /* Currency-aware: 1250 is 12.50 in USD, 1250 in JPY and 1.250 in KWD. */
  const major = (minor: number | null | undefined, code: string) =>
    minor == null ? "" : minorToString(minor, code);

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
  const amountHint = (field: AmountField, fallback?: string) =>
    unrepresentable.includes(field)
      ? `${currency} has ${exponent === 0 ? "no decimal places" : `${exponent} decimal places`}, so this amount cannot be stored exactly. Edit it before saving.`
      : fallback;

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
            <Field
              id="accountSize"
              label="Account size"
              hint={amountHint("accountSize", state.errors.accountSize)}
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
          label="Starting balance (optional)"
          hint={amountHint(
            "startingBalance",
            state.errors.startingBalance ??
              (category === "prop"
                ? "The balance drawdown is measured from, if it differs from the account size."
                : undefined),
          )}
        >
          <Input
            id="startingBalance"
            name="startingBalance"
            inputMode="decimal"
            value={amounts.startingBalance}
            onChange={(event) => setAmount("startingBalance", event.target.value)}
            aria-invalid={unrepresentable.includes("startingBalance") ? true : undefined}
            placeholder="10000"
          />
        </Field>

        <Field id="currency" label="Currency" hint={state.errors.currency}>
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
        open={mode === "edit"}
        className="border-line group mt-10 rounded-xl border open:pb-2"
      >
        <summary className="hover:text-text flex cursor-pointer items-center justify-between gap-4 px-5 py-4 text-[1.0625rem] transition-colors duration-150 [&::-webkit-details-marker]:hidden">
          <span>
            Advanced settings
            <span className="text-faint ml-2 text-small">
              Timezone, trading day{isEvaluation ? ", evaluation rules" : ""}, broker
              identifiers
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
            <Field id="timezone" label="Timezone" hint={state.errors.timezone}>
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
              hint={
                state.errors.dayBoundary ??
                "Local time. Leave at 00:00 unless your firm uses an evening session."
              }
            >
              <Input
                id="dayBoundary"
                name="dayBoundary"
                defaultValue={formatDayBoundary(account?.dayBoundaryMinutes ?? 0).replace(
                  "Midnight (00:00)",
                  "00:00",
                )}
                placeholder="00:00"
                disabled={frozen}
                className="disabled:opacity-55"
              />
            </Field>
          </div>
        </fieldset>

        {/* ── broker identifiers ── */}
        <fieldset className="border-line mt-10 border-t pt-8">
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
            <p className="text-muted mb-4 text-small">{state.errors.externalIds}</p>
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
                      className="min-w-0 flex-1"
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
                      className="min-w-0 flex-1"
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

        {/* ── evaluation rules ── */}
        {isEvaluation ? (
          <fieldset className="border-line mt-10 border-t pt-8">
            <legend className="sr-only">Evaluation rules</legend>
            <SectionLabel as="p" className="mb-1 block">
              Evaluation rules (optional)
            </SectionLabel>
            <p className="text-faint mb-5 max-w-lg text-small">
              Your firm&apos;s targets and limits. Vertsai will use them to show progress
              and flag a possible breach — it will never mark the evaluation passed or
              failed for you, because your firm&apos;s status is the one that counts.
            </p>

            <div className="grid gap-6 sm:grid-cols-2">
              <Field
                id="rules.profitTarget"
                label="Profit target"
                hint={amountHint("profitTarget", state.errors["rules.profitTarget"])}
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
                hint={amountHint("maxLoss", state.errors["rules.maxLoss"])}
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
                hint={amountHint("dailyLossLimit", state.errors["rules.dailyLossLimit"])}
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
                hint={state.errors["rules.minTradingDays"]}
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
                hint={state.errors["rules.drawdownType"]}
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
