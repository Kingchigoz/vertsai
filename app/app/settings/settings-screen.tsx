import { Bell, Globe2, LogOut, Moon, SlidersHorizontal, Sun } from "lucide-react";

import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";

import { setThemeAction } from "./actions";

/*
 * The Settings page's own sections, shared by the page and its loading screen so the two
 * are the same page: the screen that arrives replaces only what it alone knows (who is signed
 * in), and nothing above or below it moves.
 */

const THEME_CHOICES = [
  { id: "light" as const, label: "Light", icon: Sun },
  { id: "dark" as const, label: "Dark", icon: Moon },
];

/*
 * Accounts are not here. They used to be, in the old "settings" shape where everything
 * configurable lived in one place; they are a first-class section of their own now, reached
 * in the rail at /app/accounts, and there is deliberately no copy of it here.
 *
 * What is left is what Settings should actually hold. None of it is built yet, and each row
 * says so rather than being hidden, so the page describes what it will become.
 */
const SETTINGS = [
  {
    icon: Globe2,
    title: "Timezone and trading day",
    body: "Which day a trade belongs to, and when your session starts and ends. Not built yet.",
  },
  {
    icon: SlidersHorizontal,
    title: "Trading preferences",
    body: "Default market, default account, and playbook defaults for new setups. Not built yet.",
  },
  {
    icon: Bell,
    title: "How much Vertsai asks",
    body: "How often reflections are prompted, and how insistent the coach is. Not built yet.",
  },
];

/**
 * The page's own layout inside AppPage, the frame Trades, Calendar and Finance are drawn in, so
 * the heading stands where theirs does and the gutters match theirs at every width. Settings used
 * to be a centred 48rem column of its own, which on a large monitor left a thin strip in the
 * middle of the canvas.
 */
export const SETTINGS_COLUMN = "w-full";

/**
 * The sections below the heading, grouped the way the workspaces group their cards: stacked
 * before xl, as they always have been; from xl what can be set now beside what is still to come;
 * and from the large-screen step each section its own column (Account, Appearance, what is still
 * to come), of one height so their closing rules line up, and no group is a long row stretched
 * across an empty screen.
 */
export const SETTINGS_GROUPS =
  "xl:grid xl:grid-cols-2 xl:items-start xl:gap-x-12 2xl:gap-x-16 xl:min-[2200px]:grid-cols-3 xl:min-[2200px]:items-stretch";

/**
 * The working sections' group, closed by a rule as the list beside it is. From the large-screen
 * step it steps aside, so each of its sections is a column of the grid.
 */
export const SETTINGS_NOW = "min-w-0 xl:border-line xl:border-b min-[2200px]:contents";

/**
 * A section: its heading and description, and its control right below them, so the two read as
 * one group at every width rather than as two ends of a row. Closed by its own rule once it is a
 * column of its own.
 */
const SECTION_ROW = "border-line border-t py-8 min-[2200px]:border-b";
/**
 * The control's side of SECTION_ROW. Capped, so the sign-out stays beside the name it signs
 * out rather than at the far end of the group.
 */
const SECTION_CONTROL = "mt-5 min-w-0 max-w-md";

export function SettingsHeader() {
  return (
    <header className="pt-12 pb-10 lg:pt-14">
      <SectionLabel as="p">Settings</SectionLabel>
      <h1 className="mt-5 text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
        Settings
      </h1>
      <p className="text-muted mt-4 max-w-xl text-small">
        Your sign-in and preferences. Your trading accounts live in{" "}
        <span className="text-text">Accounts</span>, in the sidebar.
      </p>
    </header>
  );
}

/**
 * Who is signed in and the way out. The rail and the mobile drawer end on Settings, so this
 * is where they live now, above everything else on the page. `children` is the signed-in
 * identity and its sign-out (the page), or a placeholder of the same shape (the loading screen).
 */
export function SettingsAccount({ children }: { children: React.ReactNode }) {
  return (
    <section className={SECTION_ROW} aria-labelledby="account">
      <div>
        <h2 id="account" className="text-[1.0625rem]">
          Account
        </h2>
        <p className="text-muted mt-1.5 max-w-xl text-small">
          Signed in on this device. Signing out ends the session here.
        </p>
      </div>
      <div className={SECTION_CONTROL}>{children}</div>
    </section>
  );
}

/**
 * The signed-in identity's own row — the initials disc, two lines and the sign-out button —
 * with nothing in it, for the moment before the session has said who it is.
 */
export function IdentityPlaceholder() {
  return (
    <div aria-hidden="true" className="motion-safe:animate-pulse flex flex-wrap items-center gap-x-4 gap-y-4">
      <div className="flex min-w-0 flex-1 basis-56 items-center gap-3">
        <span className="border-line bg-surface flex size-10 shrink-0 rounded-full border" />
        <span className="min-w-0 flex-1">
          <span className="relative block">
            &nbsp;
            <span className="bg-surface absolute inset-y-1 left-0 w-32 rounded-md" />
          </span>
          <span className="relative block text-small">
            &nbsp;
            <span className="bg-surface absolute inset-y-1 left-0 w-48 rounded-md" />
          </span>
        </span>
      </div>
      <span className="border-line-strong text-transparent inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-5 text-small">
        <LogOut className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        Sign out
      </span>
    </div>
  );
}

/**
 * The first thing on this page that is actually built, and the reason it sits above the list
 * rather than in it: the rows below describe preferences that do not exist yet, and putting a
 * working control among them would make the page read as though they all worked.
 *
 * A form with two submit buttons, so it works with no client JavaScript at all. The theme is
 * a server-rendered attribute; a control that needed to hydrate before it could change one
 * would be slower than the thing it is changing. `theme` null marks neither choice (a loading
 * screen that could not read the theme cookie); the page always knows.
 */
export function SettingsAppearance({ theme }: { theme: Theme | null }) {
  return (
    <section className={SECTION_ROW} aria-labelledby="appearance">
      <div>
        <h2 id="appearance" className="text-[1.0625rem]">
          Appearance
        </h2>
        <p className="text-muted mt-1.5 max-w-xl text-small">
          Vertsai opens in light. Choose dark and it stays dark — on this browser and on your
          account, until you change it back.
        </p>
      </div>

      <form action={setThemeAction} className={SECTION_CONTROL}>
        <fieldset className="border-line bg-surface inline-flex gap-1 rounded-xl border p-1">
          <legend className="sr-only">Theme</legend>
          {THEME_CHOICES.map(({ id, label, icon: Icon }) => {
            const active = id === theme;

            return (
              <button
                key={id}
                type="submit"
                name="theme"
                value={id}
                aria-pressed={active}
                className={cn(
                  "flex items-center gap-2 rounded-lg px-4 py-2 text-small transition-colors duration-150",
                  active
                    ? "bg-selected text-accent"
                    : "text-muted hover:bg-surface-raised hover:text-text",
                )}
              >
                <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                {label}
              </button>
            );
          })}
        </fieldset>
      </form>
    </section>
  );
}

export function SettingsUpcoming() {
  return (
    <ul className="border-line min-w-0 border-t">
      {SETTINGS.map((item) => {
        const Icon = item.icon;

        return (
          <li key={item.title} className="border-line border-b">
            <div className="flex items-start gap-4 py-5 opacity-55">
              <span className="bg-surface-raised text-faint flex size-9 shrink-0 items-center justify-center rounded-lg">
                <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[1.0625rem]">{item.title}</span>
                <span className="text-muted mt-1.5 block text-small">{item.body}</span>
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
