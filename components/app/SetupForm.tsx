"use client";

/*
 * Create or edit a setup: the approved redesign (King, 2026-10-14; preview `app/app/zz-playbook`).
 *
 * One page, not steps, because a setup has more parts than a panel can hold: the setup itself,
 * its rules in the six parts a trade is checked against, when it works and when to stay out,
 * notes and a screenshot. The form is on the left; from xl its card is drawn live beside it, as
 * it will look in the Playbook. Cancel and Save stay in reach at the foot of the window, and
 * leaving with changes asks first.
 *
 * Today's rules, kept (lib/trading/playbook.ts, checked again on the server): a name is required,
 * 80 characters at most; the description is one line (80) with the detail in notes; a rule is 300
 * characters at most and a part holds 40; best conditions and "avoid when" are short tags (12 at
 * most, 20 characters each); time frames come from the fixed list; a setup type is 20 characters.
 * Rules move up and down within their own part only (King, 2026-10-14).
 *
 * Kept from the form it replaces: every rule carries its stored id in a hidden field, so rewording
 * a rule keeps it the same rule; the revision guards against overwriting a newer version; a
 * screenshot chosen while creating is uploaded once the setup exists, and only then does the setup
 * open (a failed upload offers a retry against the same setup); editing manages screenshots in the
 * setup's own gallery (`chartSlot`).
 *
 * Motion: none on arrival. A rule moved up or down swaps instantly.
 */

import {
  startTransition,
  useActionState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ImagePlus,
  Plus,
  X,
} from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import { MARKETS, MARKET_SPECS, type Market } from "@/lib/trading/markets";
import { putSigned } from "@/lib/upload-put";
import {
  EMPTY_SETUP_FORM_STATE,
  MAX_RULE_TEXT,
  MAX_RULES_PER_SECTION,
  MAX_SETUP_DESCRIPTION,
  MAX_SETUP_NAME,
  MAX_SETUP_NOTES,
  MAX_SETUP_TAG,
  MAX_SETUP_TAGS,
  MAX_SETUP_TYPE,
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  SETUP_DIRECTIONS,
  SETUP_DIRECTION_LABELS,
  SETUP_TIMEFRAMES,
  TRADING_STYLE_SUGGESTIONS,
  checkScreenshotFile,
  createFormIntent,
  detailsOf,
  distinctLabels,
  finishNewSetup,
  type RuleSection,
  type ScreenshotUploadSteps,
  type Setup,
  type SetupDirection,
  type SetupFormState,
  type SetupTimeframe,
} from "@/lib/trading/playbook";
import { cn } from "@/lib/cn";

interface DraftRule {
  key: string;
  id: string;
  text: string;
  section: RuleSection;
}

let localKeys = 0;
const nextKey = () => `rule-${++localKeys}`;

/* Each part's question, in the trader's words. */
const PART_HINT: Record<RuleSection, string> = {
  conditions: "What has to be true before you even look for it",
  entry: "Exactly what gets you in",
  invalidation: "What tells you it has failed",
  risk: "How much you risk on it",
  management: "What you do while it runs",
  exit: "Where and how you get out",
};
/* "Add a condition", "Add an entry rule", "Add another exit rule": each part's own words. */
const NOUN: Record<RuleSection, string> = {
  conditions: "condition",
  entry: "entry rule",
  invalidation: "invalidation rule",
  risk: "risk rule",
  management: "management rule",
  exit: "exit rule",
};
const addLabel = (section: RuleSection, more: boolean) => {
  const noun = NOUN[section];
  return `Add ${more ? "another" : /^[aeiou]/.test(noun) ? "an" : "a"} ${noun}`;
};
const tidy = (v: string) => v.trim().replace(/\s+/g, " ");

function initialRules(setup?: Setup): DraftRule[] {
  return RULE_SECTIONS.flatMap((section) =>
    (setup?.rules[section] ?? []).map((rule) => ({
      key: nextKey(),
      id: rule.id,
      text: rule.text,
      section,
    })),
  );
}

/** The screenshot steps a new setup needs once it exists; the bytes go by putSigned. */
export type DeferredScreenshotActions = Omit<
  ScreenshotUploadSteps<File>,
  "put"
>;

/**
 * Where a new setup is after Create is pressed. "uploading" is its screenshot being sent and
 * confirmed, "opening" is navigation to the stored setup. Nothing opens before the upload is stored.
 */
type CreatePhase =
  | { status: "idle" }
  | { status: "uploading"; progress: number }
  | { status: "failed"; message: string }
  | { status: "opening" };

export function SetupForm({
  mode,
  action,
  setup,
  knownStyles,
  knownTypes = [],
  cancelHref,
  chartSlot,
  chartActions,
  traded = false,
}: {
  mode: "create" | "edit";
  action: (
    state: SetupFormState,
    formData: FormData,
  ) => Promise<SetupFormState>;
  setup?: Setup;
  /** The trader's own trading styles, offered beside the usual ones. */
  knownStyles: readonly string[];
  /** The trader's own setup types, suggested as they type. */
  knownTypes?: readonly string[];
  cancelHref: string;
  /** Editing: the setup's screenshot gallery, which uploads straight to the setup. */
  chartSlot?: React.ReactNode;
  /** Creating: how a screenshot chosen here is uploaded once the setup exists. */
  chartActions?: DeferredScreenshotActions;
  /** Editing: whether trades are filed under it (the line under the live card). */
  traded?: boolean;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(
    action,
    EMPTY_SETUP_FORM_STATE,
  );
  const details = setup ? detailsOf(setup) : null;
  const formRef = useRef<HTMLFormElement>(null);
  const top = useRef<HTMLDivElement>(null);

  const [name, setName] = useState(setup?.name ?? "");
  const [market, setMarket] = useState<Market | null>(setup?.market ?? null);
  const [direction, setDirection] = useState<SetupDirection | null>(
    setup?.direction ?? null,
  );
  const [type, setType] = useState(details?.setupType ?? "");
  const [style, setStyle] = useState(details?.tradingStyle ?? "");
  const [frames, setFrames] = useState<SetupTimeframe[]>(
    details?.timeframes ?? [],
  );
  // A one-line field would drop line breaks from an older description; they read as spaces instead.
  const [description, setDescription] = useState(
    (setup?.description ?? "").replace(/\s*\n\s*/g, " "),
  );
  const [rules, setRules] = useState<DraftRule[]>(() => initialRules(setup));
  const [best, setBest] = useState<string[]>(details?.bestConditions ?? []);
  const [avoid, setAvoid] = useState<string[]>(details?.avoidWhen ?? []);
  const [notes, setNotes] = useState(details?.notes ?? "");
  const [tried, setTried] = useState(false);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<string | null>(null);

  /* ── a screenshot chosen before the setup exists ── */
  const [chart, setChart] = useState<File | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const chartPreview = useMemo(
    () => (chart ? URL.createObjectURL(chart) : null),
    [chart],
  );
  useEffect(
    () => () => void (chartPreview && URL.revokeObjectURL(chartPreview)),
    [chartPreview],
  );
  const chooseChart = (file: File | undefined) => {
    if (!file) return;
    const check = checkScreenshotFile(file);
    setChart(check.ok ? file : null);
    setChartError(check.ok ? null : check.message);
  };

  /* Paste a screenshot straight onto a new setup, as the edit gallery allows. */
  useEffect(() => {
    if (mode !== "create") return;
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, [contenteditable='true']")) return;
      const file = Array.from(event.clipboardData?.files ?? []).find((f) =>
        f.type.startsWith("image/"),
      );
      if (!file) return;
      event.preventDefault();
      const check = checkScreenshotFile(file);
      setChart(check.ok ? file : null);
      setChartError(check.ok ? null : check.message);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [mode]);

  /*
   * After the setup is saved: with a screenshot waiting, the create action saves the setup and
   * returns its id instead of redirecting, because Storage paths need that id. The screenshot is
   * uploaded and confirmed, and only then is the setup opened. If the upload fails the setup stays
   * saved, the form says so and offers the retry; submitting again retries the screenshot against
   * this setup rather than creating another.
   */
  const savedId = state.createdId ?? null;
  const [phase, setPhase] = useState<CreatePhase>({ status: "idle" });
  const finish = useCallback(
    (setupId: string, file: File | null) => {
      if (!chartActions) return;
      void finishNewSetup(
        setupId,
        file,
        { ...chartActions, put: putSigned },
        {
          uploading: () => setPhase({ status: "uploading", progress: 0 }),
          progress: (fraction) =>
            setPhase({ status: "uploading", progress: fraction }),
          open: (id) => {
            setPhase({ status: "opening" });
            router.push(`/app/playbook/${id}?created=1`);
          },
        },
      ).then((result) => {
        if (!result.ok) setPhase({ status: "failed", message: result.message });
      });
    },
    [chartActions, router],
  );
  const finishedFor = useRef<string | null>(null);
  useEffect(() => {
    if (!savedId || finishedFor.current === savedId) return;
    finishedFor.current = savedId;
    finish(savedId, chart);
  }, [savedId, finish, chart]);
  const retry = () => {
    if (savedId) finish(savedId, chart);
  };
  const uploading =
    phase.status === "uploading" ||
    (savedId !== null && phase.status === "idle");
  const busy = pending || uploading || phase.status === "opening";

  /* ── checks the trader can see before saving (the server checks them all again) ── */
  const server = state.errors as Record<string, string | undefined>;
  const local = {
    name: !tidy(name)
      ? "Give this setup a name you will recognise."
      : name.length > MAX_SETUP_NAME
        ? `Names are at most ${MAX_SETUP_NAME} characters.`
        : null,
    market: market ? null : "Choose the market this setup trades.",
    direction: direction ? null : "Choose long, short, or both.",
    setupType:
      type.trim().length > MAX_SETUP_TYPE
        ? `Shorten this to ${MAX_SETUP_TYPE} characters to save. A short category, e.g. Breakout.`
        : null,
    description:
      description.trim().length > MAX_SETUP_DESCRIPTION
        ? `Keep the description to ${MAX_SETUP_DESCRIPTION} characters. Put the detail in notes.`
        : null,
    rules: rules.some((r) => r.text.length > MAX_RULE_TEXT)
      ? `Each rule is at most ${MAX_RULE_TEXT} characters.`
      : null,
    notes:
      notes.length > MAX_SETUP_NOTES
        ? `Notes are at most ${MAX_SETUP_NOTES} characters.`
        : null,
  };
  const failing = Object.values(local).filter(Boolean).length;
  const fieldError = (key: keyof typeof local | string) =>
    (tried ? (local as Record<string, string | null>)[key] : null) ??
    server[key] ??
    null;
  const serverCount = Object.values(server).filter(Boolean).length;
  const showSummary = (tried && failing > 0) || serverCount > 0;
  const summaryCount = tried && failing > 0 ? failing : serverCount;

  const initialDirty = useMemo(
    () =>
      JSON.stringify([
        setup?.name ?? "",
        setup?.market ?? null,
        setup?.direction ?? null,
        details?.setupType ?? "",
        details?.tradingStyle ?? "",
        details?.timeframes ?? [],
        (setup?.description ?? "").replace(/\s*\n\s*/g, " "),
        initialRules(setup).map((r) => [r.section, r.text]),
        details?.bestConditions ?? [],
        details?.avoidWhen ?? [],
        details?.notes ?? "",
      ]),
    // The starting point is fixed for the life of the form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const dirty =
    initialDirty !==
      JSON.stringify([
        name,
        market,
        direction,
        type,
        style,
        frames,
        description,
        rules.map((r) => [r.section, r.text]),
        best,
        avoid,
        notes,
      ]) || chart !== null;

  /* The browser's own Leave dialog for a reload or a closed tab, while there are changes. */
  useEffect(() => {
    if (!dirty || busy) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, busy]);

  const leave = (href: string) =>
    dirty && !busy ? setLeaving(href) : router.push(href);

  const submit = () => {
    if (busy) return;
    // Once the setup exists, submitting retries its screenshot; it never saves a second setup.
    if (createFormIntent(savedId) === "retry-screenshot") return retry();
    setTried(true);
    if (failing > 0) {
      top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    const data = new FormData(formRef.current!);
    startTransition(() => formAction(data));
  };

  /* A server refusal scrolls to the summary, so the marks below are found. */
  useEffect(() => {
    if (serverCount > 0 || state.message)
      top.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [state, serverCount]);

  const move = (key: string, by: -1 | 1) =>
    setRules((all) => {
      const i = all.findIndex((r) => r.key === key);
      let j = i + by;
      while (j >= 0 && j < all.length && all[j]!.section !== all[i]!.section)
        j += by;
      if (j < 0 || j >= all.length) return all;
      const next = [...all];
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });

  /* The usual four in their own order, then any the trader has used, then the one being typed. */
  const styles = [
    ...TRADING_STYLE_SUGGESTIONS,
    ...distinctLabels([...knownStyles, style]).filter(
      (s) =>
        !TRADING_STYLE_SUGGESTIONS.some(
          (t) => t.toLowerCase() === s.toLowerCase(),
        ),
    ),
  ];
  const types = distinctLabels(knownTypes);
  const submitLabel = pending
    ? mode === "create"
      ? "Saving setup"
      : "Saving"
    : uploading
      ? "Uploading screenshot"
      : phase.status === "opening"
        ? "Opening setup"
        : savedId
          ? chart
            ? "Retry screenshot upload"
            : "Open setup"
          : mode === "create"
            ? "Create setup"
            : "Save changes";
  const ruleCount = rules.filter((r) => tidy(r.text)).length;

  return (
    <form
      ref={formRef}
      onSubmit={(event) => {
        /*
         * Submitted by hand rather than through the form's action prop: React resets a form's
         * uncontrolled fields after an action succeeds, which would blank the form while the new
         * setup's screenshot uploads.
         */
        event.preventDefault();
        submit();
      }}
      noValidate
      className="pt-6"
    >
      {setup ? (
        <input type="hidden" name="revision" value={setup.revision} />
      ) : null}
      {chart ? <input type="hidden" name="chartPending" value="1" /> : null}
      <input type="hidden" name="market" value={market ?? ""} />
      <input type="hidden" name="direction" value={direction ?? ""} />
      <input type="hidden" name="tradingStyle" value={style} />
      {frames.map((frame) => (
        <input key={frame} type="hidden" name="timeframe" value={frame} />
      ))}
      {best.map((tag) => (
        <input
          key={`b-${tag}`}
          type="hidden"
          name="bestCondition"
          value={tag}
        />
      ))}
      {avoid.map((tag) => (
        <input key={`a-${tag}`} type="hidden" name="avoidWhen" value={tag} />
      ))}

      <button
        type="button"
        onClick={() => leave(cancelHref)}
        className="text-muted hover:text-text inline-flex max-w-full items-center gap-1.5 text-small transition-colors duration-150"
      >
        <ArrowLeft className="size-4 shrink-0" aria-hidden="true" />
        <span className="truncate">{setup ? setup.name : "Playbook"}</span>
      </button>
      <div ref={top} className="scroll-mt-6">
        <h1 className="mt-4 text-[clamp(1.75rem,2.8vw,2.375rem)] leading-[1.1] font-semibold tracking-[-0.03em]">
          {setup ? "Edit setup" : "New setup"}
        </h1>
        <p className="text-muted mt-2 text-[0.9375rem]">
          {setup
            ? "Change what you need. Its trades and results stay as they are."
            : "Name it, write down its rules, and tag trades with it to see how it does."}
        </p>
      </div>

      {showSummary ? (
        <p
          role="alert"
          className="border-error/40 bg-error/10 text-text mt-5 max-w-2xl rounded-xl border px-4 py-3 text-small"
        >
          {summaryCount === 1
            ? "One thing needs fixing"
            : `${summaryCount} things need fixing`}{" "}
          before it can be saved. They are marked below.
        </p>
      ) : state.message ? (
        <p
          role="alert"
          className={cn(
            "mt-5 max-w-2xl rounded-xl border px-4 py-3 text-small",
            state.conflict
              ? "border-accent/50 bg-accent/[0.06] text-text"
              : "border-error/40 bg-error/[0.06] text-text",
          )}
        >
          {state.message}
          {state.conflict ? (
            <>
              {" "}
              <Link
                href={`${cancelHref}/edit`}
                className="text-accent underline"
              >
                Reload this setup
              </Link>{" "}
              and make the change again. Saving now would overwrite the newer
              version.
            </>
          ) : null}
        </p>
      ) : null}

      {savedId && phase.status === "failed" ? (
        <div
          role="alert"
          className="border-error/40 bg-error/[0.06] mt-5 max-w-2xl rounded-xl border px-4 py-3 text-small"
        >
          <p className="text-text">
            The setup was saved, but its screenshot was not. {phase.message}
          </p>
          <p className="text-muted mt-1">
            Retrying uploads the screenshot to this same setup. Other changes on
            this page are not saved again; make them from Edit setup.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2">
            <button
              type="button"
              onClick={retry}
              disabled={!chart}
              className="text-text font-medium underline underline-offset-4 disabled:no-underline disabled:opacity-50"
            >
              Retry screenshot upload
            </button>
            <Link
              href={`/app/playbook/${savedId}?created=1`}
              className="text-muted hover:text-text underline underline-offset-4"
            >
              Open the setup without a screenshot
            </Link>
          </div>
        </div>
      ) : null}

      <div className="mt-8 grid gap-10 xl:grid-cols-[minmax(0,46rem)_minmax(18rem,22rem)] xl:justify-start xl:gap-x-16">
        <div className="flex min-w-0 flex-col gap-10">
          {/* The setup itself. */}
          <Group id="details" title="The setup">
            <Field
              id="name"
              label="Name"
              error={fieldError("name")}
              counter={[name.length, MAX_SETUP_NAME]}
            >
              <input
                id="name"
                name="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={MAX_SETUP_NAME + 20}
                autoComplete="off"
                placeholder="e.g. Opening range breakout"
                className={INPUT}
                aria-invalid={!!fieldError("name")}
              />
            </Field>
            <Field id="market" label="Market" error={fieldError("market")}>
              <Chips
                label="Market"
                options={MARKETS.map((m) => [m, MARKET_SPECS[m].label])}
                value={market ? [market] : []}
                onToggle={(m) => setMarket(m as Market)}
              />
            </Field>
            <Field
              id="direction"
              label="Direction"
              error={fieldError("direction")}
            >
              <Chips
                label="Direction"
                options={SETUP_DIRECTIONS.map((d) => [
                  d,
                  SETUP_DIRECTION_LABELS[d],
                ])}
                value={direction ? [direction] : []}
                onToggle={(d) => setDirection(d as SetupDirection)}
              />
            </Field>
            <Field
              id="setupType"
              label="Setup type"
              hint={`Optional. Pick one you use, or name a new one (${MAX_SETUP_TYPE} characters).`}
              error={fieldError("setupType")}
              counter={[type.trim().length, MAX_SETUP_TYPE]}
            >
              <input
                id="setupType"
                name="setupType"
                value={type}
                onChange={(e) => setType(e.target.value)}
                maxLength={MAX_SETUP_TYPE}
                autoComplete="off"
                placeholder="e.g. Breakout"
                className={INPUT}
                list={types.length ? "pb-types" : undefined}
                aria-invalid={!!fieldError("setupType")}
              />
              {types.length ? (
                <datalist id="pb-types">
                  {types.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              ) : null}
            </Field>
            <Field
              id="tradingStyle"
              label="Trading style"
              hint="Optional."
              error={fieldError("tradingStyle")}
            >
              <Chips
                label="Trading style"
                options={styles.map((s) => [s, s])}
                value={style ? [style] : []}
                onToggle={(v) => setStyle(style === v ? "" : v)}
              />
            </Field>
            <Field
              id="timeframes"
              label="Time frames"
              hint="Optional. Choose every chart you read it on."
              error={fieldError("timeframes")}
            >
              <Chips
                label="Time frames"
                multi
                options={SETUP_TIMEFRAMES.map((f) => [f, f])}
                value={frames}
                onToggle={(f) =>
                  setFrames((all) =>
                    all.includes(f as SetupTimeframe)
                      ? all.filter((x) => x !== f)
                      : SETUP_TIMEFRAMES.filter(
                          (x) => x === f || all.includes(x),
                        ),
                  )
                }
              />
            </Field>
            <Field
              id="description"
              label="Description"
              hint="Optional. One line; the detail goes in notes."
              error={fieldError("description")}
              counter={[description.trim().length, MAX_SETUP_DESCRIPTION]}
            >
              <input
                id="description"
                name="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={MAX_SETUP_DESCRIPTION + 40}
                autoComplete="off"
                placeholder="e.g. The break of the first 15 minutes, with the trend"
                className={INPUT}
                aria-invalid={!!fieldError("description")}
              />
            </Field>
          </Group>

          {/* The rules, in the six parts every trade is checked against. */}
          <Group
            id="rules"
            title="Rules"
            note="Each rule is something you can answer yes or no to on a trade. Leave a part empty if it does not apply."
          >
            {fieldError("rules") ? (
              <p className="text-error text-[0.8125rem]">
                {fieldError("rules")}
              </p>
            ) : null}
            <div className="flex flex-col gap-6">
              {RULE_SECTIONS.map((section) => {
                const list = rules.filter((r) => r.section === section);
                const label = RULE_SECTION_SPECS[section].label;
                return (
                  <div key={section}>
                    <p className="text-text text-small font-medium">{label}</p>
                    <p className="text-faint text-[0.75rem]">
                      {PART_HINT[section]}
                    </p>
                    {list.length ? (
                      <ol className="mt-2 flex flex-col gap-2">
                        {list.map((r, i) => (
                          <li key={r.key} className="flex items-start gap-2">
                            <span className="text-faint mt-3 w-4 shrink-0 text-right text-[0.75rem] tabular-nums">
                              {i + 1}
                            </span>
                            <input
                              type="hidden"
                              name={`rule.${section}.id`}
                              value={r.id}
                            />
                            <AutoText
                              name={`rule.${section}.text`}
                              value={r.text}
                              onChange={(v) =>
                                setRules((all) =>
                                  all.map((x) =>
                                    x.key === r.key ? { ...x, text: v } : x,
                                  ),
                                )
                              }
                              label={`${label} rule ${i + 1}`}
                              invalid={r.text.length > MAX_RULE_TEXT}
                              focus={r.key === focusKey}
                            />
                            <span className="mt-1 flex shrink-0">
                              <Icon
                                label="Move up"
                                disabled={i === 0}
                                onClick={() => move(r.key, -1)}
                              >
                                <ArrowUp className="size-4" />
                              </Icon>
                              <Icon
                                label="Move down"
                                disabled={i === list.length - 1}
                                onClick={() => move(r.key, 1)}
                              >
                                <ArrowDown className="size-4" />
                              </Icon>
                              <Icon
                                label="Remove rule"
                                danger
                                onClick={() =>
                                  setRules((all) =>
                                    all.filter((x) => x.key !== r.key),
                                  )
                                }
                              >
                                <X className="size-4" />
                              </Icon>
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : null}
                    {list.length < MAX_RULES_PER_SECTION ? (
                      <button
                        type="button"
                        onClick={() => {
                          /* The new rule's box takes the focus, so typing goes straight into it. */
                          const key = nextKey();
                          setRules((all) => [
                            ...all,
                            { key, id: "", section, text: "" },
                          ]);
                          setFocusKey(key);
                        }}
                        className="text-muted hover:text-text mt-2 inline-flex items-center gap-1.5 text-[0.8125rem] transition-colors duration-150"
                      >
                        <Plus className="size-3.5" aria-hidden="true" />
                        {addLabel(section, list.length > 0)}
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </Group>

          {/* When it works, and when to stay out. */}
          <Group id="conditions" title="When it works">
            <Tags
              id="bestCondition"
              label="Best conditions"
              hint="Short tags, e.g. Trend day, High volume. Press Enter to add."
              value={best}
              onChange={setBest}
              error={fieldError("bestConditions")}
            />
            <Tags
              id="avoidWhen"
              label="Avoid when"
              hint="e.g. News, Lunch hour."
              value={avoid}
              onChange={setAvoid}
              error={fieldError("avoidWhen")}
            />
          </Group>

          <Group id="notes" title="Notes and screenshot">
            <Field
              id="notes-field"
              label="Notes"
              hint="Optional. What you have noticed: when it works, when it does not."
              error={fieldError("notes")}
              counter={[notes.length, MAX_SETUP_NOTES]}
            >
              <textarea
                id="notes-field"
                name="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                className={cn(INPUT, "h-auto py-2.5 leading-relaxed")}
                aria-invalid={!!fieldError("notes")}
              />
            </Field>
            <div id="screenshot" className="scroll-mt-6">
              <p className="text-muted text-[0.8125rem]">Screenshot</p>
              {mode === "edit" ? (
                <div className="mt-1.5">{chartSlot}</div>
              ) : (
                <>
                  <label
                    className={cn(
                      "border-line-strong hover:border-text/40 mt-1.5 flex items-center gap-4 rounded-xl border border-dashed p-4 transition-colors duration-150",
                      busy
                        ? "pointer-events-none opacity-60"
                        : "cursor-pointer",
                    )}
                  >
                    {chartPreview ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={chartPreview}
                        alt=""
                        className="h-16 w-28 shrink-0 rounded-lg object-cover"
                      />
                    ) : (
                      <span className="bg-surface-raised text-muted grid size-12 shrink-0 place-items-center rounded-xl">
                        <ImagePlus
                          className="size-5"
                          strokeWidth={1.75}
                          aria-hidden="true"
                        />
                      </span>
                    )}
                    <span>
                      <span className="text-text block text-small font-medium">
                        {chart ? "Replace the screenshot" : "Add a screenshot"}
                      </span>
                      <span className="text-faint block text-[0.75rem]">
                        A clear example, so you recognise it when it forms. PNG
                        or JPG; you can also paste one.
                      </span>
                    </span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      disabled={busy}
                      onChange={(e) => chooseChart(e.target.files?.[0])}
                    />
                  </label>
                  {chartError ? (
                    <p className="text-error mt-1 text-[0.75rem]">
                      {chartError}
                    </p>
                  ) : null}
                  {chart && !busy ? (
                    <button
                      type="button"
                      onClick={() => setChart(null)}
                      className="text-muted hover:text-text mt-1.5 text-[0.75rem]"
                    >
                      Remove this screenshot
                    </button>
                  ) : null}
                  {phase.status === "uploading" ? (
                    <div className="mt-3" role="status">
                      <p className="text-muted text-small">
                        Uploading screenshot {Math.round(phase.progress * 100)}%
                      </p>
                      <span
                        aria-hidden="true"
                        className="bg-surface-raised mt-2 block h-1 rounded-full"
                      >
                        <span
                          className="bg-accent block h-full rounded-full transition-[width] duration-200"
                          style={{
                            width: `${Math.round(phase.progress * 100)}%`,
                          }}
                        />
                      </span>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </Group>
        </div>

        {/* Wide screens: the card as it will look in the Playbook, drawn as you type. */}
        <aside className="hidden xl:block">
          <div className="sticky top-6">
            <p className="text-faint text-[0.75rem]">In your Playbook</p>
            <div className={cn(glass.tile, "mt-2 p-4")}>
              <p className="text-text line-clamp-2 text-[0.9375rem] leading-snug font-medium [overflow-wrap:anywhere]">
                {tidy(name) || "Your setup's name"}
              </p>
              <p className="text-faint mt-0.5 truncate text-[0.75rem]">
                {[
                  market ? MARKET_SPECS[market].label : "Market",
                  direction
                    ? direction === "both"
                      ? "both directions"
                      : SETUP_DIRECTION_LABELS[direction].toLowerCase()
                    : "direction",
                  tidy(type).toLowerCase() || null,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
              <p className="text-muted mt-3 text-[0.75rem]">
                {ruleCount
                  ? `${ruleCount} rule${ruleCount === 1 ? "" : "s"}`
                  : "No rules yet"}
                {frames.length ? `, ${frames.join(", ")}` : ""}
              </p>
            </div>
            <p className="text-faint mt-3 text-[0.75rem] leading-relaxed">
              {traded
                ? "Its trades and results stay as they are."
                : "It joins Not traded yet, and moves into the ranking once a trade is tagged with it."}
            </p>
          </div>
        </aside>
      </div>

      {/* Always in reach: cancel and save. */}
      <div className="border-line bg-bg/90 sticky bottom-0 z-40 mt-10 border-t backdrop-blur">
        <div className="flex items-center justify-end gap-2 py-3">
          <span className="text-faint mr-auto hidden text-[0.75rem] sm:inline">
            {dirty ? "Unsaved changes" : "No changes yet"}
          </span>
          <button
            type="button"
            onClick={() => leave(cancelHref)}
            className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy && !savedId}
            className="bg-text text-bg h-10 min-w-[8.5rem] rounded-full px-5 text-small font-semibold disabled:opacity-60"
          >
            {submitLabel}
          </button>
        </div>
      </div>

      {leaving ? (
        <Discard
          onStay={() => setLeaving(null)}
          onLeave={() => router.push(leaving)}
        />
      ) : null}
    </form>
  );
}

/* A rule's box grows with its text, so a long rule is never cut off (phones especially). */
function AutoText({
  name,
  value,
  onChange,
  label,
  invalid,
  focus,
}: {
  name: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
  invalid: boolean;
  focus: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [value]);
  return (
    <textarea
      ref={ref}
      name={name}
      value={value}
      rows={1}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      aria-invalid={invalid}
      className={cn(
        INPUT,
        "min-h-11 min-w-0 flex-1 resize-none overflow-hidden py-2.5 leading-snug",
      )}
    />
  );
}

const INPUT =
  "bg-bg border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong focus-visible:outline-accent aria-invalid:border-error h-11 w-full rounded-xl border px-3.5 text-[0.9375rem] transition-colors duration-150 focus-visible:outline-2";

function Group({
  id,
  title,
  note,
  children,
}: {
  id: string;
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="border-line scroll-mt-6 border-t pt-6">
      <h2 className="text-text text-[1.0625rem] font-semibold">{title}</h2>
      {note ? (
        <p className="text-muted mt-1 max-w-[60ch] text-small leading-relaxed">
          {note}
        </p>
      ) : null}
      <div className="mt-5 flex flex-col gap-5">{children}</div>
    </section>
  );
}

function Field({
  id,
  label,
  hint,
  error,
  counter,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string | null;
  counter?: [number, number];
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-muted text-[0.8125rem]">
          {label}
        </label>
        {/* The counter turns red the moment it is over, not only on save. */}
        {counter ? (
          <span
            className={cn(
              "text-[0.6875rem] tabular-nums",
              counter[0] > counter[1] ? "text-error" : "text-faint",
            )}
          >{`${counter[0]} of ${counter[1]}`}</span>
        ) : null}
      </div>
      <div className="mt-1.5">{children}</div>
      {error ? (
        <p id={`${id}-error`} className="text-error mt-1 text-[0.75rem]">
          {error}
        </p>
      ) : hint ? (
        <p className="text-faint mt-1 text-[0.75rem]">{hint}</p>
      ) : null}
    </div>
  );
}

function Chips({
  label,
  options,
  value,
  onToggle,
  multi,
}: {
  label: string;
  options: [string, string][];
  value: string[];
  onToggle: (v: string) => void;
  multi?: boolean;
}) {
  return (
    <div
      role={multi ? "group" : "radiogroup"}
      aria-label={label}
      className="flex flex-wrap gap-1.5"
    >
      {options.map(([id, text]) => {
        const on = value.includes(id);
        return (
          <button
            key={id}
            type="button"
            role={multi ? undefined : "radio"}
            aria-checked={multi ? undefined : on}
            aria-pressed={multi ? on : undefined}
            onClick={() => onToggle(id)}
            className={cn(
              "h-9 max-w-full truncate rounded-full border px-3.5 text-[0.8125rem] font-medium transition-colors duration-150",
              on
                ? "bg-text text-bg border-transparent"
                : "border-line text-muted hover:text-text hover:border-line-strong",
            )}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

function Icon({
  label,
  onClick,
  disabled,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "text-faint grid size-9 place-items-center rounded-full transition-colors duration-150 disabled:opacity-30",
        danger
          ? "hover:text-error hover:bg-error/10"
          : "hover:text-text hover:bg-text/5",
      )}
    >
      {children}
    </button>
  );
}

/* Short tags: type and press Enter or a comma; 12 at most, 20 characters each; Backspace removes the last. */
function TagInput({
  id,
  label,
  value,
  onChange,
  onNote,
}: {
  id: string;
  label: string;
  value: string[];
  onChange: (v: string[]) => void;
  onNote: (note: string | null) => void;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const t = tidy(draft).slice(0, MAX_SETUP_TAG);
    if (!t) return;
    if (value.length >= MAX_SETUP_TAGS)
      return onNote(`${MAX_SETUP_TAGS} tags at most.`);
    if (value.some((v) => v.toLowerCase() === t.toLowerCase()))
      return onNote("Already added.");
    onChange([...value, t]);
    setDraft("");
    onNote(null);
  };
  return (
    <div className="border-line focus-within:border-line-strong flex min-h-11 flex-wrap items-center gap-1.5 rounded-xl border px-2 py-1.5">
      {value.map((t) => (
        <span
          key={t}
          className="bg-surface-raised text-text inline-flex h-7 max-w-full items-center gap-1 rounded-full pr-1 pl-3 text-[0.8125rem]"
        >
          <span className="truncate">{t}</span>
          <button
            type="button"
            aria-label={`Remove ${t}`}
            onClick={() => onChange(value.filter((v) => v !== t))}
            className="text-faint hover:text-text grid size-5 shrink-0 place-items-center rounded-full"
          >
            <X className="size-3" aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        maxLength={MAX_SETUP_TAG}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !draft && value.length)
            onChange(value.slice(0, -1));
        }}
        onBlur={add}
        aria-label={label}
        className="text-text placeholder:text-faint h-7 min-w-24 flex-1 bg-transparent px-1.5 text-[0.875rem] outline-none"
        placeholder={value.length ? "" : "Add a tag"}
      />
    </div>
  );
}

function Tags({
  id,
  label,
  hint,
  value,
  onChange,
  error,
}: {
  id: string;
  label: string;
  hint: string;
  value: string[];
  onChange: (v: string[]) => void;
  error?: string | null;
}) {
  const [note, setNote] = useState<string | null>(null);
  return (
    <Field id={id} label={label} hint={note ?? hint} error={error}>
      <TagInput
        id={id}
        label={label}
        value={value}
        onChange={onChange}
        onNote={setNote}
      />
    </Field>
  );
}

function Discard({
  onStay,
  onLeave,
}: {
  onStay: () => void;
  onLeave: () => void;
}) {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    stay.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onStay();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onStay]);
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center px-4">
      <div
        className="absolute inset-0 bg-black/55"
        onClick={onStay}
        aria-hidden="true"
      />
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="pb-leave-title"
        className="bg-surface-raised border-line-strong relative w-full max-w-sm rounded-2xl border p-6 shadow-2xl"
      >
        <p
          id="pb-leave-title"
          className="text-text text-[1.0625rem] font-semibold"
        >
          Leave without saving?
        </p>
        <p className="text-muted mt-2 text-small leading-relaxed">
          Your changes to this setup will be lost.
        </p>
        <div className="mt-6 flex justify-end gap-2">
          <button
            ref={stay}
            type="button"
            onClick={onStay}
            className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium"
          >
            Keep editing
          </button>
          <button
            type="button"
            onClick={onLeave}
            className="bg-error h-10 rounded-full px-4 text-small font-semibold text-white"
          >
            Leave
          </button>
        </div>
      </div>
    </div>
  );
}
