"use client";

import { History } from "lucide-react";
import { useState, useTransition } from "react";

import { listConversationsAction } from "@/app/app/ai-coach/conversation-actions";
import type { ConversationSummary } from "@/lib/coach-room";

import { ConversationList, ConversationListSkeleton } from "./ConversationList";
import { Sheet } from "./Sheet";

/**
 * The phone's way into the history. The list is read when the sheet opens, not with every
 * page, so moving between conversations on a phone costs nothing extra.
 */
export function ConversationsButton({ coachName, className }: { coachName: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<ConversationSummary[] | null | "failed">(null);
  const [, startTransition] = useTransition();

  function show() {
    setOpen(true);
    setList(null);
    startTransition(async () => {
      /* Failing on the way is the sheet's own failed state, never the page's. */
      try {
        setList((await listConversationsAction()) ?? "failed");
      } catch {
        setList("failed");
      }
    });
  }

  return (
    <>
      <button type="button" onClick={show} className={className}>
        <History className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        <span>Conversations</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Conversations" description={`Everything you've talked through with ${coachName}.`}>
        {list === null ? (
          <ConversationListSkeleton />
        ) : list === "failed" ? (
          <p className="text-muted px-3 py-2 text-small">Your conversations couldn&apos;t be loaded. Close this and try again.</p>
        ) : (
          <ConversationList conversations={list} coachName={coachName} onNavigate={() => setOpen(false)} />
        )}
      </Sheet>
    </>
  );
}
