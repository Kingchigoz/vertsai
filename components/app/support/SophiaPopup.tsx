"use client";

import Link from "next/link";
import { Minus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { sophiaChatAction, type SophiaPopupChat, type SophiaPopupResult } from "@/app/app/support/actions";
import { SOPHIA_DAILY_LIMIT_REACHED, SOPHIA_HANDOFF_OFFER, SOPHIA_NAME, SOPHIA_POPUP_GREETING, SUPPORT_ISSUE_LIMIT_REACHED, TALK_TO_PERSON } from "@/lib/support/copy";

import { SophiaAskForm } from "./SophiaAskForm";
import { SophiaBadge } from "./SophiaBadge";
import { SophiaMessages } from "./SophiaMessages";

const INPUT_ID = "sophia-popup-question";

/**
 * SUP-UI-002: the compact chat. Questions go through SophiaAskForm (the one place that mints the
 * App Check token) with `variant="popup"`, so the server action answers exactly as it does for the
 * full page (same limits, KB path and handoff) but returns instead of redirecting. The history is
 * then read back with the read-only sophiaChatAction. No effect here sends anything.
 * King (same rule as CR-011): no email contact in the popup. "Talk to a person" is its only escalation.
 */
export function SophiaPopup({ open, onMinimize, onClose }: { open: boolean; onMinimize: () => void; onClose: () => void }) {
  const [chat, setChat] = useState<SophiaPopupChat | null>(null);
  const [returnedIssueId, setReturnedIssueId] = useState<string | null>(null);
  const [limited, setLimited] = useState(false);
  const [issueLimit, setIssueLimit] = useState(false);
  const [busy, setBusy] = useState(false);
  const history = useRef<HTMLDivElement>(null);

  /* A chat that has ended or become an issue takes no more questions; the next one starts fresh. */
  const live = chat && !chat.ended && !chat.issueId ? chat : null;
  const issueId = returnedIssueId ?? chat?.issueId ?? null;

  useEffect(() => {
    if (open && !issueId) document.getElementById(INPUT_ID)?.focus();
  }, [open, issueId, chat]);

  useEffect(() => {
    const el = history.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat, limited, issueLimit]);

  async function asked(result: SophiaPopupResult | void) {
    try {
      if (!result) return;
      setLimited(result.limited);
      setIssueLimit(result.issueLimit);
      setReturnedIssueId(result.issueId);
      if (result.chatId) setChat(await sophiaChatAction(result.chatId));
    } catch {
      /* The answer is saved on the server; the full page shows it if the read-back failed. */
    } finally {
      setBusy(false);
    }
  }

  const person = live ? `/app/support/person?chat=${encodeURIComponent(live.id)}` : "/app/support/person";

  return (
    <div
      id="sophia-popup"
      role="dialog"
      aria-modal="false"
      aria-labelledby="sophia-popup-title"
      hidden={!open}
      onKeyDown={(event) => {
        if (event.key === "Escape") onMinimize();
      }}
      className={`${open ? "flex" : "hidden"} bg-surface border-line-strong text-text fixed inset-x-0 bottom-0 z-50 max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl border border-b-0 shadow-xl sm:inset-x-auto sm:right-4 sm:bottom-20 sm:max-h-[min(600px,80dvh)] sm:w-[23rem] sm:rounded-2xl sm:border-b lg:bottom-[5.5rem]`}
    >
      <header className="border-line flex items-center gap-3 border-b px-4 py-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/team-sophia.webp" alt="" width={36} height={36} className="size-9 shrink-0 rounded-full object-cover object-[50%_18%]" />
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <h2 id="sophia-popup-title" className="text-[1.0625rem] font-semibold">
            {SOPHIA_NAME}
          </h2>
          <SophiaBadge />
        </div>
        <button type="button" onClick={onMinimize} aria-label="Minimize chat" className="text-muted hover:text-text focus-visible:outline-accent inline-flex size-8 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2">
          <Minus className="size-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={onClose} aria-label="Close chat" className="text-muted hover:text-text focus-visible:outline-accent inline-flex size-8 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2">
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      <div ref={history} className="flex min-h-40 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
        <p className="text-muted text-small">{SOPHIA_POPUP_GREETING}</p>
        {chat ? <SophiaMessages messages={chat.messages} /> : null}
        {limited ? (
          <div className="flex flex-col gap-2" data-sophia-limit="true">
            <p className="text-muted text-small">{SOPHIA_DAILY_LIMIT_REACHED}</p>
            <p className="text-small">
              {SOPHIA_HANDOFF_OFFER}{" "}
              <Link className="s-link" href={person}>
                {TALK_TO_PERSON}
              </Link>
            </p>
          </div>
        ) : null}
        {issueLimit ? (
          <p role="status" className="text-muted text-small" data-sophia-issue-limit="true">
            {SUPPORT_ISSUE_LIMIT_REACHED}
          </p>
        ) : null}
        {issueId ? (
          <p className="text-small">
            <Link className="s-link" href={`/app/support/issues/${encodeURIComponent(issueId)}`}>
              Open your issue
            </Link>
          </p>
        ) : null}
      </div>

      <div className="border-line flex flex-col gap-2 border-t px-4 pt-3 pb-3">
        {issueId ? (
          <button
            type="button"
            onClick={() => {
              setChat(null);
              setReturnedIssueId(null);
              setLimited(false);
              setIssueLimit(false);
            }}
            className="text-muted hover:text-text focus-visible:outline-accent cursor-pointer self-start text-small focus-visible:outline-2"
          >
            Ask something else
          </button>
        ) : (
          <SophiaAskForm variant="popup" inputId={INPUT_ID} chatId={live?.id ?? null} busy={busy} onAsking={() => setBusy(true)} onAsked={asked} onFailed={() => setBusy(false)} />
        )}
        <div className="text-faint flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[0.8125rem]">
          <Link className="s-link" href={person}>
            {TALK_TO_PERSON}
          </Link>
        </div>
      </div>
    </div>
  );
}
