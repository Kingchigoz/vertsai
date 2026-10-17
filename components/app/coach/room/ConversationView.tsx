"use client";

import Link from "next/link";
import { ArrowLeft, ChevronDown, Pin, RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";

import {
  deleteConversationAction,
  pinConversationAction,
  requestReplyAction,
  sendMessageAction,
  type ConversationResult,
  type ReplyProblem,
} from "@/app/app/ai-coach/conversation-actions";
import { cn } from "@/lib/cn";
import { COACH_CAP_COPY, dailyLimitTitle, trialRepliesLeftLabel } from "@/lib/coach-cap-copy";
import { coachAppCheckToken } from "@/lib/coach-app-check-client";
import { CONVERSATION_MAX_MESSAGES, KIND_LABELS, awaitingReply, type CoachMessage, type ConversationKind } from "@/lib/coach-room";

import { Composer } from "./Composer";
import { CoachSays, CoachThinking, ReplyNotice, TraderBubble } from "./Messages";
import { LocalTime } from "./parts";
import { ConversationsButton } from "./RoomMobileBar";

const MOBILE_CONTROL =
  "text-muted hover:text-text hover:bg-surface-raised focus-visible:ring-accent/60 inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-small transition-colors focus-visible:ring-2 focus-visible:outline-none";

/* MOBILE_CONTROL without its ink, which the pin sets itself: lit while pinned, at rest otherwise. */
const PIN_CONTROL =
  "hover:bg-surface-raised focus-visible:ring-accent/60 inline-flex h-10 items-center rounded-full px-2.5 transition-colors focus-visible:ring-2 focus-visible:outline-none";

/*
 * The room above a message, so each exchange reads as a group: a reply sits close to what it
 * answers, a second message from the same side closer still, and the trader's next message
 * opens a new exchange with more room.
 */
function spaceBefore(previous: CoachMessage["role"] | undefined, role: CoachMessage["role"]) {
  if (!previous) return undefined;
  if (previous === role) return "mt-3";
  return role === "coach" ? "mt-5" : "mt-10";
}

type Problem = ReplyProblem | "waiting";

/**
 * One conversation with the coach.
 *
 * The trader's words are stored the moment they send them; the coach's reply is written by
 * the language model on the server and stored before it is shown, so opening a conversation
 * again shows exactly what was said and asks the model nothing. When there is no reply, the
 * place it would be says why, and offers to ask again only when asking again could help.
 */
export function ConversationView({
  id,
  kind,
  title,
  createdAt,
  initialMessages,
  initialRetryOf,
  coachName,
  portrait,
  modelReady,
  pinned,
  trialRepliesLeft: initialTrialRepliesLeft = null,
  context,
  composerPlaceholder,
}: {
  id: string;
  kind: ConversationKind;
  title: string;
  createdAt: string;
  initialMessages: CoachMessage[];
  /** The reply attempt an "ask again" would retry, if there is one: a retry names it, and is good once. */
  initialRetryOf: string | null;
  coachName: string;
  portrait: React.ReactNode;
  modelReady: boolean;
  /** Whether the trader has pinned it to the head of their history. */
  pinned: boolean;
  /** COACH-CAP-001: replies a capped trial has left; null for everyone else, who see no counter. */
  trialRepliesLeft?: number | null;
  /** Vertsai's facts and what the trader has agreed: beside the thread from xl, folded above it below. */
  context: React.ReactNode;
  composerPlaceholder: string;
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [retryOf, setRetryOf] = useState(initialRetryOf);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  /* COACH-CAP-001 (Kai low): a capped trial with no replies left reopens on the trial notice, not "ask again". */
  const [problem, setProblem] = useState<Problem>(() =>
    awaitingReply(initialMessages) ? (initialTrialRepliesLeft === 0 ? "trial-limit" : modelReady ? "waiting" : "unconfigured") : null,
  );
  const [trialRepliesLeft, setTrialRepliesLeft] = useState(initialTrialRepliesLeft);
  const [retrying, startRetry] = useTransition();
  const [, startSend] = useTransition();
  /* What was already said when the page drew: only what arrives after it rises in. */
  const [seen] = useState(() => new Set(initialMessages.map((m) => m.id)));
  const end = useRef<HTMLDivElement>(null);

  /* The server's copy moves on (another window, a refresh after a send): take it when it is ahead. */
  const [served, setServed] = useState(initialMessages);
  if (served !== initialMessages) {
    setServed(initialMessages);
    if (!sending && initialMessages.length > messages.length) setMessages(initialMessages);
  }

  /* Open at the latest words, as any conversation does. */
  useLayoutEffect(() => {
    if (initialMessages.length > 2) end.current?.scrollIntoView({ block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function settle(result: ConversationResult) {
    if (result.ok) {
      setMessages(result.messages);
      setRetryOf(result.retryOf ?? null);
      setProblem(result.problem);
      if (typeof result.trialRepliesLeft === "number") setTrialRepliesLeft(result.trialRepliesLeft);
      setError(null);
    } else {
      if (result.messages) setMessages(result.messages);
      setError(result.error);
    }
  }

  function send() {
    const text = draft.trim();
    if (!text || sending) return;
    setSending(text);
    setDraft("");
    setError(null);
    setProblem(null);
    startSend(async () => {
      try {
        /* An intentional request that may generate a reply: the one place a token is minted for sending. */
        const result = await sendMessageAction(id, messages.length, text, await coachAppCheckToken());
        if (!result.ok && !result.messages) setDraft(text);
        settle(result);
      } catch {
        setDraft(text);
        setError("That didn't send. Your message is still in the box, so try again.");
      } finally {
        setSending(null);
      }
    });
  }

  function retry() {
    setProblem(null);
    startRetry(async () => {
      try {
        settle(await requestReplyAction(id, retryOf, await coachAppCheckToken()));
      } catch {
        setProblem("failed");
      }
    });
  }

  /* Bring the newest thing said, or the coach thinking, into view. */
  useEffect(() => {
    if (sending || retrying || messages.length > initialMessages.length) end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages.length, sending, retrying]);

  const thinking = (sending !== null && modelReady) || retrying;
  const full = messages.length >= CONVERSATION_MAX_MESSAGES;

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] min-w-0 flex-col lg:min-h-dvh">
      {/* ── header ─────────────────────────────────────────────────────────── */}
      {/* Sticky under the phone's bar; on a desktop it scrolls away with the thread and lays no band across the room. */}
      <header className="bg-bg/85 border-line sticky top-16 z-20 -mx-5 border-b px-5 py-3 backdrop-blur-md sm:-mx-10 sm:px-10 lg:static lg:mx-0 lg:bg-transparent lg:px-0 lg:pt-8 lg:pb-4 lg:backdrop-blur-none">
        {/* On a desktop the header shares the thread's column, so the title sits over the words it names. */}
        <div className="flex items-center gap-2 lg:mx-auto lg:max-w-[44rem]">
          <Link href="/app/ai-coach" className={cn(MOBILE_CONTROL, "-ml-3 px-2.5 lg:hidden")}>
            <ArrowLeft className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
            <span className="sr-only">Back to Coach</span>
          </Link>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[1.0625rem] leading-tight font-semibold tracking-[-0.01em] lg:text-[1.25rem]">{title}</h1>
            <p className="text-faint mt-0.5 truncate text-[0.75rem]">
              {KIND_LABELS[kind]} with {coachName}
              {/* On a phone the header shares its row with three controls: who it is with, not when, fits. */}
              <LocalTime iso={createdAt} mode="full" prefix=", " className="max-sm:hidden" />
            </p>
          </div>
          <ConversationsButton coachName={coachName} className={cn(MOBILE_CONTROL, "max-sm:[&>span]:sr-only lg:hidden")} />
          <PinConversation id={id} pinned={pinned} />
          <DeleteConversation id={id} />
        </div>
      </header>

      {/* ── what the coach is looking at, folded, below xl ─────────────────── */}
      <details className="group border-line bg-surface/60 mx-auto mt-5 w-full max-w-[44rem] rounded-2xl border min-[1400px]:hidden">
        <summary className="hover:bg-surface-raised/50 focus-visible:ring-accent/60 flex cursor-pointer list-none items-center gap-3 rounded-2xl px-4 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 flex-1 text-small">
            <span className="font-medium">What {coachName} is looking at</span>
          </span>
          <ChevronDown className="text-muted size-4 shrink-0 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="border-line border-t px-4 pt-4 pb-5">{context}</div>
      </details>

      {/* ── the conversation ───────────────────────────────────────────────── */}
      <ol className="mx-auto grid w-full max-w-[44rem] flex-1 content-start pt-8 pb-2" aria-label="Conversation">
        {messages.map((message, index) => {
          const fresh = !seen.has(message.id);
          const previous = messages[index - 1]?.role;
          const first = index === 0 || previous !== message.role;
          return (
            <li key={message.id} className={cn(spaceBefore(previous, message.role), fresh && message.role === "coach" && "coach-arrive")}>
              {message.role === "coach" ? (
                <CoachSays name={coachName} portrait={portrait} text={message.text} first={first} />
              ) : (
                <TraderBubble text={message.text} />
              )}
            </li>
          );
        })}
        {sending ? (
          <li className={spaceBefore(messages.at(-1)?.role, "trader")}>
            <TraderBubble text={sending} provisional />
          </li>
        ) : null}
        {thinking ? (
          <li className={cn(spaceBefore(sending ? "trader" : messages.at(-1)?.role, "coach"), "coach-arrive")}>
            <CoachThinking name={coachName} portrait={portrait} />
          </li>
        ) : problem ? (
          <li className={cn(spaceBefore(sending ? "trader" : messages.at(-1)?.role, "coach"), "coach-arrive")}>
            <Problem problem={problem} coachName={coachName} portrait={portrait} onRetry={retry} />
          </li>
        ) : null}
      </ol>

      {/* ── the composer, always at hand ───────────────────────────────────── */}
      <div className="from-bg sticky bottom-0 z-10 mx-auto w-full max-w-[44rem] bg-gradient-to-t from-50% to-transparent pt-10 pb-4 lg:pb-6">
        {full ? (
          <p className="text-muted border-line rounded-2xl border px-4 py-3 text-small">
            This conversation is full. <Link href="/app/ai-coach" className="text-text underline underline-offset-4">Start a new one</Link> to keep going.
          </p>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
          >
            {/* Once the coach is thinking, that is the one thing that shows waiting; the composer only rests until they reply. */}
            <Composer
              value={draft}
              onChange={setDraft}
              pending={sending !== null && !thinking}
              locked={thinking}
              followEnd
              label={`Message ${coachName}`}
              placeholder={composerPlaceholder}
            />
          </form>
        )}
        <div aria-live="polite" className="min-h-5 px-1 pt-2 text-small">
          {error ? <p className="text-error">{error}</p> : null}
          {!error && trialRepliesLeft !== null ? <p className="text-faint">{trialRepliesLeftLabel(trialRepliesLeft)}</p> : null}
        </div>
      </div>
      {/*
       * The end of the conversation is the end of the page, below the composer, not the last message:
       * brought into view, the newest words land above the composer rather than behind it.
       */}
      <div ref={end} aria-hidden="true" />
    </div>
  );
}

function Problem({ problem, coachName, portrait, onRetry }: { problem: Exclude<Problem, null>; coachName: string; portrait: React.ReactNode; onRetry: () => void }) {
  const again = (
    <button
      type="button"
      onClick={onRetry}
      className="border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 inline-flex h-9 items-center gap-2 rounded-full border px-4 text-small font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none active:scale-[0.98]"
    >
      <RotateCcw className="size-3.5" strokeWidth={2} aria-hidden="true" />
      Ask {coachName} to reply
    </button>
  );
  switch (problem) {
    case "unconfigured":
      return (
        <ReplyNotice
          portrait={portrait}
          title={`${coachName} can't reply yet`}
          detail={`Coach's AI connection isn't set up on this Vertsai yet. What you wrote is saved here, and you can ask ${coachName} to reply once it is.`}
        />
      );
    case "waiting":
      return <ReplyNotice portrait={portrait} title={`${coachName} hasn't replied to this yet`} action={again} />;
    case "limit":
      return <ReplyNotice portrait={portrait} title={dailyLimitTitle(coachName)} detail={COACH_CAP_COPY.dailyLimitDetail} />;
    case "trial-limit":
      return (
        <ReplyNotice
          portrait={portrait}
          title={COACH_CAP_COPY.limitReached}
          action={
            <Link
              href={COACH_CAP_COPY.buttonHref}
              className="border-line-strong hover:bg-surface-raised focus-visible:ring-accent/60 inline-flex h-9 items-center rounded-full border px-4 text-small font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none active:scale-[0.98]"
            >
              {COACH_CAP_COPY.button}
            </Link>
          }
        />
      );
    case "blocked":
      return <ReplyNotice portrait={portrait} title={`${coachName} couldn't answer that`} detail="Try putting it another way." action={again} />;
    case "full":
      return <ReplyNotice portrait={portrait} title="This conversation is full" detail="Start a new one to keep going." />;
    default:
      return (
        <ReplyNotice
          portrait={portrait}
          title={`${coachName} didn't reply`}
          detail="Something went wrong on the way. What you wrote is saved."
          action={again}
        />
      );
  }
}

/**
 * Pins the conversation to the head of the history, or lets it go. Drawn at once and confirmed
 * by the server; when the server refuses (three are pinned already), the pin goes back and a
 * short note under it says what to do, until the next press, Escape, or a few seconds pass.
 */
function PinConversation({ id, pinned: stored }: { id: string; pinned: boolean }) {
  const [pinned, setPinned] = useState(stored);
  const [note, setNote] = useState<string | null>(null);
  const [pending, startPin] = useTransition();

  /* The server's copy moves on (unpinned from the history beside it): take it. */
  const [served, setServed] = useState(stored);
  if (served !== stored) {
    setServed(stored);
    setPinned(stored);
  }

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(timer);
  }, [note]);

  function toggle() {
    if (pending) return;
    const next = !pinned;
    setPinned(next);
    setNote(null);
    startPin(async () => {
      try {
        const result = await pinConversationAction(id, next);
        if (!result.ok) {
          setPinned(!next);
          setNote(result.error);
        }
      } catch {
        setPinned(!next);
        setNote("That didn't save. Try again.");
      }
    });
  }

  return (
    <span className="relative" onKeyDown={(event) => event.key === "Escape" && setNote(null)}>
      <button
        type="button"
        onClick={toggle}
        aria-pressed={pinned}
        title={pinned ? "Unpin" : "Pin to the top of your conversations"}
        className={cn(PIN_CONTROL, pinned ? "text-accent in-[[data-theme=light]]:text-accent-deep" : "text-muted hover:text-text")}
      >
        <Pin className={cn("size-[18px] transition-transform duration-150", pinned && "rotate-45 fill-current")} strokeWidth={1.75} aria-hidden="true" />
        <span className="sr-only">Pin this conversation</span>
      </button>
      {note ? (
        <span
          role="status"
          className="border-line-strong bg-surface text-text absolute top-full right-0 z-30 mt-2 w-64 rounded-xl border px-3.5 py-2.5 text-small leading-snug shadow-[0_8px_20px_-12px_rgb(0_0_0/0.35)]"
        >
          {note}
        </span>
      ) : null}
    </span>
  );
}

function DeleteConversation({ id }: { id: string }) {
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className={cn(MOBILE_CONTROL, "-mr-2 px-2.5")}>
        <Trash2 className="size-[18px]" strokeWidth={1.75} aria-hidden="true" />
        <span className="sr-only">Delete this conversation</span>
      </button>
    );
  }
  return (
    <form action={deleteConversationAction} className="flex items-center gap-1" onKeyDown={(event) => event.key === "Escape" && setConfirming(false)}>
      <input type="hidden" name="conversationId" value={id} />
      <span className="text-muted hidden text-small sm:inline">Delete it?</span>
      <ConfirmDelete />
      <button type="button" autoFocus onClick={() => setConfirming(false)} className={MOBILE_CONTROL}>
        Keep
      </button>
    </form>
  );
}

function ConfirmDelete() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="text-error hover:bg-error/10 focus-visible:ring-error/50 inline-flex h-10 items-center rounded-full px-3 text-small font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none"
    >
      {pending ? "Deleting…" : "Delete"}
    </button>
  );
}
