import { ChevronRight } from "lucide-react";
import { Suspense } from "react";

import { COACHES, type Coach } from "@/lib/coach";
import { getRequestConversations } from "@/lib/firestore/request-reads";

import { CoachBriefLink } from "../CoachBriefEntry";
import { CoachPortrait } from "../CoachPortrait";
import { ConversationList, ConversationListSkeleton, NewConversationLink } from "./ConversationList";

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
 *
 * ─── Whose face is at the head ─────────────────────────────────────────────────────
 *
 * The trader's own coach, except while a conversation is open: then the coach that
 * conversation was had with, so the rail never shows Theo beside a conversation with Nora.
 * The rail is part of the layout, which is rendered once and kept as the trader moves
 * between pages, so it cannot ask which conversation is open. Instead it carries a head for
 * each coach, and a conversation page marks itself with its coach
 * (`data-conversation-coach`); ROOM_IDENTITY shows the matching head. That is right in the
 * server's first HTML, follows every navigation, and costs no read.
 */
export function CoachRoom({ uid, coach, children }: { uid: string; coach: Coach; children: React.ReactNode }) {
  return (
    /*
     * The room runs to the window's edges: it takes back the shell's gutter on the left, so the rail
     * stands against the app's own sidebar as its second pane, and the shell's bottom padding, so the
     * rail, the context beside a conversation and the composer stay pinned at the end of the page
     * as everywhere else, rather than riding up with a band of nothing under them.
     */
    <div data-coach-room className="-mb-24 lg:-ml-10 lg:grid lg:grid-cols-[17.5rem_minmax(0,1fr)] lg:gap-x-10 xl:gap-x-12">
      <style>{ROOM_IDENTITY}</style>
      <aside
        aria-label="Your coach and conversations"
        className="border-line sticky top-0 hidden h-dvh flex-col border-r bg-[color-mix(in_oklab,var(--color-bg),var(--color-surface-raised)_70%)] pt-8 pr-3 pl-6 lg:flex"
      >
        {COACHES.map((c) => (
          <RailHead key={c.id} coach={c} current={c.id === coach.id} />
        ))}
        {/*
         * One column with one left edge: the coach's portrait, the new-conversation glyph and every
         * history glyph line up, and each row's own surface bleeds out to either side of it.
         */}
        <NewConversationLink className="-ml-3 mt-6" />
        <nav
          aria-label="Conversations"
          className="-ml-3 mt-6 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-10 [mask-image:linear-gradient(to_bottom,black_calc(100%-2.5rem),transparent)] [scrollbar-width:thin]"
        >
          <h2 className="label text-faint px-3 pb-2.5">Conversations</h2>
          <Suspense fallback={<ConversationListSkeleton />}>
            <RailConversations uid={uid} coach={coach} />
          </Suspense>
        </nav>
      </aside>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

async function RailConversations({ uid, coach }: { uid: string; coach: Coach }) {
  const conversations = await getRequestConversations(uid);
  return <ConversationList conversations={conversations} coachName={coach.displayName} currentCoachId={coach.id} />;
}

/*
 * Equal specificity throughout, so source order decides: the trader's own coach by default,
 * nobody's head once any conversation is open, then that conversation's coach.
 */
const ROOM_IDENTITY = [
  "[data-coach-room] [data-rail-coach]:not([data-current]) { display: none; }",
  "[data-coach-room]:has([data-conversation-coach]) [data-rail-coach] { display: none; }",
  ...COACHES.map((c) => `[data-coach-room]:has([data-conversation-coach="${c.id}"]) [data-rail-coach="${c.id}"] { display: flex; }`),
].join("\n");

function RailHead({ coach, current }: { coach: Coach; current: boolean }) {
  return (
    <div data-rail-coach={coach.id} data-current={current ? "" : undefined} className="flex items-center gap-3.5">
      <CoachPortrait coach={coach} size={48} />
      <div className="min-w-0">
        <p className="text-[1.0625rem] leading-tight font-semibold tracking-[-0.01em]">{coach.displayName}</p>
        <CoachBriefLink className="group text-muted hover:text-text focus-visible:ring-accent/60 -mx-1 mt-0.5 inline-flex items-center gap-0.5 rounded px-1 text-small leading-5 transition-colors focus-visible:ring-2 focus-visible:outline-none">
          Your brief
          <ChevronRight className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5" strokeWidth={2} aria-hidden="true" />
        </CoachBriefLink>
      </div>
    </div>
  );
}
