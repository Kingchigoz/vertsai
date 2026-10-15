"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageOff, ImagePlus, Loader2, Maximize2, Trash2, TriangleAlert, X } from "lucide-react";

import {
  MAX_SCREENSHOTS_PER_TRADE,
  MAX_SCREENSHOT_BYTES,
  SCREENSHOT_TYPES,
  formatBytes,
} from "@/lib/trading/screenshots";
import { putSigned } from "@/lib/upload-put";
import { cn } from "@/lib/cn";
import { buttonClassName } from "@/components/ui/Button";
import { ScreenshotViewer } from "@/components/app/media/ScreenshotViewer";

/**
 * The screenshots attached to a trade.
 *
 * A trading journal's evidence, not a file manager. What a trader wants here is to get
 * a chart out of their head and onto the trade in one movement, and to be able to look
 * at it closely later — so the whole surface is a drop target, a paste target and a
 * file picker at once, and every thumbnail opens full size.
 *
 * ─── Why the bytes go straight to storage ──────────────────────────────────────────
 *
 * A serverless request body caps at 4.5 MB and a screenshot may be fifteen. So the
 * upload is three steps: ask the server to reserve a slot and sign a one-shot URL, PUT
 * the bytes directly to Cloud Storage, then ask the server to finalise. The server
 * validates what actually landed — it never takes this component's word for the type,
 * the size or the dimensions.
 *
 * A failed PUT tells the server to release the slot rather than leaving a reservation
 * to expire, so a trader who loses their connection mid-upload does not lose a slot for
 * fifteen minutes.
 *
 * ─── Why thumbnails, and what opens full size ──────────────────────────────────────
 *
 * The grid shows server-generated WebP previews of a few tens of kilobytes. Twenty
 * full-resolution originals is a third of a gigabyte, and nobody has asked to see any
 * of them yet. Opening one signs and fetches the untouched original, which is where the
 * candles, the Level 2 text and the fills are still legible at full zoom.
 */
export interface ScreenshotView {
  id: string;
  width: number;
  height: number;
  byteSize: number;
  contentType: string;
  originalFilename: string | null;
  /** Short-lived signed URL for the preview. Expires; see the reload on error below. */
  previewUrl: string | null;
}

interface Pending {
  key: string;
  name: string;
  progress: number;
  error: string | null;
  screenshotId: string | null;
}

export function TradeScreenshots({
  tradeId,
  screenshots,
  actions,
  preview,
}: {
  tradeId: string;
  screenshots: ScreenshotView[];
  /**
   * In a narrow rail: two across, only the first `preview` shown, and a tile that opens the
   * viewer on the rest. Up to 20 are allowed per trade, so a full rail would otherwise be
   * taller than the screen with thumbnails too small to read.
   */
  preview?: number;
  actions: {
    reserve: (
      tradeId: string,
      input: { declaredType: string; byteSize: number; filename: string | null },
    ) => Promise<
      | { ok: true; screenshotId: string; uploadUrl: string; headers: Record<string, string> }
      | { ok: false; message: string }
    >;
    finalize: (tradeId: string, screenshotId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
    abandon: (tradeId: string, screenshotId: string) => Promise<void>;
    remove: (tradeId: string, screenshotId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
    signOriginal: (tradeId: string, screenshotId: string) => Promise<string | null>;
  };
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [open, setOpen] = useState<number | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  const fallback = useRef<HTMLDivElement | null>(null);
  /*
   * The viewer returns focus to the thumbnail that opened it, but a deleted screenshot's
   * thumbnail disappears only when the refreshed list arrives, which drops focus to the
   * page. Once that list lands, focus moves to the gallery itself instead.
   */
  const refocusAfterDelete = useRef(false);
  useEffect(() => {
    if (!refocusAfterDelete.current) return;
    refocusAfterDelete.current = false;
    const active = document.activeElement;
    if (!active || active === document.body || !active.isConnected) fallback.current?.focus({ preventScroll: true });
  }, [screenshots]);
  const loadOriginal = useCallback((id: string) => actions.signOriginal(tradeId, id), [actions, tradeId]);

  const readyIds = new Set(screenshots.map((screenshot) => screenshot.id));
  const visiblePending = pending.filter(
    (item) => !item.screenshotId || !readyIds.has(item.screenshotId),
  );
  const full = screenshots.length + visiblePending.length >= MAX_SCREENSHOTS_PER_TRADE;

  const setProgress = (key: string, patch: Partial<Pending>) =>
    setPending((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const upload = useCallback(
    async (file: File) => {
      const key = `${file.name}:${file.size}:${Date.now()}:${Math.random()}`;
      const name = file.name || "Pasted screenshot";
      setPending((current) => [
        ...current,
        { key, name, progress: 0, error: null, screenshotId: null },
      ]);

      const fail = (message: string) => setProgress(key, { error: message });

      // Checked again on the server against the file's own contents; this is only so a
      // trader learns immediately rather than after sending fifteen megabytes.
      if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) {
        return fail("Screenshots must be PNG, JPEG or WEBP.");
      }
      if (file.size > MAX_SCREENSHOT_BYTES) {
        return fail(
          `That screenshot is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_SCREENSHOT_BYTES)}.`,
        );
      }

      const reserved = await actions
        .reserve(tradeId, {
          declaredType: file.type,
          byteSize: file.size,
          filename: file.name || null,
        })
        .catch(() => null);
      if (!reserved) {
        return fail("The upload could not start. Check your connection and try again.");
      }
      if (!reserved.ok) return fail(reserved.message);
      setProgress(key, { screenshotId: reserved.screenshotId });

      try {
        await putSigned(reserved.uploadUrl, reserved.headers, file, (fraction) =>
          setProgress(key, { progress: fraction }),
        );
      } catch {
        // Give the slot back straight away rather than leaving it reserved.
        await actions.abandon(tradeId, reserved.screenshotId).catch(() => {});
        return fail("The upload did not complete. Check your connection and try again.");
      }

      const finalized = await actions.finalize(tradeId, reserved.screenshotId).catch(() => null);
      if (!finalized) {
        router.refresh();
        return fail(
          "The image uploaded, but confirmation was interrupted. Refresh before uploading it again.",
        );
      }
      if (!finalized.ok) return fail(finalized.message);

      setPending((current) => current.filter((item) => item.key !== key));
      router.refresh();
    },
    [actions, router, tradeId],
  );

  const accept = useCallback(
    (files: FileList | File[] | null) => {
      if (!files) return;
      const room = MAX_SCREENSHOTS_PER_TRADE - screenshots.length - visiblePending.length;
      for (const file of Array.from(files).slice(0, Math.max(0, room))) void upload(file);
    },
    [screenshots.length, upload, visiblePending.length],
  );

  /*
   * Paste, anywhere on the page.
   *
   * The point of this feature: a trader presses the screenshot shortcut on the machine
   * they trade on and pastes straight onto the trade, with no file to name or find. The
   * pasted image goes through the identical reserve → PUT → finalise path as a picked
   * file, so it gets the same validation, the same ownership checks and the same limits.
   */
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
      // Never steal a paste from somewhere a trader is typing.
      if (target?.closest("input, textarea, [contenteditable='true']")) return;

      const files = Array.from(event.clipboardData?.files ?? []).filter((file) =>
        file.type.startsWith("image/"),
      );
      if (files.length === 0) return;

      event.preventDefault();
      accept(files);
    };

    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [accept]);

  const empty = screenshots.length === 0 && visiblePending.length === 0;
  const pick = () => inputRef.current?.click();
  return (
    <div ref={fallback} tabIndex={-1}>
      {/* ── the drop / paste / pick target is the whole gallery ── */}
      <div
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDragging(false);
          accept(event.dataTransfer?.files ?? null);
        }}
        className={cn(
          "rounded-xl transition-colors duration-150",
          dragging && "bg-accent/[0.06] ring-accent/60 ring-1",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={SCREENSHOT_TYPES.join(",")}
          multiple
          disabled={full}
          aria-label="Choose screenshots to add"
          onChange={(event) => {
            accept(event.target.files);
            event.target.value = "";
          }}
          tabIndex={-1}
          className="sr-only"
        />
        <p role="status" className="sr-only">
          {visiblePending.map((item) =>
            item.error ? `${item.name}: ${item.error}` : item.progress >= 1 ? `Uploaded ${item.name}` : `Uploading ${item.name}, ${Math.min(100, Math.floor(item.progress * 4) * 25)}%`,
          ).map((line) => line.replace(/[.!?]$/, "")).join(". ")}
        </p>

        {empty ? (
          <div
            className={cn(
              "flex flex-col items-center rounded-xl border border-dashed px-5 py-10 text-center transition-colors duration-150",
              dragging ? "border-accent" : "border-line-strong",
            )}
          >
            <span className="border-line bg-bg/40 text-faint flex size-10 items-center justify-center rounded-xl border">
              <ImagePlus className="size-5" strokeWidth={1.5} aria-hidden="true" />
            </span>
            <button
              type="button"
              onClick={pick}
              className={buttonClassName({ variant: "secondary", size: "md", className: "mt-4 min-h-11 sm:min-h-10" })}
            >
              Add screenshot
            </button>
            <p className="text-faint mt-3 max-w-[44ch] text-small">
              Drop, paste or choose PNG, JPEG or WebP up to {formatBytes(MAX_SCREENSHOT_BYTES)}
            </p>
          </div>
        ) : null}

        {screenshots.length > 0 ? (
          <ul className={cn("grid grid-cols-2 gap-3", preview === undefined && "sm:grid-cols-3 lg:grid-cols-4", preview !== undefined && "sm:grid-cols-3 xl:grid-cols-2")}>
            {(preview === undefined ? screenshots : screenshots.slice(0, preview)).map((screenshot, index) => (
              <li key={screenshot.id}>
                <Thumbnail
                  screenshot={screenshot}
                  onOpen={(source) => { opener.current = source; setOpen(index); }}
                  onExpired={() => router.refresh()}
                />
              </li>
            ))}
            {preview !== undefined && screenshots.length > preview ? (
              <li>
                <button
                  type="button"
                  aria-haspopup="dialog"
                  onClick={(event) => { opener.current = event.currentTarget; setOpen(preview); }}
                  className="border-line bg-bg/40 hover:border-accent/40 hover:text-text text-muted flex aspect-video min-h-11 w-full flex-col items-center justify-center gap-0.5 rounded-xl border text-small transition-colors duration-150"
                >
                  <span className="text-text text-[1.125rem] leading-none font-semibold tabular-nums">+{screenshots.length - preview}</span>
                  <span>View all {screenshots.length}</span>
                </button>
              </li>
            ) : null}
            {!full ? (
              <li>
                <button
                  type="button"
                  onClick={pick}
                  className="border-line-strong text-muted hover:border-accent/40 hover:text-text flex aspect-video min-h-11 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed text-small transition-colors duration-150"
                >
                  <ImagePlus className="size-5" strokeWidth={1.5} aria-hidden="true" />
                  Add screenshot
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}

        {visiblePending.length > 0 ? (
          <ul className={cn("space-y-2", screenshots.length > 0 && "mt-3")}>
            {visiblePending.map((item) => (
              <li
                key={item.key}
                className="border-line bg-bg/40 flex items-center gap-3 rounded-xl border px-4 py-3"
              >
                {item.error ? (
                  <TriangleAlert className="text-error size-4 shrink-0" aria-hidden="true" />
                ) : (
                  <Loader2 className="text-accent size-4 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
                )}

                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small">{item.name}</span>
                  {item.error ? (
                    <span role="alert" className="text-error mt-0.5 block text-small">{item.error}</span>
                  ) : (
                    <span
                      aria-hidden="true"
                      className="bg-surface-raised mt-2 block h-1 overflow-hidden rounded-full"
                    >
                      <span
                        className="bg-accent block h-full transition-[width] duration-200 motion-reduce:transition-none"
                        style={{ width: `${Math.round(item.progress * 100)}%` }}
                      />
                    </span>
                  )}
                </span>

                {item.error ? (
                  <button
                    type="button"
                    onClick={() => setPending((current) => current.filter((p) => p.key !== item.key))}
                    className="text-muted hover:text-text inline-flex min-h-11 shrink-0 items-center gap-1.5 px-2 text-small transition-colors duration-150 sm:min-h-8"
                  >
                    <X className="size-3.5" aria-hidden="true" />
                    Dismiss
                  </button>
                ) : (
                  <span className="text-faint shrink-0 text-small tabular-nums">
                    {Math.round(item.progress * 100)}%
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : null}

        {full ? (
          <p className="text-faint mt-3 text-small">
            This trade has all {MAX_SCREENSHOTS_PER_TRADE} screenshots. Remove one to add another.
          </p>
        ) : !empty ? (
          <p className="text-faint mt-3 text-small">
            Drop, paste or choose PNG, JPEG or WebP up to {formatBytes(MAX_SCREENSHOT_BYTES)}
          </p>
        ) : null}
      </div>

      {open !== null && screenshots[open] ? <ScreenshotViewer
        label="Trade screenshot"
        shots={screenshots.map((shot) => ({ ...shot, label: shot.originalFilename ?? "Trade screenshot" }))}
        index={open}
        onIndex={setOpen}
        onClose={() => setOpen(null)}
        signOriginal={loadOriginal}
        opener={opener}
        fallback={fallback}
        actions={(shot) => <ScreenshotDelete key={shot.id} onDelete={async () => {
          const result = await actions.remove(tradeId, shot.id).catch(() => ({ ok: false as const, message: "The screenshot could not be deleted. Check your connection and try again." }));
          if (result.ok) { refocusAfterDelete.current = true; setOpen(null); router.refresh(); }
          return result;
        }} />}
      /> : null}
    </div>
  );
}

function Thumbnail({
  screenshot,
  onOpen,
  onExpired,
}: {
  screenshot: ScreenshotView;
  onOpen: (source: HTMLButtonElement) => void;
  onExpired: () => void;
}) {
  const expired = useRef(false);

  useEffect(() => {
    expired.current = false;
  }, [screenshot.previewUrl]);

  return (
    <button
      type="button"
      onClick={(event) => onOpen(event.currentTarget)}
      aria-haspopup="dialog"
      aria-label={`View ${screenshot.originalFilename ?? "trade screenshot"} larger`}
      className="group border-line hover:border-accent/40 bg-bg relative block aspect-video w-full overflow-hidden rounded-xl border transition-colors duration-150"
    >
      {screenshot.previewUrl ? (
        /*
         * A plain img, deliberately. The preview is already a small WebP sized by the
         * server, so next/image would add a second optimisation pass over a signed URL
         * that changes every ten minutes — a guaranteed cache miss for no gain.
         */
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={screenshot.previewUrl}
          alt={screenshot.originalFilename ?? "Trade screenshot"}
          width={screenshot.width}
          height={screenshot.height}
          loading="lazy"
          decoding="async"
          onError={() => {
            // Signed URLs expire. Refresh once to mint new ones rather than showing a
            // broken tile to somebody who left the tab open over lunch.
            if (expired.current) return;
            expired.current = true;
            onExpired();
          }}
          className="h-full w-full object-cover"
        />
      ) : (
        <span className="text-faint flex h-full w-full flex-col items-center justify-center gap-1.5 text-small">
          <ImageOff className="size-5" strokeWidth={1.5} aria-hidden="true" />
          Preview unavailable
        </span>
      )}

      <span
        aria-hidden="true"
        className="from-hero-ground/80 pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t to-transparent p-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      >
        <Maximize2 className="text-text size-4" strokeWidth={1.75} />
      </span>
    </button>
  );
}

/** Deletion stays with Trades; the shared viewer only supplies the action slot. */
function ScreenshotDelete({ onDelete }: { onDelete: () => Promise<{ ok: true } | { ok: false; message: string }> }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // The button and the confirmation replace each other, so focus moves with them; otherwise a
  // keyboard user is dropped onto <body> outside the viewer. "Keep it" is the safe landing.
  const returnFocus = useRef(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!confirming && returnFocus.current) { returnFocus.current = false; deleteButton.current?.focus(); }
  }, [confirming]);
  if (!confirming) return <button ref={deleteButton} type="button" className={buttonClassName({ variant: "secondary", size: "sm", className: "min-h-11" })} onClick={() => setConfirming(true)}><Trash2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />Delete</button>;
  return <div className="border-line-strong bg-surface w-full max-w-[60ch] rounded-xl border p-4">
    <p className="text-small">Delete this screenshot permanently? The original and preview are removed for good. The trade itself is unchanged.</p>
    {error ? <p role="alert" className="text-error mt-2 text-small">{error}</p> : null}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <button type="button" className={buttonClassName({ variant: "secondary", size: "sm", className: "min-h-11" })} disabled={busy} onClick={async () => {
        setBusy(true);
        setError(null);
        const result = await onDelete();
        if (!result.ok) { setError(result.message); setBusy(false); }
      }}>{busy ? "Deleting…" : "Delete permanently"}</button>
      <button type="button" className={buttonClassName({ variant: "ghost", size: "sm", className: "min-h-11" })} disabled={busy} autoFocus onClick={() => { returnFocus.current = true; setConfirming(false); }}>Keep it</button>
    </div>
  </div>;
}
