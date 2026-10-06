"use client";

import { Check, Plus, X } from "lucide-react";
import { useActionState, useEffect, useId, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

import { addCommitmentAction, settleCommitmentAction, type CommitmentState } from "@/app/app/ai-coach/conversation-actions";
import { cn } from "@/lib/cn";
import { ACTIVE_COMMITMENTS_MAX, COMMITMENT_MAX, type Commitment } from "@/lib/coach-room";

const INITIAL: CommitmentState = { error: null, saved: 0 };

/**
 * What the trader has agreed with their coach, in their own words, and the way to agree
 * something new. Three at most; each is kept or let go, and the coach is shown the ones
 * still standing in every conversation.
 */
export function Commitments({
  commitments,
  coachName,
  conversationId,
  compact,
}: {
  commitments: readonly Pick<Commitment, "id" | "text">[];
  coachName: string;
  conversationId?: string;
  compact?: boolean;
}) {
  const [adding, setAdding] = useState(false);
  const full = commitments.length >= ACTIVE_COMMITMENTS_MAX;

  return (
    <div>
      {commitments.length ? (
        <ul className="grid gap-2">
          {commitments.map((c) => (
            <CommitmentItem key={c.id} commitment={c} compact={compact} />
          ))}
        </ul>
      ) : (
        <p className="text-muted text-small leading-relaxed">
          Nothing yet. When a conversation lands on something you want to hold yourself to, keep it here and {coachName} will
          hold you to it too.
        </p>
      )}
      {adding ? (
        <AddCommitment conversationId={conversationId} onDone={() => setAdding(false)} compact={compact} />
      ) : full ? (
        <p className="text-faint mt-3 text-small">Three at a time. Mark one kept or let one go to add another.</p>
      ) : (
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="text-muted hover:text-text focus-visible:ring-accent/60 -mx-2 mt-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none"
        >
          <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
          Add a commitment
        </button>
      )}
    </div>
  );
}

function CommitmentItem({ commitment, compact }: { commitment: Pick<Commitment, "id" | "text">; compact?: boolean }) {
  /* Settled the moment it is chosen: it steps back at once, and leaves when the server agrees. */
  const [settling, setSettling] = useState(false);
  return (
    <li
      className={cn(
        "border-line bg-surface/60 group flex items-start gap-3 rounded-xl border transition-opacity duration-150",
        compact ? "px-3 py-2.5" : "px-3.5 py-3",
        settling && "pointer-events-none opacity-40",
      )}
    >
      <p className={cn("min-w-0 flex-1 text-small", compact ? "leading-snug" : "leading-relaxed")}>{commitment.text}</p>
      <form action={settleCommitmentAction} onSubmit={() => setSettling(true)} className="-my-1 -mr-1.5 flex shrink-0 gap-0.5">
        <input type="hidden" name="commitmentId" value={commitment.id} />
        <SettleButton status="kept" label="Kept it" icon={<Check className="size-4" strokeWidth={2} aria-hidden="true" />} />
        <SettleButton status="released" label="Let it go" icon={<X className="size-4" strokeWidth={2} aria-hidden="true" />} />
      </form>
    </li>
  );
}

function SettleButton({ status, label, icon }: { status: "kept" | "released"; label: string; icon: React.ReactNode }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      name="status"
      value={status}
      disabled={pending}
      title={label}
      className={cn(
        "text-faint focus-visible:ring-accent/60 inline-flex size-8 items-center justify-center rounded-full transition-[background-color,color,transform] duration-150 focus-visible:ring-2 focus-visible:outline-none active:scale-[0.92]",
        status === "kept" ? "hover:text-accent hover:bg-accent/10" : "hover:text-text hover:bg-surface-raised",
      )}
    >
      {icon}
      <span className="sr-only">{label}</span>
    </button>
  );
}

function AddCommitment({ conversationId, onDone, compact }: { conversationId?: string; onDone: () => void; compact?: boolean }) {
  const [state, action, pending] = useActionState(addCommitmentAction, INITIAL);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const seen = useRef(state.saved);
  /* The same list can be drawn twice on one page (beside a conversation, and folded above it). */
  const inputId = useId();

  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (state.saved !== seen.current) {
      seen.current = state.saved;
      onDone();
    }
  }, [state.saved, onDone]);

  return (
    <form action={action} className="mt-3">
      {conversationId ? <input type="hidden" name="conversationId" value={conversationId} /> : null}
      <label htmlFor={inputId} className="sr-only">
        What you&apos;re committing to
      </label>
      <div className={cn("flex gap-2", compact && "flex-col")}>
        <input
          ref={input}
          id={inputId}
          name="text"
          value={text}
          maxLength={COMMITMENT_MAX + 20}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => event.key === "Escape" && onDone()}
          placeholder="e.g. No trades in the first 15 minutes"
          className="border-line-strong bg-surface placeholder:text-faint focus:border-accent/50 focus:ring-accent/15 h-10 min-w-0 flex-1 rounded-full border px-4 text-small outline-none transition-[border-color,box-shadow] focus:ring-4"
        />
        <div className="flex gap-2">
          <button
            type="submit"
            disabled={pending || !text.trim()}
            className="bg-accent text-on-accent focus-visible:ring-accent/60 disabled:bg-surface-raised disabled:text-faint h-10 flex-1 rounded-full px-4 text-small font-medium transition-[background-color,color,transform] focus-visible:ring-2 focus-visible:outline-none active:scale-[0.98]"
          >
            {pending ? "Keeping…" : "Keep"}
          </button>
          <button
            type="button"
            onClick={onDone}
            className="text-muted hover:text-text focus-visible:ring-accent/60 h-10 rounded-full px-3 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            Cancel
          </button>
        </div>
      </div>
      {state.error && !pending ? <p className="text-error mt-2 text-small">{state.error}</p> : null}
    </form>
  );
}
