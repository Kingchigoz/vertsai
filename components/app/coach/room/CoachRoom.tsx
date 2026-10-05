import Link from "next/link";
import { Plus } from "lucide-react";
import { Suspense } from "react";

import { cn } from "@/lib/cn";
import type { Coach } from "@/lib/coach";
import { getRequestConversations } from "@/lib/firestore/request-reads";

import { CoachBriefLink } from "../CoachBriefEntry";
import { CoachPortrait } from "../CoachPortrait";
import { ConversationList, ConversationListSkeleton } from "./ConversationList";

/**
 * Vertsai Coach, once set up: a room with the trader's coach in it.
 *
 * The rail is the room's one constant. The coach sits at its head, the way back to a fresh
 * conversation is under them, and the history of everything talked through runs below.
 * What changes is the space beside it: the opening, or a conversation.
 *
 * From `lg` the rail stands on the left and stays put while the room scrolls. On a phone
 * there is no rail: each screen carries its own small header, and the history opens as a
 * sheet (RoomMobileBar).
 */
export function CoachRoom({ uid, coach, children }: { uid: string; coach: Coach; children: React.ReactNode }) {
  return (
    <div className="lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-x-10 xl:gap-x-12">
      <aside aria-label={`${coach.displayName}, your coach`} className="border-line sticky top-0 hidden h-dvh flex-col border-r pt-8 pr-5 lg:flex">
        <RailHead coach={coach} />
        <Link href="/app/ai-coach" className={cn(NEW_BUTTON, "mt-6")}>
          <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
          New conversation
        </Link>
        <nav aria-label="Conversations" className="-ml-3 mt-6 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-8">
          <h2 className="label text-faint px-3 pb-3">Conversations</h2>
          <Suspense fallback={<ConversationListSkeleton />}>
            <RailConversations uid={uid} coachName={coach.displayName} />
          </Suspense>
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

async function RailConversations({ uid, coachName }: { uid: string; coachName: string }) {
  const conversations = await getRequestConversations(uid);
  return <ConversationList conversations={conversations} coachName={coachName} />;
}

function RailHead({ coach }: { coach: Coach }) {
  return (
    <div className="flex items-center gap-3">
      <CoachPortrait coach={coach} size={44} />
      <div className="min-w-0">
        <p className="text-body leading-tight font-semibold">{coach.displayName}</p>
        <CoachBriefLink className="text-muted hover:text-text focus-visible:ring-accent/60 -mx-1 rounded px-1 text-small underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none">
          Your brief
        </CoachBriefLink>
      </div>
    </div>
  );
}

const NEW_BUTTON =
  "border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 inline-flex h-10 items-center justify-center gap-2 rounded-full border px-4 text-small font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none active:scale-[0.98]";
