"use client";

import { useEffect, useRef, useState } from "react";
import { Activity, BookOpen, ClipboardCheck, Lightbulb, Pencil, Target, TriangleAlert, type LucideIcon } from "lucide-react";

import { buttonClassName } from "@/components/ui/Button";
import { JournalController, type JournalControllerState } from "@/components/app/trades/JournalController";
import { TradePanel, instantText } from "@/components/app/trades/trades-ui";
import { cn } from "@/lib/cn";
import {
  JOURNAL_FIELDS, JOURNAL_FIELD_LABELS, MAX_JOURNAL_TEXT,
  type JournalField, type TradeJournalView,
} from "@/lib/trading/trade-journal";

const SECTIONS: Record<JournalField, { icon: LucideIcon; prompt: string }> = {
  preTrade: { icon: Target, prompt: "What were you seeing? What was your plan?" },
  duringTrade: { icon: Activity, prompt: "How did the trade play out?" },
  postTrade: { icon: ClipboardCheck, prompt: "What did you do well? What could be improved?" },
  keyTakeaway: { icon: Lightbulb, prompt: "What will you remember next time?" },
};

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
    <span className="border-accent/20 bg-accent/[0.08] text-accent mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg border">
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

  useEffect(() => {
    if (editing) firstField.current?.focus();
    else if (wasEditing.current) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  const isEmpty = saved.revision === null && JOURNAL_FIELDS.every((field) => saved[field] === null);

  const startEditing = () => {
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
          onClick={startEditing}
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
    <TradePanel
      icon={BookOpen}
      title="Trade journal"
      description="Your plan, what happened, and what you take from it."
      action={action}
      bodyClassName="pb-0"
      className="overflow-clip"
    >
      {justSaved && !editing ? (
        <p role="status" className="text-accent-ink mb-4 text-small">Journal saved</p>
      ) : null}

      {!editing ? (
        <div className="divide-line divide-y pb-4">
          {JOURNAL_FIELDS.map((field) => {
            const section = SECTIONS[field];
            const text = saved[field];
            return (
              <section key={field} aria-labelledby={`journal-read-${field}`} className="flex gap-3 py-5 first:pt-1">
                <SectionMark icon={section.icon} />
                <div className="min-w-0 flex-1">
                  <h3 id={`journal-read-${field}`} className="text-[0.9375rem] leading-snug font-medium">{JOURNAL_FIELD_LABELS[field]}</h3>
                  <p className="text-muted text-small">{section.prompt}</p>
                  {text ? (
                    <p className="text-body mt-3 max-w-[72ch] leading-relaxed whitespace-pre-wrap">{text}</p>
                  ) : (
                    <p className="text-faint mt-3 text-small">Not written yet</p>
                  )}
                </div>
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
                        <dd className={cn("mt-0.5 text-small whitespace-pre-wrap", latest[field] ? "text-text" : "text-faint")}>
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

          <div className="divide-line divide-y">
            {JOURNAL_FIELDS.map((field, position) => {
              const section = SECTIONS[field];
              const id = `journal-${field}`;
              const length = draft[field].length;
              const error = result?.status === "invalid" ? result.errors[field] : undefined;
              return (
                <div key={field} className="flex gap-3 py-5 first:pt-1">
                  <SectionMark icon={section.icon} />
                  <div className="min-w-0 flex-1">
                    <label htmlFor={id} className="block text-[0.9375rem] leading-snug font-medium">{JOURNAL_FIELD_LABELS[field]}</label>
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
                      className="border-line-strong bg-bg/40 placeholder:text-faint focus-visible:border-accent/60 mt-3 min-h-28 w-full resize-y rounded-lg border px-3 py-2.5 text-body leading-relaxed"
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

          <div className="border-line bg-surface -mx-5 flex flex-wrap items-center justify-between gap-3 border-t px-5 py-3 sticky bottom-0 z-10 sm:-mx-6 sm:px-6">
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
    </TradePanel>
  );
}
