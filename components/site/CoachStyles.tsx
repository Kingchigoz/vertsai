"use client";

import { useState } from "react";

import { CoachFace } from "@/components/site/CoachFace";
import { Window } from "@/components/site/Window";
import {
  COACHES,
  FOCUS_AREAS,
  MAX_FOCUS,
  RHYTHMS,
  STYLES,
  type CoachId,
  type FocusId,
  type RhythmId,
  type StyleId,
} from "@/lib/coach";

/**
 * The coach, set up the way a trader sets it up in the app: who coaches you, how they
 * talk, what to focus on, and when they check in. Every option and every line shown here
 * is the app's own (lib/coach.ts) — the style examples, each coach's tagline and the line
 * they say when you choose a focus — so the page cannot promise a voice the product does
 * not have.
 */
function Chips<T extends string>({
  label,
  options,
  isOn,
  onPick,
}: {
  label: string;
  options: ReadonlyArray<{ id: T; label: string }>;
  isOn: (id: T) => boolean;
  onPick: (id: T) => void;
}) {
  return (
    <div>
      <p className="s-faint text-[0.8125rem]">{label}</p>
      <div className="mt-2.5 flex flex-wrap gap-2" role="group" aria-label={label}>
        {options.map((o) => (
          <button key={o.id} type="button" className="s-chip" aria-pressed={isOn(o.id)} onClick={() => onPick(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function CoachStyles() {
  const [coachId, setCoachId] = useState<CoachId>("female");
  const [style, setStyle] = useState<StyleId>("direct");
  const [focus, setFocus] = useState<FocusId[]>(["patience"]);
  const [rhythm, setRhythm] = useState<RhythmId>("end-of-day");

  const coach = COACHES.find((c) => c.id === coachId)!;
  const styleDef = STYLES.find((s) => s.id === style)!;
  const latestFocus = focus[focus.length - 1];
  const rhythmDef = RHYTHMS.find((r) => r.id === rhythm)!;
  /* A preference the coach takes into account, said as one; not a promise of scheduled
     messages. */
  const CHECKS_IN: Record<RhythmId, string> = {
    "after-trade": "after each trade",
    "end-of-day": "at the end of each trading day",
    weekly: "once a week",
    "on-request": "only when you ask",
  };

  function toggleFocus(id: FocusId) {
    setFocus((current) => {
      if (current.includes(id)) return current.filter((f) => f !== id);
      const next = [...current, id];
      return next.length > MAX_FOCUS ? next.slice(next.length - MAX_FOCUS) : next;
    });
  }

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
      <div className="grid content-start gap-8 lg:col-span-6">
        <div>
          <p className="s-faint text-[0.8125rem]">Your coach</p>
          <div className="mt-2.5 grid gap-2 sm:grid-cols-2" role="group" aria-label="Your coach">
            {COACHES.map((c) => (
              <button
                key={c.id}
                type="button"
                aria-pressed={c.id === coachId}
                onClick={() => setCoachId(c.id)}
                className="s-cell flex items-center gap-3.5 text-left"
                data-on={c.id === coachId}
                data-good={c.id === coachId}
              >
                <CoachFace id={c.id} />
                <span>
                  <span className="block text-[1rem] font-medium text-[var(--s-text)]">{c.displayName}</span>
                  <span className="s-small block">{c.tagline}</span>
                </span>
              </button>
            ))}
          </div>
        </div>

        <Chips label="How they talk to you" options={STYLES} isOn={(id) => id === style} onPick={setStyle} />
        <Chips
          label={`What to focus on (up to ${MAX_FOCUS})`}
          options={FOCUS_AREAS}
          isOn={(id) => focus.includes(id)}
          onPick={toggleFocus}
        />
        <Chips label="When you want to hear from them" options={RHYTHMS} isOn={(id) => id === rhythm} onPick={setRhythm} />
      </div>

      <div className="lg:col-span-6">
        <div className="lg:sticky lg:top-28">
          <Window title={`Vertsai Coach / ${coach.displayName}`} tag="Example lines from the app">
            <div className="grid gap-4 p-5 lg:p-6" aria-live="polite">
              <div key={`${coachId}-${style}`} className="s-verdict flex gap-3">
                <CoachFace id={coachId} size={36} />
                <div className="s-bubble s-bubble--coach text-[0.9375rem] leading-relaxed">{styleDef.example}</div>
              </div>
              {latestFocus ? (
                <div key={`${coachId}-${latestFocus}`} className="s-verdict flex gap-3">
                  <span className="w-9 shrink-0" aria-hidden="true" />
                  <div className="s-bubble bg-[var(--s-raised)] text-[0.9375rem] leading-relaxed">
                    {coach.lines.onFocus[latestFocus]}
                  </div>
                </div>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2 border-t border-[var(--s-line)] pt-4 text-[0.8125rem]">
                <span>
                  <span className="s-faint">Style </span>
                  {styleDef.label}: {styleDef.hint.toLowerCase()}
                </span>
                <span>
                  <span className="s-faint">You prefer to hear from them </span>
                  {CHECKS_IN[rhythmDef.id]}
                </span>
              </div>
            </div>
          </Window>
          <p className="s-faint mt-4 text-[0.8125rem] leading-relaxed">
            The style changes how your coach speaks to you, never the evidence it works from.
          </p>
        </div>
      </div>
    </div>
  );
}
