"use client";

import { CalendarDays, CalendarRange, CandlestickChart, Compass, MessageCircle, Sparkles, Sunrise, Target, type LucideIcon } from "lucide-react";
import { useSyncExternalStore } from "react";

import type { ConversationKind } from "@/lib/coach-room";

/** One glyph per kind of conversation, used wherever a conversation is listed or started. */
export const KIND_ICONS: Record<ConversationKind, LucideIcon> = {
  open: MessageCircle,
  trade: CandlestickChart,
  day: CalendarDays,
  week: CalendarRange,
  focus: Target,
  prepare: Sunrise,
  insight: Sparkles,
  development: Compass,
};

const subscribe = () => () => {};

/**
 * A moment, said the way the trader's own clock would say it: "14:02" today, "Yesterday",
 * "Thu 2 Oct" this year, "2 Oct 2025" before. The server cannot know the trader's timezone,
 * so it renders nothing and the browser fills it in after hydration, with no mismatch.
 */
export function LocalTime({
  iso,
  mode = "relative",
  prefix = "",
  className,
}: {
  iso: string;
  mode?: "relative" | "clock" | "full";
  /** Said before the time, and only once there is a time to say: ", " or " · ". */
  prefix?: string;
  className?: string;
}) {
  const text = useSyncExternalStore(
    subscribe,
    () => describe(iso, mode),
    () => "",
  );
  return (
    <time dateTime={iso} className={className}>
      {text ? `${prefix}${text}` : ""}
    </time>
  );
}

function describe(iso: string, mode: "relative" | "clock" | "full"): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const clock = at.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (mode === "clock") return clock;
  const now = new Date();
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(at)) / 86_400_000);
  const date = at.toLocaleDateString(undefined, {
    weekday: days < 7 ? "short" : undefined,
    day: "numeric",
    month: "short",
    year: at.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
  if (mode === "full") return days === 0 ? `Today, ${clock}` : days === 1 ? `Yesterday, ${clock}` : `${date}, ${clock}`;
  if (days === 0) return clock;
  if (days === 1) return "Yesterday";
  return date;
}
