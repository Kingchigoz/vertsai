"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronLeft,
  ChevronRight,
  ImagePlus,
  Loader2,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";

import {
  EXAMPLE_CLASSIFICATIONS,
  EXAMPLE_CLASSIFICATION_LABELS,
  EXAMPLE_CLASSIFICATION_MEANING,
  EXAMPLE_CLASSIFICATION_SHORT_LABELS,
  MAX_EXAMPLES_PER_SETUP,
  MAX_EXAMPLE_CAPTION,
  type ExampleClassification,
} from "@/lib/trading/playbook";
import {
  MAX_SCREENSHOT_BYTES,
  SCREENSHOT_TYPES,
  formatBytes,
} from "@/lib/trading/screenshots";
import { putSigned } from "@/lib/upload-put";
import { cn } from "@/lib/cn";

/**
 * The charts that define a setup.
 *
 * A playbook entry written only in words is a description of a thing nobody can
 * recognise. The examples are what make it teachable — and the classification beside
 * each one is where this differs from a trade's screenshots, because the point being
 * made is not "here is what happened" but "here is what this setup is".
 *
 * ─── Why a losing chart has its own label ──────────────────────────────────────────
 *
 * A trader can only file an example one of two ways: it was textbook, or it was a valid
 * setup that did not work. That second label is the whole argument of the product in a
 * dropdown. Without it, the only charts that survive in a playbook are the ones that
 * made money, and a trader ends up learning their process from their outcomes — which
 * is the habit Vertsai exists to interrupt.
 *
 * The label sits on each chart and is changed there. A single picker above the gallery
 * read as a setting for the next upload — which is what it was — and said nothing about
 * the screenshots already on the page. A new upload starts as textbook and the trader
 * relabels it in place, on the card, where the label is visibly about that chart.
 *
 * ─── The pipeline is the one Trades uses ───────────────────────────────────────────
 *
 * Reserve a slot and a one-shot signed URL, PUT the bytes straight to Cloud Storage,
 * ask the server to read back what actually landed. Same validation, same ownership,
 * same limits, same cleanup. Nothing about images is decided here.
 */
/**
 * The zoom levels a chart steps through, as multiples of its fitted size.
 *
 * Relative to what is on screen, not to the file. Scaling by the native dimensions made
 * the first click useless: a 3024px-wide capture fitted to 831px jumped straight back to
 * 3024px, three and a half times larger, so the only options were the whole chart or a
 * corner of it. Against the fitted size, one step is one step whatever the camera was.
 *
 * One of them, and then the button stops. Fit is for seeing the chart and this is for
 * reading it; a second rung only asked the trader to choose between two magnifications
 * that answer the same question. Everything past "closer" is what panning is for.
 */
const ZOOM_STEPS = [1.15] as const;
type Zoom = "fit" | (typeof ZOOM_STEPS)[number];

export interface ExampleView {
  id: string;
  width: number;
  height: number;
  byteSize: number;
  originalFilename: string | null;
  classification: ExampleClassification;
  caption: string | null;
  previewUrl: string | null;
}

interface Pending {
  key: string;
  name: string;
  progress: number;
  error: string | null;
  exampleId: string | null;
}

/** Leave a two-minute margin before the repository's ten-minute signature expires. */
const ORIGINAL_URL_CACHE_MS = 8 * 60 * 1000;

export interface ExampleActions {
  reserve: (
    setupId: string,
    input: {
      declaredType: string;
      byteSize: number;
      filename: string | null;
      classification: string;
      caption: string;
    },
  ) => Promise<
    | { ok: true; screenshotId: string; uploadUrl: string; headers: Record<string, string> }
    | { ok: false; message: string }
  >;
  finalize: (setupId: string, exampleId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  abandon: (setupId: string, exampleId: string) => Promise<void>;
  update: (
    setupId: string,
    exampleId: string,
    input: { classification: string; caption: string },
  ) => Promise<{ ok: true } | { ok: false; message: string }>;
  remove: (setupId: string, exampleId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  signOriginal: (setupId: string, exampleId: string) => Promise<string | null>;
}

export function SetupExamples({
  setupId,
  examples,
  actions,
}: {
  setupId: string;
  examples: ExampleView[];
  actions: ExampleActions;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [dragging, setDragging] = useState(false);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ id: string; url: string | null } | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const openingRequest = useRef(0);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const signedOriginals = useRef(new Map<string, { url: string; usableUntil: number }>());
  const signingOriginals = useRef(new Map<string, Promise<string | null>>());

  const readyIds = new Set(examples.map((example) => example.id));
  const visiblePending = pending.filter(
    (item) => !item.exampleId || !readyIds.has(item.exampleId),
  );
  const full = examples.length + visiblePending.length >= MAX_EXAMPLES_PER_SETUP;

  const setProgress = (key: string, patch: Partial<Pending>) =>
    setPending((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  const upload = useCallback(
    async (file: File) => {
      const key = `${file.name}:${file.size}:${Date.now()}:${Math.random()}`;
      setPending((current) => [
        ...current,
        {
          key,
          name: file.name || "Pasted chart",
          progress: 0,
          error: null,
          exampleId: null,
        },
      ]);

      const fail = (message: string) => setProgress(key, { error: message });

      // Checked again on the server against the file's own contents; this is only so a
      // trader learns immediately rather than after sending fifteen megabytes.
      if (!(SCREENSHOT_TYPES as readonly string[]).includes(file.type)) {
        return fail("Charts must be PNG, JPEG or WEBP.");
      }
      if (file.size > MAX_SCREENSHOT_BYTES) {
        return fail(
          `That image is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_SCREENSHOT_BYTES)}.`,
        );
      }

      const reserved = await actions
        .reserve(setupId, {
          declaredType: file.type,
          byteSize: file.size,
          filename: file.name || null,
          // Every upload starts here; the label is changed on the card afterwards, where
          // it is visibly attached to the chart it describes.
          classification: "textbook",
          caption: "",
        })
        .catch(() => null);
      if (!reserved) {
        return fail("The upload could not start. Check your connection and try again.");
      }
      if (!reserved.ok) return fail(reserved.message);
      setProgress(key, { exampleId: reserved.screenshotId });

      try {
        await putSigned(reserved.uploadUrl, reserved.headers, file, (fraction) =>
          setProgress(key, { progress: fraction }),
        );
      } catch {
        await actions.abandon(setupId, reserved.screenshotId).catch(() => {});
        return fail("The upload did not complete. Check your connection and try again.");
      }

      const finalized = await actions.finalize(setupId, reserved.screenshotId).catch(() => null);
      if (!finalized) {
        router.refresh();
        return fail(
          "The image uploaded, but confirmation was interrupted. Refresh before uploading it again.",
        );
      }
      if (!finalized.ok) return fail(finalized.message);

      setPending((current) => current.filter((item) => item.key !== key));
    },
    [actions, router, setupId],
  );

  const accept = useCallback(
    (files: FileList | File[] | null) => {
      if (!files) return;
      const room = MAX_EXAMPLES_PER_SETUP - examples.length - visiblePending.length;
      for (const file of Array.from(files).slice(0, Math.max(0, room))) void upload(file);
    },
    [examples.length, upload, visiblePending.length],
  );

  /* Paste, so a chart can go from the screen to the playbook without a file in between. */
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null;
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

  /**
   * Changes what one chart is an example of, or what it says.
   *
   * The existing record is updated — the image is not re-uploaded, re-encoded or
   * re-measured. A trader deciding that a chart they filed as textbook was really a
   * valid setup that lost has changed their mind about it, not changed the chart.
   *
   * One route for both the label and the note, from the card and from the viewer alike.
   * A second path for the note would have been a second note, and two places to read a
   * chart's own words is one place too many.
   */
  const saveExample = async (
    exampleId: string,
    patch: { classification?: ExampleClassification; caption?: string },
  ) => {
    const current = examples.find((example) => example.id === exampleId);
    if (!current) return;

    setSavingId(exampleId);
    setSaveError(null);

    const result = await actions
      .update(setupId, exampleId, {
        /*
         * Both fields always travel together, filled in from the row as it stands. The
         * label and the note are one record, and whichever of them is being changed, the
         * other must arrive unchanged rather than as an empty string — that is what keeps
         * the card and the viewer editing the same single note instead of two.
         */
        classification: patch.classification ?? current.classification,
        caption: patch.caption ?? current.caption ?? "",
      })
      .catch(() => ({
        ok: false as const,
        message: "That example could not be updated. Check your connection and try again.",
      }));

    setSavingId(null);
    if (!result.ok) setSaveError(result.message);
  };

  const signedOriginal = useCallback(
    async (exampleId: string): Promise<string | null> => {
      const cached = signedOriginals.current.get(exampleId);
      if (cached && cached.usableUntil > Date.now()) return cached.url;
      signedOriginals.current.delete(exampleId);

      let signing = signingOriginals.current.get(exampleId);
      if (!signing) {
        signing = actions.signOriginal(setupId, exampleId).catch(() => null);
        signingOriginals.current.set(exampleId, signing);
      }

      const url = await signing;
      signingOriginals.current.delete(exampleId);
      if (url) {
        signedOriginals.current.set(exampleId, {
          url,
          usableUntil: Date.now() + ORIGINAL_URL_CACHE_MS,
        });
      }
      return url;
    },
    [actions, setupId],
  );

  const openAt = useCallback(
    async (index: number, source?: HTMLButtonElement) => {
      const target = examples[index];
      if (!target) return;
      if (source) returnFocus.current = source;

      const request = openingRequest.current + 1;
      openingRequest.current = request;
      setOpeningId(target.id);
      const url = await signedOriginal(target.id);
      if (openingRequest.current !== request) return;

      setOpeningId(null);
      setOpen({ id: target.id, url });
    },
    [examples, signedOriginal],
  );

  const closeViewer = useCallback(() => {
    openingRequest.current += 1;
    setOpeningId(null);
    setOpen(null);
    requestAnimationFrame(() => returnFocus.current?.focus({ preventScroll: true }));
  }, []);

  const openIndex = open ? examples.findIndex((example) => example.id === open.id) : -1;
  const openExample = openIndex >= 0 ? examples[openIndex] : null;

  return (
    <>
      {examples.length > 0 ? (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {examples.map((example, index) => (
            <li key={example.id}>
              <ExampleTile
                example={example}
                busy={openingId === example.id}
                saving={savingId === example.id}
                onOpen={(source) => void openAt(index, source)}
                onExpired={() => router.refresh()}
                onRelabel={(next) => void saveExample(example.id, { classification: next })}
                onNote={(next) => void saveExample(example.id, { caption: next })}
              />
            </li>
          ))}
        </ul>
      ) : null}

      {saveError ? (
        <p role="alert" className="text-error mt-3 text-small">
          {saveError}
        </p>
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
                  <span aria-hidden="true" className="bg-surface-raised mt-2 block h-1 rounded-full">
                    <span
                      className="bg-accent block h-full rounded-full transition-[width] duration-200"
                      style={{ width: `${Math.round(item.progress * 100)}%` }}
                    />
                  </span>
                )}
              </span>
              {item.error ? (
                <button
                  type="button"
                  onClick={() => setPending((c) => c.filter((p) => p.key !== item.key))}
                  className="text-faint hover:text-text shrink-0 text-small transition-colors duration-150"
                >
                  Dismiss
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {/* ── what this chart is an example of, then the chart ── */}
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
          "rounded-lg border border-dashed px-5 py-5 transition-colors duration-150",
          examples.length > 0 && "mt-4",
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

        {examples.length === 0 && visiblePending.length === 0 ? (
          /*
           * No chart yet: the same empty composition the Create form shows, so a setup's
           * chart area reads the same before and after it is saved.
           */
          <div className="flex flex-col items-center py-3 text-center">
            <ImagePlus className="text-muted size-7" strokeWidth={1.5} aria-hidden="true" />
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="text-text hover:text-accent mt-1 py-2.5 text-body font-medium transition-colors duration-150"
            >
              Upload a chart example
            </button>
            <p className="text-muted mt-1 max-w-[38ch] text-small">
              A screenshot that shows this setup with clear entry, stop and target levels. Drop it here or paste it.
            </p>
            <p className="text-faint mt-2 text-[0.75rem]">PNG, JPEG or WEBP</p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={full}
              onClick={() => inputRef.current?.click()}
              className="border-line-strong text-text hover:bg-surface inline-flex h-10 items-center gap-2 rounded-lg border px-4 text-small whitespace-nowrap transition-colors duration-150 disabled:cursor-not-allowed max-sm:h-11"
            >
              <ImagePlus className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
              Add example
            </button>
            <p className="text-faint text-small">
              {full
                ? `That is all ${MAX_EXAMPLES_PER_SETUP} examples this setup holds.`
                : "Drop charts here, or paste one straight from your clipboard."}
            </p>
          </div>
        )}
      </div>

      {open && openExample ? (
        <ExampleViewer
          key={openExample.id}
          setupId={setupId}
          example={openExample}
          originalUrl={open.url}
          index={openIndex}
          total={examples.length}
          navigating={openingId !== null}
          actions={actions}
          onIndex={(next) => void openAt(next)}
          onClose={closeViewer}
          onDeleted={() => {
            signedOriginals.current.delete(openExample.id);
            closeViewer();
          }}
        />
      ) : null}
    </>
  );
}

function ExampleTile({
  example,
  busy,
  saving,
  onOpen,
  onExpired,
  onRelabel,
  onNote,
}: {
  example: ExampleView;
  busy: boolean;
  saving: boolean;
  onOpen: (source: HTMLButtonElement) => void;
  onExpired: () => void;
  onRelabel: (next: ExampleClassification) => void;
  onNote: (next: string) => void;
}) {
  const expired = useRef(false);

  useEffect(() => {
    expired.current = false;
  }, [example.previewUrl]);

  return (
    <div className="border-line bg-surface overflow-hidden rounded-xl border">
      <button
        type="button"
        onClick={(event) => onOpen(event.currentTarget)}
        disabled={busy}
        aria-busy={busy}
        className="group relative block w-full"
        style={{ aspectRatio: `${example.width} / ${example.height}` }}
      >
        {example.previewUrl ? (
          /* Already a small server-made WebP; next/image would re-optimise a signed URL
             that changes every ten minutes for no gain. */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={example.previewUrl}
            alt={example.caption ?? example.originalFilename ?? "Setup example"}
            width={example.width}
            height={example.height}
            loading="lazy"
            decoding="async"
            onError={() => {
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
        {busy ? (
          <span className="bg-hero-ground/50 absolute inset-0 flex items-center justify-center">
            <Loader2 className="text-text size-5 animate-spin" aria-hidden="true" />
          </span>
        ) : null}
      </button>

      {/*
       * The label belongs to this chart, so it sits on this chart and is changed here.
       * A single picker above the gallery read as a setting for the next upload, which
       * is exactly what it was — and told a trader nothing about the five screenshots
       * already on the page.
       *
       * Two buttons rather than a dropdown: there are only ever two answers, and both
       * of them should be readable without opening anything.
       */}
      <div className="border-line border-t p-3">
        <div
          role="group"
          aria-label="What this chart is an example of"
          className="border-line flex rounded-full border p-0.5"
        >
          {EXAMPLE_CLASSIFICATIONS.map((value) => {
            const active = example.classification === value;

            return (
              <button
                key={value}
                type="button"
                onClick={() => {
                  if (!active) onRelabel(value);
                }}
                disabled={saving}
                aria-pressed={active}
                title={EXAMPLE_CLASSIFICATION_MEANING[value]}
                className={cn(
                  "flex-1 rounded-full px-2.5 py-1.5 text-small transition-colors duration-150 disabled:opacity-60",
                  active
                    ? "bg-accent/[0.12] text-accent"
                    : "text-muted hover:text-text",
                )}
              >
                <span className="sr-only">{EXAMPLE_CLASSIFICATION_LABELS[value]}</span>
                <span aria-hidden="true">
                  {EXAMPLE_CLASSIFICATION_SHORT_LABELS[value]}
                  {active ? " ✓" : ""}
                </span>
              </button>
            );
          })}
        </div>

        {/*
          * The note, editable here rather than only behind a click. Keyed on its own
          * value so a save made in the viewer replaces what the card holds: the key
          * changes only when the stored note does, which is never while it is being
          * typed in, so nothing is reset out from under anybody.
          */}
        <ExampleNote
          key={example.caption ?? ""}
          exampleId={example.id}
          note={example.caption ?? ""}
          disabled={saving}
          onCommit={onNote}
        />
      </div>
    </div>
  );
}

/**
 * A chart's own note, on its card.
 *
 * The same one field the viewer edits, through the same action onto the same record —
 * there is one note per screenshot and this is a second door to it, not a second note.
 *
 * Committed on blur rather than behind a Save button, because the label beside it has
 * always saved on click and a card with one control that needs confirming and one that
 * does not is a card that teaches nothing. Nothing is sent unless the text actually
 * changed, so tabbing through a gallery writes nothing.
 */
function ExampleNote({
  exampleId,
  note,
  disabled,
  onCommit,
}: {
  exampleId: string;
  note: string;
  disabled: boolean;
  onCommit: (next: string) => void;
}) {
  const [value, setValue] = useState(note);

  const commit = () => {
    // The server trims before storing, so a note that only gained spaces is not a change.
    if (value.trim() === note.trim()) return;
    onCommit(value);
  };

  return (
    <>
      <label htmlFor={`note-${exampleId}`} className="sr-only">
        Note about this chart
      </label>
      <input
        id={`note-${exampleId}`}
        value={value}
        maxLength={MAX_EXAMPLE_CAPTION}
        disabled={disabled}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        // Enter finishes the note; blur does the saving, so there is only one way in.
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        placeholder="Add a note about what this chart shows."
        /*
         * Raised off the card, not cut out of it. The viewer's copy of this field sits on
         * --color-hero-ground because it floats over a near-black backdrop; the same fill
         * inside a --color-surface card reads as a black strip bolted underneath rather
         * than part of the card. --color-surface-raised is the step above the card the
         * app already uses for controls inside one, and --color-faint was tuned against
         * it, so the placeholder stays muted and still legible.
         *
         * rounded-xl to match the card and every other input in the app. The teal focus
         * ring is the global :focus-visible outline — nothing to add here.
         */
        className="bg-surface-raised border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong mt-3 h-10 w-full min-w-0 rounded-xl border px-3.5 text-small transition-colors duration-150 disabled:opacity-50"
      />
    </>
  );
}

/**
 * Full-size inspection, with the label and caption editable in place.
 *
 * Opens on the untouched original: the detail in a chart is the reason it was kept.
 * Fit by default, one click to true scale.
 */
function ExampleViewer({
  setupId,
  example,
  originalUrl,
  index,
  total,
  navigating,
  actions,
  onIndex,
  onClose,
  onDeleted,
}: {
  setupId: string;
  example: ExampleView;
  originalUrl: string | null;
  index: number;
  total: number;
  navigating: boolean;
  actions: ExampleActions;
  onIndex: (next: number) => void;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const [zoom, setZoom] = useState<Zoom>("fit");
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  /** The chart's rendered size while fitted — what the zoom levels are multiples of. */
  const [fitWidth, setFitWidth] = useState<number | null>(null);
  /** Where the chart sits relative to centred, in CSS pixels. Centred is {0,0}. */
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const dragMoved = useRef(false);
  const [classification, setClassification] = useState(example.classification);
  const [caption, setCaption] = useState(example.caption ?? "");
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const zoomed = zoom !== "fit";

  /*
   * Measured from the element rather than recomputed from the constraints. The fitted
   * size is the product of the frame, the padding and object-contain, and the browser
   * has already worked all of that out — deriving it a second time in JavaScript would
   * be a copy of the CSS that drifts the first time either changes.
   *
   * Only ever while fitted: once zoomed, the element is no longer showing the fit size.
   */
  const measureFit = useCallback(() => {
    const img = imgRef.current;
    // getBoundingClientRect includes the pan transform, so only read it while fitted —
    // which is also the only state whose width the zoom levels are multiples of.
    if (img && zoom === "fit") setFitWidth(img.getBoundingClientRect().width);
  }, [zoom]);

  useEffect(() => {
    if (zoom !== "fit") return;
    const onResize = () => measureFit();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [zoom, measureFit]);

  /**
   * Changing the zoom always re-centres. Carrying a pan across a zoom change would
   * leave the chart at an offset measured against a size it no longer has, and the
   * only sure way back from "where did my chart go" is the middle.
   */
  const changeZoom = (next: Zoom | ((current: Zoom) => Zoom)) => {
    setZoom(next);
    setPan({ x: 0, y: 0 });
  };

  const stepZoom = (direction: 1 | -1) => {
    changeZoom((current) => {
      if (current === "fit") return direction === 1 ? ZOOM_STEPS[0] : "fit";
      const at = ZOOM_STEPS.indexOf(current);
      const next = at + direction;
      // Stepping below the first level returns to Fit rather than stopping dead.
      if (next < 0) return "fit";
      return ZOOM_STEPS[Math.min(next, ZOOM_STEPS.length - 1)];
    });
  };

  /**
   * How far the chart may travel from centre, per axis.
   *
   * Two limits, and the larger wins:
   *
   *   (content - frame) / 2   pan until the chart's own edge reaches the frame's edge.
   *                           This is the only limit that matters for a chart bigger
   *                           than the frame, and it never shows empty space.
   *   frame / 2               pan until the chart's centre reaches the frame's edge.
   *
   * The second is what makes a chart that already fits movable at all. Fit is capped at
   * 58vh, so a 3:2 chart at 115% is taller than the frame and still far narrower than
   * it — with only the first limit there is nothing to pan to sideways, which is exactly
   * what felt broken. Because the centre can never leave the frame, at least half the
   * chart is always on screen, so it cannot be thrown out of the viewport.
   */
  const clampPan = useCallback((next: { x: number; y: number }) => {
    const frame = frameRef.current;
    const img = imgRef.current;
    if (!frame || !img) return { x: 0, y: 0 };

    // offsetWidth/Height are the laid-out size, unaffected by the transform on the image.
    const reach = (content: number, within: number) =>
      Math.max((content - within) / 2, within / 2);
    const maxX = reach(img.offsetWidth, frame.clientWidth);
    const maxY = reach(img.offsetHeight, frame.clientHeight);

    return {
      x: Math.min(maxX, Math.max(-maxX, next.x)),
      y: Math.min(maxY, Math.max(-maxY, next.y)),
    };
  }, []);

  /**
   * Dragging the chart around once it is zoomed.
   *
   * A transform rather than scroll position: a scroll container can only move within its
   * own overflow, and on both axes there frequently is none — which is precisely why
   * left-right panning did nothing while up-down worked. The offset is ours, so both
   * axes behave the same way and the limits above are the only thing that stops them.
   *
   * Pointer events rather than mouse ones, so a stylus and a touch drag work the same
   * way without a second code path.
   */
  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!zoomed || event.button !== 0) return;

    drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
    dragMoved.current = false;
    setDragging(true);
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!start) return;

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    // Past a few pixels this was a drag, not a click, and must not also toggle the zoom.
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) dragMoved.current = true;

    // The chart follows the cursor, on both axes, with no preferred direction.
    setPan(clampPan({ x: start.panX + dx, y: start.panY + dy }));
  };

  /**
   * The wheel and the trackpad, panning the same offset.
   *
   * Registered by hand because it must be non-passive: a two-finger sideways swipe is a
   * horizontal wheel event, and swallowing it here is what stops the browser turning it
   * into a back-gesture — or, on a page that scrolls, into navigation past the chart.
   */
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || !zoomed) return;

    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const lines = event.deltaMode === 1 ? 16 : 1;
      setPan((current) =>
        clampPan({
          x: current.x - event.deltaX * lines,
          y: current.y - event.deltaY * lines,
        }),
      );
    };

    frame.addEventListener("wheel", onWheel, { passive: false });
    return () => frame.removeEventListener("wheel", onWheel);
  }, [zoomed, clampPan]);

  const endPointer = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    drag.current = null;
    setDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const dirty =
    classification !== example.classification || caption.trim() !== (example.caption ?? "");

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  const save = async (): Promise<boolean> => {
    setBusy(true);
    setError(null);
    const result = await actions
      .update(setupId, example.id, { classification, caption })
      .catch(() => ({
        ok: false as const,
        message: "That example could not be updated. Check your connection and try again.",
      }));
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return false;
    }
    return true;
  };

  const move = async (next: number) => {
    if (dirty && !(await save())) return;
    onIndex(next);
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const field = target?.closest<HTMLElement>("input, textarea, [contenteditable='true']");

      /*
       * Escape undoes one thing at a time, innermost first: the field being typed in,
       * then the zoom, then the viewer. Closing outright from inside a half-written note
       * would throw the note away, and closing from a zoomed chart would take both the
       * magnification and the place in it — each a bigger loss than the key implies.
       */
      if (event.key === "Escape") {
        if (field) {
          // Step out of the note. Nothing is discarded; Save and Cancel still apply.
          field.blur();
          return;
        }
        if (zoomed) {
          changeZoom("fit");
          return;
        }
        onClose();
        return;
      }

      if (field) return;

      /*
       * Zoomed, the arrows move the chart. Leaving them on the gallery would mean a
       * glance sideways at a detail jumped to a different screenshot, losing both the
       * place and the zoom — the surprise this whole viewer exists to avoid.
       */
      if (zoomed) {
        const step = 80;
        const by: Record<string, { x: number; y: number }> = {
          ArrowLeft: { x: step, y: 0 },
          ArrowRight: { x: -step, y: 0 },
          ArrowUp: { x: 0, y: step },
          ArrowDown: { x: 0, y: -step },
        };
        const nudge = by[event.key];
        if (!nudge) return;
        event.preventDefault();
        setPan((current) => clampPan({ x: current.x + nudge.x, y: current.y + nudge.y }));
        return;
      }

      if (event.key === "ArrowRight" && index < total - 1) void move(index + 1);
      if (event.key === "ArrowLeft" && index > 0) void move(index - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Setup example"
      className="bg-hero-ground/95 fixed inset-0 z-50 flex flex-col backdrop-blur-sm"
    >
      <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-2 border-b px-4 py-3 sm:px-6">
        <span className="min-w-0 flex-1">
          <span className="block truncate text-small">
            {example.originalFilename ?? "Chart"}
          </span>
          <span className="text-faint block text-small">
            {example.width} × {example.height} · {formatBytes(example.byteSize)} · {index + 1} of{" "}
            {total}
          </span>
        </span>

        {/*
         * Zoom, as steps rather than a switch. The label doubles as the way back to Fit,
         * so returning to the whole chart is always one click regardless of how far in
         * the trader has gone.
         */}
        <span className="border-line flex shrink-0 items-center rounded-full border p-0.5">
          <button
            type="button"
            onClick={() => stepZoom(-1)}
            disabled={!originalUrl || zoom === "fit"}
            aria-label="Zoom out"
            className="text-muted hover:text-text flex size-7 items-center justify-center rounded-full transition-colors duration-150 disabled:opacity-30"
          >
            <ZoomOut className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => changeZoom("fit")}
            disabled={!originalUrl || zoom === "fit"}
            title="Fit the whole chart"
            className="text-muted hover:text-text min-w-[3.5rem] px-1 text-center text-small tabular-nums transition-colors duration-150 disabled:opacity-100"
          >
            {zoom === "fit" ? "Fit" : `${Math.round(zoom * 100)}%`}
          </button>

          <button
            type="button"
            onClick={() => stepZoom(1)}
            disabled={
              !originalUrl || !fitWidth || zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]
            }
            aria-label="Zoom in"
            className="text-muted hover:text-text flex size-7 items-center justify-center rounded-full transition-colors duration-150 disabled:opacity-30"
          >
            <ZoomIn className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </span>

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
            Delete this example permanently? The chart and its preview are removed from
            Vertsai for good — there is no undo. The setup itself is not changed.
          </p>
          {error ? <p className="text-error mt-2 text-small">{error}</p> : null}
          <div className="mt-4 flex flex-wrap items-center gap-4">
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                const result = await actions.remove(setupId, example.id).catch(() => ({
                  ok: false as const,
                  message: "That example could not be deleted. Check your connection and try again.",
                }));
                if (result.ok) onDeleted();
                else {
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

      {/*
       * The viewing frame.
       *
       * It is the flex column's only growing row, so its height is exactly what is left
       * between the header and the controls — which is what Fit should use. An earlier
       * attempt capped the image at a fixed 768x480 to stop it dominating; that traded
       * one problem for the opposite one and left a chart marooned in black on a large
       * display. Fit now simply fills the frame, and restraint comes from the zoom
       * levels rather than from refusing to show the chart properly.
       */}
      <div
        ref={frameRef}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        className={cn(
          "relative min-h-0 flex-1 overflow-hidden",
          // touch-none while zoomed: the drag below owns both axes, so the browser must
          // not also read a sideways swipe as a scroll or a back-gesture.
          zoomed && "touch-none",
          zoomed && (dragging ? "cursor-grabbing" : "cursor-grab"),
        )}
      >
        {originalUrl ? (
          <div
            className={cn(
              // Always centred. The chart is moved by a transform on the image itself, so
              // this box never has to grow, overflow or scroll to make panning possible.
              "flex min-h-full w-full items-center justify-center p-4 lg:p-6",
            )}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={originalUrl}
              alt={example.caption ?? "Setup example"}
              width={example.width}
              height={example.height}
              draggable={false}
              onClick={() => {
                // A drag that ended over the image is not a click on it.
                if (dragMoved.current) {
                  dragMoved.current = false;
                  return;
                }
                changeZoom((current) => (current === "fit" ? ZOOM_STEPS[0] : "fit"));
              }}
              ref={imgRef}
              onLoad={measureFit}
              style={
                zoomed && fitWidth
                  ? {
                      // Sizing is unchanged; only the translate is new.
                      width: fitWidth * zoom,
                      maxWidth: "none",
                      transform: `translate3d(${pan.x}px, ${pan.y}px, 0)`,
                    }
                  : undefined
              }
              className={cn(
                "select-none",
                zoomed
                  // shrink-0: the wrapper is a flex box, and a flex item's default is to
                  // shrink to fit it — the one thing a zoomed chart must never do.
                  ? "h-auto max-w-none shrink-0 will-change-transform"
                  : cn(
                      "max-h-full max-w-full cursor-zoom-in object-contain",
                      /*
                       * Fit is an overview, not an inspection. Now that the chart can be
                       * stepped to 200% and dragged around, the default no longer has to
                       * carry that job, so it holds back and leaves margin.
                       *
                       * 58vh rather than the 70vh it looks like it should be: the frame
                       * is already the viewport minus roughly 272px of header, controls
                       * and padding, which is 66% of an 800px laptop and 70% of a 900px
                       * one. A 70vh cap sits at or above that and changes nothing on the
                       * machines most likely to see it — the same trap a 68vh cap fell
                       * into here before. 58vh is below the frame at every common height,
                       * so it actually binds, and the result holds near 58% of the screen
                       * from a 13" laptop to a 27" display rather than drifting.
                       *
                       * Desktop only. Below lg the frame is the right size already.
                       */
                      "lg:max-h-[58vh] lg:max-w-[75vw]",
                    ),
              )}
            />
          </div>
        ) : (
          <div className="flex h-full items-center justify-center px-6 text-center">
            <p className="text-muted text-small">
              That chart could not be opened. Close this and try again — the link Vertsai
              uses to show it is short-lived by design.
            </p>
          </div>
        )}

        {navigating ? (
          <div className="bg-hero-ground/45 pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 className="text-text size-6 animate-spin" aria-label="Opening chart" />
          </div>
        ) : null}

        {total > 1 && !zoomed ? (
          <>
            <button
              type="button"
              onClick={() => void move(index - 1)}
              disabled={index === 0 || busy || navigating}
              aria-label="Previous chart"
              className="border-line bg-hero-ground/85 text-muted hover:border-line-strong hover:text-text absolute top-1/2 left-3 flex -translate-y-1/2 items-center gap-1 rounded-full border px-3 py-2 text-small shadow-lg backdrop-blur-sm transition-colors duration-150 disabled:opacity-25 sm:left-5"
            >
              <ChevronLeft className="size-4" strokeWidth={1.75} aria-hidden="true" />
              <span className="hidden sm:inline">Previous</span>
            </button>
            <button
              type="button"
              onClick={() => void move(index + 1)}
              disabled={index === total - 1 || busy || navigating}
              aria-label="Next chart"
              className="border-line bg-hero-ground/85 text-muted hover:border-line-strong hover:text-text absolute top-1/2 right-3 flex -translate-y-1/2 items-center gap-1 rounded-full border px-3 py-2 text-small shadow-lg backdrop-blur-sm transition-colors duration-150 disabled:opacity-25 sm:right-5"
            >
              <span className="hidden sm:inline">Next</span>
              <ChevronRight className="size-4" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </>
        ) : null}
      </div>

      {/* A compact inspector bar keeps the chart, rather than the form, in command. */}
      <div className="border-line bg-surface/95 border-t px-4 py-3 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 lg:flex-row lg:items-center">
          <div
            role="group"
            aria-label="What this chart is an example of"
            className="border-line flex shrink-0 rounded-full border p-0.5"
          >
            {EXAMPLE_CLASSIFICATIONS.map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => setClassification(value)}
                disabled={busy || navigating}
                aria-pressed={classification === value}
                className={cn(
                  "flex-1 rounded-full px-3 py-1.5 text-small transition-colors duration-150 disabled:opacity-50 lg:flex-none",
                  classification === value
                    ? "bg-accent/[0.12] text-accent"
                    : "text-muted hover:text-text",
                )}
              >
                {EXAMPLE_CLASSIFICATION_SHORT_LABELS[value]}
              </button>
            ))}
          </div>

          <label htmlFor={`caption-${example.id}`} className="sr-only">
            Caption
          </label>
          <input
            id={`caption-${example.id}`}
            value={caption}
            maxLength={MAX_EXAMPLE_CAPTION}
            disabled={busy || navigating}
            onChange={(event) => setCaption(event.target.value)}
            placeholder="Add a note about what this chart shows."
            className="bg-hero-ground/55 border-line text-text placeholder:text-faint hover:border-line-strong focus:border-line-strong h-10 min-w-0 flex-1 rounded-xl border px-3.5 text-small transition-colors duration-150 disabled:opacity-50"
          />

          {dirty ? (
            <div className="flex shrink-0 items-center gap-3">
              <button
                type="button"
                onClick={() => void save()}
                disabled={busy || navigating}
                className="bg-linear-to-r from-accent to-accent-deep text-bg hover:from-accent-light hover:to-accent rounded-full px-4 py-1.5 text-small font-medium transition-colors duration-150 disabled:opacity-60"
              >
                {busy ? "Saving…" : "Save"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setClassification(example.classification);
                  setCaption(example.caption ?? "");
                  setError(null);
                }}
                disabled={busy || navigating}
                className="text-muted hover:text-text text-small transition-colors duration-150 disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
          ) : null}
        </div>
        {error && !confirming ? (
          <p role="alert" className="text-error mx-auto mt-2 max-w-6xl text-small">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
