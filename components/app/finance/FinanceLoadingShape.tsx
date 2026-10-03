"use client";

import { createContext, useContext, useEffect, useSyncExternalStore } from "react";
import { usePathname, useSearchParams } from "next/navigation";

import { tabFromPath } from "@/app/app/finance/finance-tabs";
import type { CapitalKind } from "@/lib/trading/accounts";
import { PRESENCE_COOKIE, parsePresence, readCookie } from "@/lib/presence";
import { SkeletonLine } from "@/components/ui/FormSkeleton";

import { FINANCE_MEMORY_KEY, kindFrom, memoryFor, recordsFrom, withKinds, withRecords } from "./presentation-memory";

/*
 * What a Finance loading skeleton may know about an account, for the skeleton only.
 *
 * A loading boundary is drawn before any data is read, so it cannot know the account's kind
 * or whether it has any records. Each Finance screen leaves behind, in this tab's
 * sessionStorage, the kinds of the trader's accounts and — once Overview has read one —
 * whether that account has records (presentation-memory: ids, kinds and true/false only, no
 * names, no figures). The skeleton looks up the account in the URL there. Anything unknown (a
 * cold first visit, storage unavailable) draws nothing it would have to take back, and the
 * server never guesses, so hydration cannot differ.
 *
 * All of it belongs to one trader. It is written and read under the presence tag of the
 * trader this screen is for (FinancePresenceTag), so another trader's memory on the same tab
 * is never read, and a screen that does not know whose session this is reads nothing.
 */

/**
 * Whose presentation state a Finance screen may use: the workspace's tag of the verified
 * trader, or the entry loading screen's tag of the session cookie. Null reads nothing.
 */
export const FinancePresenceTag = createContext<string | null>(null);

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

function stored(): string | null {
  try {
    return storage()?.getItem(FINANCE_MEMORY_KEY) ?? null;
  } catch {
    return null;
  }
}

function store(value: object) {
  try {
    storage()?.setItem(FINANCE_MEMORY_KEY, JSON.stringify(value));
  } catch {
    /* Storage full or blocked: the skeleton falls back to drawing nothing it could take back. */
  }
}

/** This trader's Finance write counter in this browser; -1 when the hint holds none of theirs. */
function financeWrites(tag: string | null): number {
  try {
    const presence = parsePresence(readCookie(document.cookie, PRESENCE_COOKIE));
    return tag !== null && presence.tag === tag ? presence.financeWrites : -1;
  } catch {
    return -1;
  }
}

export function RememberAccountKinds({ kinds, current }: { kinds: Record<string, CapitalKind>; current: string }) {
  const tag = useContext(FinancePresenceTag);
  const serialised = JSON.stringify({ kinds, last: current });
  useEffect(() => {
    if (!tag) return;
    const { kinds: k, last } = JSON.parse(serialised) as { kinds: Record<string, CapitalKind>; last: string };
    store(withKinds(stored(), tag, k, last));
  }, [serialised, tag]);
  return null;
}

/** Left by Overview once it has read the account's own ledger: whether there is anything on it. */
export function RememberAccountRecords({ accountId, hasRecords }: { accountId: string; hasRecords: boolean }) {
  const tag = useContext(FinancePresenceTag);
  useEffect(() => {
    const writes = financeWrites(tag);
    if (!tag || writes < 0) return;
    store(withRecords(stored(), tag, accountId, hasRecords, writes));
  }, [accountId, hasRecords, tag]);
  return null;
}

const subscribe = () => () => {};

function useLoadingKind(): CapitalKind | null {
  const tag = useContext(FinancePresenceTag);
  const accountId = useSearchParams().get("account");
  const kindOf = (id: string | null) => kindFrom(memoryFor(stored(), tag), id);
  return useSyncExternalStore(subscribe, () => kindOf(accountId), () => null);
}

/** Whether the account in the URL (or the last one shown) is known to have Finance records. */
export function useLoadingRecords(accountId: string | null): boolean | null {
  const tag = useContext(FinancePresenceTag);
  return useSyncExternalStore(subscribe, () => recordsFrom(memoryFor(stored(), tag), accountId, financeWrites(tag)), () => null);
}

/**
 * The parts of the Finance entry skeleton that differ by account: how many tabs, and what
 * stands beneath them. On Overview the figures are drawn only for an account known to have
 * records — an empty account's Overview is one card, and an unknown one could be either — so
 * otherwise the space under the tabs is left as the page's own ground.
 */
export function FinanceLoadingFrame({ children }: { children: React.ReactNode }) {
  const kind = useLoadingKind();
  const accountId = useSearchParams().get("account");
  const records = useLoadingRecords(accountId);
  const overview = tabFromPath(usePathname()) === "overview";
  const tabs = kind === "funded" || kind === "cash" ? 4 : 5;
  return (
    <>
      <div className="border-line mt-5 flex h-11 items-center gap-8 border-b">
        {Array.from({ length: tabs }, (_, i) => (
          <SkeletonLine key={i} className="h-4 w-20" />
        ))}
      </div>
      {overview && records !== true ? null : (
        <>
          {children}
          <FinanceLoadingLowerRow />
        </>
      )}
    </>
  );
}

/**
 * The skeleton's last row, which differs by kind of account. Shared by the entry skeleton and
 * the content-only skeleton a tab change shows inside the persistent shell.
 */
export function FinanceLoadingLowerRow() {
  const kind = useLoadingKind();
  /* A funded Overview closes with four panels; an evaluation or personal one with two. Unknown keeps the original four. */
  const lower = kind === "evaluation" || kind === "cash" ? 2 : 4;
  return (
    <>
      {lower === 2 ? (
        <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <SkeletonLine className="h-64 rounded-2xl" />
          <SkeletonLine className="h-64 rounded-2xl" />
        </div>
      ) : (
        <div className="mt-3 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <SkeletonLine key={i} className="h-64 rounded-2xl" />
          ))}
        </div>
      )}
    </>
  );
}
