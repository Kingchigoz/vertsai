"use client";

import { useRef, useState, useTransition } from "react";
import { BookOpen, Pencil, Plus } from "lucide-react";

import { DashPanel } from "@/components/app/DashPanel";
import { MAX_NOTE_LENGTH } from "@/lib/trading/trade-notes";

/**
 * The note on a trade, editable where it is read.
 *
 * A note is the one part of a trade a trader comes back to change: the trade itself
 * happened and is not up for revision, but what they made of it is. Sending them
 * through the whole edit form — account, market, fills, fees — to alter a sentence made
 * the sentence feel like the least important thing on the page.
 *
 * ─── It is still an ordinary trade edit ────────────────────────────────────────────
 *
 * Saving goes through the same updateTrade the full form uses, with the same
 * transaction, the same re-derivation from the same fills and the same revision bump.
 * This is a shortcut through the interface, not around the engine. Nothing here can
 * create a second trade: the action takes an existing trade's id and rebuilds its input
 * from what is stored.
 *
 * ─── What happens to what you typed ────────────────────────────────────────────────
 *
 * A failed save keeps the textarea open with the text still in it. Losing a reflection
 * because the network blinked is the one outcome worth engineering against here — so
 * the draft is only discarded once the server has confirmed it is saved, or the trader
 * cancels deliberately.
 */
export function TradeNoteCard({
  tradeId,
  note,
  saveNote,
}: {
  tradeId: string;
  /** The stored note, or null when there is none. */
  note: string | null;
  saveNote: (
    tradeId: string,
    note: string,
  ) => Promise<{ ok: true } | { ok: false; message: string; conflict?: boolean }>;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(note ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const open = () => {
    setDraft(note ?? "");
    setError(null);
    setEditing(true);
  };

  const cancel = () => {
    setEditing(false);
    setError(null);
    // The stored note is untouched; the discarded draft is simply forgotten.
    setDraft(note ?? "");
  };

  const save = () => {
    // A second click while the first save is in flight must not send a second write.
    if (pending) return;
    setError(null);

    startTransition(async () => {
      const result = await saveNote(tradeId, draft);
      if (result.ok) {
        setEditing(false);
        return;
      }
      // The textarea stays open, still holding what they wrote.
      setError(result.message);
    });
  };

  const cleared = note !== null && draft.trim() === "";

  return (
    <DashPanel
      icon={BookOpen}
      title="Notes"
      textSize="body"
      headerAction={
        editing ? null : (
          <button
            type="button"
            onClick={open}
            className="text-muted hover:text-accent inline-flex items-center gap-1.5 transition-colors duration-150"
          >
            {note === null ? (
              <Plus className="size-3.5 shrink-0" strokeWidth={2} aria-hidden="true" />
            ) : (
              <Pencil className="size-3.5 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            )}
            {note === null ? "Add note" : "Edit note"}
          </button>
        )
      }
    >
      {editing ? (
        <>
          <label htmlFor={`note-${tradeId}`} className="sr-only">
            Note for this trade
          </label>
          <textarea
            ref={textareaRef}
            id={`note-${tradeId}`}
            rows={6}
            autoFocus
            value={draft}
            maxLength={MAX_NOTE_LENGTH}
            disabled={pending}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") cancel();
              // The usual "submit without reaching for the mouse" chord.
              if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) save();
            }}
            placeholder="What you were thinking, what you saw, what you would do differently."
            className="bg-surface border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong w-full rounded-xl border px-4 py-3 text-body transition-colors duration-150 disabled:opacity-60"
          />

          {error ? (
            <p role="alert" className="text-error mt-3 text-small">
              {error}
            </p>
          ) : null}

          {cleared && !error ? (
            <p className="text-faint mt-3 text-small">
              Saving now removes the note from this trade.
            </p>
          ) : null}

          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={save}
              disabled={pending}
              className="bg-linear-to-r from-accent to-accent-deep text-bg hover:from-accent-light hover:to-accent rounded-full px-5 py-2 text-small font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Saving…" : cleared ? "Remove note" : "Save note"}
            </button>
            <button
              type="button"
              onClick={cancel}
              disabled={pending}
              className="text-muted hover:text-text text-small transition-colors duration-150 disabled:opacity-60"
            >
              Cancel
            </button>
          </div>
        </>
      ) : note ? (
        <p className="max-w-prose text-body whitespace-pre-wrap">{note}</p>
      ) : (
        <>
          <p className="text-[1.0625rem] leading-snug">No note yet.</p>
          <p className="text-muted mt-2.5 max-w-prose text-body">
            What the fills cannot record — what you were seeing, what you intended, and
            what you would do differently. This is the part Vertsai reads back to you
            later.
          </p>
        </>
      )}
    </DashPanel>
  );
}
