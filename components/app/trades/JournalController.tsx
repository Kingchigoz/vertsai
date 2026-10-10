"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { loadJournalAction, saveJournalAction } from "@/app/app/trades/[tradeId]/journal-actions";
import {
  JOURNAL_FIELDS, JOURNAL_FIELD_LABELS, MAX_JOURNAL_TEXT,
  isJournalDraftDirty, journalDraft, type JournalDraft, type JournalField,
  type JournalSaveResult, type TradeJournalView,
} from "@/lib/trading/trade-journal";

const NAVIGATION_EVENT = "vertsai:journal-navigation";
const GUARD_STATE = "__vertsaiJournalGuard";

/** Programmatic controls use this; normal links are guarded automatically. */
export function requestJournalNavigation(navigate: () => void): void {
  const event = new CustomEvent(NAVIGATION_EVENT, { cancelable: true, detail: { navigate } });
  if (window.dispatchEvent(event)) navigate();
}

/**
 * A duplicate current history entry catches browser Back before Next consumes it.
 * It is removed before accepted navigation or once the draft is saved. The capture
 * listener also guards tab/previous/next/return/sidebar links anywhere in the document.
 * No draft prose is stored in history or session storage.
 */
export function installJournalNavigationGuard(host: Window, options: {
  isDirty: () => boolean;
  confirmLeave: () => boolean;
  navigate: (href: string) => void;
}) {
  const token = `${Date.now()}-${Math.random()}`;
  let sentinel = false;
  let restoring = false;
  let bypass = false;
  let afterRemoval: (() => void) | null = null;
  let removing = false;
  const activate = () => {
    if (!sentinel && !removing && !bypass && options.isDirty()) {
      host.history.pushState({ ...host.history.state, [GUARD_STATE]: token }, "", host.location.href);
      sentinel = true;
    }
  };
  const remove = (then?: () => void) => {
    if (sentinel && host.history.state?.[GUARD_STATE] === token) {
      removing = true;
      afterRemoval = then ?? null;
      host.history.back();
    } else then?.();
  };
  const leave = (navigate: () => void) => {
    if (options.isDirty() && !options.confirmLeave()) return;
    bypass = true;
    remove(navigate);
  };
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = event.target as Element | null;
    const anchor = target?.closest?.("a[href]") as HTMLAnchorElement | null;
    if (!anchor || anchor.hasAttribute("download") || (anchor.target && anchor.target !== "_self") || anchor.href === host.location.href) return;
    if (!options.isDirty() && !sentinel) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    leave(() => {
      // The capture guard replaces the link's normal handler on accepted discard.
      // Preserve explicit list scroll/focus restoration without changing browser Back.
      if (anchor.hasAttribute("data-trades-return")) {
        try {
          const target = new URL(anchor.href, host.location.href);
          const current = new URL(host.location.href);
          if (target.origin === current.origin && target.pathname === "/app/trades") {
            host.sessionStorage.setItem("vertsai.trades.explicitReturn", `${target.pathname}${target.search}`);
          }
        } catch { /* Storage may be unavailable; navigation must still work. */ }
      }
      options.navigate(anchor.href);
    });
  };
  const onRequest = (event: Event) => {
    if (!options.isDirty() && !sentinel) return;
    event.preventDefault();
    const navigate = (event as CustomEvent<{ navigate: () => void }>).detail.navigate;
    leave(navigate);
  };
  const onPop = (event: PopStateEvent) => {
    if (removing) {
      event.stopImmediatePropagation();
      removing = false;
      sentinel = false;
      const callback = afterRemoval;
      afterRemoval = null;
      callback?.();
      return;
    }
    if (restoring) {
      event.stopImmediatePropagation();
      restoring = false;
      sentinel = true;
      return;
    }
    if (!sentinel || bypass) return;
    event.stopImmediatePropagation();
    sentinel = false;
    if (options.isDirty() && !options.confirmLeave()) {
      restoring = true;
      host.history.forward();
    } else {
      bypass = true;
      host.history.back();
    }
  };
  const onUnload = (event: BeforeUnloadEvent) => {
    if (!options.isDirty() || bypass) return;
    event.preventDefault();
    event.returnValue = "";
  };
  host.document.addEventListener("click", onClick, true);
  host.addEventListener("popstate", onPop, true);
  host.addEventListener("beforeunload", onUnload);
  host.addEventListener(NAVIGATION_EVENT, onRequest);
  return {
    update() { if (options.isDirty()) activate(); else remove(); },
    dispose() {
      host.document.removeEventListener("click", onClick, true);
      host.removeEventListener("popstate", onPop, true);
      host.removeEventListener("beforeunload", onUnload);
      host.removeEventListener(NAVIGATION_EVENT, onRequest);
      // Accepted controlled navigations have already removed the sentinel.
    },
  };
}

export interface JournalControllerState {
  draft: JournalDraft;
  saved: TradeJournalView;
  dirty: boolean;
  pending: boolean;
  result: JournalSaveResult | null;
  latest: TradeJournalView | null;
  setField: (field: JournalField, value: string) => void;
  save: () => void;
  reviewLatest: () => void;
  reloadLatest: () => void;
  useLatestRevision: () => void;
}

/** Functional scaffold; Claude can supply a presentation render prop. Key by tradeId. */
export function JournalController({ tradeId, initial, children }: {
  tradeId: string;
  initial: TradeJournalView;
  children?: (state: JournalControllerState) => ReactNode;
}) {
  const router = useRouter();
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(() => journalDraft(initial));
  const [result, setResult] = useState<JournalSaveResult | null>(null);
  const [latest, setLatest] = useState<TradeJournalView | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = isJournalDraftDirty(draft, saved);
  const dirtyRef = useRef(dirty);
  const guardRef = useRef<ReturnType<typeof installJournalNavigationGuard> | null>(null);
  useEffect(() => { dirtyRef.current = dirty; });
  useEffect(() => {
    const guard = installJournalNavigationGuard(window, {
      isDirty: () => dirtyRef.current,
      confirmLeave: () => window.confirm("Leave without saving this journal draft?"),
      navigate: (href) => {
        const target = new URL(href, window.location.href);
        if (target.origin === window.location.origin) router.push(`${target.pathname}${target.search}${target.hash}`, { scroll: false });
        else window.location.assign(target.href);
      },
    });
    guardRef.current = guard;
    return () => { guard.dispose(); guardRef.current = null; };
  }, [router]);
  useEffect(() => { guardRef.current?.update(); }, [dirty]);

  const save = () => {
    if (pending) return;
    const submitted = { ...draft };
    startTransition(async () => {
      try {
        const response = await saveJournalAction(tradeId, { ...submitted, expectedRevision: saved.revision });
        setResult(response);
        if (response.status === "saved") {
          setSaved(response.journal);
          // Preserve any edits made while the save request was in flight.
          setDraft((current) => JOURNAL_FIELDS.every((field) => current[field] === submitted[field]) ? journalDraft(response.journal) : current);
          setLatest(null);
        } else if (response.status === "conflict") setLatest(null);
      } catch {
        setResult({ status: "error", message: "The journal could not be saved. Your draft is retained; try again." });
      }
    });
  };
  const reviewLatest = () => {
    if (pending) return;
    startTransition(async () => {
      try {
        const response = await loadJournalAction(tradeId);
        if (response.status === "loaded") setLatest(response.journal);
        else setResult(response);
      } catch { setResult({ status: "error", message: "The journal could not be read. Your draft is retained." }); }
    });
  };
  const reloadLatest = () => {
    if (!latest || pending || (dirty && !window.confirm("Replace your local draft with the latest saved journal?"))) return;
    setSaved(latest); setDraft(journalDraft(latest)); setResult(null); setLatest(null);
  };
  const useLatestRevision = () => {
    if (!latest || pending) return;
    // This deliberate action rebases the token only after showing the saved text.
    setSaved(latest); setLatest(null); setResult(null);
  };
  const state: JournalControllerState = { draft, saved, dirty, pending, result, latest,
    setField: (field, value) => {
      setDraft((current) => ({ ...current, [field]: value }));
      setResult((current) => current?.status === "saved" ? null : current);
    },
    save, reviewLatest, reloadLatest, useLatestRevision };
  if (children) return children(state);
  return <section aria-label="Trade journal" aria-busy={pending}>
    <form onSubmit={(event) => { event.preventDefault(); save(); }}>
      {JOURNAL_FIELDS.map((field) => <div key={field}>
        <label htmlFor={`journal-${field}`}>{JOURNAL_FIELD_LABELS[field]}</label>
        <textarea id={`journal-${field}`} name={field} value={draft[field]} maxLength={MAX_JOURNAL_TEXT}
          aria-describedby={`journal-${field}-count`} onChange={(event) => state.setField(field, event.target.value)} />
        <p id={`journal-${field}-count`}>{draft[field].length} / {MAX_JOURNAL_TEXT}</p>
        {result?.status === "invalid" && result.errors[field] && <p role="alert">{result.errors[field]}</p>}
      </div>)}
      <button type="submit" disabled={pending || !dirty}>{pending ? "Saving…" : "Save journal"}</button>
    </form>
    <p role="status" aria-live="polite">{result?.status === "saved" ? "Journal saved." : result?.message ?? (dirty ? "Unsaved changes" : "Saved")}</p>
    {result?.status === "conflict" && <button type="button" disabled={pending} onClick={reviewLatest}>Review latest saved journal</button>}
    {latest && <section aria-label="Latest saved journal">
      {JOURNAL_FIELDS.map((field) => <div key={field}><h3>{JOURNAL_FIELD_LABELS[field]}</h3><p style={{ whiteSpace: "pre-wrap" }}>{latest[field] ?? "Empty"}</p></div>)}
      <button type="button" disabled={pending} onClick={reloadLatest}>Reload saved journal</button>
      <button type="button" disabled={pending} onClick={useLatestRevision}>Keep my draft for a deliberate retry</button>
    </section>}
  </section>;
}
