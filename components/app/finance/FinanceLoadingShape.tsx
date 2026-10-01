"use client";

import { useEffect, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";

import type { CapitalKind } from "@/lib/trading/accounts";
import { SkeletonLine } from "@/components/ui/FormSkeleton";

/*
 * Which kind of account a Finance URL is about, for the loading skeleton only.
 *
 * A loading boundary is drawn before any data is read, so it cannot know the account's kind
 * itself. Each Finance screen leaves behind the kinds of the trader's accounts in this tab's
 * sessionStorage (ids and kinds only: no names, no figures), and the skeleton looks up the
 * account in the URL there. Anything unknown (a cold first visit, storage unavailable) draws
 * the original skeleton unchanged, and the server never guesses, so hydration cannot differ.
 */
const KEY = "vertsai:finance-account-kinds";
const KINDS: readonly CapitalKind[] = ["evaluation", "funded", "cash"];

interface Remembered {
  kinds: Record<string, CapitalKind>;
  last: string;
}

function storage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage;
  } catch {
    return null;
  }
}

export function RememberAccountKinds({ kinds, current }: { kinds: Record<string, CapitalKind>; current: string }) {
  const serialised = JSON.stringify({ kinds, last: current } satisfies Remembered);
  useEffect(() => {
    try {
      storage()?.setItem(KEY, serialised);
    } catch {
      /* Storage full or blocked: the skeleton falls back to its original shape. */
    }
  }, [serialised]);
  return null;
}

function kindOf(accountId: string | null): CapitalKind | null {
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return null;
    const remembered = JSON.parse(raw) as Partial<Remembered>;
    const kind = remembered.kinds?.[accountId ?? remembered.last ?? ""];
    return KINDS.includes(kind as CapitalKind) ? (kind as CapitalKind) : null;
  } catch {
    return null;
  }
}

const subscribe = () => () => {};

function useLoadingKind(): CapitalKind | null {
  const accountId = useSearchParams().get("account");
  return useSyncExternalStore(subscribe, () => kindOf(accountId), () => null);
}

/** The parts of the Finance skeleton that differ by kind of account: how many tabs, and the lower row. */
export function FinanceLoadingFrame({ children }: { children: React.ReactNode }) {
  const kind = useLoadingKind();
  const tabs = kind === "funded" || kind === "cash" ? 4 : 5;
  return (
    <>
      <div className="border-line mt-5 flex h-11 items-center gap-8 border-b">
        {Array.from({ length: tabs }, (_, i) => (
          <SkeletonLine key={i} className="h-4 w-20" />
        ))}
      </div>
      {children}
      <FinanceLoadingLowerRow />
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
