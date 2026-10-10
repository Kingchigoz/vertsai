"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { ChevronLeft, ChevronRight, ImageOff, Maximize2, Minimize2, X } from "lucide-react";

const PILL = "border-line-strong text-text hover:bg-surface-raised inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-full border px-4 text-small font-medium whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45";

export interface ViewerScreenshot {
  id: string;
  previewUrl: string | null;
  width: number;
  height: number;
  label: string;
  caption?: string | null;
}

export interface ScreenshotViewerProps {
  label: string;
  shots: readonly ViewerScreenshot[];
  index: number;
  onIndex: (index: number) => void;
  onClose: () => void;
  signOriginal: (id: string) => Promise<string | null>;
  opener: RefObject<HTMLElement | null>;
  fallback: RefObject<HTMLElement | null>;
  /** Playbook historically wraps; Trades stops at each end. */
  wrapNavigation?: boolean;
  actions?: (shot: ViewerScreenshot) => ReactNode;
}

export function screenshotStep(index: number, by: -1 | 1, total: number, wrap: boolean): number {
  if (total <= 0) return 0;
  return wrap ? (index + by + total) % total : Math.max(0, Math.min(total - 1, index + by));
}

export function ScreenshotViewer({ label, shots, index, onIndex, onClose, signOriginal, opener, fallback, wrapNavigation = false, actions }: ScreenshotViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cleanupCloseEvents = useRef(0);
  const shot = shots[index];
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    const root = document.documentElement;
    const body = document.body;
    const beforeRoot = root.style.overflow;
    const beforeBody = body.style.overflow;
    root.style.overflow = body.style.overflow = "hidden";
    node.showModal();
    const source = opener.current;
    const safeParent = fallback.current;
    return () => {
      if (node.open) {
        // close() queues its event. Strict Mode may reopen this same node before that
        // event is delivered, so cleanup must not trigger the parent's close action.
        cleanupCloseEvents.current += 1;
        node.close();
      }
      root.style.overflow = beforeRoot;
      body.style.overflow = beforeBody;
      const target = source?.isConnected ? source : safeParent;
      if (target?.isConnected) target.focus({ preventScroll: true });
    };
  }, [opener, fallback]);
  if (!shot) return null;
  const step = (by: -1 | 1) => onIndex(screenshotStep(index, by, shots.length, wrapNavigation));
  return <dialog ref={dialog} aria-label={label} onClose={() => {
    if (cleanupCloseEvents.current > 0) { cleanupCloseEvents.current -= 1; return; }
    onClose();
  }}
    onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}
    onKeyDown={(event) => {
      if (event.target instanceof HTMLElement && event.target.closest("input,textarea,[contenteditable=true]")) return;
      if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); step(event.key === "ArrowLeft" ? -1 : 1); }
    }}
    className="bg-hero-ground text-text ease-out-soft m-0 h-dvh max-h-none w-dvw max-w-none p-0 transition-[opacity,transform] duration-200 backdrop:bg-hero-ground/90 starting:scale-[0.98] starting:opacity-0 motion-reduce:starting:scale-100"
    style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)", paddingLeft: "env(safe-area-inset-left)", paddingRight: "env(safe-area-inset-right)" }}>
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-line flex items-center gap-3 border-b px-4 py-2">
        <span className="min-w-0 flex-1 truncate text-body font-medium">{shot.label}</span>
        <button type="button" className={PILL} onClick={() => dialog.current?.close()}><X className="size-4" strokeWidth={1.75} aria-hidden="true" />Close</button>
      </div>
      <OriginalImage key={shot.id} shot={shot} signOriginal={signOriginal} actions={actions?.(shot)} onBackdropClose={() => dialog.current?.close()} />
      <div className="border-line flex shrink-0 items-center justify-center gap-3 border-t px-4 py-2">
        {shots.length > 1 ? <button type="button" className={PILL} disabled={!wrapNavigation && index === 0} onClick={() => step(-1)}><ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden="true" /><span className="max-sm:sr-only">Previous screenshot</span></button> : null}
        <span aria-live="polite" className="text-muted min-w-16 text-center text-small tabular-nums">{index + 1} of {shots.length}</span>
        {shots.length > 1 ? <button type="button" className={PILL} disabled={!wrapNavigation && index === shots.length - 1} onClick={() => step(1)}><span className="max-sm:sr-only">Next screenshot</span><ChevronRight className="size-4" strokeWidth={1.75} aria-hidden="true" /></button> : null}
      </div>
    </div>
  </dialog>;
}

function OriginalImage({ shot, signOriginal, actions, onBackdropClose }: { shot: ViewerScreenshot; signOriginal: (id: string) => Promise<string | null>; actions?: ReactNode; onBackdropClose: () => void }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const signingRequest = useRef<{ attempt: number; sign: typeof signOriginal; promise: Promise<string | null> } | null>(null);
  useEffect(() => {
    let active = true;
    if (!signingRequest.current || signingRequest.current.attempt !== attempt || signingRequest.current.sign !== signOriginal) {
      signingRequest.current = { attempt, sign: signOriginal, promise: signOriginal(shot.id) };
    }
    // Effect replay attaches a fresh active subscriber to the same demand request.
    // Real image mounts and explicit retries still request a fresh signed URL.
    void signingRequest.current.promise.then((next) => {
      if (!active) return;
      if (next) setUrl(next); else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [shot.id, signOriginal, attempt]);
  return <>
    <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 py-2">
      <button type="button" className={PILL} disabled={!loaded} aria-pressed={zoomed} onClick={() => setZoomed((value) => !value)}>{zoomed ? <Minimize2 className="size-4" strokeWidth={1.75} aria-hidden="true" /> : <Maximize2 className="size-4" strokeWidth={1.75} aria-hidden="true" />}{zoomed ? "Fit" : "Actual size"}</button>
      {actions}
      {failed ? <span role="alert" className="text-error flex flex-wrap items-center gap-2 text-small">Original unavailable. <button type="button" className={PILL} onClick={() => { setFailed(false); setLoaded(false); setUrl(null); setAttempt((value) => value + 1); }}>Retry original</button></span> : !loaded ? <span role="status" className="text-muted text-small motion-safe:animate-pulse">Loading original…</span> : null}
    </div>
    <div className={`relative flex min-h-0 flex-1 overflow-auto p-4 ${zoomed ? "items-start justify-start" : "items-center justify-center"}`} onClick={(event) => { if (event.target === event.currentTarget) onBackdropClose(); }}>
      {url && !loaded && !failed ? (
        // Keep the preview visible until the original has actually decoded.
        // eslint-disable-next-line @next/next/no-img-element
        <img key={url} src={url} alt="" aria-hidden="true" className="pointer-events-none absolute size-px opacity-0" onLoad={() => setLoaded(true)} onError={() => { setFailed(true); setLoaded(false); }} />
      ) : null}
      {(loaded && !failed && url) || shot.previewUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
        src={loaded && !failed ? url ?? shot.previewUrl ?? undefined : shot.previewUrl ?? undefined}
        alt={shot.caption ?? shot.label} width={shot.width} height={shot.height}
        onError={() => { if (loaded && url && !failed) { setFailed(true); setLoaded(false); setZoomed(false); } }}
        style={zoomed ? { width: shot.width, height: shot.height, maxWidth: "none", flexShrink: 0 } : { width: "auto", height: "auto", maxWidth: "100%", maxHeight: "100%", objectFit: "contain", aspectRatio: `${shot.width} / ${shot.height}` }}
      />) : <p className="text-faint flex flex-col items-center gap-2 text-small"><ImageOff className="size-6" strokeWidth={1.5} aria-hidden="true" />Preview unavailable</p>}
    </div>
    {shot.caption ? <p className="text-muted px-4 pb-2 text-center text-small">{shot.caption}</p> : null}
  </>;
}
