"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

import { AppPage } from "@/components/layout/AppPage";
import { dismissTrialNotice } from "@/lib/billing/actions";
import { isAlwaysOpen, type TrialReminder } from "@/lib/billing/entitlement";
import type { CoachId } from "@/lib/coach";

import { EXAMPLE_FINDINGS, EXAMPLE_KEPT, EXAMPLE_NOTE, EXAMPLE_WEEK } from "./example";
import { LockedPage } from "./LockedPage";
import { TrialDayThree, TrialEnded, TrialLastDayTomorrow } from "./TrialNotices";

/**
 * How the locked app looks (King chose "both", 2026-10-14):
 * - "dim": the trader's own page, faded and out of reach, with one card from their coach on top;
 * - "full": every page replaced by the trial-ended screen;
 * - "both": Home shows the full screen, every other page the dimmed one.
 */
export type LockStyle = "dim" | "full" | "both";
export const LOCK_STYLE: LockStyle = "both";

const isStyle = (value: string | null): value is LockStyle => value === "dim" || value === "full" || value === "both";
const PREVIEW_KEY = "vertsai.lockPreview";
const DEV = process.env.NODE_ENV === "development";
const noop = () => () => {};

/*
 * Development only: `?lock=dim|full|both` shows the lock on the signed-in trader's own pages with
 * example figures, and stays on in this tab while they move around; `?lock=off` ends it. It reads
 * and writes nothing about billing. In a production build this is never on.
 */
function useLockPreview(): LockStyle | null {
  const asked = useSearchParams().get("lock");
  useEffect(() => {
    if (!DEV) return;
    try {
      if (asked === "off") window.sessionStorage.removeItem(PREVIEW_KEY);
      else if (isStyle(asked)) window.sessionStorage.setItem(PREVIEW_KEY, asked);
    } catch {
      /* Private browsing may deny session storage; the preview then lasts one page. */
    }
  }, [asked]);
  return useSyncExternalStore(
    noop,
    () => {
      if (!DEV || asked === "off") return null;
      if (isStyle(asked)) return asked;
      try {
        const saved = window.sessionStorage.getItem(PREVIEW_KEY);
        return isStyle(saved) ? saved : null;
      } catch {
        return null;
      }
    },
    () => null,
  );
}

/**
 * The screen-level lock (King, 2026-10-14: the whole app locks when the trial or subscription
 * ends, kindly). The app layout decides on the server whether the trader is locked
 * (lib/billing getBillingState); this only chooses what to draw for the address. Settings, where
 * billing lives, always stays open. This is the honest interface, not the lock itself: every paid
 * server action refuses on its own, so a request that skips this screen still gets nothing.
 *
 * While the trial runs, today's reminder (Day 3 or Day 6, once each) sits above the page.
 */
export function PaidAccessGate({
  locked,
  ended,
  lock,
  notice,
  children,
}: {
  locked: boolean;
  /** The full trial-ended screen, composed on the server. */
  ended: React.ReactNode;
  /** What the dimmed lock's card needs. */
  lock: { coachId: CoachId; reason: "trial_ended" | "subscription_ended"; kept: { trades: number; accounts: number } | null } | null;
  notice: { kind: TrialReminder; startMs: number; coachId: CoachId } | null;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const preview = useLockPreview();
  const style = preview ?? (locked ? LOCK_STYLE : null);

  if (style && !isAlwaysOpen(pathname)) {
    const coachId = lock?.coachId ?? notice?.coachId ?? "female";
    const reason = lock?.reason ?? "trial_ended";
    const full = style === "full" || (style === "both" && pathname === "/app");
    if (full) {
      return (
        <AppPage className="py-6">
          {preview ? (
            <TrialEnded coachId={coachId} traderName="Curious" note={EXAMPLE_NOTE} week={EXAMPLE_WEEK} findings={EXAMPLE_FINDINGS} reason={reason} billingHref="/app/settings#billing" preview />
          ) : (
            ended
          )}
        </AppPage>
      );
    }
    return (
      <LockedPage coachId={coachId} reason={reason} kept={preview ? EXAMPLE_KEPT : (lock?.kept ?? null)} billingHref="/app/settings#billing" preview={Boolean(preview)}>
        {children}
      </LockedPage>
    );
  }

  if (!notice || isAlwaysOpen(pathname)) return children;
  const dismiss = () => void dismissTrialNotice(notice.kind);
  return (
    <>
      <AppPage className="pt-6">
        {notice.kind === "day3" ? (
          <TrialDayThree startMs={notice.startMs} built={null} findingsHref="/app/insights" importHref="/app/trades/import" onDismiss={dismiss} />
        ) : (
          <TrialLastDayTomorrow startMs={notice.startMs} coachId={notice.coachId} built={null} onDismiss={dismiss} />
        )}
      </AppPage>
      {children}
    </>
  );
}
