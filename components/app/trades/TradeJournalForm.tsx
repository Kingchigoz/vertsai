"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, BookOpen, ClipboardCheck, Lightbulb, Pencil, Target, TriangleAlert, type LucideIcon } from "lucide-react";

import { buttonClassName } from "@/components/ui/Button";
import { JournalController, type JournalControllerState } from "@/components/app/trades/JournalController";
import { instantText } from "@/components/app/trades/trades-ui";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import {
  JOURNAL_FIELDS, JOURNAL_FIELD_LABELS, MAX_JOURNAL_TEXT,
  type JournalField, type TradeJournalView,
} from "@/lib/trading/trade-journal";

const SECTIONS: Record<JournalField, { icon: LucideIcon; prompt: string; step: string }> = {
  preTrade: { icon: Target, prompt: "What were you seeing? What was your plan?", step: "Before" },
  duringTrade: { icon: Activity, prompt: "How did the trade play out?", step: "During" },
  postTrade: { icon: ClipboardCheck, prompt: "What did you do well? What could be improved?", step: "After" },
  keyTakeaway: { icon: Lightbulb, prompt: "What will you remember next time?", step: "Remember" },
};

/* A notebook: the entries read as one document, each section a page break apart. */
const CARD_GRID = "divide-line divide-y";
const cardClass = (field: JournalField) =>
  cn(
    "flex scroll-mt-6 flex-col py-7 first:pt-1 last:pb-1",
    field === "keyTakeaway" && "relative",
  );

/** The notebook's contents: each section, whether it is written, and how far along the journal is. */
function JournalIndex({ written, onOpen }: { written: Record<JournalField, boolean>; onOpen: (field: JournalField) => void }) {
  const count = JOURNAL_FIELDS.filter((field) => written[field]).length;
  return (
    <nav aria-label="Journal sections" className={cn(glass.tile, "px-4 py-4 xl:sticky xl:top-6 xl:self-start")}>
      <p className="text-muted px-1 text-small tabular-nums">{count} of {JOURNAL_FIELDS.length} written</p>
      <span aria-hidden="true" className="bg-line mx-1 mt-2.5 block h-1 overflow-hidden rounded-full">
        <span className="bg-accent block h-full rounded-full" style={{ width: `${(count / JOURNAL_FIELDS.length) * 100}%` }} />
      </span>
      <ol className="mt-3 grid gap-1 sm:grid-cols-2 xl:grid-cols-1">
        {JOURNAL_FIELDS.map((field) => (
          <li key={field}>
            <button
              type="button"
              onClick={() => onOpen(field)}
              className="hover:bg-surface-raised/60 ease-out-soft flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left transition-colors duration-150"
            >
              <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", written[field] ? "bg-accent" : "border-line-strong border")} />
              <span className="min-w-0">
                <span className="text-faint block text-[0.6875rem] leading-none">{SECTIONS[field].step}</span>
                <span className="text-text mt-1 block truncate text-small">{JOURNAL_FIELD_LABELS[field]}</span>
              </span>
              <span className="sr-only">{written[field] ? ", written" : ", not written yet"}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}

function CardHead({ field, labelFor }: { field: JournalField; labelFor?: string }) {
  const section = SECTIONS[field];
  const Label = labelFor ? "label" : "h3";
  return (
    <div className="flex items-start gap-3">
      <SectionMark icon={section.icon} />
      <div className="min-w-0">
        <p className="text-faint text-[0.6875rem] leading-none font-medium tracking-[0.04em]">{section.step}</p>
        <Label
          {...(labelFor ? { htmlFor: labelFor } : { id: `journal-read-${field}` })}
          className="mt-1.5 block text-[1.0625rem] leading-snug font-semibold tracking-[-0.01em]"
        >
          {JOURNAL_FIELD_LABELS[field]}
        </Label>
      </div>
    </div>
  );
}

/** The Journal tab. Behaviour lives in JournalController; this file is presentation only. */
export function TradeJournalForm({ tradeId, initial, timezone }: { tradeId: string; initial: TradeJournalView; timezone: string }) {
  return (
    <JournalController tradeId={tradeId} initial={initial}>
      {(state) => <JournalSurface state={state} timezone={timezone} />}
    </JournalController>
  );
}

function SectionMark({ icon: Icon }: { icon: LucideIcon }) {
  return (
    <span className={cn(glass.mono, "text-accent-ink flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]")}>
      <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
    </span>
  );
}

function JournalSurface({ state, timezone }: { state: JournalControllerState; timezone: string }) {
  const { saved, draft, dirty, pending, result, latest } = state;
  const [editing, setEditing] = useState(false);
  const [seenResult, setSeenResult] = useState(result);
  const [justSaved, setJustSaved] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const firstField = useRef<HTMLTextAreaElement>(null);
  const wasEditing = useRef(false);

  // A save that lands returns the trader to the read view (derived during render, no effect).
  if (result !== seenResult) {
    setSeenResult(result);
    if (result?.status === "saved") {
      setEditing(false);
      setJustSaved(true);
    }
  }

  useEffect(() => {
    if (!justSaved) return;
    const timer = window.setTimeout(() => setJustSaved(false), 4000);
    return () => window.clearTimeout(timer);
  }, [justSaved]);

  const focusField = useRef<JournalField | null>(null);
  useEffect(() => {
    if (editing) {
      const target = focusField.current ? document.getElementById(`journal-${focusField.current}`) : null;
      focusField.current = null;
      (target ?? firstField.current)?.focus();
    }
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const isEmpty = saved.revision === null && JOURNAL_FIELDS.every((field) => saved[field] === null);

  const startEditing = (field?: JournalField) => {
    focusField.current = field ?? null;
    setJustSaved(false);
    setEditing(true);
  };
  const cancel = () => {
    if (dirty && !window.confirm("Discard your journal changes?")) return;
    for (const field of JOURNAL_FIELDS) state.setField(field, saved[field] ?? "");
    setEditing(false);
  };

  const lastEdited = saved.updatedAt ? (
    <span className="text-faint text-small">
      Last edited {instantText(saved.updatedAt, timezone)}
    </span>
  ) : null;

  const action = (
    <>
      {lastEdited}
      {!editing ? (
        <button
          ref={editButton}
          type="button"
          onClick={() => startEditing()}
          className={buttonClassName({ variant: isEmpty ? "primary" : "secondary", size: "sm", className: "min-h-11 sm:min-h-8" })}
        >
          {isEmpty ? null : <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />}
          {isEmpty ? "Write journal" : "Edit journal"}
        </button>
      ) : null}
    </>
  );

  const saveMessage = result && result.status !== "saved" && result.status !== "conflict" && result.status !== "invalid" ? result.message : null;

  return (
    <section aria-labelledby="panel-trade-journal">
      <header className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden="true" className={cn(glass.mono, "text-accent-ink mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[0.625rem]")}>
            <BookOpen className="size-4" strokeWidth={1.75} />
          </span>
          <div className="min-w-0">
            <h2 id="panel-trade-journal" className="text-[0.9375rem] leading-snug font-medium">Trade journal</h2>
            <p className="text-muted mt-0.5 text-small">Your plan, what happened, and what you take from it.</p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">{action}</div>
      </header>
      {justSaved && !editing ? (
        <p role="status" className="text-accent-ink mb-4 text-small">Journal saved</p>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[15rem_minmax(0,1fr)] 2xl:grid-cols-[17rem_minmax(0,1fr)]">
      <JournalIndex
        written={Object.fromEntries(JOURNAL_FIELDS.map((field) => [field, Boolean(editing ? draft[field].trim() : saved[field])])) as Record<JournalField, boolean>}
        onOpen={(field) => {
          if (editing) document.getElementById(`journal-${field}`)?.focus();
          else if (saved[field]) document.getElementById(`journal-entry-${field}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
          else startEditing(field);
        }}
      />
      <div className={cn(glass.tile, "min-w-0 px-5 py-5 sm:px-8 sm:py-6")}>
      {!editing ? (
        <div className={CARD_GRID}>
          {JOURNAL_FIELDS.map((field) => {
            const section = SECTIONS[field];
            const text = saved[field];
            return (
              <section key={field} id={`journal-entry-${field}`} aria-labelledby={`journal-read-${field}`} className={cardClass(field)}>
                <CardHead field={field} />
                <p className="text-muted mt-3 text-small">{section.prompt}</p>
                {text ? (
                  <p className="text-text mt-4 max-w-[68ch] text-[1rem] leading-7 whitespace-pre-wrap [overflow-wrap:anywhere]">{text}</p>
                ) : (
                  /* An empty section is an invitation: it opens the editor on that very field. */
                  <button
                    type="button"
                    onClick={() => startEditing(field)}
                    className="text-faint hover:text-text mt-3 inline-flex min-h-11 items-center gap-2 self-start text-small transition-colors duration-150"
                  >
                    <Pencil className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
                    Not written yet
                    <span className="sr-only">: write {JOURNAL_FIELD_LABELS[field]}</span>
                  </button>
                )}
              </section>
            );
          })}
        </div>
      ) : null}

      {editing ? (
        <form
          aria-busy={pending}
          className="ease-out-soft transition-opacity duration-150 starting:opacity-0"
          onSubmit={(event) => {
            event.preventDefault();
            state.save();
          }}
        >
          {result?.status === "conflict" ? (
            <div role="alert" className="border-caution/40 bg-caution/[0.06] mb-5 rounded-xl border p-4">
              <div className="flex items-start gap-3">
                <TriangleAlert className="text-caution mt-0.5 size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-small font-medium">This journal was changed somewhere else.</p>
                  <p className="text-muted mt-0.5 text-small">{result.message}</p>
                  {!latest ? (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={state.reviewLatest}
                      className={buttonClassName({ variant: "secondary", size: "sm", className: "mt-3 min-h-11 sm:min-h-8" })}
                    >
                      Review saved version
                    </button>
                  ) : null}
                </div>
              </div>
              {latest ? (
                <div className="mt-4">
                  <dl className="border-line bg-bg/40 divide-line divide-y rounded-lg border">
                    {JOURNAL_FIELDS.map((field) => (
                      <div key={field} className="px-3 py-2.5">
                        <dt className="text-faint text-[0.75rem]">{JOURNAL_FIELD_LABELS[field]}</dt>
                        <dd className={cn("mt-0.5 text-small whitespace-pre-wrap [overflow-wrap:anywhere]", latest[field] ? "text-text" : "text-faint")}>
                          {latest[field] ?? "Not written yet"}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={pending}
                      onClick={state.reloadLatest}
                      className={buttonClassName({ variant: "secondary", size: "sm", className: "min-h-11 sm:min-h-8" })}
                    >
                      Use saved version
                    </button>
                    <button
                      type="button"
                      disabled={pending}
                      onClick={state.useLatestRevision}
                      className={buttonClassName({ variant: "secondary", size: "sm", className: "min-h-11 sm:min-h-8" })}
                    >
                      Keep my draft and retry
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className={CARD_GRID}>
            {JOURNAL_FIELDS.map((field, position) => {
              const section = SECTIONS[field];
              const id = `journal-${field}`;
              const length = draft[field].length;
              const error = result?.status === "invalid" ? result.errors[field] : undefined;
              return (
                <div key={field} className={cardClass(field)}>
                  <CardHead field={field} labelFor={id} />
                  <div className="mt-3 flex min-w-0 flex-1 flex-col">
                    <p id={`${id}-prompt`} className="text-muted text-small">{section.prompt}</p>
                    <textarea
                      ref={position === 0 ? firstField : undefined}
                      id={id}
                      name={field}
                      value={draft[field]}
                      maxLength={MAX_JOURNAL_TEXT}
                      onChange={(event) => state.setField(field, event.target.value)}
                      aria-describedby={`${id}-prompt ${id}-count`}
                      aria-invalid={error ? true : undefined}
                      className="border-line-strong bg-bg/40 placeholder:text-faint focus-visible:border-accent/60 mt-3 min-h-36 w-full flex-1 resize-y rounded-xl border px-3.5 py-3 text-body leading-relaxed"
                    />
                    <div className="mt-1.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        {error ? <p role="alert" className="text-error text-small">{error}</p> : null}
                      </div>
                      <p id={`${id}-count`} className={cn("shrink-0 text-[0.75rem] tabular-nums", length > 900 ? "text-caution" : "text-faint")}>
                        {length.toLocaleString("en-US")} / {MAX_JOURNAL_TEXT.toLocaleString("en-US")}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className={cn(glass.tile, "sticky bottom-4 z-10 mt-4 flex flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-6")}>
            <p aria-live="polite" className={cn("min-w-0 text-small", saveMessage || result?.status === "invalid" || result?.status === "conflict" ? "text-error" : dirty ? "text-muted" : "text-faint")}>
              {pending
                ? "Saving…"
                : result?.status === "invalid"
                  ? result.message
                  : result?.status === "conflict"
                    ? "Not saved. Review the saved version."
                    : saveMessage ?? (dirty ? "Unsaved changes" : "No changes")}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={cancel}
                disabled={pending}
                className={buttonClassName({ variant: "ghost", size: "md", className: "min-h-11 sm:min-h-10" })}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!dirty || pending}
                className={buttonClassName({ variant: "primary", size: "md", className: "min-h-11 sm:min-h-10 disabled:opacity-40 disabled:saturate-50" })}
              >
                {pending ? "Saving…" : "Save journal"}
              </button>
            </div>
          </div>
        </form>
      ) : null}
      </div>
      </div>
    </section>
  );
}
