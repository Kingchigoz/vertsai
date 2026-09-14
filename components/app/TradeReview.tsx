"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { ClipboardCheck, Pencil } from "lucide-react";

import { DashPanel } from "@/components/app/DashPanel";
import { Button } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import {
  ADHERENCE_LABELS,
  ADHERENCE_VALUES,
  EXECUTION_LABELS,
  EXECUTION_VALUES,
  MAX_REVIEW_TEXT,
  NO_FACTORS,
  REVIEW_FACTORS,
  REVIEW_FACTOR_LABELS,
  adherenceQuestion,
  adherenceSummaryLabel,
  emptyReviewInput,
  reviewToInput,
  toggleFactor,
  type ReviewFactor,
  type ReviewFieldErrors,
  type ReviewInput,
  type TradeReview as StoredReview,
} from "@/lib/trading/review";
import { cn } from "@/lib/cn";

/**
 * The trader's account of how they traded, on the trade it is about.
 *
 * Three states in one panel, because they are three moments in one thing rather than
 * three features: a trade nobody has reviewed, a review being written, and a review to
 * read back. Never all of them, and never the form left standing open over an answer
 * already given.
 *
 * Nothing here is derived. Vertsai has every figure on this page and still does not fill
 * in a single one of these — a losing trade can be cleanly executed, and the moment
 * software pre-answers that question it has replaced the evidence with its own opinion.
 */
/**
 * Where the review lives on the page, and how something else asks it to open.
 *
 * The panel is near the bottom, below the fills and the screenshots, because that is the
 * order a trader reads a trade in. The shortcut at the top of the sidebar needs to reach
 * it without a second copy of the form existing anywhere — so it scrolls to this id and,
 * when there is nothing written yet, asks this panel to open itself.
 *
 * An event rather than lifted state: the two sit in different branches of a Server
 * Component's tree, and threading a provider between them would make most of the page a
 * client component to carry one boolean.
 */
export const TRADE_REVIEW_ANCHOR = "trade-review";
export const OPEN_TRADE_REVIEW_EVENT = "vertsai:open-trade-review";

export function TradeReview({
  tradeId,
  review,
  hasSetup,
  unavailable = false,
  saveReview,
}: {
  tradeId: string;
  /** The stored review, or null when this trade has not been reviewed. */
  review: StoredReview | null;
  /** Whether this trade is filed under a playbook setup, which decides the wording. */
  hasSetup: boolean;
  /** A stored review exists but failed strict deserialization, so it must not look absent. */
  unavailable?: boolean;
  saveReview: (
    tradeId: string,
    input: ReviewInput,
    expectedRevision: number | null,
  ) => Promise<{ ok: boolean; errors: ReviewFieldErrors; message: string | null; conflict?: boolean }>;
}) {
  const [editing, setEditing] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<ReviewInput>(() =>
    review ? reviewToInput(review) : emptyReviewInput(),
  );
  const [errors, setErrors] = useState<ReviewFieldErrors>({});
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const open = () => {
    setDraft(review ? reviewToInput(review) : emptyReviewInput());
    setErrors({});
    setMessage(null);
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setErrors({});
    setMessage(null);
    // The stored review is untouched; the discarded draft is simply forgotten.
    setDraft(review ? reviewToInput(review) : emptyReviewInput());
  };

  const save = () => {
    // A second click while the first save is in flight must not send a second write.
    if (pending) return;
    setErrors({});
    setMessage(null);

    startTransition(async () => {
      const result = await saveReview(tradeId, draft, review?.revision ?? null);
      if (result.ok) {
        setEditing(false);
        return;
      }
      // The form stays open, still holding every answer they gave.
      setErrors(result.errors);
      setMessage(result.message);
    });
  };

  const set = <K extends keyof ReviewInput>(field: K, value: ReviewInput[K]) =>
    setDraft((current) => ({ ...current, [field]: value }));

  /*
   * Opened from the shortcut above the Setup card.
   *
   * Focus follows, because a keyboard user who activates a control at the top of the
   * page and is left with their focus still up there has been shown nothing. The panel
   * takes focus rather than the first radio: landing on a question with the ones before
   * it off-screen is disorienting, and the heading is what says where they are.
   */
  useEffect(() => {
    const onOpen = () => {
      if (!editing) open();
      anchorRef.current?.focus({ preventScroll: true });
    };
    window.addEventListener(OPEN_TRADE_REVIEW_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_TRADE_REVIEW_EVENT, onOpen);
  });

  return (
    <div
      id={TRADE_REVIEW_ANCHOR}
      ref={anchorRef}
      tabIndex={-1}
      // Clear of the panel's own edge when scrolled to, and no focus ring on a container.
      className="scroll-mt-24 focus:outline-none"
    >
    <DashPanel
      icon={ClipboardCheck}
      title="Trade review"
      textSize="body"
      headerAction={
        editing || !review ? null : (
          <button
            type="button"
            onClick={open}
            className="text-muted hover:text-accent inline-flex items-center gap-1.5 text-small transition-colors duration-150"
          >
            <Pencil className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            Edit review
          </button>
        )
      }
    >
      {unavailable ? (
        <p role="alert" className="text-error max-w-prose text-body">
          This review&apos;s stored record is inconsistent, so it cannot be shown or changed.
        </p>
      ) : editing ? (
        <ReviewForm
          draft={draft}
          errors={errors}
          message={message}
          pending={pending}
          hasSetup={hasSetup}
          onChange={set}
          onSave={save}
          onCancel={cancel}
        />
      ) : review ? (
        <ReviewSummary review={review} hasSetup={hasSetup} />
      ) : (
        /*
         * Deliberately not a form.
         *
         * A questionnaire that opens itself gets answered while the trader is still in
         * the session and still defending what they did. This waits to be asked for.
         */
        <>
          <p className="text-muted max-w-prose text-body">
            The numbers show what happened. Your review records how you traded it.
          </p>
          <Button type="button" variant="secondary" size="md" className="mt-5" onClick={open}>
            Review this trade
          </Button>
        </>
      )}
    </DashPanel>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────── reading ───── */

function SummaryBlock({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <SectionLabel as="p" tone="faint">
        {label}
      </SectionLabel>
      <div className="mt-2.5 text-body">{children}</div>
    </div>
  );
}

/**
 * A read-back of what the trader said, in the order they were asked.
 *
 * The two choices share a row because they are two words that answer each other — "Yes,
 * Clean" and "Partly, Poor" are read together or not at all. Everything below runs the
 * full width, because these answers grow: a reflection worth writing is a sentence or
 * three, and putting it in a column half the card wide turns it into a ragged strip
 * nobody reads back six months later.
 */
function ReviewSummary({ review, hasSetup }: { review: StoredReview; hasSetup: boolean }) {
  const factors = review.factors.filter((factor) => factor !== NO_FACTORS);

  return (
    <div className="space-y-8">
      <div className="grid gap-6 sm:grid-cols-2">
        <SummaryBlock label={adherenceSummaryLabel(hasSetup)}>
          {ADHERENCE_LABELS[review.adherence]}
        </SummaryBlock>
        <SummaryBlock label="Execution">{EXECUTION_LABELS[review.execution]}</SummaryBlock>
      </div>

      {/*
       * Tags, not a sentence.
       *
       * Four observations joined by middots read as one phrase the trader never wrote.
       * Separated, each is its own thing — which is what they are, and what they will be
       * counted as later. A list, because that is what it is; understated, because they
       * are labels rather than controls, and nothing here is clickable.
       */}
      <SummaryBlock label="What affected this trade?">
        {factors.length === 0 ? (
          <span className="text-faint">Nothing the trader named.</span>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {factors.map((factor) => (
              <li
                key={factor}
                className="border-line bg-surface-raised text-muted rounded-full border px-2.5 py-1 text-small"
              >
                {REVIEW_FACTOR_LABELS[factor]}
              </li>
            ))}
          </ul>
        )}
      </SummaryBlock>

      {/* Only what was actually written. An empty heading says nothing worth the space. */}
      {review.wentWell ? (
        <SummaryBlock label="What went well?">
          <p className="max-w-prose whitespace-pre-wrap">{review.wentWell}</p>
        </SummaryBlock>
      ) : null}

      {review.differently ? (
        <SummaryBlock label="What would you do differently?">
          <p className="max-w-prose whitespace-pre-wrap">{review.differently}</p>
        </SummaryBlock>
      ) : null}

      {review.mindset ? (
        <SummaryBlock label="Mindset at the time">
          <p className="max-w-prose whitespace-pre-wrap">{review.mindset}</p>
        </SummaryBlock>
      ) : null}

      <p className="text-faint border-line border-t pt-4 text-small">
        Keep reviewing honestly. Patterns become useful when they repeat.
      </p>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────── writing ───── */

/**
 * One question, its answers, and nothing else.
 *
 * Radios rather than buttons with aria-pressed: these are one choice out of three, which
 * is what a radio group is, and it arrives with arrow-key movement and a single tab stop
 * already correct rather than rebuilt.
 */
function ChoiceRow<T extends string>({
  name,
  legend,
  values,
  labels,
  value,
  error,
  disabled,
  onChange,
}: {
  name: string;
  legend: string;
  values: readonly T[];
  labels: Record<T, string>;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (value: T) => void;
}) {
  return (
    <fieldset
      aria-invalid={error ? true : undefined}
      aria-describedby={error ? `${name}-error` : undefined}
    >
      <legend className="text-muted mb-3 text-body">{legend}</legend>

      <div role="none" className="flex flex-wrap gap-2">
        {values.map((option) => {
          const active = value === option;
          return (
            <label
              key={option}
              className={cn(
                "cursor-pointer rounded-full border px-4 py-2 text-small transition-colors duration-150",
                active
                  ? "border-accent/45 bg-accent/[0.08] text-text"
                  : error
                    ? "border-error/60 bg-error/[0.04] text-muted"
                    : "border-line text-muted hover:border-line-strong hover:text-text",
                disabled && "cursor-not-allowed opacity-60",
              )}
            >
              <input
                type="radio"
                name={name}
                value={option}
                checked={active}
                disabled={disabled}
                onChange={() => onChange(option)}
                aria-describedby={error ? `${name}-error` : undefined}
                className="sr-only"
              />
              {labels[option]}
            </label>
          );
        })}
      </div>

      {error ? (
        <p id={`${name}-error`} role="alert" className="text-error mt-2 text-small">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function TextBlock({
  id,
  label,
  hint,
  value,
  error,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  error?: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="text-muted block text-body">
        {label}
      </label>
      <p id={`${id}-hint`} className="text-faint mt-1 text-small">
        {hint}
      </p>
      <textarea
        id={id}
        rows={3}
        value={value}
        maxLength={MAX_REVIEW_TEXT}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={error ? `${id}-error ${id}-hint` : `${id}-hint`}
        aria-invalid={error ? true : undefined}
        className={cn(
          "bg-surface-raised text-text placeholder:text-faint mt-2.5 w-full rounded-xl border px-3.5 py-2.5 text-small transition-colors duration-150 disabled:opacity-50",
          error ? "border-error/60" : "border-line hover:border-line-strong focus:border-line-strong",
        )}
      />
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-error mt-1.5 text-small">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ReviewForm({
  draft,
  errors,
  message,
  pending,
  hasSetup,
  onChange,
  onSave,
  onCancel,
}: {
  draft: ReviewInput;
  errors: ReviewFieldErrors;
  message: string | null;
  pending: boolean;
  hasSetup: boolean;
  onChange: <K extends keyof ReviewInput>(field: K, value: ReviewInput[K]) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const chosen = draft.factors as readonly ReviewFactor[];

  return (
    <div className="space-y-8">
      <ChoiceRow
        name="adherence"
        legend={adherenceQuestion(hasSetup)}
        values={ADHERENCE_VALUES}
        labels={ADHERENCE_LABELS}
        value={draft.adherence}
        error={errors.adherence}
        disabled={pending}
        onChange={(value) => onChange("adherence", value)}
      />

      {/*
       * Separate from the result on purpose. A trade that made money can have been
       * badly executed and a losing one cleanly, and putting the two questions beside
       * each other is the only way a trader ever notices the difference.
       */}
      <ChoiceRow
        name="execution"
        legend="How was your execution?"
        values={EXECUTION_VALUES}
        labels={EXECUTION_LABELS}
        value={draft.execution}
        error={errors.execution}
        disabled={pending}
        onChange={(value) => onChange("execution", value)}
      />

      {/*
       * Observations the trader makes about themselves, not conclusions Vertsai draws
       * about them. Real checkboxes, so the selected state is something a screen reader
       * reports rather than something a colour implies.
       */}
      <fieldset
        aria-invalid={errors.factors ? true : undefined}
        aria-describedby={errors.factors ? "factors-error factors-hint" : "factors-hint"}
      >
        <legend className="text-muted text-body">What affected this trade?</legend>
        <p id="factors-hint" className="text-faint mt-1 text-small">
          Choose any that mattered.
        </p>

        <div className="mt-3 flex flex-wrap gap-2">
          {REVIEW_FACTORS.map((factor) => {
            const active = chosen.includes(factor.id);
            return (
              <label
                key={factor.id}
                className={cn(
                  "cursor-pointer rounded-full border px-3.5 py-1.5 text-small transition-colors duration-150",
                  active
                    ? "border-accent/45 bg-accent/[0.08] text-text"
                    : "border-line text-muted hover:border-line-strong hover:text-text",
                  pending && "cursor-not-allowed opacity-60",
                )}
              >
                <input
                  type="checkbox"
                  checked={active}
                  disabled={pending}
                  aria-describedby="factors-hint"
                  onChange={() => onChange("factors", toggleFactor(chosen, factor.id))}
                  className="sr-only"
                />
                {factor.label}
              </label>
            );
          })}
        </div>

        {errors.factors ? (
          <p id="factors-error" role="alert" className="text-error mt-2 text-small">
            {errors.factors}
          </p>
        ) : null}
      </fieldset>

      <TextBlock
        id="review-went-well"
        label="What went well?"
        hint="What did you execute correctly?"
        value={draft.wentWell}
        error={errors.wentWell}
        disabled={pending}
        onChange={(value) => onChange("wentWell", value)}
      />

      <TextBlock
        id="review-differently"
        label="What would you do differently?"
        hint="If you saw this trade again, what would you change?"
        value={draft.differently}
        error={errors.differently}
        disabled={pending}
        onChange={(value) => onChange("differently", value)}
      />

      <TextBlock
        id="review-mindset"
        label="Mindset"
        hint="What were you thinking or feeling around this trade?"
        value={draft.mindset}
        error={errors.mindset}
        disabled={pending}
        onChange={(value) => onChange("mindset", value)}
      />

      {message ? (
        <p role="alert" className="text-error text-small">
          {message}
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" variant="primary" size="md" onClick={onSave} disabled={pending}>
          {pending ? "Saving…" : "Save review"}
        </Button>
        <Button type="button" variant="ghost" size="md" onClick={onCancel} disabled={pending}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
