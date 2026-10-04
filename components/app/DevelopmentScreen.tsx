import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import { DevelopmentFirstRun } from "@/components/app/DevelopmentFirstRun";

/**
 * The Development screen: its wall, its header and its first-run invitation.
 *
 * Shared by the page and its loading screen, so the two are the same screen. The only part
 * that depends on the trader is the account chooser, passed as `chooser`: the real one from
 * the page, a box of the same size from a loading screen that knows the trader has an account,
 * and nothing for a trader with none.
 */
export function DevelopmentScreen({ theme, chooser }: { theme: Theme; chooser: React.ReactNode }) {
  return (
    /* No bottom padding: the hero below reaches the window's edge, and this would stop it. */
    <div
      className={cn(
        "flex flex-col gap-6 pt-6",
        /*
         * ─── Why this page has a surface of its own in one theme ──────────────────
         *
         * Because in that theme the page and the picture on it are not the same room.
         *
         * The dark plate's wall and the product's dark ground are ten levels apart, so the
         * hero can simply arrive out of the page and nobody can say where. The day plate's
         * wall and the product's near-white ground are a hundred and nineteen apart, and no
         * gradient closes that without either drawing a band of its own or bleaching the
         * room to hide it. The reference does not try: it sets the heading, the subtitle
         * and the chooser on the wall and lets the wall carry on above the desk.
         *
         * So in daylight this page is walled. The tone is the plate's own family, the
         * hero's washes are mixed from the very same token, and the negative margins take
         * it out to the edges the shell pads — which is what makes the join under the
         * chooser vanish rather than merely soften: there is no second colour to join to.
         * The padding puts the content back exactly where it was, so neither theme moves:
         * each negative margin is cancelled by the padding beside it, including at the
         * foot, where the hero's own bleed would otherwise end the wall a shell's padding
         * short of the window and leave a notch of page in the left gutter.
         *
         * Scoped to this page and this theme. The rail, every other route and the dark
         * Development page keep the ground they were designed on.
         */
        theme === "light" &&
          "bg-[var(--development-wall)] -mx-5 -mb-24 px-5 pb-24 sm:-mx-10 sm:px-10",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">
            Development
          </h1>
          <p className="text-muted mt-1 text-[0.9375rem]">
            Small steps. A stronger, more consistent you.
          </p>
        </div>

        <div className="flex items-start gap-8">
          {/*
           * The product's own account control, not a second one built to match a picture.
           * A trader with no accounts gets no chooser, because there is nothing to choose
           * between and an empty control is furniture.
           */}
          {chooser}

          {/*
           * The mark the reference sets opposite the title. Presentational, and hidden from
           * anything that reads the page aloud — it is a mark, not a sentence.
           */}
          <p
            aria-hidden="true"
            className="label text-muted hidden pt-1 text-right leading-[2.1] lg:block"
          >
            Process today.
            <br />
            A better tomorrow.
            <span className="mt-2 ml-auto block h-px w-10 bg-[var(--development-rule)]" />
          </p>
        </div>
      </header>

      <DevelopmentFirstRun theme={theme} />
    </div>
  );
}
