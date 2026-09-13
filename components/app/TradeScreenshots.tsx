"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Maximize2, Trash2, X, ZoomIn, ZoomOut } from "lucide-react";

import {
  MAX_SCREENSHOTS_PER_TRADE,
  MAX_SCREENSHOT_BYTES,
  SCREENSHOT_TYPES,
  formatBytes,
} from "@/lib/trading/screenshots";
import { cn } from "@/lib/cn";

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
}: {
  tradeId: string;
  screenshots: ScreenshotView[];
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
  const [open, setOpen] = useState<{ index: number; url: string | null } | null>(null);
  const [opening, setOpening] = useState(false);
  const openingRequest = useRef(0);

  /*
   * The original is signed here, in the handler that opens it — not in an effect inside
   * the viewer. Fetching during an effect means rendering once with nothing, then again
   * with the image; doing it on the click means the viewer only ever exists with
   * something to show, and React never renders a state it has to throw away.
   */
  const openAt = useCallback(
    async (index: number) => {
      const target = screenshots[index];
      if (!target) return;
      const request = openingRequest.current + 1;
      openingRequest.current = request;
      setOpening(true);
      const url = await actions.signOriginal(tradeId, target.id).catch(() => null);
      if (openingRequest.current !== request) return;
      setOpening(false);
      setOpen({ index, url });
    },
    [actions, screenshots, tradeId],
  );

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
        await put(reserved.uploadUrl, reserved.headers, file, (fraction) =>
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

  return (
    <>
      {screenshots.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {screenshots.map((screenshot, index) => (
            <li key={screenshot.id}>
              <Thumbnail
                screenshot={screenshot}
                busy={opening}
                onOpen={() => void openAt(index)}
                onExpired={() => router.refresh()}
              />
            </li>
          ))}
        </ul>
      ) : null}

      {visiblePending.length > 0 ? (
        <ul className="mt-3 space-y-2">
          {visiblePending.map((item) => (
            <li
              key={item.key}
              className="border-line bg-surface/60 flex items-center gap-3 rounded-xl border px-4 py-3"
            >
              {item.error ? (
                <X className="text-error size-4 shrink-0" aria-hidden="true" />
              ) : (
                <Loader2 className="text-accent size-4 shrink-0 animate-spin" aria-hidden="true" />
              )}

              <span className="min-w-0 flex-1">
                <span className="block truncate text-small">{item.name}</span>
                {item.error ? (
                  <span className="text-error mt-0.5 block text-small">{item.error}</span>
                ) : (
                  <span
                    aria-hidden="true"
                    className="bg-surface-raised mt-2 block h-1 overflow-hidden rounded-full"
                  >
                    <span
                      className="bg-accent block h-full transition-[width] duration-200"
                      style={{ width: `${Math.round(item.progress * 100)}%` }}
                    />
                  </span>
                )}
              </span>

              {item.error ? (
                <button
                  type="button"
                  onClick={() => setPending((current) => current.filter((p) => p.key !== item.key))}
                  className="text-faint hover:text-text shrink-0 text-small transition-colors duration-150"
                >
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

      {/* ── the drop / paste / pick target ── */}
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
          "mt-4 rounded-xl border border-dashed px-5 py-6 text-center transition-colors duration-150",
          dragging ? "border-accent bg-accent/[0.06]" : "border-line-strong",
          full && "opacity-55",
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={SCREENSHOT_TYPES.join(",")}
          multiple
          disabled={full}
          onChange={(event) => {
            accept(event.target.files);
            event.target.value = "";
          }}
          className="sr-only"
        />

        <button
          type="button"
          disabled={full}
          onClick={() => inputRef.current?.click()}
          className="border-line-strong text-text hover:bg-surface inline-flex items-center gap-2 rounded-full border px-5 py-2.5 text-small transition-colors duration-150 disabled:cursor-not-allowed"
        >
          <ImagePlus className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
          Add screenshot
        </button>

        <p className="text-faint mt-3 text-small">
          {full ? (
            <>This trade has all {MAX_SCREENSHOTS_PER_TRADE} screenshots. Remove one to add another.</>
          ) : (
            <>
              Drop images here, or paste one straight from your clipboard. PNG, JPEG or
              WEBP, up to {formatBytes(MAX_SCREENSHOT_BYTES)} each.
            </>
          )}
        </p>
      </div>

      {open && screenshots[open.index] ? (
        <Viewer
          // Remounts per screenshot, which resets zoom and any confirmation without an
          // effect reaching in to clear them.
          key={screenshots[open.index].id}
          screenshot={screenshots[open.index]}
          originalUrl={open.url}
          index={open.index}
          total={screenshots.length}
          onIndex={(next) => void openAt(next)}
          onClose={() => setOpen(null)}
          onDelete={async (id) => {
            const result = await actions.remove(tradeId, id).catch(() => ({
              ok: false as const,
              message: "The screenshot could not be deleted. Check your connection and try again.",
            }));
            if (result.ok) {
              setOpen(null);
              router.refresh();
            }
            return result;
          }}
        />
      ) : null}
    </>
  );
}

/**
 * One PUT, with progress.
 *
 * XMLHttpRequest rather than fetch, purely because it reports upload progress and fetch
 * still does not. The headers are exactly the ones the signature covers; changing or
 * dropping one makes Cloud Storage reject the request, which is the point.
 */
function put(
  url: string,
  headers: Record<string, string>,
  file: File,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("PUT", url, true);
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);

    request.upload.onprogress = (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    };
    request.onload = () =>
      request.status >= 200 && request.status < 300
        ? resolve()
        : reject(new Error(`Upload failed with status ${request.status}`));
    request.onerror = () => reject(new Error("Network error during upload"));
    request.onabort = () => reject(new Error("Upload aborted"));

    request.send(file);
  });
}

function Thumbnail({
  screenshot,
  busy,
  onOpen,
  onExpired,
}: {
  screenshot: ScreenshotView;
  busy: boolean;
  onOpen: () => void;
  onExpired: () => void;
}) {
  const expired = useRef(false);

  useEffect(() => {
    expired.current = false;
  }, [screenshot.previewUrl]);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group border-line hover:border-accent/40 bg-surface relative block w-full overflow-hidden rounded-xl border transition-colors duration-150"
      style={{ aspectRatio: `${screenshot.width} / ${screenshot.height}` }}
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
        <span className="text-faint flex h-full w-full items-center justify-center text-small">
          Preview unavailable
        </span>
      )}

      <span
        aria-hidden="true"
        className="from-hero-ground/80 pointer-events-none absolute inset-x-0 bottom-0 bg-linear-to-t to-transparent p-3 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
      >
        {busy ? (
          <Loader2 className="text-text size-4 animate-spin" strokeWidth={1.75} />
        ) : (
          <Maximize2 className="text-text size-4" strokeWidth={1.75} />
        )}
      </span>
    </button>
  );
}

/**
 * Full-size inspection.
 *
 * Shows the untouched original, because the entire reason a trader kept the screenshot
 * is the detail in it. Fit-to-screen by default, one click to true scale, then scroll
 * and drag around a 5K capture.
 *
 * Escape closes, arrows move between screenshots, and the aspect ratio is never touched
 * — a chart squeezed into a square is a chart you cannot read.
 *
 * Purely presentational: the signed URL arrives as a prop, already fetched by the click
 * that opened this. The component is keyed on the screenshot id, so moving to the next
 * one remounts it and its zoom and confirmation reset without an effect clearing them.
 */
function Viewer({
  screenshot,
  originalUrl,
  index,
  total,
  onIndex,
  onClose,
  onDelete,
}: {
  screenshot: ScreenshotView;
  originalUrl: string | null;
  index: number;
  total: number;
  onIndex: (next: number) => void;
  onClose: () => void;
  onDelete: (id: string) => Promise<{ ok: true } | { ok: false; message: string }>;
}) {
  const [zoomed, setZoomed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      if (event.key === "ArrowRight" && index < total - 1) onIndex(index + 1);
      if (event.key === "ArrowLeft" && index > 0) onIndex(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [index, onClose, onIndex, total]);

  // The page behind must not scroll while a full-screen image is open.
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Screenshot"
      className="bg-hero-ground/95 fixed inset-0 z-50 flex flex-col backdrop-blur-sm"
    >
      <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 sm:px-6">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small">
            {screenshot.originalFilename ?? "Screenshot"}
          </span>
          <span className="text-faint block text-small">
            {screenshot.width} × {screenshot.height} · {formatBytes(screenshot.byteSize)} ·{" "}
            {index + 1} of {total}
          </span>
        </span>

        <button
          type="button"
          onClick={() => setZoomed((value) => !value)}
          disabled={!originalUrl}
          className="text-muted hover:text-text inline-flex items-center gap-2 text-small transition-colors duration-150 disabled:opacity-40"
        >
          {zoomed ? (
            <ZoomOut className="size-4" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <ZoomIn className="size-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          {zoomed ? "Fit" : "Actual size"}
        </button>

        <button
          type="button"
          onClick={() => setConfirming(true)}
          className="text-muted hover:text-error inline-flex items-center gap-2 text-small transition-colors duration-150"
        >
          <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
          Delete
        </button>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="text-muted hover:text-text transition-colors duration-150"
        >
          <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {confirming ? (
        <div className="border-line bg-surface border-b px-4 py-4 sm:px-6">
          <p className="text-small">
            Delete this screenshot permanently? The image and its preview are removed from
            Vertsai for good — there is no undo and no recovery. The trade itself is not
            changed.
          </p>
          {error ? <p className="text-error mt-2 text-small">{error}</p> : null}
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const result = await onDelete(screenshot.id);
                if (!result.ok) {
                  setError(result.message);
                  setBusy(false);
                }
              }}
              className="border-error/50 text-text hover:bg-error/10 rounded-full border px-5 py-2 text-small transition-colors duration-150 disabled:opacity-50"
            >
              {busy ? "Deleting…" : "Delete permanently"}
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="text-muted hover:text-text text-small transition-colors duration-150"
            >
              Keep it
            </button>
          </div>
        </div>
      ) : null}

      <div className={cn("min-h-0 flex-1", zoomed ? "overflow-auto" : "overflow-hidden")}>
        {originalUrl ? (
          <div
            className={cn(
              "flex min-h-full w-full",
              zoomed ? "items-start justify-start" : "items-center justify-center p-4",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={originalUrl}
              alt={screenshot.originalFilename ?? "Trade screenshot"}
              width={screenshot.width}
              height={screenshot.height}
              onClick={() => setZoomed((value) => !value)}
              className={cn(
                "select-none",
                zoomed
                  ? "max-w-none cursor-zoom-out"
                  : "max-h-full max-w-full cursor-zoom-in object-contain",
              )}
            />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center">
            <p className="text-muted text-small">
              That screenshot could not be opened. Close this and try again — the link
              Vertsai uses to show it is short-lived by design.
            </p>
          </div>
        )}
      </div>

      {total > 1 ? (
        <div className="border-line flex items-center justify-between border-t px-4 py-3 sm:px-6">
          <button
            type="button"
            onClick={() => onIndex(index - 1)}
            disabled={index === 0}
            className="text-muted hover:text-text text-small transition-colors duration-150 disabled:opacity-30"
          >
            ← Previous
          </button>
          <button
            type="button"
            onClick={() => onIndex(index + 1)}
            disabled={index === total - 1}
            className="text-muted hover:text-text text-small transition-colors duration-150 disabled:opacity-30"
          >
            Next →
          </button>
        </div>
      ) : null}
    </div>
  );
}
