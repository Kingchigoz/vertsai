"use client";

import {
  Fragment,
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronDown, Images, Plus, X } from "lucide-react";

import { Checkbox } from "@/components/ui/Checkbox";
import { Field, Input } from "@/components/ui/Field";
import { Button } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  CAPITAL_KIND_LABELS,
  CAPITAL_KIND_MEANING,
  accountDisplayName,
  type CapitalKind,
  type TradingAccount,
} from "@/lib/trading/accounts";
import { MARKETS, MARKET_SPECS, isMarket, type Market } from "@/lib/trading/markets";
import { formatDayBoundary } from "@/lib/trading/timezone";
import {
  POSITION_EFFECT_LABELS,
  describeExecutions,
  executionActions,
  walkFills,
} from "@/lib/trading/execution-language";
import {
  describeSetup,
  setupSuitsTrade,
  type TradeFormSetup,
} from "@/lib/trading/playbook";
import {
  EMPTY_FILL,
  EMPTY_TRADE_FORM_STATE,
  INSTRUMENT_FIELDS,
  initialInstrumentFields,
  type FillInput,
  type TradeEntryErrors,
  type TradeEntryInput,
  type TradeFormState,
} from "@/lib/trading/trade-entry";
import { TRADE_INTENT } from "@/lib/trading/onboarding";
import {
  clearTradeDraft,
  clearTradeSubmissionDraft,
  parseTradeDraft,
  readActiveTradeSubmissionRequestId,
  readTradeDraftRaw,
  readTradeSubmissionDraftRaw,
  saveTradeDraft,
  saveTradeSubmissionDraft,
} from "@/lib/trade-draft";
import { cn } from "@/lib/cn";

/**
 * Recording a trade.
 *
 * One form, two entry points and two depths. A trader who bought once and sold once
 * fills in nine fields and is done; a trader who scaled in three times and out twice
 * opens the fills editor and records exactly what happened. Both produce the same kind
 * of record, because both are the same fills underneath — the simple view is not a
 * simplified trade, it is a shorter way to describe two of them.
 *
 * Nothing derived is on this form. There is no P&L box, no win/loss toggle, no average
 * entry: those are answers, and this screen is where the question is asked. A field a
 * trader can type into is a field that can contradict the fills beneath it, and Vertsai
 * would then hold two versions of the same trade.
 *
 * The account decides more than where the trade is filed. Its currency is what every
 * fee on this screen is counted in, its timezone is what every time here means, and its
 * markets are what may be recorded against it — which is why an account that does not
 * trade a market says so and links to its own settings, rather than quietly acquiring
 * the market because a trade arrived.
 *
 * Validation lives on the server and only on the server. What the client does is
 * arrange, explain and warn; every rule that decides whether a trade is real is applied
 * again inside the transaction that writes it.
 */
function Select({
  id,
  value,
  onChange,
  invalid,
  children,
  name,
  className,
  "aria-describedby": describedBy,
  "aria-invalid": ariaInvalid,
}: {
  id: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  invalid?: boolean;
  children: React.ReactNode;
  className?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean | "false" | "true";
}) {
  return (
    <select
      id={id}
      name={name}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-describedby={describedBy}
      aria-invalid={ariaInvalid ?? (invalid ? true : undefined)}
      className={cn(
        "bg-surface text-text hover:border-line-strong focus:border-line-strong h-11 rounded-xl border px-4 text-body transition-colors duration-150",
        invalid
          ? "border-error hover:border-error focus:border-error"
          : "border-line",
        className,
      )}
    >
      {children}
    </select>
  );
}

interface TradeFormProps {
  action: (state: TradeFormState, formData: FormData) => Promise<TradeFormState>;
  /** Every account this trade may be filed under. Resolved server-side, under the uid. */
  accounts: TradingAccount[];
  /**
   * The trader's own active setups, plus whichever one this trade already uses even if
   * it has since been archived. Resolved server-side, under the uid — the browser is
   * never the authority on which setups exist.
   */
  setups: TradeFormSetup[];
  initial: TradeEntryInput;
  submitLabel: string;
  mode: "create" | "edit";
  /** Stable for the life of one Add Trade attempt, including hard reloads. */
  createRequestId?: string;
  /** The revision this edit is based on. Absent when creating. */
  revision?: number;
  cancelHref: string;
  existingAccountId?: string;
  existingCapitalKind?: CapitalKind;
  /**
   * Set when the trader is coming back from creating an account mid-entry. Their draft
   * is restored over the blank form, with the account they just made selected.
   */
  restore?: boolean;
}

/**
 * Restores a draft, if the trader left one behind on their way to create an account.
 */
export function TradeForm({ restore = false, ...props }: TradeFormProps) {
  /*
   * The server and hydration render use the server-provided values. Once mounted, read
   * sessionStorage exactly once and remount the body only when there is a real draft to
   * restore. Observing sessionStorage as a live external store made the first submit
   * remount this body when onSubmit wrote the draft, discarding useActionState's success
   * result before its navigation effect could run.
   */
  type Recovery = {
    requestId?: string;
    draft: TradeEntryInput | null;
    usedAccountDetour: boolean;
    invalidSubmission: boolean;
  };
  const signature = `${props.createRequestId ?? ""}:${restore}:${props.initial.accountId}`;
  const recoveryCache = useRef<{ signature: string; value: Recovery } | null>(null);
  const readRecovery = useCallback((): Recovery => {
    if (recoveryCache.current?.signature === signature) {
      return recoveryCache.current.value;
    }

    const activeRequestId = readActiveTradeSubmissionRequestId();
    const requestId = activeRequestId ?? props.createRequestId;
    let value: Recovery;

    if (restore) {
      const detourRaw = readTradeDraftRaw();
      const detourDraft = parseTradeDraft(detourRaw);
      if (detourDraft) {
        const adopted = adoptAccount(
          detourDraft,
          props.initial.accountId,
          props.accounts,
        );
        value = {
          requestId,
          draft: adopted,
          usedAccountDetour: true,
          invalidSubmission: false,
        };
        recoveryCache.current = { signature, value };
        return value;
      }
    }

    const submissionRaw = requestId
      ? readTradeSubmissionDraftRaw(requestId)
      : null;
    const submissionDraft = parseTradeDraft(submissionRaw);
    value = {
      requestId,
      draft: submissionDraft,
      usedAccountDetour: restore,
      invalidSubmission: !!submissionRaw && !submissionDraft,
    };
    recoveryCache.current = { signature, value };
    return value;
  }, [props.accounts, props.createRequestId, props.initial.accountId, restore, signature]);
  const subscribe = useCallback(() => () => {}, []);
  const recovery = useSyncExternalStore(subscribe, readRecovery, () => null);

  useEffect(() => {
    if (!recovery) return;
    if (recovery.usedAccountDetour) clearTradeDraft();
    if (recovery.invalidSubmission && recovery.requestId) {
      clearTradeSubmissionDraft(recovery.requestId);
    } else if (
      recovery.usedAccountDetour &&
      recovery.draft &&
      recovery.requestId
    ) {
      saveTradeSubmissionDraft(recovery.requestId, recovery.draft);
    }
  }, [recovery]);

  const createRequestId = recovery?.requestId ?? props.createRequestId;
  const seed = recovery?.draft ?? props.initial;

  /*
   * The server gives a fresh Add Trade form its idempotency key in the response that
   * contains the form. Keep that key across a hard reload by adding it to the current
   * URL, but do not ask Next to navigate to the same route again: that second navigation
   * used to discard the prefetched loading shell and made entering Add Trade feel like a
   * stop followed by a restart. Native replaceState is integrated with the App Router
   * and changes only this history entry.
  */
  useEffect(() => {
    if (!recovery || props.mode !== "create" || !createRequestId) return;

    const query = new URLSearchParams(window.location.search);
    if (query.get("attempt") === createRequestId) return;

    query.set("attempt", createRequestId);
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}?${query.toString()}${window.location.hash}`,
    );
  }, [createRequestId, props.mode, recovery]);

  /*
   * The key is what does the restoring. Every value in the body is state seeded from
   * `initial`, so a remount restores all of it at once, including how many fill rows
   * there were.
   */
  return (
    <TradeFormBody
      key={recovery?.draft ? "restored" : "fresh"}
      {...props}
      initial={seed}
      createRequestId={createRequestId}
    />
  );
}

/**
 * Moves a restored draft onto the account that was just created.
 *
 * Only the account changes. What the trader typed is left exactly as typed, even where
 * it no longer fits — a market the new account does not trade keeps its warning, and
 * they decide what to do about it. Silently rewriting a symbol or a size to make the
 * form validate would be the product editing their trade.
 *
 * The exception is a quote currency, which is not really a value the trader chose: P&L
 * has to settle in the account's currency or the engine refuses the trade outright, so
 * it follows the account the way it does when the selector is used by hand.
 */
function adoptAccount(
  draft: TradeEntryInput,
  accountId: string,
  accounts: TradingAccount[],
): TradeEntryInput {
  const account = accounts.find((candidate) => candidate.id === accountId);
  if (!account || !isMarket(draft.market)) return { ...draft, accountId };

  const instrument = { ...draft.instrument };
  for (const field of INSTRUMENT_FIELDS[draft.market]) {
    if (field.initial === "@currency") instrument[field.name] = account.currency;
  }

  return { ...draft, accountId, instrument };
}

function TradeFormBody({
  setups,
  action,
  accounts,
  initial,
  submitLabel,
  mode,
  revision,
  cancelHref,
  existingAccountId,
  existingCapitalKind,
  createRequestId,
}: TradeFormProps) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const messageRef = useRef<HTMLParagraphElement>(null);
  const [state, formAction, pending] = useActionState(action, EMPTY_TRADE_FORM_STATE);

  const [accountId, setAccountId] = useState(initial.accountId);
  const [setupId, setSetupId] = useState(initial.setupId);
  const [market, setMarket] = useState(initial.market);
  const [entryMode, setEntryMode] = useState(initial.mode);
  const [stillOpen, setStillOpen] = useState(initial.stillOpen);
  const [direction, setDirection] = useState(initial.direction);
  const [symbol, setSymbol] = useState(initial.symbol);
  const [simple, setSimple] = useState({
    entryDate: initial.entryDate,
    entryTime: initial.entryTime,
    entryPrice: initial.entryPrice,
    quantity: initial.quantity,
    exitDate: initial.exitDate,
    exitTime: initial.exitTime,
    exitPrice: initial.exitPrice,
  });
  const [instrument, setInstrument] = useState(initial.instrument);
  const [fills, setFills] = useState<FillInput[]>(
    initial.fills.length > 0 ? initial.fills : [{ ...EMPTY_FILL }],
  );
  const [fees, setFees] = useState(initial.fees);
  const [notes, setNotes] = useState(initial.notes);
  const [dirty, setDirty] = useState(false);

  /*
   * A Server Action result describes the submitted values. Once one of those values is
   * edited, its old error no longer describes what is on screen. Keep that distinction
   * locally instead of mutating the action state: a later response is a new errors
   * object and therefore starts with every error visible again.
   */
  const [dismissedErrors, setDismissedErrors] = useState<{
    source: TradeEntryErrors;
    keys: string[];
  }>({ source: state.errors, keys: [] });

  const isDismissed = (key: string) =>
    dismissedErrors.source === state.errors && dismissedErrors.keys.includes(key);

  const dismissErrors = (matches: (key: string) => boolean) => {
    setDismissedErrors((current) => {
      const keys = current.source === state.errors ? current.keys : [];
      const next = Array.from(
        new Set([...keys, ...Object.keys(state.errors).filter(matches)]),
      );
      if (current.source === state.errors && next.length === keys.length) return current;
      return { source: state.errors, keys: next };
    });
  };

  const dismissError = (key: string) => dismissErrors((candidate) => candidate === key);

  const account = useMemo(
    () => accounts.find((candidate) => candidate.id === accountId) ?? null,
    [accounts, accountId],
  );

  const currency = account?.currency ?? "";
  const marketEnabled = !!account && isMarket(market) && account.markets.includes(market);
  const spec = isMarket(market) ? MARKET_SPECS[market] : null;

  /*
   * Switching account or market rewrites the instrument fields rather than carrying the
   * old ones across. A quote currency left over from the previous account would look
   * deliberate and be wrong, and a strike left on a futures trade would simply be
   * nonsense.
   */
  const changeAccount = (next: string) => {
    setAccountId(next);
    const chosen = accounts.find((candidate) => candidate.id === next);
    if (chosen && isMarket(market)) {
      setInstrument((current) => ({
        ...initialInstrumentFields(market, chosen.currency),
        ...pickSharedFields(current, market, chosen.currency),
      }));
    }
  };

  const changeMarket = (next: string) => {
    setMarket(next);
    if (isMarket(next) && account) {
      setInstrument(initialInstrumentFields(next, account.currency));
    }
  };

  const setInstrumentField = (name: string, value: string) =>
    setInstrument((current) => ({ ...current, [name]: value }));

  const setFill = (index: number, patch: Partial<FillInput>) =>
    setFills((current) =>
      current.map((fill, i) => (i === index ? { ...fill, ...patch } : fill)),
    );

  const updateFills = (update: (current: FillInput[]) => FillInput[]) => {
    setFills(update);
    setDirty(true);
    /* Row indexes are financial error addresses. After add/remove, none may be reused. */
    dismissErrors((key) => key === "fills" || key.startsWith("fills."));
  };

  const movingCapitalKind =
    mode === "edit" &&
    !!account &&
    !!existingCapitalKind &&
    account.id !== existingAccountId &&
    account.capitalKind !== existingCapitalKind;

  const error = (key: string) => (isDismissed(key) ? undefined : state.errors[key]);

  const simpleErrorKeys = new Set([
    "direction",
    "entryDate",
    "entryTime",
    "entryPrice",
    "quantity",
    "exitDate",
    "exitTime",
    "exitPrice",
  ]);
  const commonErrorKeys = new Set(["accountId", "market", "symbol", "setupId", "fees"]);
  const errorIsRendered = (key: string) => {
    if (isDismissed(key)) return false;
    if (key === "mode") return true;
    if (key === "fills" || key.startsWith("fills.")) {
      if (entryMode !== "fills") return false;
      /* A root list message is identified inline, but it is not a highlighted field. */
      if (key === "fills") return false;
      const row = Number(key.split(".")[1]);
      return Number.isSafeInteger(row) && row >= 0 && row < fills.length;
    }
    if (simpleErrorKeys.has(key)) {
      if (entryMode !== "simple") return false;
      return stillOpen ? !key.startsWith("exit") : true;
    }
    if (key.startsWith("instrument.")) {
      return (
        isMarket(market) &&
        INSTRUMENT_FIELDS[market].some((field) => `instrument.${field.name}` === key)
      );
    }
    return commonErrorKeys.has(key);
  };
  const hasFieldErrors = Object.entries(state.errors).some(
    ([key, message]) => !!message && errorIsRendered(key),
  );
  const firstUndismissedError = Object.entries(state.errors).find(
    ([key, message]) => !!message && !isDismissed(key),
  )?.[1];
  const visibleMessage =
    state.message === "Check the highlighted fields." && !hasFieldErrors
      ? (firstUndismissedError ?? null)
      : state.message;

  /* A save failure belongs at its field; a non-field failure belongs at the banner. */
  useEffect(() => {
    if (!state.message) return;
    const invalid = formRef.current?.querySelector<HTMLElement>(
      '[aria-invalid="true"]:not([type="hidden"]), [data-validation-invalid="true"]',
    );
    if (invalid) {
      invalid.focus({ preventScroll: true });
      invalid.scrollIntoView({ behavior: "smooth", block: "center", inline: "center" });
      return;
    }
    messageRef.current?.focus({ preventScroll: true });
    messageRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [state.errors, state.message]);

  /*
   * Only active setups compatible with this trade are offered for a new association.
   * Advanced entry derives its direction from the first fill, just as the domain engine
   * does; using the simple-entry direction toggle there would filter on a hidden stale
   * value. The current selection remains visible if a later form edit makes it
   * incompatible, so the form never silently assigns or unassigns financial history.
   */
  const setupGroups = useMemo(() => {
    const active = setups.filter((setup) => setup.status === "active");
    const firstFill = fills.find((fill) => fill.side === "buy" || fill.side === "sell");
    const tradeDirection = entryMode === "fills"
      ? firstFill?.side === "buy"
        ? "long"
        : firstFill?.side === "sell"
          ? "short"
          : undefined
      : direction;
    const context = { market, direction: tradeDirection };
    const assignable = active.filter((setup) => setupSuitsTrade(setup, context));

    return {
      assignable,
      /*
       * Archived or no longer compatible, and only ever the selection already in this
       * form. It stays visible so saving cannot quietly unfile it. The repository makes
       * the final compatibility decision against the derived Trade.
       */
      retained:
        setups.find(
          (setup) =>
            setup.id === setupId &&
            (setup.status === "archived" || !assignable.some((item) => item.id === setup.id)),
        ) ?? null,
      /* A draft or a stale form naming a setup that is gone. Shown rather than dropped. */
      missing: setupId !== "" && !setups.some((setup) => setup.id === setupId),
    };
  }, [direction, entryMode, fills, market, setupId, setups]);

  const currentDraft = useMemo<TradeEntryInput>(
    () => ({
      ...(initial.financialMode?{financialMode:initial.financialMode}:{}),
      accountId,
      setupId,
      market,
      symbol,
      direction,
      mode: entryMode,
      ...simple,
      stillOpen,
      fills,
      fees,
      instrument,
      notes,
    }),
    [
      initial.financialMode,
      accountId,
      setupId,
      direction,
      entryMode,
      fees,
      fills,
      instrument,
      market,
      notes,
      simple,
      stillOpen,
      symbol,
    ],
  );

  /* Keep an unfinished create current as the trader types, not only when Save is used. */
  useEffect(() => {
    if (dirty && mode === "create" && createRequestId) {
      saveTradeSubmissionDraft(createRequestId, currentDraft);
    }
  }, [createRequestId, currentDraft, dirty, mode]);

  /**
   * Leaves to create an account, and takes the half-written trade along.
   *
   * Every editable value is held in React state so a failed Server Action cannot reset
   * only half the form. Nothing is written to Firestore: an unsubmitted trade has not
   * been derived or validated, and the repository is right to refuse to hold one.
   */
  const leaveToAddAccount = () => {
    saveTradeDraft(currentDraft);

    router.push(`/app/accounts/new?next=${TRADE_INTENT}`);
  };

  const preserveCreateAttempt = () => {
    if (mode === "create" && createRequestId) {
      saveTradeSubmissionDraft(createRequestId, currentDraft);
    }
  };

  /**
   * Leaves to write a playbook setup, and takes the half-written trade along.
   *
   * The same shape as the account detour above and for the same reason: a trader who
   * discovers mid-entry that they have not written the setup down should not have to
   * choose between recording the trade and recording the playbook. The unfinished trade
   * is kept exactly as an interrupted submission is, so this tab comes back to it.
   *
   * A plain navigation rather than a second creation form. There is one Create Setup
   * flow and it is not worth having two.
   */
  const leaveToAddSetup = () => {
    preserveCreateAttempt();
    router.push("/app/playbook/new");
  };

  return (
    <form
      ref={formRef}
      action={formAction}
      onSubmit={preserveCreateAttempt}
      onChange={(event) => {
        setDirty(true);
        const control = event.target as unknown as
          | HTMLInputElement
          | HTMLSelectElement
          | HTMLTextAreaElement;
        const key = control.dataset.errorKey ?? control.name;
        if (key) dismissError(key);
      }}
      aria-busy={pending}
      noValidate
      className="min-w-0 w-full max-w-3xl"
    >
      <input type="hidden" name="mode" value={entryMode} />
      {initial.financialMode?<input type="hidden" name="financialMode" value={initial.financialMode}/>:null}
      {initial.financialMode?<div className="mb-6 text-small text-muted"><p>Empty fee fields remain unavailable. Enter 0 only when you know the cost is zero.</p><label className="mt-3 flex items-start gap-3"><Checkbox name="financialEditAcknowledgment" className="mt-1"/><span>I understand that changing executions or costs replaces the broker financial basis and invalidates any combined result. Notes and setup changes preserve it.</span></label></div>:null}
      {createRequestId ? (
        <input type="hidden" name="createRequestId" value={createRequestId} />
      ) : null}
      {revision !== undefined ? (
        <input type="hidden" name="revision" value={revision} />
      ) : null}

      {visibleMessage ? (
        <p
          ref={messageRef}
          role="alert"
          tabIndex={-1}
          className={cn(
            "mb-8 rounded-xl border px-4 py-3 text-small",
            state.conflict
              ? "border-accent/50 bg-accent/[0.06] text-text"
              : "border-error/50 bg-error/[0.06] text-text",
          )}
        >
          {visibleMessage}
          {state.conflict ? (
            <>
              {" "}
              <Link href={cancelHref} className="text-accent underline">
                Reload this trade
              </Link>{" "}
              and make the change again — saving now would overwrite the newer version.
            </>
          ) : null}
        </p>
      ) : null}

      {/* ── where it belongs ── */}
      <fieldset className="min-w-0">
        <legend className="label text-faint mb-4">Where it belongs</legend>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field id="accountId" label="Account" error={error("accountId")}>
            <Select
              id="accountId"
              name="accountId"
              value={accountId}
              onChange={changeAccount}
              invalid={!!error("accountId")}
            >
              <option value="" disabled>
                Choose an account…
              </option>
              {accounts.map((candidate) => (
                <option key={candidate.id} value={candidate.id}>
                  {accountDisplayName(candidate)} · {candidate.currency} ·{" "}
                  {CAPITAL_KIND_LABELS[candidate.capitalKind]}
                </option>
              ))}
            </Select>

            {/*
             * An action, deliberately outside the select.
             *
             * Putting "Add account" among the options would make creating an account
             * look like choosing one, and a trader who picked it by mistake would be
             * navigated off a form they were filling in. It sits below the control,
             * under a rule, reading as the different kind of thing it is.
             *
             * The draft goes with them and comes back. Nothing is saved to Vertsai.
             */}
            <button
              type="button"
              onClick={leaveToAddAccount}
              className="border-line text-muted hover:text-accent mt-1 inline-flex w-fit items-center gap-1.5 border-t pt-3 text-small transition-colors duration-150"
            >
              <Plus className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              Add account
            </button>
          </Field>

          <Field
            id="market"
            label="Market"
            error={error("market")}
          >
            <Select
              id="market"
              name="market"
              value={market}
              onChange={changeMarket}
              invalid={!!error("market") || (!!account && !marketEnabled)}
            >
              <option value="" disabled>
                Choose a market…
              </option>
              {MARKETS.map((value) => (
                <option key={value} value={value}>
                  {MARKET_SPECS[value].label}
                  {account && !account.markets.includes(value)
                    ? " — not enabled on this account"
                    : ""}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {account ? (
          <p className="text-faint border-line mt-5 border-l-2 py-1 pl-4 text-small">
            {CAPITAL_KIND_MEANING[account.capitalKind]} Amounts on this screen are in{" "}
            {currency}; times are {account.timezone}, whose trading day starts at{" "}
            {formatDayBoundary(account.dayBoundaryMinutes)}.
          </p>
        ) : null}

        {account && !marketEnabled && isMarket(market) ? (
          <p className="border-accent/40 bg-accent/[0.06] mt-5 rounded-xl border px-4 py-3 text-small">
            {MARKET_SPECS[market].label} is not one of the markets{" "}
            {accountDisplayName(account)} trades, so this trade cannot be saved against
            it. Vertsai will not add a market to an account to make a trade fit —{" "}
            <Link
              href={`/app/accounts/${account.id}/edit`}
              className="text-accent underline"
            >
              edit the account
            </Link>{" "}
            if it should trade {MARKET_SPECS[market].label.toLowerCase()}, or choose a
            different account.
          </p>
        ) : null}

        {movingCapitalKind && account && existingCapitalKind ? (
          <div className="border-accent/40 bg-accent/[0.06] mt-5 rounded-xl border p-5">
            <SectionLabel tone="accent">This changes what the money means</SectionLabel>
            <p className="mt-3 text-small leading-relaxed">
              You are moving this trade from{" "}
              <strong className="font-medium">
                {CAPITAL_KIND_LABELS[existingCapitalKind]}
              </strong>{" "}
              to{" "}
              <strong className="font-medium">
                {CAPITAL_KIND_LABELS[account.capitalKind]}
              </strong>
              . {CAPITAL_KIND_MEANING[account.capitalKind]} Its P&amp;L will move with it,
              out of one segment and into the other.
            </p>
            <label className="mt-4 flex items-start gap-3 text-small">
              <Checkbox name="acknowledgeCapitalKind" className="mt-1" />
              <span>I mean to move it.</span>
            </label>
          </div>
        ) : null}
      </fieldset>

      {/* ── what was traded ── */}
      <fieldset className="mt-10 min-w-0">
        <legend className="label text-faint mb-4">What was traded</legend>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field
            id="symbol"
            label="Symbol"
            error={error("symbol")}
            hint="How you refer to it: NVDA, ESZ5, EURUSD."
          >
            <Input
              id="symbol"
              name="symbol"
              value={symbol}
              onChange={(event) => setSymbol(event.target.value)}
              placeholder="NVDA"
              autoComplete="off"
              aria-invalid={error("symbol") ? true : undefined}
              required
            />
          </Field>

          {isMarket(market) &&
            INSTRUMENT_FIELDS[market].map((field) => (
              <Field
                key={field.name}
                id={`instrument.${field.name}`}
                label={field.label}
                error={error(`instrument.${field.name}`)}
                hint={field.hint}
              >
                {field.kind === "select" ? (
                  <Select
                    id={`instrument.${field.name}`}
                    name={`instrument.${field.name}`}
                    value={instrument[field.name] ?? ""}
                    onChange={(value) => setInstrumentField(field.name, value)}
                    invalid={!!error(`instrument.${field.name}`)}
                  >
                    {field.options?.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </Select>
                ) : (
                  <Input
                    id={`instrument.${field.name}`}
                    name={`instrument.${field.name}`}
                    type={
                      field.kind === "date" ? "date" : field.kind === "month" ? "month" : "text"
                    }
                    inputMode={field.kind === "decimal" ? "decimal" : undefined}
                    value={instrument[field.name] ?? ""}
                    onChange={(event) => setInstrumentField(field.name, event.target.value)}
                    placeholder={field.placeholder}
                    autoComplete="off"
                    aria-invalid={error(`instrument.${field.name}`) ? true : undefined}
                  />
                )}
              </Field>
            ))}
        </div>

        {isMarket(market) && INSTRUMENT_FIELDS[market].length === 0 ? (
          <p className="text-faint mt-5 text-small">
            Nothing else is needed. A share moves one unit of currency per unit of price,
            and it settles in {currency || "the account's currency"} — so Vertsai does not
            ask you to confirm either.
          </p>
        ) : null}

        {/*
          * Which playbook entry this was.
          *
          * Optional, and visibly so. Most of a trader's history predates their playbook,
          * and a required field here would either be lied to or would stop the trade being
          * recorded at all — and an unrecorded trade is worth less than an unclassified one.
          */}
        <div className="mt-6">
          <Field
            id="setupId"
            label="Setup"
            error={error("setupId")}
            /*
             * Say why the list is short before a trader concludes it is broken.
             *
             * The picker only offers setups whose market and direction this trade could
             * actually be, which is right — but silently right. A trader whose one setup
             * is long, entering a short, sees nothing but "No setup" and has no way to
             * tell a filter from a fault.
             */
            hint={
              setups.length === 0
                ? "Nothing in your playbook yet. A trade does not need one."
                : setupGroups.assignable.length === 0 && !setupGroups.retained
                  ? "None of your setups match this trade's market and direction. Leave it as No setup."
                  : "Only setups that match this trade's market and direction appear here. Leave it as No setup if this trade was not one."
            }
          >
            <Select
              id="setupId"
              name="setupId"
              value={setupId}
              onChange={setSetupId}
              invalid={!!error("setupId")}
              aria-invalid={error("setupId") ? true : undefined}
              className="w-full"
            >
              <option value="">No setup</option>

              {setupGroups.missing ? (
                <option value={setupId}>Setup no longer available</option>
              ) : null}

              {setupGroups.retained ? (
                <option value={setupGroups.retained.id}>
                  {setupGroups.retained.name} — {describeSetup(setupGroups.retained)} —{" "}
                  {setupGroups.retained.status === "archived"
                    ? "Archived"
                    : "Does not match this trade"}
                </option>
              ) : null}

              {setupGroups.assignable.length > 0 ? (
                <optgroup label="Fits this trade">
                  {setupGroups.assignable.map((setup) => (
                    <option key={setup.id} value={setup.id}>
                      {setup.name} — {describeSetup(setup)}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </Select>

            {/*
              * An action, outside the select, exactly as Add account is — and for the
              * same reason. A setup is not a value this field can hold, and a trader who
              * chose it from among the options would be navigated off a form they were
              * filling in. Below the control, under a rule, reading as a different kind
              * of thing.
              *
              * It matters most when the list is empty: that is precisely the moment a
              * trader needs to know where setups come from.
              */}
            <button
              type="button"
              onClick={leaveToAddSetup}
              className="border-line text-muted hover:text-accent mt-1 inline-flex w-fit items-center gap-1.5 border-t pt-3 text-small transition-colors duration-150"
            >
              <Plus className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
              Add setup
            </button>
          </Field>
        </div>
      </fieldset>

      {/* ── how it went ── */}
      <fieldset className="mt-10 min-w-0">
        <legend className="label text-faint mb-4">How it went</legend>

        {/*
         * The question, then the two answers, rather than a pill toggle labelled with
         * two nouns. "In and out" and "Every fill" name the two shapes a trade record
         * can take, which is only obvious to somebody who already knows both — and the
         * one that matters more, the detailed one, was the one nobody was choosing.
         */}
        <p id="entry-mode-question" className="text-muted mb-3 text-small">
          How do you want to enter this trade?
        </p>

        <div
          role="group"
          aria-labelledby="entry-mode-question"
          aria-describedby={error("mode") ? "entry-mode-error" : undefined}
          data-validation-invalid={error("mode") ? true : undefined}
          tabIndex={error("mode") ? -1 : undefined}
          className="mb-8 grid gap-3 sm:grid-cols-2"
        >
          {(initial.financialMode?(["fills"] as const):(["simple", "fills"] as const)).map((value) => (
            <button
              key={value}
              type="button"
              onClick={() => {
                setEntryMode(value);
                setDirty(true);
                /* Errors from controls that are about to be hidden cannot stay active. */
                dismissErrors(() => true);
              }}
              aria-pressed={entryMode === value}
              className={cn(
                "rounded-xl border p-4 text-left transition-colors duration-150",
                error("mode")
                  ? "border-error bg-error/[0.04]"
                  : entryMode === value
                    ? "border-accent/45 bg-accent/[0.06]"
                    : "border-line hover:border-line-strong",
              )}
            >
              <span className="text-text block text-body">
                {value === "simple" ? "Simple — In and out" : "Detailed — Every fill"}
              </span>
              <span className="text-muted mt-1 block text-small">
                {value === "simple"
                  ? "One entry and one exit."
                  : describeExecutions(isMarket(market) ? market : null)}
              </span>
            </button>
          ))}
        </div>

        {error("mode") ? (
          <p id="entry-mode-error" role="alert" className="text-error -mt-5 mb-8 text-small">
            {error("mode")}
          </p>
        ) : null}

        {entryMode === "simple" ? (
          <SimpleEntry
            values={simple}
            setValue={(field, value) =>
              setSimple((current) => ({ ...current, [field]: value }))
            }
            spec={spec}
            currency={currency}
            direction={direction}
            setDirection={setDirection}
            stillOpen={stillOpen}
            setStillOpen={(value) => {
              setStillOpen(value);
              if (value) dismissErrors((key) => key.startsWith("exit"));
            }}
            directionError={error("direction")}
            error={error}
          />
        ) : (
          <FillsEntry
            fills={fills}
            setFill={setFill}
            setFills={updateFills}
            market={isMarket(market) ? market : null}
            spec={spec}
            currency={currency}
            error={error}
          />
        )}
      </fieldset>

      {/* ── the rest ── */}
      <fieldset className="mt-10 min-w-0">
        <legend className="label text-faint mb-4">Costs and notes</legend>

        <div className="grid gap-6 sm:grid-cols-2">
          <Field
            id="fees"
            label={`Other fees${currency ? ` (${currency})` : ""}`}
            error={error("fees")}
            hint={
              initial.financialMode?"Leave unavailable costs blank. Enter 0 only for a known zero; fill fees and other fees must all be known to calculate net.":entryMode === "fills"
                ? "Anything not charged against an individual fill."
                : "Commission, exchange and regulatory fees. Leave blank if none."
            }
          >
            <Input
              id="fees"
              name="fees"
              inputMode="decimal"
              value={fees}
              onChange={(event) => setFees(event.target.value)}
              placeholder="0"
              autoComplete="off"
              aria-invalid={error("fees") ? true : undefined}
            />
          </Field>
        </div>

        <Field
          id="notes"
          label="Notes (optional)"
          className="mt-6"
          hint="What you were thinking. The rest of the journal arrives with the Playbook."
        >
          <textarea
            id="notes"
            name="notes"
            rows={4}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            className="bg-surface border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong rounded-xl border px-4 py-3 text-body transition-colors duration-150"
          />
        </Field>

        {/*
         * Says the feature exists, where a trader would otherwise go looking for it.
         *
         * A screenshot belongs to a trade, and the trade does not exist until this form
         * is saved — so the uploader lives on the trade itself rather than here. Said as
         * ordinary helper text it read as a footnote and was missed; given its own
         * bordered strip it registers, without becoming a card that competes with the
         * fields above it.
         *
         * The icon is the one the destination panel uses, so the thing promised here is
         * recognisable the moment the trade saves.
         *
         * Neutral surface rather than the emerald tint: in this form that tint means a
         * warning — a market the account does not trade, a change of capital kind — and
         * spending it on an informational note would blunt it. The accent appears once,
         * on the icon.
         *
         * Creation only: on an edit the trade is already there and its Charts &
         * screenshots section is one screen away, so the same sentence would be telling
         * somebody to wait for something they already have.
         */}
        {mode === "create" ? (
          <div className="border-line bg-surface/40 mt-6 flex items-start gap-3 rounded-xl border px-4 py-3.5">
            <Images
              className="text-accent mt-0.5 size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <p className="text-text text-small font-medium">Charts &amp; screenshots</p>
              <p className="text-muted mt-1 text-small">
                After saving your trade, you can add chart screenshots, paste images from
                your clipboard, or upload them from your computer.
              </p>
            </div>
          </div>
        ) : null}
      </fieldset>

      <div className="border-line mt-10 flex flex-wrap items-center gap-3 border-t pt-8">
        <Button
          type="submit"
          variant="primary"
          size="md"
          disabled={pending}
        >
          {pending ? "Saving…" : submitLabel}
        </Button>
        <Link
          href={cancelHref}
          onClick={() => {
            if (createRequestId) clearTradeSubmissionDraft(createRequestId);
          }}
          className="text-muted hover:text-text px-2 text-small transition-colors duration-150"
        >
          Cancel
        </Link>
      </div>
    </form>
  );
}

/** Fields that mean the same thing in every market keep their value across a change. */
function pickSharedFields(
  current: Record<string, string>,
  market: Market,
  currency: string,
): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const field of INSTRUMENT_FIELDS[market]) {
    // The quote currency follows the account, because P&L must settle in it.
    if (field.initial === "@currency") kept[field.name] = currency;
    else if (current[field.name]) kept[field.name] = current[field.name];
  }
  return kept;
}

/* ──────────────────────────────────────────────────────────── simple ───── */

function SimpleEntry({
  values,
  setValue,
  spec,
  currency,
  direction,
  setDirection,
  stillOpen,
  setStillOpen,
  directionError,
  error,
}: {
  values: Pick<
    TradeEntryInput,
    | "entryDate"
    | "entryTime"
    | "entryPrice"
    | "quantity"
    | "exitDate"
    | "exitTime"
    | "exitPrice"
  >;
  setValue: (field: keyof typeof values, value: string) => void;
  spec: (typeof MARKET_SPECS)[Market] | null;
  currency: string;
  direction: string;
  setDirection: (value: string) => void;
  stillOpen: boolean;
  setStillOpen: (value: boolean) => void;
  directionError?: string;
  error: (key: string) => string | undefined;
}) {
  return (
    <>
      <div
        role="radiogroup"
        aria-describedby={directionError ? "direction-error" : undefined}
        data-validation-invalid={directionError ? true : undefined}
        tabIndex={directionError ? -1 : undefined}
        className="grid gap-3 sm:grid-cols-2"
      >
        {(["long", "short"] as const).map((value) => (
          <label
            key={value}
            className={cn(
              "cursor-pointer rounded-xl border px-4 py-3.5 transition-colors duration-150",
              directionError
                ? "border-error bg-error/[0.04]"
                : direction === value
                  ? "border-accent/45 bg-accent/[0.07]"
                  : "border-line bg-surface hover:border-line-strong",
            )}
          >
            <input
              type="radio"
              name="direction"
              value={value}
              checked={direction === value}
              onChange={() => setDirection(value)}
              aria-describedby={directionError ? "direction-error" : undefined}
              className="sr-only"
            />
            <span className="block text-[1.0625rem]">
              {value === "long" ? "Long" : "Short"}
            </span>
            <span className="text-faint mt-1 block text-small">
              {value === "long" ? "Bought first, sold later." : "Sold first, bought back."}
            </span>
          </label>
        ))}
      </div>

      {directionError ? (
        <p id="direction-error" role="alert" className="text-error mt-2 text-small">
          {directionError}
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 sm:grid-cols-3">
        <Field id="entryDate" label="Date in" error={error("entryDate")}>
          <Input
            id="entryDate"
            name="entryDate"
            type="date"
            value={values.entryDate}
            onChange={(event) => setValue("entryDate", event.target.value)}
            aria-invalid={error("entryDate") ? true : undefined}
            required
          />
        </Field>

        <Field id="entryTime" label="Time in" error={error("entryTime")}>
          <Input
            id="entryTime"
            name="entryTime"
            type="time"
            value={values.entryTime}
            onChange={(event) => setValue("entryTime", event.target.value)}
            aria-invalid={error("entryTime") ? true : undefined}
            required
          />
        </Field>

        <Field
          id="entryPrice"
          label="Price in"
          error={error("entryPrice")}
        >
          <Input
            id="entryPrice"
            name="entryPrice"
            inputMode="decimal"
            value={values.entryPrice}
            onChange={(event) => setValue("entryPrice", event.target.value)}
            autoComplete="off"
            aria-invalid={error("entryPrice") ? true : undefined}
            required
          />
        </Field>

        <Field
          id="quantity"
          label={`Size${spec ? ` (${spec.quantityUnit})` : ""}`}
          error={error("quantity")}
        >
          <Input
            id="quantity"
            name="quantity"
            inputMode="decimal"
            value={values.quantity}
            onChange={(event) => setValue("quantity", event.target.value)}
            autoComplete="off"
            aria-invalid={error("quantity") ? true : undefined}
            required
          />
        </Field>
      </div>

      <label className="mt-7 flex items-start gap-3 text-small">
        <Checkbox
          name="stillOpen"
          checked={stillOpen}
          onChange={(event) => setStillOpen(event.target.checked)}
          className="mt-1"
        />
        <span>
          Still open.
          <span className="text-faint block">
            Vertsai records the position and no result. It does not price open trades, so
            there is no figure here that moves while you are not looking.
          </span>
        </span>
      </label>

      {!stillOpen ? (
        <div className="border-line mt-7 grid gap-6 border-t pt-7 sm:grid-cols-3">
          <Field
            id="exitDate"
            label="Date out"
            error={error("exitDate")}
            hint="Leave blank if it was the same day."
          >
            <Input
              id="exitDate"
              name="exitDate"
              type="date"
              value={values.exitDate}
              onChange={(event) => setValue("exitDate", event.target.value)}
              aria-invalid={error("exitDate") ? true : undefined}
            />
          </Field>

          <Field id="exitTime" label="Time out" error={error("exitTime")}>
            <Input
              id="exitTime"
              name="exitTime"
              type="time"
              value={values.exitTime}
              onChange={(event) => setValue("exitTime", event.target.value)}
              aria-invalid={error("exitTime") ? true : undefined}
              required
            />
          </Field>

          <Field id="exitPrice" label="Price out" error={error("exitPrice")}>
            <Input
              id="exitPrice"
              name="exitPrice"
              inputMode="decimal"
              value={values.exitPrice}
              onChange={(event) => setValue("exitPrice", event.target.value)}
              autoComplete="off"
              aria-invalid={error("exitPrice") ? true : undefined}
              required
            />
          </Field>
        </div>
      ) : null}

      <p className="text-faint mt-7 text-small">
        Direction, status, average entry and exit, the trading day and every P&amp;L
        figure are worked out from what you entered above. None of them is a field,
        because none of them is an opinion. Amounts are in {currency || "the account's currency"}.
      </p>
    </>
  );
}

/* ───────────────────────────────────────────────────────────── fills ───── */

/**
 * The ledger's columns, sized by what they hold.
 *
 * Fixed widths rather than fractions, and a table rather than a responsive grid. The
 * previous attempt put eight tracks behind an `lg:` breakpoint, which meant the one-row
 * layout existed only above a 1024px *CSS* viewport — so a laptop at 125% browser zoom,
 * or any narrower window, silently fell back to four columns with a label above every
 * cell, which is the vertical stack this was meant to replace. A ledger should not
 * change shape because somebody zoomed in; when it runs out of room it scrolls
 * sideways, exactly as the Trades table already does.
 */
const FILL_COLUMNS = [
  /*
   * Wider than the text alone needs. A native select spends roughly twenty pixels of
   * its content box on the chevron, so a 5rem column left about twenty-eight for the
   * word itself — enough to draw "Sell" and not enough to read it. The widest labels
   * here are four characters ("Sell") and three uppercase ("BTO", "STC"), which want
   * about fifty.
   */
  { key: "side", label: "Action", width: "w-[7.5rem]" },
  { key: "quantity", label: "Size", width: "w-[4.75rem]" },
  { key: "price", label: "Price", width: "w-[4.75rem]" },
  { key: "date", label: "Date", width: "w-[10.25rem]" },
  { key: "time", label: "Time", width: "w-[8rem]" },
  { key: "fee", label: "Fee", width: "w-[4.75rem]" },
  { key: "effect", label: "Effect", width: "w-[5rem]" },
  { key: "remove", label: "Remove", width: "w-[2.5rem]" },
] as const;

/** Dense enough to scan fifty of them, still a real control at every one. */
const FILL_CONTROL =
  "h-8 w-full min-w-0 rounded-lg border text-small bg-surface text-text transition-colors duration-150";

const FILL_INPUT = `${FILL_CONTROL} px-2`;
const FILL_VALID_BORDER = "border-line hover:border-line-strong focus:border-line-strong";
const FILL_INVALID_BORDER = "border-error hover:border-error focus:border-error";

/**
 * The action select's invisible interaction layer and visible face.
 *
 * Safari can retain native closed-control chrome even after `appearance: none`; in the
 * compact Action cell that artifact was drawn at the inline start and crossed the first
 * letter. The real select remains on top for clicks, keyboard input, form submission and
 * assistive technology, but is transparent. A noninteractive face underneath is the
 * only closed-state drawing, so both the label and right-hand chevron have known bounds.
 */
const FILL_SELECT =
  "peer absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0";
const FILL_SELECT_FACE =
  `${FILL_CONTROL} pointer-events-none flex items-center pl-2 pr-7 ` +
  "peer-focus-visible:outline-2 peer-focus-visible:outline-accent peer-focus-visible:outline-offset-2";

const FILL_ERROR_FIELDS = ["side", "quantity", "price", "date", "time", "fee"] as const;
type FillErrorField = (typeof FILL_ERROR_FIELDS)[number];

function fillErrorKey(index: number, field: FillErrorField) {
  return `fills.${index}.${field}`;
}

function fillErrorId(index: number, field: FillErrorField) {
  return `fill-${index}-${field}-error`;
}

function FillsEntry({
  fills,
  setFill,
  setFills,
  market,
  spec,
  currency,
  error,
}: {
  fills: FillInput[];
  setFill: (index: number, patch: Partial<FillInput>) => void;
  setFills: (update: (current: FillInput[]) => FillInput[]) => void;
  /** Which market's language the executions are named in. */
  market: Market | null;
  spec: (typeof MARKET_SPECS)[Market] | null;
  currency: string;
  error: (key: string) => string | undefined;
}) {
  /*
   * What each fill landed on, and what it did to the position.
   *
   * Recomputed as the trader types, because both answers depend on every fill before
   * this one: the same Sell is an opening in one sequence and a close in another. It is
   * read twice below — once to name the action in this market's language, once to say
   * plainly what happened — and asserted nowhere, because the trader is not the one who
   * should have to work it out.
   */
  const steps = walkFills(fills);
  const sizeLabel = spec ? spec.quantityUnit.replace(/^./, (c) => c.toUpperCase()) : "Size";
  const heading = (column: (typeof FILL_COLUMNS)[number]) =>
    column.key === "quantity"
      ? sizeLabel
      : column.key === "fee" && currency
        ? `Fee (${currency})`
        : column.label;

  return (
    <>
      <SectionLabel as="p" className="mb-3 block">
        Fills
      </SectionLabel>

      <p className="text-muted mb-5 max-w-prose text-small">
        Every execution, in the order they happened. Scaling in and out is recorded as it
        was, not averaged into a single entry and exit — and a set of fills that sells
        through zero and opens the other way is two trades, which Vertsai will say rather
        than blend.
      </p>

      {error("fills") ? (
        <p role="alert" className="text-accent mb-3 text-small">
          {error("fills")}
        </p>
      ) : null}

      {/*
       * A ledger, not a stack of forms.
       *
       * One execution is one row, editable where it sits — no expanding, no modal, no
       * second screen, because correcting a mistyped price is the whole reason anybody
       * opens this. The column names are stated once, in a real <thead>, which is also
       * what associates each input with its column for a screen reader.
       *
       * Fifty fills is a scalper's ordinary day, so the row is the unit of height and
       * everything else — card borders, per-field labels, tall inputs — was removed from
       * it rather than repeated fifty times.
       */}
      <div className="border-line min-w-0 max-w-full overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[47.5rem] table-fixed border-collapse">
          <thead>
            <tr className="border-line bg-surface/40 border-b">
              {FILL_COLUMNS.map((column) => (
                <th
                  key={column.key}
                  scope="col"
                  className={cn(
                    "label text-faint px-2 py-2 text-left font-normal",
                    column.width,
                  )}
                >
                  {column.key === "remove" ? (
                    <span className="sr-only">{column.label}</span>
                  ) : (
                    heading(column)
                  )}
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-line/70 divide-y">
            {fills.map((fill, index) => {
              const step = steps[index];
              const [buyAction, sellAction] = executionActions(market, step.before);
              const named = (what: string) => `${what} for execution ${index + 1}`;
              const fieldError = (field: FillErrorField) => error(fillErrorKey(index, field));
              const invalid = (field: FillErrorField) => !!fieldError(field);
              const describedBy = (field: FillErrorField) =>
                invalid(field) ? fillErrorId(index, field) : undefined;
              const cell = (field: FillErrorField) =>
                cn(FILL_INPUT, invalid(field) ? FILL_INVALID_BORDER : FILL_VALID_BORDER);
              const selectedAction = [buyAction, sellAction].find(
                (action) => action.side === fill.side,
              );
              const rowErrors = FILL_ERROR_FIELDS.flatMap((field) => {
                const message = fieldError(field);
                if (!message) return [];
                const column = FILL_COLUMNS.find((candidate) => candidate.key === field);
                return [{ field, label: column ? heading(column) : field, message }];
              });

              return (
                <Fragment key={index}>
                  <tr
                    aria-label={`Execution ${index + 1}`}
                    className="hover:bg-surface/40 transition-colors duration-150"
                  >
                    {/*
                     * Two choices in every market, because there are only two things
                     * stored: buy and sell. Options name them for the position this fill
                     * lands on — BTO and STO from flat, BTO and STC while long, BTC and
                     * STO while short — so an options trader reads their own language
                     * without Vertsai keeping a fifth and sixth side to reconcile.
                     *
                     * The code alone in the row, because "Buy to Open (BTO)" is most of a
                     * column and BTO is what is on their statement. The full wording is
                     * the option's title.
                    */}
                    <td className="px-2 py-1.5 align-middle">
                      <div className="relative">
                        <select
                          id={`fill-side-${index}`}
                          name="fill.side"
                          data-error-key={fillErrorKey(index, "side")}
                          aria-label={named("Action")}
                          aria-invalid={invalid("side") ? true : undefined}
                          aria-describedby={describedBy("side")}
                          value={fill.side}
                          onChange={(event) => setFill(index, { side: event.target.value })}
                          className={FILL_SELECT}
                        >
                          {[buyAction, sellAction].map((action) => (
                            <option key={action.side} value={action.side} title={action.label}>
                              {action.code ?? action.label}
                            </option>
                          ))}
                        </select>
                        <div
                          aria-hidden="true"
                          className={cn(
                            FILL_SELECT_FACE,
                            invalid("side")
                              ? "border-error peer-hover:border-error peer-focus-visible:border-error"
                              : "border-line peer-hover:border-line-strong peer-focus-visible:border-line-strong",
                          )}
                        >
                          <span>{selectedAction?.code ?? selectedAction?.label ?? ""}</span>
                          <ChevronDown
                            className="text-faint absolute top-1/2 right-2 size-3.5 -translate-y-1/2"
                            strokeWidth={1.75}
                          />
                        </div>
                      </div>
                    </td>

                    <td className="px-2 py-1.5 align-middle">
                      <input
                        id={`fill-quantity-${index}`}
                        name="fill.quantity"
                        data-error-key={fillErrorKey(index, "quantity")}
                        aria-label={named(sizeLabel)}
                        inputMode="decimal"
                        value={fill.quantity}
                        onChange={(event) => setFill(index, { quantity: event.target.value })}
                        autoComplete="off"
                        aria-invalid={invalid("quantity") ? true : undefined}
                        aria-describedby={describedBy("quantity")}
                        className={cell("quantity")}
                      />
                    </td>

                    <td className="px-2 py-1.5 align-middle">
                      <input
                        id={`fill-price-${index}`}
                        name="fill.price"
                        data-error-key={fillErrorKey(index, "price")}
                        aria-label={named("Price")}
                        inputMode="decimal"
                        value={fill.price}
                        onChange={(event) => setFill(index, { price: event.target.value })}
                        autoComplete="off"
                        aria-invalid={invalid("price") ? true : undefined}
                        aria-describedby={describedBy("price")}
                        className={cell("price")}
                      />
                    </td>

                    <td className="px-2 py-1.5 align-middle">
                      <input
                        id={`fill-date-${index}`}
                        name="fill.date"
                        data-error-key={fillErrorKey(index, "date")}
                        aria-label={named("Date")}
                        type="date"
                        value={fill.date}
                        onChange={(event) => setFill(index, { date: event.target.value })}
                        aria-invalid={invalid("date") ? true : undefined}
                        aria-describedby={describedBy("date")}
                        className={cell("date")}
                      />
                    </td>

                    <td className="px-2 py-1.5 align-middle">
                      <input
                        id={`fill-time-${index}`}
                        name="fill.time"
                        data-error-key={fillErrorKey(index, "time")}
                        aria-label={named("Time")}
                        type="time"
                        value={fill.time}
                        onChange={(event) => setFill(index, { time: event.target.value })}
                        aria-invalid={invalid("time") ? true : undefined}
                        aria-describedby={describedBy("time")}
                        className={cell("time")}
                      />
                    </td>

                    <td className="px-2 py-1.5 align-middle">
                      <input
                        id={`fill-fee-${index}`}
                        name="fill.fee"
                        data-error-key={fillErrorKey(index, "fee")}
                        aria-label={named("Fee")}
                        inputMode="decimal"
                        value={fill.fee}
                        onChange={(event) => setFill(index, { fee: event.target.value })}
                        placeholder="0"
                        autoComplete="off"
                        aria-invalid={invalid("fee") ? true : undefined}
                        aria-describedby={describedBy("fee")}
                        className={cell("fee")}
                      />
                    </td>

                    {/* Derived, never asked for. Blank while the sequence cannot be read. */}
                    <td className="text-faint px-2 py-1.5 align-middle text-small">
                      {step.effect ? POSITION_EFFECT_LABELS[step.effect] : "—"}
                    </td>

                    <td className="px-2 py-1.5 text-right align-middle">
                      {fills.length > 1 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setFills((current) => current.filter((_, i) => i !== index))
                          }
                          aria-label={`Remove execution ${index + 1}`}
                          className="text-faint hover:text-text inline-flex size-7 items-center justify-center rounded-lg transition-colors duration-150"
                        >
                          <X className="size-4" aria-hidden="true" />
                        </button>
                      ) : null}
                    </td>
                  </tr>

                  {/*
                   * One line for the whole row keeps the ledger compact, while each
                   * message names its column and is linked to that exact control.
                   */}
                  {rowErrors.length > 0 ? (
                    <tr>
                      <td colSpan={FILL_COLUMNS.length} className="px-2 pb-1.5">
                        <p role="alert" className="text-error text-small">
                          <span className="font-medium">Execution {index + 1}:</span>{" "}
                          {rowErrors.map((item, errorIndex) => (
                            <span key={item.field} id={fillErrorId(index, item.field)}>
                              {errorIndex > 0 ? " " : ""}
                              {item.label}: {item.message}
                            </span>
                          ))}
                        </p>
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      <button
        type="button"
        onClick={() => setFills((current) => [...current, { ...EMPTY_FILL }])}
        className="border-line text-muted hover:border-line-strong hover:text-text mt-3 inline-flex items-center gap-2 rounded-full border px-4 py-2 text-small transition-colors duration-150"
      >
        <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Add a fill
      </button>
    </>
  );
}
