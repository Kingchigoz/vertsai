"use client";

import { useCallback, useRef, useState } from "react";
import { Maximize2 } from "lucide-react";

import { SetupCover } from "@/components/app/SetupCover";
import { ScreenshotViewer } from "@/components/app/media/ScreenshotViewer";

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
  const opener = useRef<HTMLElement | null>(null);
  const fallback = useRef<HTMLElement | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const loadOriginal = useCallback((id: string) => signOriginal(setupId, id), [setupId, signOriginal]);
  const open = (at: number, source: HTMLButtonElement) => {
    opener.current = source;
    setIndex(at);
  };

  if (shots.length === 0) return null;
  const [cover, ...others] = shots;

  return (
    <>
      <figure ref={fallback} tabIndex={-1} className="flex flex-1 flex-col">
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

      {index !== null ? <ScreenshotViewer
        label={`${setupName}: screenshot`}
        shots={shots}
        index={index}
        onIndex={setIndex}
        onClose={() => setIndex(null)}
        signOriginal={loadOriginal}
        opener={opener}
        fallback={fallback}
        wrapNavigation
      /> : null}
    </>
  );
}
