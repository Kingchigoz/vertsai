"use client";

/*
 * The coach's note on today, in Home's Today panel (handoff 4ac). Drawn from what the page already
 * found: a stored note for exactly today's facts is shown at once; otherwise, on a day with trades,
 * the note is asked for once (writeDayNoteAction decides on the server whether it may be written)
 * and appears when it arrives. Home never waits for it, never asks twice in one visit, and shows
 * nothing at all when no note can be written (no coach chosen, the daily allowance spent, the model
 * unavailable, or a reply that failed Vertsai's checks).
 */

import { useEffect, useRef, useState } from "react";

import { writeDayNoteAction } from "@/app/app/(home)/day-note-actions";
import { insightsAppCheckToken } from "@/lib/insights/app-check-client";

export interface DayNoteView {
  coachName: string;
  /** The note for exactly today's facts, when already written. */
  text: string | null;
  /** What to ask for when there is none yet; null when it should not be asked for. */
  request: { accountId: string; day: string; version: string } | null;
}

export function DayNote({ note }: { note: DayNoteView }) {
  const [text, setText] = useState(note.text);
  const [waiting, setWaiting] = useState(!note.text && Boolean(note.request));
  const asked = useRef(false);

  useEffect(() => {
    if (note.text || !note.request || asked.current) return;
    asked.current = true;
    const { accountId, day, version } = note.request;
    let live = true;
    (async () => {
      const token = await insightsAppCheckToken();
      const result = await writeDayNoteAction(accountId, day, version, token).catch(() => null);
      if (!live) return;
      if (result?.ok) setText(result.text);
      setWaiting(false);
    })();
    return () => {
      live = false;
    };
  }, [note.text, note.request]);

  if (!text && !waiting) return null;
  return (
    <div className="border-line mt-6 border-t pt-5" aria-live="polite">
      <p className="text-muted text-small">{note.coachName} on your day</p>
      {text ? (
        <p className="dn-in text-text mt-2 text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{text}</p>
      ) : (
        <p className="text-faint mt-2 text-[0.875rem]">{note.coachName} is reading your day.</p>
      )}
      <style>{`.dn-in { animation: dn-in 320ms cubic-bezier(0.23,1,0.32,1) both; } @keyframes dn-in { from { opacity: 0; transform: translateY(4px); } } @media (prefers-reduced-motion: reduce) { .dn-in { animation: none; } }`}</style>
    </div>
  );
}
