import { cookies } from "next/headers";
import { Bell, Globe2, Moon, SlidersHorizontal, Sun } from "lucide-react";

import { SidebarUser } from "@/components/layout/SidebarUser";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { getSessionUser } from "@/lib/auth/session";
import { getThemePreference } from "@/lib/firestore/preferences";
import { cn } from "@/lib/cn";
import { THEME_COOKIE, readTheme, resolveTheme } from "@/lib/theme";
import { setThemeAction } from "./actions";

export const metadata = { title: "Settings" };

const THEME_CHOICES = [
  { id: "light" as const, label: "Light", icon: Sun },
  { id: "dark" as const, label: "Dark", icon: Moon },
];

/**
 * Settings index.
 *
 * Accounts used to live here and no longer does. An account is not a preference — it is
 * the thing every trade belongs to, and burying it behind a settings menu asked a trader
 * to know where to look before they could record anything. It is a first-class section
 * in the rail now, at /app/accounts, and there is deliberately no copy of it here.
 *
 * What is left is what Settings should actually hold. None of it is built yet, and each
 * row says so rather than being hidden, so the page describes what it will become.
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

export default async function SettingsPage() {
  /*
   * Which one to show as chosen. The cookie is what the page is currently rendered in, so it
   * answers first; the stored preference covers the case of a browser that has never been
   * told — a second machine, or a cleared cookie jar — where the control should still show
   * what this trader actually decided rather than the default.
   */
  const user = await getSessionUser();
  const cookieTheme = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = resolveTheme(
    cookieTheme,
    readTheme(cookieTheme) || !user ? null : await getThemePreference(user.uid),
  );

  return (
    <div className="mx-auto w-full max-w-3xl">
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

      {/*
       * ─── Account ───────────────────────────────────────────────────────────────────
       *
       * Who is signed in and the way out. The rail and the mobile drawer end on Settings,
       * so this is where they live now, above everything else on the page.
       */}
      {user ? (
        <section className="border-line border-t py-8" aria-labelledby="account">
          <h2 id="account" className="text-[1.0625rem]">
            Account
          </h2>
          <p className="text-muted mt-1.5 max-w-xl text-small">
            Signed in on this device. Signing out ends the session here.
          </p>
          <div className="mt-5">
            <SidebarUser name={user.name} email={user.email} />
          </div>
        </section>
      ) : null}

      {/*
       * ─── Appearance ────────────────────────────────────────────────────────────────
       *
       * The first thing on this page that is actually built, and the reason it sits above
       * the list rather than in it: the rows below describe preferences that do not exist
       * yet, and putting a working control among them would make the page read as though
       * they all worked.
       *
       * A form with two submit buttons, so it works with no client JavaScript at all. The
       * theme is a server-rendered attribute; a control that needed to hydrate before it
       * could change one would be slower than the thing it is changing.
       */}
      <section className="border-line border-t py-8" aria-labelledby="appearance">
        <h2 id="appearance" className="text-[1.0625rem]">
          Appearance
        </h2>
        <p className="text-muted mt-1.5 max-w-xl text-small">
          Vertsai opens in light. Choose dark and it stays dark — on this browser and on your
          account, until you change it back.
        </p>

        <form action={setThemeAction} className="mt-5">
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

      <ul className="border-line border-t">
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
    </div>
  );
}
