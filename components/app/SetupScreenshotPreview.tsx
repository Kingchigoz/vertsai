"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Maximize2, X } from "lucide-react";

import { SetupCover } from "@/components/app/SetupCover";
import { cn } from "@/lib/cn";

export interface PreviewShot {
  id: string;
  /** The signed preview, shown at once and while the original is fetched. */
  previewUrl: string;
  width: number;
  height: number;
  caption: string | null;
  label: string;
}

/**
 * A setup's screenshots on its page, and a larger view of any of them.
 *
 * The same stored screenshots the edit gallery manages, read-only here. Pressing one opens it
 * over the page in a native modal dialog: Escape and the Close button close it, as does a
 * press on the backdrop, and focus returns to the screenshot that opened it. The dialog shows
 * the preview straight away and swaps in the full-size original once its short-lived link is
 * signed, fitted whole to the window, never cropped.
 */
export function SetupScreenshotPreview({
  setupId,
  setupName,
  shots,
  signOriginal,
}: {
  setupId: string;
  setupName: string;
  shots: PreviewShot[];
  signOriginal: (setupId: string, exampleId: string) => Promise<string | null>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [originals, setOriginals] = useState<Record<string, string>>({});
  const requested = useRef(new Set<string>());

  const current = index === null ? null : shots[index];

  const load = useCallback(
    (shot: PreviewShot) => {
      if (requested.current.has(shot.id)) return;
      requested.current.add(shot.id);
      void signOriginal(setupId, shot.id)
        .then((url) => {
          if (url) setOriginals((all) => ({ ...all, [shot.id]: url }));
          else requested.current.delete(shot.id);
        })
        .catch(() => requested.current.delete(shot.id));
    },
    [setupId, signOriginal],
  );

  const open = (at: number, source: HTMLButtonElement) => {
    opener.current = source;
    setIndex(at);
    load(shots[at]!);
    dialog.current?.showModal();
  };

  // The next index is worked out here, not in a state updater: fetching the original calls a
  // server action, which must not run while React is rendering.
  const step = useCallback(
    (by: 1 | -1) => {
      if (index === null) return;
      const next = (index + by + shots.length) % shots.length;
      setIndex(next);
      load(shots[next]!);
    },
    [index, load, shots],
  );

  // The page behind stays put while the preview is open.
  useEffect(() => {
    if (index === null) return;
    const root = document.documentElement;
    const before = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = before;
    };
  }, [index]);

  if (shots.length === 0) return null;
  const [cover, ...others] = shots;

  return (
    <>
      <figure className="flex flex-1 flex-col">
        <button
          type="button"
          onClick={(event) => open(0, event.currentTarget)}
          aria-label={`View the ${setupName} screenshot larger`}
          aria-haspopup="dialog"
          className="group border-line bg-hero-ground relative flex aspect-[2/1] w-full cursor-zoom-in items-center overflow-hidden rounded-lg border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <SetupCover src={cover!.previewUrl} alt={cover!.caption ?? `Screenshot of ${setupName}`} className="h-full w-full object-contain" />
          {/* What the screenshot is an example of, and that it opens larger, sit on the image itself. */}
          <span className="absolute bottom-3 left-3 rounded-lg bg-black/60 px-2.5 py-1.5 text-[0.75rem] text-white backdrop-blur-sm">
            {cover!.label}
          </span>
          <span
            aria-hidden="true"
            className="absolute right-3 bottom-3 flex items-center gap-1.5 rounded-lg bg-black/60 px-2.5 py-1.5 text-[0.75rem] text-white backdrop-blur-sm transition-colors duration-150 group-hover:bg-black/75"
          >
            <Maximize2 className="size-3.5" strokeWidth={2} />
            View larger
          </span>
        </button>
        {cover!.caption ? <figcaption className="text-muted mt-2.5 text-small">{cover!.caption}</figcaption> : null}
        {others.length > 0 ? (
          <ul className="mt-2 flex gap-2 overflow-x-auto">
            {others.map((shot, at) => (
              <li key={shot.id} className="shrink-0">
                <button
                  type="button"
                  onClick={(event) => open(at + 1, event.currentTarget)}
                  aria-label={`View screenshot ${at + 2} of ${shots.length} larger`}
                  aria-haspopup="dialog"
                  className="border-line bg-hero-ground block h-12 w-[5.5rem] cursor-zoom-in overflow-hidden rounded-md border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  <SetupCover src={shot.previewUrl} alt="" className="h-full w-full object-cover" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </figure>

      <dialog
        ref={dialog}
        aria-label={`${setupName}: screenshot`}
        onClose={() => {
          setIndex(null);
          // The browser restores focus itself; this makes sure it lands on the screenshot pressed.
          opener.current?.focus({ preventScroll: true });
        }}
        onClick={(event) => {
          // A press on the dialog itself is a press on the backdrop around the image.
          if (event.target === event.currentTarget) event.currentTarget.close();
        }}
        onKeyDown={(event) => {
          if (shots.length < 2) return;
          if (event.key === "ArrowRight") step(1);
          if (event.key === "ArrowLeft") step(-1);
        }}
        className="m-0 h-dvh max-h-none w-dvw max-w-none overflow-hidden bg-transparent p-0 text-white backdrop:bg-hero-ground/90 backdrop:backdrop-blur-sm"
      >
        {current ? (
          <div className="pointer-events-none flex h-full flex-col items-center justify-center gap-3 px-4 pt-16 pb-6 sm:px-16">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={current.id}
              src={originals[current.id] ?? current.previewUrl}
              alt={current.caption ?? `Screenshot of ${setupName}`}
              width={current.width}
              height={current.height}
              /*
               * Sized by the screenshot's own proportions, not by whichever file is showing, so the
               * small preview and the original that replaces it fill the same box without a jump:
               * as wide as the window allows, as tall as the space under the controls allows.
               */
              style={{
                aspectRatio: `${current.width} / ${current.height}`,
                width: `min(100%, calc((100dvh - 9rem) * ${current.width / current.height}))`,
              }}
              className="pointer-events-auto h-auto rounded-lg object-contain shadow-[0_24px_60px_-20px_rgb(0_0_0/0.8)]"
            />
            <p className="pointer-events-auto flex max-w-[65ch] flex-wrap items-center justify-center gap-x-3 gap-y-1 text-center text-small text-white/80">
              <span className="text-white">{current.label}</span>
              {current.caption ? <span>{current.caption}</span> : null}
              {shots.length > 1 ? (
                <span className="tabular-nums text-white/60">
                  {index! + 1} of {shots.length}
                </span>
              ) : null}
            </p>
          </div>
        ) : null}

        <button
          type="button"
          onClick={() => dialog.current?.close()}
          className="absolute top-4 right-4 flex h-11 items-center gap-2 rounded-full bg-white/10 pr-4 pl-3 text-small text-white transition-colors duration-150 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          <X className="size-4" strokeWidth={2} aria-hidden="true" />
          Close
        </button>

        {shots.length > 1 ? (
          <>
            <NavButton side="left" label="Previous screenshot" onClick={() => step(-1)}>
              <ChevronLeft className="size-5" strokeWidth={2} aria-hidden="true" />
            </NavButton>
            <NavButton side="right" label="Next screenshot" onClick={() => step(1)}>
              <ChevronRight className="size-5" strokeWidth={2} aria-hidden="true" />
            </NavButton>
          </>
        ) : null}
      </dialog>
    </>
  );
}

function NavButton({
  side,
  label,
  onClick,
  children,
}: {
  side: "left" | "right";
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "absolute top-1/2 flex size-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 text-white transition-colors duration-150 hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white",
        side === "left" ? "left-3 sm:left-4" : "right-3 sm:right-4",
      )}
    >
      {children}
    </button>
  );
}
