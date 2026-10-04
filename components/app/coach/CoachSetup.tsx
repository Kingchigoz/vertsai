"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Check, ChevronDown } from "lucide-react";

import { saveStageAction, type StageFormState } from "@/app/app/ai-coach/actions";
import { cn } from "@/lib/cn";
import {
  EXPERIENCES,
  FOCUS_AREAS,
  GOALS,
  MAX_FOCUS,
  NAME_MAX,
  NOTE_MAX,
  RHYTHMS,
  SETUP_STAGES,
  STYLES,
  briefClauses,
  coachById,
  readPreferredName,
  stageComplete,
  type CoachId,
  type CoachProfile,
  type FocusId,
  type SetupStage,
} from "@/lib/coach";

import { briefDestination } from "@/app/app/ai-coach/brief/brief-destination";

import { briefEntryClick } from "./CoachBriefEntry";
import { CoachBriefSheet } from "./CoachBriefSheet";
import { CoachPortrait } from "./CoachPortrait";

/** Accent text that keeps its contrast on daylight surfaces. */
const ACCENT_TEXT = "text-accent in-[[data-environment=depth][data-theme=light]]:text-accent-deep";

/**
 * Setting up a coach, one stage at a time: You, Focus, Rhythm.
 *
 * ─── What each screen is ──────────────────────────────────────────────────────────
 *
 * One purpose per screen, with the trader's brief building itself beside the questions as
 * they answer. The brief is the progress: there is no numbered stepper, because the
 * sentences filling in say more about where they are than "2 of 4" could.
 *
 * Within a stage the questions arrive one after another: the next appears once the one
 * before it is answered, so the screen asks one thing at a time without hiding anything a
 * returning trader has already said.
 *
 * ─── What is kept, and when ───────────────────────────────────────────────────────
 *
 * Continue saves the stage and moves on, so a reload or a closed tab resumes where the
 * trader left off. Back is a link to the stage before; nothing saved is lost by going back,
 * and what was typed on this stage but not yet saved is the only thing a reload forgets.
 *
 * ─── The coach ────────────────────────────────────────────────────────────────────
 *
 * After the choose screen the coach is a small portrait and a name, and one written line per
 * stage in their voice. Every line is fixed text from the catalogue, chosen by what the
 * trader picks. None of it reads anything about their trading.
 */
export function CoachSetup({
  stage,
  coachId,
  profile,
  defaultName,
  editing,
}: {
  stage: SetupStage;
  coachId: CoachId;
  profile: CoachProfile;
  /** First name from the account, offered until the trader has said what they prefer. */
  defaultName: string;
  /** Changing an answered brief: Save returns to it, and Back cancels. */
  editing: boolean;
}) {
  const coach = coachById(coachId)!;
  const [state, formAction, pending] = useActionState<StageFormState, FormData>(saveStageAction, { errors: {} });

  /* The stage's answers, live, so the brief and Continue follow every change. */
  const [preferredName, setPreferredName] = useState(profile.preferredName ?? defaultName);
  const [experience, setExperience] = useState(profile.experience);
  const [goal, setGoal] = useState(profile.goal);
  const [focus, setFocus] = useState<FocusId[]>(profile.focus);
  const [lastFocus, setLastFocus] = useState<FocusId | null>(null);
  const [style, setStyle] = useState(profile.style);
  const [rhythm, setRhythm] = useState(profile.rhythm);
  const [note, setNote] = useState(profile.note ?? "");
  const [noteOpen, setNoteOpen] = useState(profile.note !== null);

  const live: CoachProfile = {
    ...profile,
    preferredName: readPreferredName(preferredName),
    experience,
    goal,
    focus,
    style,
    rhythm,
    note: note.trim() ? note.trim() : null,
  };
  const ready = stageComplete(live, stage) && [...note].length <= NOTE_MAX;
  const answeredBefore = stageComplete(profile, stage);

  /* After moving between stages, put the reader at the new question rather than nowhere. */
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (document.activeElement === document.body || document.activeElement === null) heading.current?.focus({ preventScroll: true });
  }, [stage]);

  const order = SETUP_STAGES.map((s) => s.id);
  const index = order.indexOf(stage);
  const backHref = editing ? "/app/ai-coach/brief" : index === 0 ? "/app/ai-coach/choose" : `/app/ai-coach/setup?stage=${order[index - 1]}`;
  /* Which face of the brief Cancel leads to, by the brief's own rule for the profile this screen was drawn with. */
  const cancelling = editing ? briefDestination(profile) : null;
  const cancelsTo = cancelling && "presentation" in cancelling ? cancelling.presentation : null;
  const filled = briefClauses(live).filter((clause) => clause.text !== null && clause.key !== "note").length;

  const missing =
    stage === "you"
      ? !readPreferredName(preferredName)
        ? "Add what your coach should call you."
        : !experience
          ? "Choose how long you've been trading."
          : !goal
            ? "Choose what would make this a good year."
            : null
      : stage === "focus"
        ? focus.length === 0
          ? "Choose at least one area."
          : null
        : !style
          ? "Choose how you'd like to be coached."
          : !rhythm
            ? "Choose when you'd like to hear from your coach."
            : null;

  return (
    <div className="mx-auto w-full max-w-[75rem] pt-6 lg:pt-10">
      {/* ── who, and where ───────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <CoachPortrait coach={coach} size={44} className="ease-out-soft transition-[opacity,scale] duration-500 motion-safe:starting:scale-90 starting:opacity-0" />
          <div className="min-w-0">
            <p className="text-body leading-tight font-semibold">{coach.displayName}</p>
            <p className="text-faint hidden text-small leading-tight sm:block">Your Vertsai Coach</p>
          </div>
        </div>
        <nav aria-label="Setup progress">
          <ol className="flex items-center gap-1 text-small sm:gap-2">
            {SETUP_STAGES.map((item, i) => {
              const done = stageComplete(profile, item.id);
              const here = item.id === stage;
              return (
                <li key={item.id} className="flex items-center gap-1 sm:gap-2">
                  {i > 0 ? <span aria-hidden="true" className="bg-line-strong h-px w-3 sm:w-6" /> : null}
                  <span
                    aria-current={here ? "step" : undefined}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-2 py-1 sm:px-2.5",
                      here ? cn("bg-accent/[0.10] font-medium", ACCENT_TEXT) : done ? "text-muted" : "text-faint",
                    )}
                  >
                    {done && !here ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /> : null}
                    {item.label}
                    {done && !here ? <span className="sr-only"> (answered)</span> : null}
                  </span>
                </li>
              );
            })}
          </ol>
        </nav>
      </header>

      {/* ── the brief, folded, where there is no room beside the questions ─────── */}
      <details className="border-line-strong bg-surface group mt-6 rounded-2xl border lg:hidden">
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-small [&::-webkit-details-marker]:hidden">
          <span>
            <span className="font-medium">Your brief</span>
            <span className="text-faint"> · {filled} of 7</span>
          </span>
          <ChevronDown className="text-muted size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="px-4 pt-1 pb-4">
          <CoachBriefSheet profile={live} mode="live" current={stage} />
        </div>
      </details>

      <div className="mt-8 grid gap-10 lg:mt-12 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] xl:gap-20">
        <form action={formAction} noValidate className="min-w-0">
          <input type="hidden" name="stage" value={stage} />

          <h1
            ref={heading}
            tabIndex={-1}
            className="text-[clamp(1.75rem,2.6vw+0.6rem,2.75rem)] leading-[1.08] font-semibold tracking-[-0.03em] focus:outline-none"
          >
            {stage === "you" ? (
              editing ? (
                "About you"
              ) : (
                <>
                  Meet <span className={ACCENT_TEXT}>{coach.displayName}</span>, your Vertsai Coach.
                </>
              )
            ) : stage === "focus" ? (
              "What would you like help with?"
            ) : (
              "How should we work together?"
            )}
          </h1>
          <p className="font-hand text-muted mt-3 text-[1.625rem] leading-[1.2]">
            {stage === "focus" && lastFocus ? coach.lines.onFocus[lastFocus] : coach.lines[stage]}
          </p>
          {/* Announced quietly as it changes, so a screen reader hears the coach's reply too. */}
          <p className="sr-only" aria-live="polite">
            {stage === "focus" && lastFocus ? coach.lines.onFocus[lastFocus] : ""}
          </p>

          <div className="mt-10 space-y-10">
            {stage === "you" ? (
              <>
                <Question label="What should I call you?" hint="Only how your coach addresses you." error={state.errors.preferredName} htmlFor="coach-name">
                  <input
                    id="coach-name"
                    name="preferredName"
                    value={preferredName}
                    onChange={(event) => setPreferredName(event.target.value)}
                    maxLength={NAME_MAX}
                    autoComplete="given-name"
                    aria-invalid={state.errors.preferredName ? true : undefined}
                    aria-describedby="coach-name-hint coach-name-error"
                    className="border-line-strong bg-surface focus-visible:border-accent focus-visible:ring-accent/40 h-12 w-full max-w-[24rem] rounded-xl border px-4 text-body transition-colors focus-visible:ring-2 focus-visible:outline-none caret-accent"
                  />
                </Question>

                <Reveal show={answeredBefore || readPreferredName(preferredName) !== null}>
                  <Choices legend="How long have you been trading?" error={state.errors.experience}>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {EXPERIENCES.map((option) => (
                        <OptionRow
                          key={option.id}
                          name="experience"
                          value={option.id}
                          checked={experience === option.id}
                          onChange={() => setExperience(option.id)}
                          label={option.label}
                          hint={option.hint}
                        />
                      ))}
                    </div>
                  </Choices>
                </Reveal>

                <Reveal show={answeredBefore || experience !== null}>
                  <Choices legend="What would make this a good year?" error={state.errors.goal}>
                    <div className="grid gap-2.5 sm:grid-cols-2">
                      {GOALS.map((option) => (
                        <OptionRow
                          key={option.id}
                          name="goal"
                          value={option.id}
                          checked={goal === option.id}
                          onChange={() => setGoal(option.id)}
                          label={option.label}
                        />
                      ))}
                    </div>
                  </Choices>
                </Reveal>
              </>
            ) : null}

            {stage === "focus" ? (
              <Choices
                legend={`Choose up to ${MAX_FOCUS}`}
                legendVisuallyHidden
                error={state.errors.focus}
                describedBy="coach-focus-count"
              >
                <div className="flex flex-wrap gap-2.5">
                  {FOCUS_AREAS.map((area) => {
                    const checked = focus.includes(area.id);
                    const full = !checked && focus.length >= MAX_FOCUS;
                    return (
                      <label
                        key={area.id}
                        className={cn(
                          "ease-out-soft inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-body transition-[background-color,border-color,opacity] duration-150",
                          checked
                            ? "border-accent bg-accent/[0.12] font-medium"
                            : "border-line-strong hover:bg-surface-raised",
                          full && "cursor-not-allowed opacity-45 hover:bg-transparent",
                          "has-focus-visible:ring-accent/60 has-focus-visible:ring-2",
                        )}
                      >
                        <input
                          type="checkbox"
                          name="focus"
                          value={area.id}
                          checked={checked}
                          disabled={full}
                          onChange={() => {
                            setFocus((current) => (current.includes(area.id) ? current.filter((id) => id !== area.id) : [...current, area.id]));
                            setLastFocus(checked ? null : area.id);
                          }}
                          className="sr-only"
                        />
                        {checked ? <Check className={cn("size-4", ACCENT_TEXT)} strokeWidth={2.5} aria-hidden="true" /> : null}
                        {area.label}
                      </label>
                    );
                  })}
                </div>
                <p id="coach-focus-count" className="text-faint mt-4 text-small" aria-live="polite">
                  {focus.length} of {MAX_FOCUS} chosen{focus.length >= MAX_FOCUS ? ". Deselect one to choose another." : "."}
                </p>
                <p className="text-muted mt-8 max-w-[34rem] text-small">
                  Specific habits and your progress live in{" "}
                  <Link href="/app/development" className="text-text underline underline-offset-4">
                    Development
                  </Link>
                  . This is the broad picture: where you&rsquo;d like your coach to start.
                </p>
              </Choices>
            ) : null}

            {stage === "rhythm" ? (
              <>
                <Choices legend="How should your coach speak to you?" error={state.errors.style}>
                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {STYLES.map((option) => (
                      <OptionRow
                        key={option.id}
                        name="style"
                        value={option.id}
                        checked={style === option.id}
                        onChange={() => setStyle(option.id)}
                        label={option.label}
                        hint={option.hint}
                      />
                    ))}
                  </div>
                  {style ? (
                    <figure className="border-line-strong mt-4 rounded-xl border border-dashed px-4 py-3.5">
                      <figcaption className="label text-faint">For example</figcaption>
                      <blockquote className="text-muted mt-1.5 text-small leading-relaxed">
                        &ldquo;{STYLES.find((s) => s.id === style)!.example}&rdquo;
                      </blockquote>
                    </figure>
                  ) : null}
                </Choices>

                <Reveal show={answeredBefore || style !== null}>
                  <Choices
                    legend="When would you like to hear from your coach?"
                    hint="Check-ins begin when coaching sessions open. This sets how you'd like them."
                    error={state.errors.rhythm}
                  >
                    <div className="flex flex-wrap gap-2.5">
                      {RHYTHMS.map((option) => (
                        <label
                          key={option.id}
                          className={cn(
                            "ease-out-soft inline-flex h-11 cursor-pointer items-center gap-2 rounded-full border px-4 text-body transition-colors duration-150",
                            rhythm === option.id ? "border-accent bg-accent/[0.12] font-medium" : "border-line-strong hover:bg-surface-raised",
                            "has-focus-visible:ring-accent/60 has-focus-visible:ring-2",
                          )}
                        >
                          <input
                            type="radio"
                            name="rhythm"
                            value={option.id}
                            checked={rhythm === option.id}
                            onChange={() => setRhythm(option.id)}
                            className="sr-only"
                          />
                          {rhythm === option.id ? <Check className={cn("size-4", ACCENT_TEXT)} strokeWidth={2.5} aria-hidden="true" /> : null}
                          {option.label}
                        </label>
                      ))}
                    </div>
                  </Choices>
                </Reveal>

                <Reveal show={answeredBefore || rhythm !== null}>
                  {noteOpen ? (
                    <Question
                      label="Anything your coach should know?"
                      hint="Optional. In your own words: what you're working through, or what to keep in mind."
                      error={state.errors.note}
                      htmlFor="coach-note"
                    >
                      <textarea
                        id="coach-note"
                        name="note"
                        rows={4}
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        maxLength={NOTE_MAX}
                        aria-describedby="coach-note-hint coach-note-count coach-note-error"
                        className="border-line-strong bg-surface focus-visible:border-accent focus-visible:ring-accent/40 block w-full resize-y rounded-xl border px-4 py-3 text-body leading-relaxed transition-colors focus-visible:ring-2 focus-visible:outline-none caret-accent"
                      />
                      <p
                        id="coach-note-count"
                        className={cn("mt-2 text-right text-small tabular-nums", [...note].length >= NOTE_MAX - 50 ? "text-muted" : "text-faint")}
                        aria-live={[...note].length >= NOTE_MAX - 50 ? "polite" : "off"}
                      >
                        {[...note].length} / {NOTE_MAX}
                      </p>
                    </Question>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setNoteOpen(true)}
                      className={cn("focus-visible:ring-accent/60 -mx-1 rounded-md px-1 py-1 text-body font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none", ACCENT_TEXT)}
                    >
                      Add a note for your coach
                    </button>
                  )}
                </Reveal>
              </>
            ) : null}
          </div>

          {/*
           * The actions. On a phone they stay at the foot of the screen while the questions
           * scroll, as a slim bar on the page's own ground, and come to rest at the end of the
           * form. The space they occupy is the form's own, so they never cover a question.
           */}
          <div className="bg-bg/95 border-line sticky bottom-0 z-10 -mx-5 mt-12 border-t px-5 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pt-0 sm:pb-0 sm:backdrop-blur-none">
            {state.failed ? (
              <p role="alert" className="text-error mb-3 text-small">
                {state.failed}
              </p>
            ) : null}
            <div className="flex items-center justify-between gap-4">
              <Link
                href={backHref}
                /* Cancelling an edit returns to the brief, which shows what this profile shows: confirmed, or the end of setup. */
                onClick={cancelsTo ? briefEntryClick(cancelsTo) : undefined}
                className="text-muted hover:text-text focus-visible:ring-accent/60 -ml-2 inline-flex h-11 items-center gap-2 rounded-full px-2 text-body transition-colors focus-visible:ring-2 focus-visible:outline-none"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                {editing ? "Cancel" : "Back"}
              </Link>
              <div className="flex items-center gap-4">
                {missing && !pending ? <p className="text-faint hidden text-small md:block">{missing}</p> : null}
                <button
                  type="submit"
                  disabled={!ready || pending}
                  aria-describedby={missing ? "coach-missing" : undefined}
                  className={cn(
                    "ease-out-soft inline-flex h-12 min-w-[9.5rem] items-center justify-center gap-2 rounded-full px-7 text-body font-semibold transition-[opacity,background-color] duration-150",
                    ready && !pending
                      ? "from-accent to-accent-deep text-on-accent hover:from-accent-light hover:to-accent bg-linear-to-r active:translate-y-px"
                      : "bg-surface-raised text-faint cursor-not-allowed",
                  )}
                >
                  {pending ? "Saving…" : editing ? "Save" : stage === "rhythm" ? "See your brief" : "Continue"}
                  {!pending && !editing ? <ArrowRight className="size-[18px]" strokeWidth={2.25} aria-hidden="true" /> : null}
                </button>
              </div>
            </div>
            {missing ? (
              <p id="coach-missing" className="sr-only">
                {missing}
              </p>
            ) : null}
          </div>
        </form>

        {/* ── the brief, beside the questions ─────────────────────────────────── */}
        <aside aria-label="Your coaching brief so far" className="hidden lg:block">
          <div className="border-line-strong bg-surface sticky top-8 rounded-3xl border p-7 shadow-[0_28px_70px_-40px_rgba(7,29,39,0.28)] xl:p-9">
            <div className="flex items-center justify-between gap-4">
              <h2 className="text-body font-semibold">Your coaching brief</h2>
              <span className="text-faint text-small tabular-nums">{filled} of 7</span>
            </div>
            <CoachBriefSheet profile={live} mode="live" current={stage} className="mt-6" />
          </div>
        </aside>
      </div>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────── questions ───── */

function Question({
  label,
  hint,
  error,
  htmlFor,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  htmlFor: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="block text-[1.0625rem] font-medium">
        {label}
      </label>
      {hint ? (
        <p id={`${htmlFor}-hint`} className="text-faint mt-1 text-small">
          {hint}
        </p>
      ) : null}
      <div className="mt-3">{children}</div>
      <p id={`${htmlFor}-error`} className="text-error mt-2 text-small empty:hidden">
        {error ?? ""}
      </p>
    </div>
  );
}

function Choices({
  legend,
  legendVisuallyHidden = false,
  hint,
  error,
  describedBy,
  children,
}: {
  legend: string;
  legendVisuallyHidden?: boolean;
  hint?: string;
  error?: string;
  describedBy?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset className="min-w-0 border-0 p-0" aria-describedby={describedBy}>
      <legend className={cn("text-[1.0625rem] font-medium", legendVisuallyHidden && "sr-only")}>{legend}</legend>
      {hint ? <p className="text-faint mt-1 text-small">{hint}</p> : null}
      <div className={cn(!legendVisuallyHidden && "mt-3")}>{children}</div>
      {error ? (
        <p role="alert" className="text-error mt-2 text-small">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}

function OptionRow({
  name,
  value,
  checked,
  onChange,
  label,
  hint,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  label: string;
  hint?: string;
}) {
  return (
    <label
      className={cn(
        "ease-out-soft flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border px-4 py-3 transition-[background-color,border-color] duration-150",
        checked ? "border-accent bg-accent/[0.08]" : "border-line-strong hover:bg-surface-raised",
        "has-focus-visible:ring-accent/60 has-focus-visible:ring-2",
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onChange} className="sr-only" />
      <span
        aria-hidden="true"
        className={cn(
          "grid size-[18px] shrink-0 place-items-center rounded-full border transition-colors",
          checked ? "border-accent bg-accent" : "border-line-strong",
        )}
      >
        {checked ? <span className="bg-on-accent size-1.5 rounded-full" /> : null}
      </span>
      <span className="min-w-0">
        <span className="block text-body leading-snug font-medium">{label}</span>
        {hint ? <span className="text-faint block text-small leading-snug">{hint}</span> : null}
      </span>
    </label>
  );
}

/** A question that appears once the one before it is answered. */
function Reveal({ show, children }: { show: boolean; children: React.ReactNode }) {
  if (!show) return null;
  return <div className="ease-out-soft transition-[opacity,translate] duration-500 motion-safe:starting:translate-y-2 starting:opacity-0">{children}</div>;
}
