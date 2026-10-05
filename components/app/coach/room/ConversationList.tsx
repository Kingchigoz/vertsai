"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { cn } from "@/lib/cn";
import { KIND_LABELS, type ConversationSummary } from "@/lib/coach-room";

import { KIND_ICONS, LocalTime } from "./parts";

/**
 * The trader's conversations with their coach, newest activity first. The history of
 * coaching is this list: each entry titled by what it was about, never a box per entry.
 */
export function ConversationList({
  conversations,
  coachName,
  onNavigate,
}: {
  conversations: readonly ConversationSummary[];
  coachName: string;
  onNavigate?: () => void;
}) {
  const pathname = usePathname();
  if (conversations.length === 0) {
    return (
      <p className="text-faint px-3 py-2 text-small leading-relaxed">
        Your conversations with {coachName} will be kept here.
      </p>
    );
  }
  return (
    <ul className="grid gap-0.5">
      {conversations.map((c) => {
        const href = `/app/ai-coach/conversations/${c.id}`;
        const active = pathname === href;
        const Icon = KIND_ICONS[c.kind];
        return (
          <li key={c.id}>
            <Link
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              className={cn(
                "group focus-visible:ring-accent/60 flex items-start gap-3 rounded-xl px-3 py-2.5 transition-colors duration-150 focus-visible:ring-2 focus-visible:outline-none",
                active ? "bg-selected" : "hover:bg-surface-raised/70",
              )}
            >
              <Icon
                className={cn("mt-[3px] size-4 shrink-0", active ? "text-accent" : "text-faint group-hover:text-muted")}
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className={cn("block truncate text-small font-medium", active ? "text-text" : "text-text/90")}>{c.title}</span>
                <span className="text-faint mt-0.5 flex items-center gap-1.5 text-[0.75rem] leading-snug">
                  <span className="truncate">{KIND_LABELS[c.kind]}</span>
                  {/* The separator belongs to the time, so nothing dangles before the browser fills it in. */}
                  <LocalTime iso={c.updatedAt} prefix="· " className="shrink-0 tabular-nums" />
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** The list while it loads: rows of the same height, breathing. */
export function ConversationListSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <ul aria-hidden="true" className="grid gap-0.5">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="flex items-start gap-3 px-3 py-2.5">
          <span className="bg-surface-raised mt-[3px] size-4 shrink-0 rounded motion-safe:animate-pulse" />
          <span className="min-w-0 flex-1">
            <span className="bg-surface-raised block h-[0.8rem] rounded motion-safe:animate-pulse" style={{ width: `${80 - i * 9}%` }} />
            <span className="bg-surface-raised mt-2 block h-[0.6rem] w-1/2 rounded motion-safe:animate-pulse" />
          </span>
        </li>
      ))}
    </ul>
  );
}
