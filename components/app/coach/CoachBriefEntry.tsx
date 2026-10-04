"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import {
  BRIEF_ASIDE,
  BRIEF_CARD,
  BRIEF_GRID,
  BRIEF_HEADING,
  BRIEF_PAGE,
  BriefBackLink,
  BriefNote,
  BriefReturnLink,
  CONFIRMED_BRIEF_HEADING,
  ConfirmedBriefIntro,
  SIGNATURE_ROW,
  SIGNATURE_TEXT,
  SetupBriefHeading,
  SetupBriefIntro,
} from "@/components/app/coach/CoachBriefChrome";
import { cn } from "@/lib/cn";

import { briefLoadingFrame, markBriefEntry, settleBriefEntry, type BriefPresentation } from "./brief-entry";

/*
 * The coaching brief's loading screen, and the links that may tell it what is coming.
 *
 * The brief has two faces, chosen by the stored profile the page reads (app/app/ai-coach/brief/
 * brief-destination): at the end of setup it greets the trader ("Theo is ready.") and offers the
 * way in; once confirmed it is "Your coaching brief", under a row back to Coach. The two differ
 * from their first line — that row is 40px, and their headings and introductions differ — so a
 * loading screen that guesses draws one of them wrong.
 *
 * So it does not guess. Unless the link that led here knew which face is coming, it draws the
 * neutral frame: the brief's own column, with only its first line, the band both faces begin with,
 * saying that the brief is opening. A confirmed brief puts its row back to Coach exactly there;
 * the end of setup leaves that band as its top margin. Nothing beneath is drawn, because nothing
 * beneath sits in the same place for both — and so nothing moves when the page arrives.
 *
 * A link drawn from the profile and leading only into the brief marks which face it expects
 * (./brief-entry): the confirmed workspace and a confirmed brief's Cancel/Keep mark "completed";
 * Cancel/Keep of an answered but unconfirmed brief mark "setup". The loading screen then draws that
 * face's own frame, with only the trader's own words held. The mark chooses the frame and nothing
 * else: the page reads the profile and decides, and a mark that turns out wrong is replaced by the
 * page like any loading screen. The end of setup itself is a form whose action decides where it
 * leads, so it marks nothing, and its wait is the neutral frame.
 */

/** A click on a link into the brief: plain, it opens the brief in place and marks the face expected; modified, it opens it elsewhere and marks nothing. */
export function briefEntryClick(presentation: BriefPresentation) {
  return (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.button === 0 && !event.defaultPrevented && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
      markBriefEntry(presentation);
    }
  };
}

/** The confirmed workspace's links into the brief. The workspace is drawn only for a confirmed profile. */
export function CoachBriefLink({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <Link href="/app/ai-coach/brief" className={className} onClick={briefEntryClick("completed")}>
      {children}
    </Link>
  );
}

/** The brief page, arrived: the entry is over, whether or not its loading screen was ever drawn. */
export function BriefEntrySettled() {
  useEffect(() => settleBriefEntry(), []);
  return null;
}

/**
 * The brief's loading screen. The mark is read once, as it mounts — never on the server, where no
 * click has happened, so a reload draws the neutral frame and hydrates without a mismatch.
 */
export function CoachBriefLoading() {
  const [frame] = useState(() => briefLoadingFrame());
  useEffect(() => settleBriefEntry(), []);
  if (frame === "completed") return <CompletedBriefLoading />;
  if (frame === "setup") return <SetupBriefLoading />;
  return <NeutralBriefLoading />;
}

/**
 * Not known which face is coming: the brief's column and its first band, where a confirmed brief's
 * row back to Coach sits and where the end of setup has its top margin, saying the brief is opening.
 */
function NeutralBriefLoading() {
  return (
    <div data-route-loading="Coaching brief" className={BRIEF_PAGE}>
      <p role="status" aria-live="polite" className="text-muted -ml-2 inline-flex h-10 items-center gap-2 px-2 text-small">
        <span aria-hidden="true" className="bg-accent size-1.5 shrink-0 rounded-full motion-safe:animate-pulse" />
        Opening your coaching brief…
      </p>
    </div>
  );
}

const PLACEHOLDER = "bg-surface-raised rounded-md motion-safe:animate-pulse";

/** Where the coach's name goes, the width of a four-letter name (both coaches' names are four letters). */
function CoachName() {
  return <span aria-hidden="true" className={cn(PLACEHOLDER, "inline-block h-[0.72em] w-[2.2em] align-[-0.06em]")} />;
}

/**
 * Beside the card (lg and wider): the portrait's circle, the signature and its caption, the note
 * and, under it, `action` — the face's own way on. Narrower, this column sits under the card, where
 * its place depends on how long the trader's answers are, so it is not drawn: it arrives with them.
 */
function SignatureColumn({ action }: { action: React.ReactNode }) {
  return (
    <aside className={cn(BRIEF_ASIDE, "hidden lg:block")}>
      <div aria-hidden="true" className={SIGNATURE_ROW}>
        <span className="ring-line-strong bg-surface-raised inline-block size-[88px] shrink-0 rounded-full ring-1" />
        <div className={SIGNATURE_TEXT}>
          <span className={cn(PLACEHOLDER, "block h-[2.15625rem] w-56 max-w-full")} />
          <span className="mt-1.5 block h-4" />
          <p className="text-faint mt-1 text-small">
            <CoachName />, your Vertsai Coach
          </p>
        </div>
      </div>
      <BriefNote coach={<CoachName />} />
      {action}
    </aside>
  );
}

/** A confirmed brief before it is read: its row back, heading, introduction and card, with only what is the trader's held. */
function CompletedBriefLoading() {
  return (
    <div data-route-loading="Coaching brief" className={BRIEF_PAGE}>
      <span role="status" aria-live="polite" className="sr-only">
        Loading…
      </span>
      <BriefBackLink />
      <div className={BRIEF_GRID}>
        <div className="min-w-0">
          <h1 className={BRIEF_HEADING}>{CONFIRMED_BRIEF_HEADING}</h1>
          <ConfirmedBriefIntro coach={<CoachName />} />
          {/* The card's height is the answers' (460px for a typical brief at 1440); it only ever extends downward. */}
          <div aria-hidden="true" className={cn(BRIEF_CARD, "h-[26rem]")} />
        </div>
        <SignatureColumn action={<BriefReturnLink />} />
      </div>
    </div>
  );
}

/**
 * The end of setup before it is read: its greeting, introduction and card, with only what is the
 * trader's held. Its way in, Enter Vertsai Coach, confirms the brief, so here it is only the
 * button's shape: nothing is confirmed from a screen that has not shown the brief.
 */
function SetupBriefLoading() {
  return (
    <div data-route-loading="Coaching brief" className={BRIEF_PAGE}>
      <span role="status" aria-live="polite" className="sr-only">
        Loading…
      </span>
      <div className={BRIEF_GRID}>
        <div className="min-w-0">
          <h1 className={BRIEF_HEADING}>
            <SetupBriefHeading coach={<CoachName />} />
          </h1>
          <SetupBriefIntro />
          <div aria-hidden="true" className={cn(BRIEF_CARD, "h-[26rem]")} />
        </div>
        <SignatureColumn action={<span aria-hidden="true" className="bg-surface-raised mt-6 block h-12 w-full rounded-full motion-safe:animate-pulse" />} />
      </div>
    </div>
  );
}
