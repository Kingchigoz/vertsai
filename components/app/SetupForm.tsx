"use client";

import { useActionState, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ChevronDown,
  FileText,
  ImagePlus,
  LineChart,
  ListChecks,
  NotebookPen,
  Plus,
  Tag,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/Button";
import { Dropdown } from "@/components/ui/Dropdown";
import { SECTION_WIDTH } from "@/components/app/PlaybookParts";
import { MARKETS, MARKET_SPECS } from "@/lib/trading/markets";
import { MAX_SCREENSHOT_BYTES, SCREENSHOT_TYPES, formatBytes } from "@/lib/trading/screenshots";
import { putSigned } from "@/lib/upload-put";
import {
  EMPTY_SETUP_FORM_STATE,
  MAX_RULE_TEXT,
  MAX_RULES_PER_SECTION,
  MAX_SETUP_DESCRIPTION,
  MAX_SETUP_LABEL,
  MAX_SETUP_NAME,
  MAX_SETUP_NOTES,
  MAX_SETUP_TAGS,
  RULE_SECTIONS,
  RULE_SECTION_SPECS,
  SETUP_DIRECTIONS,
  SETUP_DIRECTION_LABELS,
  SETUP_TIMEFRAMES,
  TRADING_STYLE_SUGGESTIONS,
  detailsOf,
  distinctLabels,
  type RuleSection,
  type Setup,
  type SetupFormState,
  type SetupTimeframe,
} from "@/lib/trading/playbook";
import { cn } from "@/lib/cn";

/**
 * Writing a setup down, and changing it later. One form for both, deliberately: a second,
 * edit-only form would be a second definition of what a setup may be.
 *
 * ─── Rules are one checklist, stored in their sections ─────────────────────────────
 *
 * The trader sees a single Rules & Checklist, as the Playbook reference draws it. Each
 * row carries the part of the trade it governs (conditions, entry, invalidation, risk,
 * management, exit), which is how rules have always been stored; the list is shown in
 * that order, so "move up" and "move down" act within a rule's own part. No row is ever
 * ticked: a checklist here is what the trader intends to check, not a record that they
 * did, and nothing about completion is stored.
 *
 * ─── Identity survives editing ─────────────────────────────────────────────────────
 *
 * Every rule carries its stored id in a hidden field, so rewording a rule keeps it the
 * same rule. New rules submit an empty id and the server names them.
 */

interface DraftRule {
  key: string;
  id: string;
  text: string;
  section: RuleSection;
}

let localKeys = 0;
const nextKey = () => `rule-${++localKeys}`;

const SECTION_SHORT: Record<RuleSection, string> = {
  conditions: "Conditions",
  entry: "Entry",
  invalidation: "Invalidation",
  risk: "Risk",
  management: "Management",
  exit: "Exit",
};

function initialRules(setup?: Setup): DraftRule[] {
  const stored = RULE_SECTIONS.flatMap((section) =>
    (setup?.rules[section] ?? []).map((rule) => ({ key: nextKey(), id: rule.id, text: rule.text, section })),
  );
  if (stored.length > 0) return stored;
  // A new setup starts with a few empty rows to write into; blank rows are never saved.
  return Array.from({ length: setup ? 1 : 3 }, () => ({ key: nextKey(), id: "", text: "", section: "entry" as RuleSection }));
}

export interface DeferredChartActions {
  reserve: (
    setupId: string,
    input: { declaredType: string; byteSize: number; filename: string | null; classification: string; caption: string },
  ) => Promise<
    | { ok: true; screenshotId: string; uploadUrl: string; headers: Record<string, string> }
    | { ok: false; message: string }
  >;
  finalize: (setupId: string, exampleId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  abandon: (setupId: string, exampleId: string) => Promise<void>;
}

export function SetupForm({
  mode,
  action,
  setup,
  knownTypes,
  knownStyles,
  cancelHref,
  chartSlot,
  exampleTrades,
  chartActions,
}: {
  mode: "create" | "edit";
  action: (state: SetupFormState, formData: FormData) => Promise<SetupFormState>;
  setup?: Setup;
  /** The trader's own setup types, for the "select or create" field. */
  knownTypes: readonly string[];
  knownStyles: readonly string[];
  cancelHref: string;
  /** Editing: the setup's chart gallery, which uploads straight to the setup. */
  chartSlot?: React.ReactNode;
  /** Editing: the trades filed under the setup. */
  exampleTrades?: React.ReactNode;
  /** Creating: how a chart chosen here is uploaded once the setup exists. */
  chartActions?: DeferredChartActions;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(action, EMPTY_SETUP_FORM_STATE);
  const details = setup ? detailsOf(setup) : null;

  const [rules, setRules] = useState<DraftRule[]>(() => initialRules(setup));
  const [timeframes, setTimeframes] = useState<SetupTimeframe[]>(details?.timeframes ?? []);
  const [best, setBest] = useState<string[]>(details?.bestConditions ?? []);
  const [avoid, setAvoid] = useState<string[]>(details?.avoidWhen ?? []);
  const [name, setName] = useState(setup?.name ?? "");
  const [description, setDescription] = useState(setup?.description ?? "");
  const [notes, setNotes] = useState(details?.notes ?? "");

  /* ── a chart chosen before the setup exists ── */
  const [chart, setChart] = useState<File | null>(null);
  const [chartError, setChartError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const chartPreview = useMemo(() => (chart ? URL.createObjectURL(chart) : null), [chart]);
  useEffect(() => () => void (chartPreview && URL.revokeObjectURL(chartPreview)), [chartPreview]);

  const uploadedFor = useRef<string | null>(null);
  useEffect(() => {
    const setupId = state.createdId;
    if (!setupId || uploadedFor.current === setupId) return;
    uploadedFor.current = setupId;

    const open = (failed: boolean) =>
      router.push(`/app/playbook/${setupId}?created=1${failed ? "&chart=failed" : ""}`);
    if (!chart || !chartActions) return open(false);

    void (async () => {
      setUploading(0);
      const reserved = await chartActions
        .reserve(setupId, { declaredType: chart.type, byteSize: chart.size, filename: chart.name || null, classification: "textbook", caption: "" })
        .catch(() => null);
      if (!reserved?.ok) return open(true);
      try {
        await putSigned(reserved.uploadUrl, reserved.headers, chart, (fraction) => setUploading(fraction));
      } catch {
        await chartActions.abandon(setupId, reserved.screenshotId).catch(() => {});
        return open(true);
      }
      const finalized = await chartActions.finalize(setupId, reserved.screenshotId).catch(() => null);
      open(!finalized?.ok);
    })();
  }, [state.createdId, chart, chartActions, router]);

  const busy = pending || uploading !== null;
  const submitLabel = uploading !== null
    ? `Uploading chart ${Math.round(uploading * 100)}%`
    : pending
      ? "Saving…"
      : mode === "create"
        ? "Create setup"
        : "Save changes";

  const types = distinctLabels(knownTypes);
  const styles = distinctLabels([...TRADING_STYLE_SUGGESTIONS, ...knownStyles]);

  return (
    <form action={formAction} className={SECTION_WIDTH}>
      {setup ? <input type="hidden" name="revision" value={setup.revision} /> : null}
      {chart ? <input type="hidden" name="chartPending" value="1" /> : null}

      {/* ──────────────────────────────────────────────────────────── heading ── */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5 pt-8 pb-6 lg:pt-10">
        <div className="min-w-0">
          <Link
            href={cancelHref}
            className="text-muted hover:text-text -my-2 inline-flex items-center gap-2 py-2 text-small transition-colors duration-150 max-sm:py-3"
          >
            <ArrowLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
            {mode === "create" ? "Back to Playbook" : "Back to setup"}
          </Link>
          <h1 className="mt-4 text-[clamp(1.75rem,3vw,2.375rem)] leading-[1.08] font-semibold tracking-[-0.03em]">
            {mode === "create" ? "Add setup" : "Edit setup"}
          </h1>
          <p className="text-muted mt-2.5 text-body">
            {mode === "create"
              ? "Create a new trading setup. Add the details, chart, rules and notes."
              : "Change what this setup says. Trades filed under earlier versions keep the version they were filed under."}
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <Link
            href={cancelHref}
            className="border-line-strong text-text hover:bg-surface-raised inline-flex h-10 items-center rounded-full border px-5 text-small font-medium transition-colors duration-150 max-sm:h-11"
          >
            Cancel
          </Link>
          <Button type="submit" variant="primary" size="md" disabled={busy} className="min-w-[9.5rem] max-sm:h-11">
            {submitLabel}
          </Button>
        </div>
      </header>

      {state.message ? (
        <p
          role="alert"
          className={cn(
            "mb-5 rounded-xl border px-4 py-3 text-small",
            state.conflict ? "border-accent/50 bg-accent/[0.06] text-text" : "border-error/40 bg-error/[0.06] text-text",
          )}
        >
          {state.message}
          {state.conflict ? (
            <>
              {" "}
              <Link href={`${cancelHref}/edit`} className="text-accent underline">
                Reload this setup
              </Link>{" "}
              and make the change again. Saving now would overwrite the newer version.
            </>
          ) : null}
        </p>
      ) : null}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(24rem,30rem)] min-[1760px]:grid-cols-[minmax(0,1fr)_34rem]">
        {/* ═════════════════════════════════════════════════════════ left ═══ */}
        <div className="grid min-w-0 gap-5">
          <Card icon={FileText} title="Basic information">
            <div className="grid gap-x-5 gap-y-4 @min-[34rem]:grid-cols-2">
              <FieldBlock id="name" label="Setup name" error={state.errors.name} count={`${name.length}/${MAX_SETUP_NAME}`}>
                <input
                  id="name"
                  name="name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={MAX_SETUP_NAME}
                  required
                  autoComplete="off"
                  placeholder="e.g. Opening range"
                  className={INPUT}
                />
              </FieldBlock>
              <FieldBlock
                id="setupType"
                label="Setup type"
                error={state.errors.setupType}
                hint={types.length > 0 ? "Pick one of yours or type a new one." : "Type your own, e.g. Breakout."}
              >
                <ComboInput
                  id="setupType"
                  name="setupType"
                  defaultValue={details?.setupType ?? ""}
                  options={types}
                  placeholder="Select or create a setup type"
                />
              </FieldBlock>
            </div>

            {/* Four across only when each field has room for its own label and value (about 12rem). */}
            <div className="mt-4 grid gap-x-5 gap-y-4 @min-[34rem]:grid-cols-2 @min-[54rem]:grid-cols-4">
              <FieldBlock id="market" label="Market" error={state.errors.market}>
                <SelectShell>
                  <select id="market" name="market" defaultValue={setup?.market ?? ""} required className={SELECT}>
                    <option value="" disabled>
                      Choose a market
                    </option>
                    {MARKETS.map((market) => (
                      <option key={market} value={market}>
                        {MARKET_SPECS[market].label}
                      </option>
                    ))}
                  </select>
                </SelectShell>
              </FieldBlock>
              <FieldBlock id="direction" label="Direction" error={state.errors.direction}>
                <SelectShell>
                  <select id="direction" name="direction" defaultValue={setup?.direction ?? "both"} required className={SELECT}>
                    {SETUP_DIRECTIONS.map((direction) => (
                      <option key={direction} value={direction}>
                        {SETUP_DIRECTION_LABELS[direction]}
                      </option>
                    ))}
                  </select>
                </SelectShell>
              </FieldBlock>
              <FieldBlock id="tradingStyle" label="Trading style" error={state.errors.tradingStyle}>
                <ComboInput
                  id="tradingStyle"
                  name="tradingStyle"
                  defaultValue={details?.tradingStyle ?? ""}
                  options={styles}
                  placeholder="e.g. Day Trade"
                />
              </FieldBlock>
              <FieldBlock id="timeframes" label="Chart time frame(s)" error={state.errors.timeframes}>
                <TimeframePicker value={timeframes} onChange={setTimeframes} />
                {timeframes.map((timeframe) => (
                  <input key={timeframe} type="hidden" name="timeframe" value={timeframe} />
                ))}
              </FieldBlock>
            </div>

            <div className="mt-4 grid gap-x-5 gap-y-4 @min-[34rem]:grid-cols-2">
              <FieldBlock
                id="bestCondition"
                label="Best conditions (optional)"
                error={state.errors.bestConditions}
                hint="Your own tags, e.g. High volume, Trending."
              >
                <TagInput id="bestCondition" name="bestCondition" tags={best} onChange={setBest} tone="good" />
              </FieldBlock>
              <FieldBlock
                id="avoidWhen"
                label="Avoid when (optional)"
                error={state.errors.avoidWhen}
                hint="e.g. Low volume, Choppy, Wide spread."
              >
                <TagInput id="avoidWhen" name="avoidWhen" tags={avoid} onChange={setAvoid} tone="avoid" />
              </FieldBlock>
            </div>

            <FieldBlock
              id="description"
              label="Description"
              className="mt-4"
              error={state.errors.description}
              count={`${description.length}/${MAX_SETUP_DESCRIPTION}`}
            >
              <textarea
                id="description"
                name="description"
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                maxLength={MAX_SETUP_DESCRIPTION}
                placeholder="Describe this setup, when it forms, and what you look for."
                className={cn(INPUT, "h-auto min-h-[5.5rem] resize-y py-3")}
              />
            </FieldBlock>
          </Card>

          <Card
            id="chart"
            icon={ImagePlus}
            title="Setup chart"
            optional
            action={
              mode === "create" ? (
                <ChartPicker
                  chart={chart}
                  onChart={(file, error) => {
                    setChart(file);
                    setChartError(error);
                  }}
                />
              ) : null
            }
          >
            {mode === "edit" ? (
              chartSlot
            ) : chartPreview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={chartPreview} alt="The chart you chose for this setup" className="border-line bg-hero-ground max-h-80 w-full rounded-lg border object-contain" />
            ) : (
              <ChartDrop
                error={chartError}
                onChart={(file, error) => {
                  setChart(file);
                  setChartError(error);
                }}
              />
            )}
          </Card>

          <Card icon={NotebookPen} title="Personal notes" optional>
            <FieldBlock id="notes" label="Notes" hideLabel error={state.errors.notes} count={`${notes.length}/${MAX_SETUP_NOTES}`}>
              <textarea
                id="notes"
                name="notes"
                rows={3}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                maxLength={MAX_SETUP_NOTES}
                placeholder="Add any additional notes, observations or reminders for this setup."
                className={cn(INPUT, "h-auto min-h-[5.5rem] resize-y py-3")}
              />
            </FieldBlock>
          </Card>
        </div>

        {/* ════════════════════════════════════════════════════════ right ═══ */}
        <div className="grid min-w-0 gap-5">
          <Card icon={ListChecks} title="Rules & checklist">
            {state.errors.rules ? (
              <p role="alert" className="text-error mb-3 text-small">
                {state.errors.rules}
              </p>
            ) : null}
            <RulesEditor rules={rules} onChange={setRules} />
          </Card>

          <Card icon={LineChart} title="Example trades" optional>
            {exampleTrades ?? (
              <div className="border-line rounded-lg border border-dashed px-5 py-8 text-center">
                <p className="text-body">No example trades yet</p>
                <p className="text-muted mx-auto mt-1.5 max-w-[26ch] text-small">
                  Trades you file under this setup appear here.
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>
    </form>
  );
}

/* ──────────────────────────────────────────────────────────────── pieces ───── */

/* A 2px focus ring on every field, drawn in the app's focus colour and keeping the field's own corners. */
/* outline-none sets the outline style to none, so the focus ring restates it as solid. */
const FOCUS = "focus-visible:outline-solid focus-visible:outline-accent focus-visible:rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2";
const INPUT = cn(
  "bg-bg/40 border-line text-text placeholder:text-faint hover:border-line-strong focus:border-accent/60 h-11 w-full rounded-lg border px-3.5 text-body transition-colors duration-150 outline-none",
  FOCUS,
);
const SELECT = cn(INPUT, "cursor-pointer appearance-none pr-9");

function Card({
  id,
  icon: Icon,
  title,
  optional,
  action,
  children,
}: {
  id?: string;
  icon: typeof FileText;
  title: string;
  optional?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="border-line bg-surface @container min-w-0 scroll-mt-6 rounded-xl border p-4 sm:p-5">
      <div className="mb-4 flex min-h-8 items-center justify-between gap-3">
        <h2 className="flex min-w-0 items-center gap-2.5 text-[1rem] leading-none font-semibold whitespace-nowrap">
          <Icon className="text-muted size-[1.125rem]" strokeWidth={1.75} aria-hidden="true" />
          {title}
          {optional ? <span className="text-faint text-small font-normal">(optional)</span> : null}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

function FieldBlock({
  id,
  label,
  hint,
  error,
  count,
  hideLabel,
  className,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  count?: string;
  hideLabel?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col", className)}>
      <label htmlFor={id} className={cn("text-muted mb-1.5 text-small", hideLabel && "sr-only")}>
        {label}
      </label>
      {children}
      {error || hint || count ? (
        <div className="mt-1.5 flex items-start justify-between gap-3 text-[0.75rem] leading-snug">
          {error ? (
            <span role="alert" className="text-error">
              {error}
            </span>
          ) : (
            <span className="text-faint">{hint}</span>
          )}
          {count ? <span className="text-faint shrink-0 tabular-nums">{count}</span> : null}
        </div>
      ) : null}
    </div>
  );
}

function SelectShell({ children }: { children: React.ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <ChevronDown className="text-faint pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2" strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

/** Pick one of the trader's own values, or type a new one: a text field with suggestions. */
function ComboInput({
  id,
  name,
  defaultValue,
  options,
  placeholder,
}: {
  id: string;
  name: string;
  defaultValue: string;
  options: readonly string[];
  placeholder: string;
}) {
  const listId = `${id}-options`;
  return (
    <SelectShell>
      <input
        id={id}
        name={name}
        list={listId}
        defaultValue={defaultValue}
        maxLength={MAX_SETUP_LABEL}
        autoComplete="off"
        placeholder={placeholder}
        className={cn(INPUT, "pr-9")}
      />
      <datalist id={listId}>
        {options.map((option) => (
          <option key={option} value={option} />
        ))}
      </datalist>
    </SelectShell>
  );
}

function TimeframePicker({ value, onChange }: { value: SetupTimeframe[]; onChange: (next: SetupTimeframe[]) => void }) {
  const toggle = (timeframe: SetupTimeframe) =>
    onChange(
      value.includes(timeframe)
        ? value.filter((t) => t !== timeframe)
        : SETUP_TIMEFRAMES.filter((t) => t === timeframe || value.includes(t)),
    );

  return (
    <Dropdown
      label={value.length > 0 ? `Chart time frames: ${value.join(", ")}` : "Choose chart time frames"}
      className="w-full"
      trigger={
        <>
          <span className="flex min-w-0 flex-1 flex-wrap gap-1">
            {value.length === 0 ? (
              <span className="text-faint truncate whitespace-nowrap">Select time frames</span>
            ) : (
              value.map((timeframe) => (
                <span key={timeframe} className="border-accent/35 bg-accent/[0.08] text-accent rounded-full border px-2 py-0.5 text-[0.75rem] leading-none">
                  {timeframe}
                </span>
              ))
            )}
          </span>
          <ChevronDown className="text-faint size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        </>
      }
      triggerClassName={cn(INPUT, "flex h-auto min-h-11 items-center gap-2 py-2 text-left")}
      panelClassName="border-line bg-surface absolute top-full right-0 left-0 z-20 mt-1.5 grid grid-cols-2 gap-0.5 rounded-xl border p-1.5 shadow-[0_16px_40px_-18px_rgb(0_0_0/0.55)]"
    >
      {SETUP_TIMEFRAMES.map((timeframe) => {
        const checked = value.includes(timeframe);
        return (
          <label
            key={timeframe}
            className="hover:bg-surface-raised flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-small"
          >
            <input
              type="checkbox"
              checked={checked}
              onChange={() => toggle(timeframe)}
              className="accent-[var(--color-accent)] size-4"
            />
            {timeframe}
          </label>
        );
      })}
    </Dropdown>
  );
}

/** Tags typed and confirmed with Enter or a comma; Backspace in an empty field removes the last. */
function TagInput({
  id,
  name,
  tags,
  onChange,
  tone,
}: {
  id: string;
  name: string;
  tags: string[];
  onChange: (next: string[]) => void;
  tone: "good" | "avoid";
}) {
  const [draft, setDraft] = useState("");
  const full = tags.length >= MAX_SETUP_TAGS;

  const commit = () => {
    const tag = draft.trim().replace(/\s+/g, " ").slice(0, MAX_SETUP_LABEL);
    if (tag && !full && !tags.some((t) => t.toLowerCase() === tag.toLowerCase())) onChange([...tags, tag]);
    setDraft("");
  };

  return (
    <div
      className={cn(
        INPUT,
        "flex h-auto min-h-11 flex-wrap items-center gap-1.5 py-1.5 focus-within:border-accent/60",
        "focus-within:outline-solid focus-within:outline-accent focus-within:outline-2 focus-within:outline-offset-2",
      )}
    >
      <Tag className="text-faint size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
      {tags.map((tag) => (
        <span
          key={tag}
          className={cn(
            "inline-flex h-8 items-center gap-0.5 rounded-full border pr-1 pl-3 text-small max-sm:h-10",
            tone === "good" ? "border-accent/40 bg-accent/[0.08] text-accent" : "border-error/40 bg-error/[0.08] text-error",
            "in-[[data-environment=depth][data-theme=light]]:text-text",
          )}
        >
          {tag}
          <input type="hidden" name={name} value={tag} />
          <button
            type="button"
            onClick={() => onChange(tags.filter((t) => t !== tag))}
            aria-label={`Remove ${tag}`}
            className="flex size-6 items-center justify-center rounded-full opacity-70 hover:opacity-100 focus-visible:opacity-100 max-sm:size-9"
          >
            <X className="size-3" strokeWidth={2} aria-hidden="true" />
          </button>
        </span>
      ))}
      <input
        id={id}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            commit();
          } else if (event.key === "Backspace" && draft === "" && tags.length > 0) {
            onChange(tags.slice(0, -1));
          }
        }}
        onBlur={commit}
        disabled={full}
        maxLength={MAX_SETUP_LABEL}
        placeholder={full ? `${MAX_SETUP_TAGS} tags` : tags.length === 0 ? "Type a condition and press Enter" : ""}
        className="text-text placeholder:text-faint min-w-[8rem] flex-1 bg-transparent py-1 text-body outline-none focus-visible:outline-none"
      />
    </div>
  );
}

function RulesEditor({ rules, onChange }: { rules: DraftRule[]; onChange: (next: DraftRule[]) => void }) {
  const selectId = useId();
  /* Shown in the order a trade happens; within a part, in the order the trader set. */
  const ordered = RULE_SECTIONS.flatMap((section) => rules.filter((rule) => rule.section === section));
  const lastSection = ordered.at(-1)?.section ?? "entry";
  const countIn = (section: RuleSection) => rules.filter((rule) => rule.section === section).length;

  const patch = (key: string, next: Partial<DraftRule>) =>
    onChange(rules.map((rule) => (rule.key === key ? { ...rule, ...next } : rule)));

  const setSection = (key: string, section: RuleSection) => {
    if (countIn(section) >= MAX_RULES_PER_SECTION) return;
    const rule = rules.find((r) => r.key === key);
    if (!rule) return;
    // Moves to the end of its new part, which is where the trader will look for it.
    onChange([...rules.filter((r) => r.key !== key), { ...rule, section }]);
  };

  const move = (key: string, offset: -1 | 1) => {
    const rule = rules.find((r) => r.key === key);
    if (!rule) return;
    const peers = rules.filter((r) => r.section === rule.section);
    const at = peers.findIndex((r) => r.key === key);
    const swapWith = peers[at + offset];
    if (!swapWith) return;
    onChange(
      rules.map((r) => (r.key === key ? swapWith : r.key === swapWith.key ? rule : r)),
    );
  };

  return (
    <div>
      {ordered.length > 0 ? (
        <ol className="space-y-2">
          {ordered.map((rule, index) => {
            const peers = ordered.filter((r) => r.section === rule.section);
            const place = peers.findIndex((r) => r.key === rule.key);
            return (
              <li key={rule.key} className="bg-bg/30 border-line rounded-lg border p-1.5">
                <input type="hidden" name={`rule.${rule.section}.id`} value={rule.id} />
                <div className="flex items-center gap-1">
                  <span className="relative shrink-0">
                    {/* Ids from the row's position: local keys differ between server and browser. */}
                    <label htmlFor={`${selectId}-${index}`} className="sr-only">
                      Part of the trade for rule {index + 1}
                    </label>
                    <select
                      id={`${selectId}-${index}`}
                      value={rule.section}
                      onChange={(event) => setSection(rule.key, event.target.value as RuleSection)}
                      title={RULE_SECTION_SPECS[rule.section].helper}
                      className="border-line-strong bg-surface-raised/60 text-muted hover:text-text h-8 w-[7.5rem] cursor-pointer appearance-none rounded-md border pr-6 pl-2 text-[0.75rem] transition-colors duration-150 max-sm:h-11"
                    >
                      {RULE_SECTIONS.map((section) => (
                        <option key={section} value={section}>
                          {SECTION_SHORT[section]}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="text-faint pointer-events-none absolute top-1/2 right-1.5 size-3.5 -translate-y-1/2" strokeWidth={1.75} aria-hidden="true" />
                  </span>
                  <span className="flex-1" />
                  <RowButton label="Move up" onClick={() => move(rule.key, -1)} disabled={place === 0}>
                    <ArrowUp className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </RowButton>
                  <RowButton label="Move down" onClick={() => move(rule.key, 1)} disabled={place === peers.length - 1}>
                    <ArrowDown className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </RowButton>
                  <RowButton label="Remove rule" onClick={() => onChange(rules.filter((r) => r.key !== rule.key))} danger>
                    <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                  </RowButton>
                </div>
                <RuleText
                  name={`rule.${rule.section}.text`}
                  value={rule.text}
                  label={`Rule ${index + 1}`}
                  onChange={(text) => patch(rule.key, { text })}
                />
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="text-muted text-small">No rules yet. Write down what has to be true before you take this trade.</p>
      )}

      <button
        type="button"
        onClick={() =>
          countIn(lastSection) < MAX_RULES_PER_SECTION &&
          onChange([...rules, { key: nextKey(), id: "", text: "", section: lastSection }])
        }
        className="border-accent/45 text-accent hover:bg-accent/[0.08] in-[[data-environment=depth][data-theme=light]]:text-text mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-lg border text-small font-medium transition-colors duration-150 active:translate-y-px max-sm:h-11"
      >
        {/* In daylight the words take ink and the accent stays on the glyph, where it is not text. */}
        <Plus className="in-[[data-environment=depth][data-theme=light]]:text-accent-deep size-4" strokeWidth={2} aria-hidden="true" />
        Add rule
      </button>
      <p className="text-faint mt-2 text-[0.75rem] leading-snug">
        Each rule belongs to a part of the trade. Empty rows are not saved.
      </p>
    </div>
  );
}

/**
 * A rule's words, on their own line and as tall as they need to be, so a rule can be read
 * whole while it is being written. One line of text: Enter and pasted line breaks become
 * spaces, because a rule is a sentence, not a paragraph.
 */
function RuleText({
  name,
  value,
  label,
  onChange,
}: {
  name: string;
  value: string;
  label: string;
  onChange: (text: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    field.style.height = "auto";
    field.style.height = `${field.scrollHeight}px`;
  }, [value]);

  return (
    <textarea
      ref={ref}
      name={name}
      value={value}
      rows={1}
      onChange={(event) => onChange(event.target.value.replace(/[\r\n]+/g, " "))}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.preventDefault();
      }}
      maxLength={MAX_RULE_TEXT}
      placeholder="Add a rule or checklist item…"
      aria-label={label}
      autoComplete="off"
      className={cn(
        "text-text placeholder:text-faint mt-1 block w-full resize-none overflow-hidden rounded-md bg-transparent px-2 py-1.5 text-body leading-snug outline-none",
        FOCUS,
        "focus-visible:outline-offset-0 focus-visible:rounded-md",
      )}
    />
  );
}

function RowButton({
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
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={cn(
        "text-faint flex size-8 shrink-0 items-center justify-center rounded-md transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-30 max-sm:size-11",
        danger ? "hover:text-error" : "hover:text-text",
      )}
    >
      {children}
    </button>
  );
}

function checkChart(file: File | undefined): { file: File | null; error: string | null } {
  if (!file) return { file: null, error: null };
  if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) {
    return { file: null, error: "Charts must be PNG, JPEG or WEBP." };
  }
  if (file.size > MAX_SCREENSHOT_BYTES) {
    return { file: null, error: `That image is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_SCREENSHOT_BYTES)}.` };
  }
  return { file, error: null };
}

function ChartPicker({ chart, onChart }: { chart: File | null; onChart: (file: File | null, error: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-2">
      <input
        ref={input}
        type="file"
        accept={SCREENSHOT_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const { file, error } = checkChart(event.target.files?.[0]);
          onChart(file, error);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => input.current?.click()}
        className="border-line-strong text-text hover:bg-surface-raised inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-small transition-colors duration-150"
      >
        <Upload className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
        {chart ? "Replace" : <>Upload<span className="max-sm:hidden"> image</span></>}
      </button>
      {chart ? (
        <button
          type="button"
          onClick={() => onChart(null, null)}
          className="text-muted hover:text-error inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-small transition-colors duration-150"
        >
          <Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          Remove
        </button>
      ) : null}
    </div>
  );
}

function ChartDrop({ error, onChart }: { error: string | null; onChart: (file: File | null, error: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  return (
    <div
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        const { file, error: problem } = checkChart(event.dataTransfer?.files?.[0]);
        onChart(file, problem);
      }}
      className={cn(
        "flex flex-col items-center rounded-lg border border-dashed px-5 py-8 text-center transition-colors duration-150",
        dragging ? "border-accent bg-accent/[0.06]" : "border-line-strong",
      )}
    >
      <input
        ref={input}
        type="file"
        accept={SCREENSHOT_TYPES.join(",")}
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const { file, error: problem } = checkChart(event.target.files?.[0]);
          onChart(file, problem);
          event.target.value = "";
        }}
      />
      <ImagePlus className="text-muted size-7" strokeWidth={1.5} aria-hidden="true" />
      <button type="button" onClick={() => input.current?.click()} className="text-text hover:text-accent mt-1 py-2.5 text-body font-medium transition-colors duration-150">
        Upload a chart example
      </button>
      <p className="text-muted mt-1 max-w-[38ch] text-small">
        A screenshot that shows this setup with clear entry, stop and target levels.
      </p>
      <p className="text-faint mt-2 text-[0.75rem]">PNG, JPEG or WEBP, up to {formatBytes(MAX_SCREENSHOT_BYTES)}</p>
      {error ? (
        <p role="alert" className="text-error mt-2 text-small">
          {error}
        </p>
      ) : null}
    </div>
  );
}
