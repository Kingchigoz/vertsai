"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Pin, Plus } from "lucide-react";
import { useState, useTransition } from "react";

import { pinConversationAction } from "@/app/app/ai-coach/conversation-actions";

import { cn } from "@/lib/cn";
import { coachById, type CoachId } from "@/lib/coach";
import { KIND_LABELS, type ConversationSummary } from "@/lib/coach-room";

import { KIND_ICONS, LocalTime } from "./parts";

/*
 * A row of the rail. The open page is marked as a piece of paper lifted off the rail: the
 * surface, a hairline and a lit glyph, with the title only a step heavier. The app's own nav
 * beside it carries the loud selection; two equal ones would compete. Resting rows sit a
 * step below that nav, so the rail reads as the room's index and the nav as the app's.
 */
/* Focus rings are drawn inset: the history scrolls, and a scroller clips whatever reaches past its edges. */
const ROW =
  "group focus-visible:ring-accent/60 flex gap-3 rounded-xl px-3 transition-[background-color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none";
const ROW_CURRENT =
  "bg-surface-raised shadow-[inset_0_0_0_1px_var(--color-line)] in-[[data-theme=light]]:bg-surface in-[[data-theme=light]]:shadow-[inset_0_0_0_1px_var(--color-line-strong),0_1px_2px_rgb(1_13_38/0.04)]";
const ROW_REST = "hover:bg-text/[0.045]";

/**
 * The way back to a fresh conversation, at the head of the list it adds to. On the opening
 * itself it is the current page, and says so the way an open conversation does.
 */
export function NewConversationLink({ className }: { className?: string }) {
  const current = usePathname() === "/app/ai-coach";
  return (
    <Link
      href="/app/ai-coach"
      aria-current={current ? "page" : undefined}
      className={cn(ROW, "h-10 items-center text-small font-medium", current ? ROW_CURRENT : ROW_REST, className)}
    >
      <Plus className="text-accent in-[[data-theme=light]]:text-accent-deep size-4 shrink-0" strokeWidth={2} aria-hidden="true" />
      New conversation
    </Link>
  );
}

/**
 * The trader's conversations with their coach: the ones they pinned first, in the order they
 * pinned them, then everything else by newest activity. The history of coaching is this list:
 * each entry titled by what it was about, never a box per entry.
 *
 * A pinned row carries its own way to unpin, so making room for another pin never needs a
 * detour into the conversation. Unpinned, a row goes straight back to its place by activity,
 * ahead of the server's next list; if the server refuses, it returns to the pins and says why.
 */
export function ConversationList({
  conversations,
  coachName,
  currentCoachId,
  onNavigate,
}: {
  conversations: readonly ConversationSummary[];
  coachName: string;
  /** The trader's coach now. Given, a conversation had with another coach says who with. */
  currentCoachId?: CoachId;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  const [unpinned, setUnpinned] = useState<ReadonlySet<string>>(() => new Set());
  const [problem, setProblem] = useState<string | null>(null);
  const [, startUnpin] = useTransition();

  /* A fresh list from the server already has the truth: drop what was only drawn ahead of it. */
  const [served, setServed] = useState(conversations);
  if (served !== conversations) {
    setServed(conversations);
    setUnpinned(new Set());
  }

  if (conversations.length === 0) {
    return (
      <p className="text-faint px-3 py-2 text-small leading-relaxed">
        Your conversations with {coachName} will be kept here.
      </p>
    );
  }

  const pinned = conversations.filter((c) => c.pinnedAt !== null && !unpinned.has(c.id));
  const recent = conversations.filter((c) => !pinned.includes(c)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

  function unpin(id: string) {
    const restore = () =>
      setUnpinned((now) => {
        const next = new Set(now);
        next.delete(id);
        return next;
      });
    setProblem(null);
    setUnpinned((now) => new Set(now).add(id));
    startUnpin(async () => {
      try {
        const result = await pinConversationAction(id, false);
        if (!result.ok) {
          restore();
          setProblem(result.error);
        }
      } catch {
        restore();
        setProblem("That didn't save. Try again.");
      }
    });
  }

  const row = (c: ConversationSummary, isPinned: boolean) => {
    const href = `/app/ai-coach/conversations/${c.id}`;
    const active = pathname === href;
    const Icon = KIND_ICONS[c.kind];
    return (
      <li key={c.id} className="relative">
        <Link
          href={href}
          onClick={onNavigate}
          aria-current={active ? "page" : undefined}
          className={cn(ROW, "items-start py-2.5", isPinned && "pr-10", active ? ROW_CURRENT : ROW_REST)}
        >
          <Icon
            className={cn("mt-[3px] size-4 shrink-0", active ? "text-accent in-[[data-theme=light]]:text-accent-deep" : "text-faint group-hover:text-muted")}
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className={cn("block truncate text-small leading-snug", active ? "text-text font-medium" : "text-text/90 group-hover:text-text")}>{c.title}</span>
            <span className="text-faint mt-0.5 flex items-center gap-1 text-[0.75rem] leading-snug">
              {/*
               * What kind of conversation it was, which the glyph says too; or, for one had with someone
               * other than the trader's coach now, who it was with, which nothing else on the row says.
               */}
              <span className="truncate">
                {currentCoachId && c.coachId !== currentCoachId ? `With ${coachById(c.coachId)?.displayName ?? "another coach"}` : KIND_LABELS[c.kind]}
              </span>
              {/* The separator belongs to the time, so nothing dangles before the browser fills it in. */}
              <LocalTime iso={c.updatedAt} prefix="· " className="shrink-0 tabular-nums" />
            </span>
          </span>
        </Link>
        {isPinned ? (
          /* The pin itself is the way to unpin: a lit pin on the row, which lets go when pressed. */
          <button
            type="button"
            onClick={() => unpin(c.id)}
            title="Unpin"
            className="text-faint hover:text-text hover:bg-text/[0.06] focus-visible:ring-accent/60 absolute top-2 right-1.5 inline-flex size-8 items-center justify-center rounded-lg transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-inset focus-visible:outline-none"
          >
            <Pin className="size-3.5 rotate-45 fill-current" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">Unpin {c.title}</span>
          </button>
        ) : null}
      </li>
    );
  };

  /* One column, never wider than the rail: a long title ends in an ellipsis, not under the rail's edge. */
  const LIST = "grid grid-cols-[minmax(0,1fr)] gap-px";
  return (
    <div>
      {pinned.length ? (
        <ul aria-label="Pinned" className={LIST}>
          {pinned.map((c) => row(c, true))}
        </ul>
      ) : null}
      {pinned.length && recent.length ? <div aria-hidden="true" className="border-line mx-3 my-2 border-t" /> : null}
      {recent.length ? (
        <ul aria-label={pinned.length ? "Recent" : undefined} className={LIST}>
          {recent.map((c) => row(c, false))}
        </ul>
      ) : null}
      {problem ? (
        <p role="status" className="text-error px-3 pt-2 text-small leading-snug">
          {problem}
        </p>
      ) : null}
    </div>
  );
}

/** The list while it loads: rows of the same height, breathing, in an ink wash that shows on the rail and in the sheet alike. */
export function ConversationListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul aria-hidden="true" className="grid grid-cols-[minmax(0,1fr)] gap-px">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-start gap-3 px-3 py-2.5">
          <span className="bg-text/[0.07] mt-[3px] size-4 shrink-0 rounded motion-safe:animate-pulse" />
          <span className="min-w-0 flex-1">
            <span className="bg-text/[0.07] block h-[0.8rem] rounded motion-safe:animate-pulse" style={{ width: `${80 - i * 9}%` }} />
            <span className="bg-text/[0.07] mt-2 block h-[0.6rem] w-1/2 rounded motion-safe:animate-pulse" />
          </span>
        </li>
      ))}
    </ul>
  );
}
