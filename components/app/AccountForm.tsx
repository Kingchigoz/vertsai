"use client";

import { useActionState, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, ChevronDown, Lock, Plus, Search, X } from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import {
  PROP_STARTING_PHASES,
  deriveCapitalKind,
  type AccountCategory,
  type AccountFormState,
  type FundedAccountSeed,
  type PropPhase,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { MARKETS, MARKET_SPECS, type Market } from "@/lib/trading/markets";
import {
  currencyExponent,
  capitalToString,
  DEFAULT_CURRENCY,
  retargetAmountText,
  type CurrencyOptions,
} from "@/lib/trading/money";
import { DEFAULT_TIMEZONE, formatDayBoundary, type TimezoneOptions } from "@/lib/trading/timezone";
import { COMMON_PROVIDERS, slugifyProvider, type ExternalAccountId } from "@/lib/trading/external-ids";
import { TRADE_INTENT } from "@/lib/trading/onboarding";
import {
  allowedPhasesFrom,
  hasFinanceRecords,
  hasTrades,
  UNUSED,
  type AccountUsage,
} from "@/lib/trading/account-lifecycle";
import { rulesDescription, rulesLabel } from "@/lib/trading/evaluation-rules";
import { cn } from "@/lib/cn";
import { readDraft, type AccountDraft } from "@/components/app/AccountFormPreview";

/**
 * Add and edit an account: the approved redesign (King, 2026-10-14; preview
 * app/app/zz-account-form, final ~/.claude-qa/account-form/AccountForm.FINAL.tsx), wired to
 * the real form.
 *
 * One page in clear parts: what kind of account, the account itself, markets, the firm's
 * rules (prop only), where a funded account came from, and advanced settings folded away.
 * A live card on the right (xl) shows how it will look in Accounts. Cancel and Save stay in
 * reach in a bar at the foot of the window; leaving with changes asks first.
 *
 * Everything the old form did is kept, unchanged in behaviour: the server is the only
 * validator and its errors are shown against their fields; changing the currency rewrites
 * amounts exactly or flags them; once trades exist the type, currency, timezone and
 * trading-day start are locked (Finance records lock type and currency), and a market its
 * trades use stays on; editing offers only the phases `allowedPhasesFrom` permits; a funded
 * account links to a passed evaluation; broker identifiers are tidied server-side.
 *
 * Motion: none on arrival; choices change colour in 150ms.
 */
const AMOUNT_FIELDS = ["accountSize", "startingBalance", "profitTarget", "maxLoss", "dailyLossLimit"] as const;
type AmountField = (typeof AMOUNT_FIELDS)[number];

const FORM_ID = "account-form";

/* Short lines under each market, as in the design. */
const MARKET_HINTS: Record<string, string> = {
  stocks: "Shares",
  options: "Calls and puts",
  futures: "Contracts",
  forex: "Currency pairs",
  cfds: "Contracts for difference",
  crypto: "Digital assets",
};

/* A locked field says why, right where it is (the design's wording). */
const LOCK_REASON = {
  kind: "Locked because this account has trades: changing the type would reclassify what kind of money they represent.",
  kindFinance: "Locked because this account has Finance records: changing the type would reclassify them.",
  currency: (n: number) =>
    `Locked because ${n} ${n === 1 ? "trade is" : "trades are"} in this currency. Changing it would redenominate ${n === 1 ? "it" : "them"} without converting anything.`,
  currencyFinance: "Locked because Finance records are in this currency.",
  timezone: "Locked because the timezone decides which day each existing trade fell on.",
  dayStart: "Locked because the start of the trading day decides which session each existing trade belongs to.",
};

/* The phase choices, in the design's words. */
const PHASE_CHOICE: Record<PropPhase, [string, string]> = {
  evaluation_active: ["Active", "Still trading it."],
  evaluation_passed: ["Passed", "The firm passed it."],
  evaluation_failed: ["Failed", "It ended without passing."],
  funded_active: ["Active", "Still trading it."],
  funded_closed: ["Closed", "The firm closed it, or you did."],
};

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
  title,
  lead,
  back,
  children,
}: {
  action: (state: AccountFormState, formData: FormData) => Promise<AccountFormState>;
  account?: TradingAccount;
  /** Evaluations marked passed: the only legal lineage sources. */
  passedEvaluations: TradingAccount[];
  submitLabel: string;
  /** Creation offers only the phases an account can begin in; editing offers the next steps. */
  mode: "create" | "edit";
  /** Defaults carried over from a passed evaluation. Never trusted: the server re-verifies. */
  seed?: FundedAccountSeed | null;
  /** What the account has been used for; decides which fields are locked. */
  usage?: AccountUsage;
  /** Where Cancel returns to: the list when creating, the overview when editing. */
  cancelHref?: string;
  /** A single literal, never a destination; see TRADE_INTENT. */
  intent?: typeof TRADE_INTENT;
  /** Resolved by the Server Component so server and browser render the same lists. */
  currencies: CurrencyOptions;
  zones: TimezoneOptions;
  /** The page heading, the line under it, and the back link above it. */
  title: string;
  lead?: React.ReactNode;
  back: { href: string; label: string };
  /** Edit only: archive, restore and delete, rendered below the form in the same column. */
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(action, { errors: {}, message: null });

  const errorCount = Object.values(state.errors).filter(Boolean).length;
  const hasFieldErrors = errorCount > 0;
  const hasAdvancedErrors = Object.entries(state.errors).some(
    ([field, message]) => !!message && (field === "timezone" || field === "dayBoundary" || field === "externalIds"),
  );
  const visibleMessage = state.message === "Check the highlighted fields." && !hasFieldErrors ? null : state.message;

  /* A failed Server Action does not navigate: move to the first field error. */
  useEffect(() => {
    if (!hasFieldErrors) return;
    const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not([type="hidden"])');
    if (!invalid) return;
    invalid.focus({ preventScroll: true });
    invalid.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hasFieldErrors, state.errors]);

  /* One place where the starting values are decided; an account wins over a seed. */
  const initial = {
    category: account?.category ?? seed?.category ?? null,
    name: account?.name ?? seed?.suggestedName ?? "",
    propFirm: account?.propFirm ?? seed?.propFirm ?? "",
    broker: account?.broker ?? "",
    accountSizeMinor: account?.accountSizeMinor ?? seed?.accountSizeMinor ?? null,
    startingBalanceMinor: account?.startingBalanceMinor ?? seed?.startingBalanceMinor ?? null,
    phase: account?.phase ?? seed?.phase ?? ("" as PropPhase | ""),
    currency: account?.currency ?? seed?.currency ?? DEFAULT_CURRENCY,
    markets: account?.markets ?? seed?.markets ?? null,
    sourceAccountId: account?.sourceAccountId ?? seed?.sourceAccountId ?? "",
  };

  /* Nothing is pre-selected on create: Vertsai never assumes which kind of money this is. */
  const [category, setCategory] = useState<AccountCategory | null>(initial.category);
  const [phase, setPhase] = useState<PropPhase | "">(initial.phase);
  const prop = category === "prop";
  const funded = prop && phase.startsWith("funded_");
  const isFunded = funded;
  /* Rules belong to every prop account once its phase is known, named for what it is. */
  const capitalKind = prop && phase !== "" ? deriveCapitalKind({ category: "prop", phase }) : null;
  const ruleCapitalKind = capitalKind && capitalKind !== "cash" ? capitalKind : null;
  const hasRules = ruleCapitalKind !== null;
  const ruleHeading = ruleCapitalKind ? rulesLabel(ruleCapitalKind) : "";
  const ruleDescription = ruleCapitalKind ? rulesDescription(ruleCapitalKind) : "";

  const frozen = hasTrades(usage);
  const typeAndCurrencyFrozen = frozen || hasFinanceRecords(usage);
  const editablePhases: readonly PropPhase[] =
    mode === "edit" && account?.phase ? allowedPhasesFrom(account.phase) : PROP_STARTING_PHASES;

  const [externalIds, setExternalIds] = useState<ExternalAccountId[]>(account?.externalIds?.length ? account.externalIds : []);
  const [markets, setMarkets] = useState<Market[]>(
    initial.markets ? [...initial.markets] : [],
  );
  const [source, setSource] = useState(initial.sourceAccountId);

  const dayBoundaryValue = formatDayBoundary(account?.dayBoundaryMinutes ?? 0).replace("Midnight (00:00)", "00:00");
  const major = (minor: number | null | undefined, code: string) => (minor == null ? "" : capitalToString(minor, code));

  /* Currency is controlled: every amount means something different depending on it. */
  const [currency, setCurrency] = useState(initial.currency);
  const [amounts, setAmounts] = useState<Record<AmountField, string>>({
    accountSize: major(initial.accountSizeMinor, initial.currency),
    startingBalance: major(initial.startingBalanceMinor, initial.currency),
    profitTarget: major(account?.rules?.profitTargetMinor, initial.currency),
    maxLoss: major(account?.rules?.maxLossMinor, initial.currency),
    dailyLossLimit: major(account?.rules?.dailyLossLimitMinor, initial.currency),
  });
  const [minDays, setMinDays] = useState(account?.rules?.minTradingDays != null ? String(account.rules.minTradingDays) : "");
  const [unrepresentable, setUnrepresentable] = useState<AmountField[]>([]);
  const setAmount = (field: AmountField, value: string) => {
    setAmounts((current) => ({ ...current, [field]: value }));
    setUnrepresentable((current) => current.filter((f) => f !== field));
  };

  /** Changing the currency never changes what an amount is worth: rewrite exactly, or flag. */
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
    setDirty(true);
  };

  /* The live card's copy of the form, read from the fields themselves after each edit. */
  const [draft, setDraft] = useState<AccountDraft | null>(null);
  const [dirty, setDirty] = useState(false);
  const refreshDraft = () => {
    if (formRef.current) setDraft(readDraft(formRef.current));
  };
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      if (formRef.current) setDraft(readDraft(formRef.current));
    });
    return () => cancelAnimationFrame(frame);
  }, [category, currency, phase, markets, amounts]);

  /* A choice made before the code loaded is the trader's: adopt what the controls say. */
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const form = formRef.current;
      if (!form) return;
      const checkedPhase = form.querySelector<HTMLInputElement>('input[name="phase"]:checked')?.value;
      if (checkedPhase && checkedPhase !== phase) setPhase(checkedPhase as PropPhase);
      const checked = form.querySelector<HTMLInputElement>('input[name="category"]:checked')?.value;
      if (checked && checked !== category) setCategory(checked as AccountCategory);
    });
    return () => cancelAnimationFrame(frame);
    // Once, on the first render that has code behind it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Leaving with changes asks first; the browser's own close or reload is guarded too. */
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    if (!dirty || pending) return;
    const guard = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [dirty, pending]);
  const leave = (href: string) => (dirty ? setLeaving(true) : router.push(href));

  const exponent = currencyExponent(currency);
  const amountError = (field: AmountField, fallback?: string) =>
    unrepresentable.includes(field)
      ? `${currency} has ${exponent === 0 ? "no decimal places" : `${exponent} decimal places`}, so this amount cannot be stored exactly. Edit it before saving.`
      : fallback;
  const err = (key: string) => state.errors[key as keyof typeof state.errors] ?? null;

  const editingEvaluation = (account?.phase ?? phase).startsWith("evaluation");
  const editing = mode === "edit";

  return (
    <section className="relative pt-2">
      <button
        type="button"
        onClick={() => leave(back.href)}
        className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150 [overflow-wrap:anywhere]"
      >
        <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
        {back.label}
      </button>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <h1 className="text-[clamp(1.75rem,2.8vw,2.375rem)] leading-[1.1] font-semibold tracking-[-0.03em]">{title}</h1>
        {account?.status === "archived" ? (
          <span className="border-line text-muted rounded-full border px-2.5 py-0.5 text-[0.75rem]">Archived</span>
        ) : null}
      </div>
      {lead ? <div className="text-muted mt-2 max-w-2xl text-[0.9375rem]">{lead}</div> : null}

      {hasFieldErrors ? (
        <p role="alert" className="border-error/40 bg-error/10 text-text mt-5 max-w-2xl rounded-xl border px-4 py-3 text-small">
          {errorCount === 1 ? "One thing needs fixing" : `${errorCount} things need fixing`} before it can be saved. They are marked below.
        </p>
      ) : visibleMessage ? (
        <p role="alert" className="border-line bg-surface text-muted mt-5 max-w-2xl rounded-xl border px-4 py-3 text-small">
          {visibleMessage}
        </p>
      ) : null}

      {/* Where the values came from, when continuing from a passed evaluation. */}
      {seed ? (
        <div className="border-accent/30 bg-accent/[0.05] mt-6 max-w-2xl rounded-xl border p-5">
          <p className="text-accent text-[0.8125rem] font-medium">Continuing from an evaluation</p>
          <p className="text-text mt-2 text-[1.0625rem] leading-snug">{seed.sourceLabel}</p>
          <p className="text-muted mt-2 text-small leading-relaxed">
            Its firm, size, currency and markets are filled in below, and it is already selected as the evaluation this
            account came from. Change anything that does not match the real funded account. The evaluation itself is not
            altered.
          </p>
        </div>
      ) : null}

      <div className="mt-8 grid gap-10 xl:grid-cols-[minmax(0,46rem)_minmax(18rem,22rem)] xl:justify-start xl:gap-x-16">
        <div className="flex min-w-0 flex-col gap-10">
          <form
            id={FORM_ID}
            ref={formRef}
            action={(data) => {
              setDirty(false);
              formAction(data);
            }}
            className="flex min-w-0 flex-col gap-10"
            onChange={() => {
              setDirty(true);
              refreshDraft();
            }}
          >
            {intent ? <input type="hidden" name="intent" value={intent} /> : null}
            {/* Locked controls are disabled, and disabled controls do not submit: carry their values. */}
            {typeAndCurrencyFrozen ? (
              <>
                <input type="hidden" name="category" value={category ?? ""} />
                <input type="hidden" name="currency" value={currency} />
              </>
            ) : (
              <input type="hidden" name="currency" value={currency} />
            )}
            {frozen ? (
              <>
                <input type="hidden" name="timezone" value={account?.timezone ?? DEFAULT_TIMEZONE} />
                <input type="hidden" name="dayBoundary" value={dayBoundaryValue} />
              </>
            ) : null}

            {/* What kind of account. */}
            <Group title="What kind of account">
              <Locked when={typeAndCurrencyFrozen} reason={frozen ? LOCK_REASON.kind : LOCK_REASON.kindFinance}>
                <div
                  role="radiogroup"
                  aria-label="Account type"
                  aria-invalid={err("category") ? true : undefined}
                  aria-describedby={err("category") ? "category-error" : undefined}
                  tabIndex={err("category") ? -1 : undefined}
                  className="grid gap-3 sm:grid-cols-2"
                >
                  {(
                    [
                      ["cash", "Personal", "Your own capital, at a broker."],
                      ["prop", "Prop firm", "A firm's capital, under their rules."],
                    ] as [AccountCategory, string, string][]
                  ).map(([value, label, line]) => (
                    <Choice
                      key={value}
                      name={typeAndCurrencyFrozen ? undefined : "category"}
                      value={value}
                      on={category === value}
                      disabled={typeAndCurrencyFrozen}
                      onSelect={() => {
                        setCategory(value);
                        if (value === "cash") setPhase("");
                      }}
                      label={label}
                      line={line}
                    />
                  ))}
                </div>
              </Locked>
              {err("category") ? <Err id="category-error">{err("category")}</Err> : null}

              {prop ? (
                <div>
                  <p className="text-muted text-[0.8125rem]">{editing ? "Where it stands" : "Which stage"}</p>
                  {editing && account?.phase ? (
                    <div className="mt-1.5">
                      <p className="text-text mb-2 text-small">{editingEvaluation ? "Evaluation" : "Funded"}</p>
                      <div role="radiogroup" aria-label="Phase" className="grid gap-2 sm:grid-cols-3">
                        {editablePhases.map((value) => (
                          <Choice
                            key={value}
                            name="phase"
                            value={value}
                            on={phase === value}
                            onSelect={() => setPhase(value)}
                            label={PHASE_CHOICE[value][0]}
                            line={PHASE_CHOICE[value][1]}
                          />
                        ))}
                      </div>
                      {editingEvaluation ? (
                        <p className="text-faint mt-2 text-[0.75rem] leading-relaxed">
                          Passed and got funded? Mark it Passed here, then add the funded account and link it to this
                          evaluation. An evaluation never becomes a funded account by changing its phase.
                        </p>
                      ) : null}
                    </div>
                  ) : (
                    <div role="radiogroup" aria-label="Phase" className="mt-1.5 grid gap-3 sm:grid-cols-2">
                      <Choice name="phase" value="evaluation_active" on={phase === "evaluation_active"} onSelect={() => setPhase("evaluation_active")} label="Evaluation" line="You are proving yourself under the firm's rules." />
                      <Choice name="phase" value="funded_active" on={phase === "funded_active"} onSelect={() => setPhase("funded_active")} label="Funded" line="You trade the firm's capital and take payouts." />
                    </div>
                  )}
                  {!editing && phase ? (
                    <p className="text-faint mt-2 text-[0.75rem]">
                      {isFunded ? "Closed is set later, if it happens." : phase.startsWith("evaluation_") ? "Passed and failed are set later, as they happen." : null}
                    </p>
                  ) : null}
                  {err("phase") ? <Err>{err("phase")}</Err> : null}
                </div>
              ) : null}
              {/* Every phase the server may receive, so an unchosen phase still reaches it as empty. */}
              {!prop ? <input type="hidden" name="phase" value="" /> : null}
            </Group>

            {/* The account itself. */}
            <Group title="The account">
              <div className="grid gap-5 sm:grid-cols-2">
                {prop ? (
                  <Field id="propFirm" label="Prop firm" error={err("propFirm")}>
                    <input id="propFirm" name="propFirm" defaultValue={initial.propFirm} placeholder="e.g. Trade The Pool" autoComplete="off" className={INPUT} aria-invalid={err("propFirm") ? true : undefined} />
                  </Field>
                ) : (
                  <Field id="broker" label="Broker" hint="Optional." error={err("broker")}>
                    <input id="broker" name="broker" defaultValue={initial.broker} placeholder="e.g. Interactive Brokers" autoComplete="off" className={INPUT} aria-invalid={err("broker") ? true : undefined} />
                  </Field>
                )}
                <Field id="name" label="Account name" hint="How you will recognise it." error={err("name")}>
                  <input id="name" name="name" defaultValue={initial.name} required maxLength={80} placeholder={prop ? `e.g. ${isFunded ? "50K Funded #1" : "25K Evaluation #1"}` : "e.g. Main account"} autoComplete="off" className={INPUT} aria-invalid={err("name") ? true : undefined} />
                </Field>
                {prop ? (
                  <Field id="accountSize" label="Account size" error={amountError("accountSize", err("accountSize") ?? undefined)}>
                    <input id="accountSize" name="accountSize" inputMode="decimal" value={amounts.accountSize} onChange={(e) => setAmount("accountSize", e.target.value)} placeholder="e.g. 50000" className={INPUT} aria-invalid={unrepresentable.includes("accountSize") || err("accountSize") ? true : undefined} />
                  </Field>
                ) : null}
                <Field
                  id="startingBalance"
                  label="Starting balance"
                  hint={prop ? "The balance your firm's limits are measured from, if it differs from the account size." : "What this account held when you started trading it."}
                  error={amountError("startingBalance", err("startingBalance") ?? undefined)}
                >
                  <input id="startingBalance" name="startingBalance" inputMode="decimal" required value={amounts.startingBalance} onChange={(e) => setAmount("startingBalance", e.target.value)} placeholder={prop ? "e.g. 50000" : "e.g. 10000"} className={INPUT} aria-invalid={unrepresentable.includes("startingBalance") || err("startingBalance") ? true : undefined} />
                </Field>
                <div className="sm:col-span-2">
                  <Field label="Currency" error={err("currency")}>
                    <Locked when={typeAndCurrencyFrozen} reason={frozen ? LOCK_REASON.currency(usage.tradeCount) : LOCK_REASON.currencyFinance}>
                      <CurrencyPicker value={currency} onChange={changeCurrency} disabled={typeAndCurrencyFrozen} options={currencies} />
                    </Locked>
                  </Field>
                </div>
              </div>
            </Group>

            {/* Markets. */}
            <Group title="Markets" note="Every market you trade in this account.">
              <div
                role="group"
                aria-label="Markets"
                aria-describedby={err("markets") ? "markets-error" : undefined}
                tabIndex={err("markets") ? -1 : undefined}
                className="grid grid-cols-2 gap-2 sm:grid-cols-3"
              >
                {MARKETS.map((market) => {
                  const on = markets.includes(market);
                  const inUse = usage.marketsInUse.includes(market) && on;
                  return (
                    <label
                      key={market}
                      title={inUse ? `${MARKET_SPECS[market].label} cannot be removed because this account has trades that use it.` : undefined}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--color-accent)]",
                        on ? "border-accent/60 bg-accent/[0.06]" : "border-line hover:border-line-strong",
                        inUse && "cursor-not-allowed",
                        err("markets") && !on && "border-error/70",
                      )}
                    >
                      <input
                        type="checkbox"
                        name="markets"
                        value={market}
                        checked={on}
                        aria-disabled={inUse || undefined}
                        onChange={() => {
                          if (inUse) return;
                          setMarkets((current) => (on ? current.filter((m) => m !== market) : [...current, market]));
                        }}
                        className="sr-only"
                      />
                      <span className={cn("grid size-5 shrink-0 place-items-center rounded-md border", on ? "bg-accent border-transparent text-black" : "border-line-strong")}>
                        {on ? inUse ? <Lock className="size-3" strokeWidth={2.5} /> : <Check className="size-3.5" strokeWidth={3} /> : null}
                      </span>
                      <span className="min-w-0">
                        <span className="text-text block text-small font-medium">{MARKET_SPECS[market].label}</span>
                        <span className="text-faint block truncate text-[0.75rem]">{MARKET_HINTS[market] ?? MARKET_SPECS[market].summary}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {usage.marketsInUse.length ? (
                <p className="text-faint text-[0.75rem]">A market this account&apos;s trades use stays on, so they keep their market.</p>
              ) : null}
              {err("markets") ? <Err id="markets-error">{err("markets")}</Err> : null}
            </Group>

            {/* The firm's rules (prop, once the phase is known). */}
            {hasRules ? (
              <Group title={ruleHeading} note={ruleDescription}>
                <div className="grid gap-5 sm:grid-cols-2">
                  {!funded ? (
                    <MoneyField id="rules.profitTarget" label="Profit target" value={amounts.profitTarget} onChange={(v) => setAmount("profitTarget", v)} error={amountError("profitTarget", err("rules.profitTarget") ?? undefined)} />
                  ) : null}
                  <MoneyField id="rules.maxLoss" label="Maximum loss" value={amounts.maxLoss} onChange={(v) => setAmount("maxLoss", v)} error={amountError("maxLoss", err("rules.maxLoss") ?? undefined)} />
                  <MoneyField id="rules.dailyLossLimit" label="Daily loss limit" value={amounts.dailyLossLimit} onChange={(v) => setAmount("dailyLossLimit", v)} error={amountError("dailyLossLimit", err("rules.dailyLossLimit") ?? undefined)} />
                  {!funded ? (
                    <Field id="rules.minTradingDays" label="Minimum trading days" hint="Optional." error={err("rules.minTradingDays")}>
                      <input id="rules.minTradingDays" name="rules.minTradingDays" inputMode="numeric" value={minDays} onChange={(e) => setMinDays(e.target.value.replace(/\D/g, ""))} placeholder="e.g. 5" className={INPUT} aria-invalid={err("rules.minTradingDays") ? true : undefined} />
                    </Field>
                  ) : null}
                </div>
                {/* Hidden on a funded account, but kept: a saved value is not cleared by not showing it. */}
                {funded ? (
                  <>
                    <input type="hidden" name="rules.profitTarget" value={amounts.profitTarget} />
                    <input type="hidden" name="rules.minTradingDays" value={minDays} />
                  </>
                ) : null}
                <RulesLine
                  currency={currency}
                  funded={funded}
                  target={amounts.profitTarget}
                  maxLoss={amounts.maxLoss}
                  dailyLoss={amounts.dailyLossLimit}
                  minDays={minDays}
                />
              </Group>
            ) : null}

            {/* Where a funded account came from. */}
            {funded ? (
              <Group
                title="Came from an evaluation"
                note="Linking records which evaluation led here. The evaluation keeps its own trades, statistics and history; nothing is moved or rewritten."
              >
                <div role="radiogroup" aria-label="Evaluation" className="flex flex-col gap-2">
                  {[{ id: "", label: "Not linked" }, ...passedEvaluations.map((e) => ({ id: e.id, label: e.propFirm ? `${e.name}, ${e.propFirm}` : e.name }))].map((e) => (
                    <label
                      key={e.id || "none"}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-3 transition-colors duration-150",
                        source === e.id ? "border-accent/60 bg-accent/[0.06]" : "border-line hover:border-line-strong",
                      )}
                    >
                      <input type="radio" name="sourceAccountId" value={e.id} checked={source === e.id} onChange={() => setSource(e.id)} className="accent-[var(--color-accent)]" />
                      <span className={cn("text-small [overflow-wrap:anywhere]", e.id ? "text-text" : "text-muted")}>{e.label}</span>
                    </label>
                  ))}
                </div>
                <p className="text-faint text-[0.75rem]">
                  {passedEvaluations.length ? "Only evaluations marked Passed are listed." : "No passed evaluations yet. Mark one as Passed and it will appear here."}
                </p>
                {err("sourceAccountId") ? <Err>{err("sourceAccountId")}</Err> : null}
              </Group>
            ) : (
              <input type="hidden" name="sourceAccountId" value="" />
            )}

            {/* Advanced, folded unless it holds an error. */}
            <details className="group border-line border-t pt-6" open={hasAdvancedErrors || undefined}>
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
                <span>
                  <span className="text-text block text-[1.0625rem] font-semibold">Advanced settings</span>
                  <span className="text-muted block text-small">Timezone, when the trading day starts, broker account numbers.</span>
                </span>
                <ChevronDown className="text-muted size-5 shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="mt-5 flex flex-col gap-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field id="timezone" label="Timezone" hint={frozen ? undefined : "The trading day is counted in this timezone."} error={err("timezone")}>
                    <Locked when={frozen} reason={LOCK_REASON.timezone}>
                      <select id="timezone" name={frozen ? undefined : "timezone"} defaultValue={account?.timezone ?? DEFAULT_TIMEZONE} disabled={frozen} className={cn(INPUT, "disabled:opacity-60")}>
                        <optgroup label="Common">
                          {zones.common.map((z) => (
                            <option key={z} value={z}>
                              {z.replaceAll("_", " ")}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label="All timezones">
                          {zones.others.map((z) => (
                            <option key={z} value={z}>
                              {z.replaceAll("_", " ")}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </Locked>
                  </Field>
                  <Field id="dayBoundary" label="Trading day starts at" hint={frozen ? undefined : "e.g. 18:00 for futures, 00:00 for most stocks."} error={err("dayBoundary")}>
                    <Locked when={frozen} reason={LOCK_REASON.dayStart}>
                      <input id="dayBoundary" name={frozen ? undefined : "dayBoundary"} type="time" defaultValue={dayBoundaryValue} disabled={frozen} className={cn(INPUT, "disabled:opacity-60")} aria-invalid={err("dayBoundary") ? true : undefined} />
                    </Locked>
                  </Field>
                </div>
                <div>
                  <p className="text-muted text-[0.8125rem]">Broker account numbers</p>
                  <p className="text-faint text-[0.75rem]">Optional. Used to match imported trades to this account.</p>
                  <ul className="mt-2 flex flex-col gap-2">
                    {externalIds.map((row, i) => {
                      const slug = slugifyProvider(row.provider);
                      return (
                        <li key={i}>
                          <div className="flex items-center gap-2">
                            <input name="externalIdProvider" list="vertsai-providers" value={row.provider} onChange={(e) => setExternalIds(externalIds.map((y, j) => (j === i ? { ...y, provider: e.target.value } : y)))} aria-label={`Provider ${i + 1}`} placeholder="Provider, e.g. Rithmic" autoComplete="off" className={cn(INPUT, "min-w-0 flex-1")} aria-invalid={err("externalIds") ? true : undefined} aria-describedby={err("externalIds") ? "externalIds-error" : undefined} />
                            <input name="externalIdValue" value={row.value} onChange={(e) => setExternalIds(externalIds.map((y, j) => (j === i ? { ...y, value: e.target.value } : y)))} aria-label={`Account number ${i + 1}`} placeholder="Account number" autoComplete="off" className={cn(INPUT, "min-w-0 flex-1")} aria-invalid={err("externalIds") ? true : undefined} aria-describedby={err("externalIds") ? "externalIds-error" : undefined} />
                            <button type="button" aria-label={`Remove identifier ${i + 1}`} onClick={() => { setExternalIds(externalIds.filter((_, j) => j !== i)); setDirty(true); }} className="text-faint hover:text-error hover:bg-error/10 grid size-10 shrink-0 place-items-center rounded-full">
                              <X className="size-4" aria-hidden="true" />
                            </button>
                          </div>
                          {slug && slug !== row.provider.trim() ? (
                            <p className="text-faint mt-1 text-[0.6875rem]">
                              Stored as <span className="font-mono">{slug}</span>
                            </p>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                  <datalist id="vertsai-providers">
                    {COMMON_PROVIDERS.map((provider) => (
                      <option key={provider} value={provider} />
                    ))}
                  </datalist>
                  {err("externalIds") ? <Err id="externalIds-error">{err("externalIds")}</Err> : null}
                  <button type="button" onClick={() => { setExternalIds([...externalIds, { provider: "", value: "" }]); setDirty(true); }} className="text-muted hover:text-text mt-2 inline-flex items-center gap-1.5 text-[0.8125rem] transition-colors duration-150">
                    <Plus className="size-3.5" aria-hidden="true" />
                    Add an account number
                  </button>
                </div>
              </div>
            </details>
          </form>

          {children}
        </div>

        {/* Wide screens: the account as it will look in Accounts, drawn as you type. */}
        <aside className="hidden xl:block">
          <div className="sticky top-6">
            <p className="text-faint text-[0.75rem]">In your Accounts</p>
            <Card draft={draft} archived={account?.status === "archived"} />
          </div>
        </aside>
      </div>

      {/* Always in reach: cancel and save. */}
      <div className="border-line bg-bg/90 sticky bottom-0 z-40 mt-10 border-t backdrop-blur">
        <div className="flex items-center justify-end gap-2 py-3">
          <span className="text-faint mr-auto hidden text-[0.75rem] sm:inline">
            {unrepresentable.length
              ? `One amount does not fit ${currency}. Correct it above to continue.`
              : dirty
                ? "Unsaved changes"
                : editing
                  ? "No changes"
                  : "Nothing filled in yet"}
          </span>
          <button type="button" onClick={() => leave(cancelHref)} className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium">
            Cancel
          </button>
          <button type="submit" form={FORM_ID} disabled={pending || unrepresentable.length > 0} className="bg-text text-bg h-10 rounded-full px-5 text-small font-semibold disabled:opacity-50">
            {pending ? "Saving…" : submitLabel}
          </button>
        </div>
      </div>

      {leaving ? (
        <Dialog
          title="Leave without saving?"
          body="Your changes to this account will be lost."
          cancel="Keep editing"
          confirm="Leave"
          onCancel={() => setLeaving(false)}
          onConfirm={() => {
            setDirty(false);
            setLeaving(false);
            router.push(cancelHref);
          }}
        />
      ) : null}
    </section>
  );
}

const INPUT =
  "bg-bg border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong focus-visible:outline-accent aria-invalid:border-error h-11 w-full rounded-xl border px-3.5 text-[0.9375rem] transition-colors duration-150 focus-visible:outline-2";

function Group({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="border-line border-t pt-6">
      <h2 className="text-text text-[1.0625rem] font-semibold">{title}</h2>
      {note ? <p className="text-muted mt-1 max-w-[62ch] text-small leading-relaxed">{note}</p> : null}
      <div className="mt-5 flex flex-col gap-5">{children}</div>
    </section>
  );
}
function Field({ id, label, hint, error, children }: { id?: string; label: string; hint?: string; error?: string | null; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      {id ? (
        <label htmlFor={id} className="text-muted block text-[0.8125rem]">
          {label}
        </label>
      ) : (
        <p className="text-muted text-[0.8125rem]">{label}</p>
      )}
      <div className="mt-1.5">{children}</div>
      {error ? <Err>{error}</Err> : hint ? <p className="text-faint mt-1 text-[0.75rem]">{hint}</p> : null}
    </div>
  );
}
function Err({ id, children }: { id?: string; children: React.ReactNode }) {
  return <p id={id} className="text-error mt-1 text-[0.75rem]">{children}</p>;
}
function MoneyField({ id, label, value, onChange, error }: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <Field id={id} label={label} hint="Optional." error={error}>
      <input id={id} name={id} value={value} onChange={(e) => onChange(e.target.value)} inputMode="decimal" placeholder="e.g. 2000" className={INPUT} aria-invalid={error ? true : undefined} />
    </Field>
  );
}

/* A choice card. A real radio underneath, so the form submits it and the keyboard can move. */
function Choice({ name, value, on, onSelect, label, line, disabled }: { name?: string; value: string; on: boolean; onSelect: () => void; label: string; line: string; disabled?: boolean }) {
  return (
    <label
      className={cn(
        "flex min-h-20 cursor-pointer flex-col justify-center rounded-xl border px-4 py-3.5 text-left transition-colors duration-150 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--color-accent)]",
        on ? "border-accent/60 bg-accent/[0.06]" : "border-line hover:border-line-strong",
        disabled && "cursor-not-allowed",
        disabled && !on && "opacity-45",
      )}
    >
      <input type="radio" name={name} value={value} checked={on} disabled={disabled} onChange={onSelect} className="sr-only" />
      <span className="text-text flex items-center gap-2 text-[0.9375rem] font-medium">
        {label}
        {on ? <Check className="text-accent size-4" strokeWidth={2.5} aria-hidden="true" /> : null}
      </span>
      <span className="text-muted mt-0.5 text-[0.8125rem]">{line}</span>
    </label>
  );
}

function Locked({ when, reason, children }: { when: boolean; reason: string; children: React.ReactNode }) {
  if (!when) return <>{children}</>;
  return (
    <div>
      {children}
      <p className="text-faint mt-1.5 flex items-start gap-1.5 text-[0.75rem] leading-relaxed">
        <Lock className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
        {reason}
      </p>
    </div>
  );
}

/* Currency: type to find it; the common ones first. Lists come from the server. */
function CurrencyPicker({ value, onChange, disabled, options }: { value: string; onChange: (c: string) => void; disabled?: boolean; options: CurrencyOptions }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const names = useMemo(() => {
    try {
      return new Intl.DisplayNames(["en"], { type: "currency" });
    } catch {
      return null;
    }
  }, []);
  const label = (c: string) => names?.of(c) ?? c;
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const match = (c: string) => !q || c.toLowerCase().includes(q.toLowerCase()) || label(c).toLowerCase().includes(q.toLowerCase());
  const common = options.common.filter(match);
  const rest = options.others.filter(match);
  return (
    <div ref={box} className="relative max-w-sm">
      <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={`Currency, ${value}`} onClick={() => setOpen((v) => !v)} className={cn(INPUT, "flex items-center justify-between gap-3 text-left disabled:cursor-not-allowed disabled:opacity-60")}>
        <span className="min-w-0 truncate">
          <span className="font-medium">{value}</span> <span className="text-muted">{label(value)}</span>
        </span>
        {disabled ? <Lock className="text-faint size-4 shrink-0" aria-hidden="true" /> : <ChevronDown className="text-muted size-4 shrink-0" aria-hidden="true" />}
      </button>
      {open ? (
        <div className="bg-surface-raised border-line-strong absolute top-full left-0 z-30 mt-1 w-full rounded-xl border shadow-xl">
          <label className="border-line flex items-center gap-2 border-b px-3 py-2">
            <Search className="text-faint size-4 shrink-0" aria-hidden="true" />
            <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. CAD or Canadian" aria-label="Search currencies" className="text-text placeholder:text-faint min-w-0 flex-1 bg-transparent text-small outline-none" />
          </label>
          <ul role="listbox" aria-label="Currencies" className="max-h-72 overflow-y-auto p-1">
            {common.length ? <li className="text-faint px-2.5 pt-1.5 pb-1 text-[0.6875rem]">Common</li> : null}
            {common.map((c) => (
              <CurrencyOption key={c} code={c} name={label(c)} selected={c === value} onPick={() => { onChange(c); setOpen(false); setQ(""); }} />
            ))}
            {rest.length ? <li className="text-faint px-2.5 pt-2.5 pb-1 text-[0.6875rem]">All currencies</li> : null}
            {rest.map((c) => (
              <CurrencyOption key={c} code={c} name={label(c)} selected={c === value} onPick={() => { onChange(c); setOpen(false); setQ(""); }} />
            ))}
            {!common.length && !rest.length ? <li className="text-muted px-2.5 py-3 text-small">No currency matches.</li> : null}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
function CurrencyOption({ code, name, selected, onPick }: { code: string; name: string; selected: boolean; onPick: () => void }) {
  return (
    <li>
      <button type="button" role="option" aria-selected={selected} onClick={onPick} className="hover:bg-text/[0.06] flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left text-small">
        <span className="text-text w-10 font-medium">{code}</span>
        <span className="text-muted min-w-0 flex-1 truncate">{name}</span>
        {selected ? <Check className="text-accent size-4" aria-hidden="true" /> : null}
      </button>
    </li>
  );
}

/* The firm's rules, read back as one plain line. */
const asAmount = (v: string) => (/^\d+(\.\d+)?$/.test(v.trim()) ? Number(v.trim()) : null);
const formatMoney = (n: number, cur: string) => {
  try {
    return n.toLocaleString("en-US", { style: "currency", currency: cur, maximumFractionDigits: 2 });
  } catch {
    return `${n} ${cur}`;
  }
};
function RulesLine({ currency, funded, target, maxLoss, dailyLoss, minDays }: { currency: string; funded: boolean; target: string; maxLoss: string; dailyLoss: string; minDays: string }) {
  const t = asAmount(target);
  const m = asAmount(maxLoss);
  const d = asAmount(dailyLoss);
  const days = minDays ? Number(minDays) : null;
  const parts = [
    !funded && t ? `Target +${formatMoney(t, currency)}` : null,
    m ? `stop at −${formatMoney(m, currency)} overall` : null,
    d ? `at most −${formatMoney(d, currency)} in a day` : null,
    !funded && days ? `at least ${days} trading day${days === 1 ? "" : "s"}` : null,
  ].filter(Boolean) as string[];
  if (!parts.length) return <p className="text-faint text-[0.8125rem]">Leave these empty if you do not know them yet; you can add them later.</p>;
  const line = parts.join(", ");
  return <p className="text-text border-accent/60 border-l pl-3 text-small">{line.charAt(0).toUpperCase() + line.slice(1)}.</p>;
}

/* The account as it will look in Accounts. */
function Card({ draft, archived }: { draft: AccountDraft | null; archived: boolean }) {
  const prop = draft?.category === "prop";
  const kind = draft?.category === "cash" ? "Personal" : draft?.phase?.startsWith("funded") ? "Funded" : prop ? "Evaluation" : "Account";
  const currency = draft?.currency || "USD";
  const size = asAmount(draft?.accountSize ?? "") ?? asAmount(draft?.startingBalance ?? "");
  const marketLabels = (draft?.markets ?? []).map((m) => MARKET_SPECS[m as Market]?.label ?? m);
  return (
    <div className={cn(glass.tile, "mt-2 p-5")}>
      <div className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="text-text block truncate text-[1rem] font-semibold">{draft?.name || "Account name"}</span>
          <span className="text-faint block truncate text-[0.75rem]">{draft?.firm || (prop ? "Prop firm" : "Broker")}</span>
        </span>
        <span className="border-line text-muted shrink-0 rounded-full border px-2.5 py-0.5 text-[0.6875rem]">{kind}</span>
      </div>
      <p className="text-faint mt-4 text-[0.75rem]">{prop ? "Size" : "Starting balance"}</p>
      <p className="text-text text-[1.375rem] leading-tight font-semibold tabular-nums">{size ? formatMoney(size, currency) : "Not set"}</p>
      <div className="border-line mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t pt-3 text-[0.75rem]">
        <span className="text-muted">{currency}</span>
        <span className="text-muted">{marketLabels.length ? marketLabels.join(", ") : "No markets yet"}</span>
        {archived ? <span className="text-faint">Archived</span> : null}
      </div>
    </div>
  );
}

export function Dialog({ title, body, cancel, confirm, onCancel, onConfirm }: { title: string; body: string; cancel: string; confirm: string; onCancel: () => void; onConfirm: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    first.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center px-4">
      <div className="absolute inset-0 bg-black/55" onClick={onCancel} aria-hidden="true" />
      <div role="alertdialog" aria-modal="true" aria-label={title} className="bg-surface-raised border-line-strong relative w-full max-w-sm rounded-2xl border p-6 shadow-2xl">
        <p className="text-text text-[1.0625rem] font-semibold">{title}</p>
        <p className="text-muted mt-2 text-small leading-relaxed">{body}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button ref={first} type="button" onClick={onCancel} className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium">
            {cancel}
          </button>
          <button type="button" onClick={onConfirm} className="bg-error h-10 rounded-full px-4 text-small font-semibold text-white">
            {confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

