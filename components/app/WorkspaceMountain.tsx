import Image from "next/image";

import { APP_ARTWORK, ContourArt } from "@/components/brand/ContourArt";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import mountainDark from "@/public/brand/mountain.png";
import mountainLight from "@/public/brand/mountain-light.png";

/* Same reason as the rail: the dev server does not fingerprint, so it asks by path. */
const ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/**
 * The rail's own peak, laid across the upper right of a workspace as atmosphere, not as a
 * picture: masked so it dissolves leftward before it reaches the heading and downward
 * before it reaches the first row of content. Because it fades into transparency rather
 * than into a painted colour, it meets whatever ground the theme has — there is no band
 * underneath it and no rectangle for daylight to expose. Night uses the dusk plate turned
 * down toward the product's teal ground; daylight uses the pale plate.
 *
 * It is positioned against the nearest `relative isolate` box spanning the workspace and
 * adds no height to the page. Pages and their loading boundaries draw it with the same
 * plate, geometry and `sizes`, so a cold visit starts the download with the skeleton and
 * the page that replaces it reuses that download: the mountain never arrives after the
 * heading.
 *
 * One depth everywhere, deliberately. A skeleton cannot know which page it stands in for —
 * Account Detail and the Playbook forms load behind their section's skeleton — so a page
 * with a shallower mountain would visibly shorten it on arrival. Content surfaces are
 * opaque, so the mountain only ever shows in the band above and between them.
 */
export function WorkspaceMountain({ theme }: { theme: Theme }) {
  const light = theme === "light";
  const plate = ARTWORK_IS_DIRECT ? (light ? "/brand/mountain-light.png" : "/brand/mountain.png") : light ? mountainLight : mountainDark;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[clamp(14rem,16vw,19rem)] overflow-hidden">
      <div
        className="absolute inset-y-0 right-0 w-full md:w-[68%]"
        style={{
          maskImage:
            "linear-gradient(to right, transparent 0%, #000 60%), linear-gradient(to bottom, #000 20%, transparent 92%)",
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, #000 60%), linear-gradient(to bottom, #000 20%, transparent 92%)",
          maskComposite: "intersect",
          WebkitMaskComposite: "source-in",
        }}
      >
        {APP_ARTWORK !== "mountain" ? (
          <ContourArt name="workspace" className="opacity-90" />
        ) : (
          <Image
            src={plate}
            alt=""
            fill
            priority
            unoptimized={ARTWORK_IS_DIRECT}
            sizes="(min-width: 768px) 68vw, 100vw"
            className={cn(
              "object-cover",
              light ? "object-[50%_50%] opacity-60" : "object-[50%_36%] opacity-55 [filter:var(--workspace-plate-filter,saturate(0.5)_brightness(0.78)_contrast(1.08))]",
            )}
          />
        )}
      </div>
    </div>
  );
}

/**
 * A workspace with the mountain behind its upper region.
 *
 * Reaches out through the main column's side padding and pads straight back in, so the
 * content box is exactly where it was — nothing moves, and a child that already bleeds to
 * the edge (Account Detail) still lands on the same edge. No theme, no mountain: a
 * loading boundary that cannot read the theme draws nothing rather than guess.
 */
export function WorkspaceBackdrop({ theme, children }: { theme: Theme | null; children: React.ReactNode }) {
  return (
    <div className="relative isolate -mx-5 px-5 sm:-mx-10 sm:px-10">
      {theme ? <WorkspaceMountain theme={theme} /> : null}
      {children}
    </div>
  );
}
