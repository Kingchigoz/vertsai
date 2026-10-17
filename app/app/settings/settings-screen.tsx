import Link from "next/link";
import { ArrowUpRight, Check, LogOut } from "lucide-react";

import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { SophiaBadge } from "@/components/app/support/SophiaBadge";
import { COACHES, STYLES, type Coach, type StyleId } from "@/lib/coach";
import { cn } from "@/lib/cn";
import { CONTACT_EMAIL } from "@/lib/contact";
import { ASK_SOPHIA } from "@/lib/support/copy";
import type { Theme } from "@/lib/theme";

import { saveCoachChoiceAction, saveCoachStyleAction, setThemeAction } from "./actions";

/*
 * Settings, in the approved redesign (King, 2026-10-14; preview `app/app/zz-settings`): only
 * what is real and belongs to the trader rather than to one trading account. Who is signed
 * in, how Vertsai looks, which coach and style, and help and legal. Timezone and the trading
 * day are set per account, in each account's edit screen.
 *
 * The sections are shared by the page and its loading screen, so the two are the same page:
 * what arrives replaces only what the loading screen cannot know (who is signed in, and
 * their coach), and nothing above or below it moves.
 */

/** The page's own layout inside AppPage, so the heading stands where Trades' does. */
export const SETTINGS_COLUMN = "w-full pt-12 pb-16 lg:pt-14";

/** Two groups from xl (account and appearance; coach and help), stacked before that. */
export const SETTINGS_GROUPS = "mt-10 grid gap-x-16 xl:grid-cols-2 xl:items-start";

/** The first group: Account, then Appearance. */
export const SETTINGS_NOW = "min-w-0";

/** The second group: your coach, then help and legal. */
export const SETTINGS_MORE = "min-w-0";

export function SettingsHeader() {
  return (
    <header className="max-w-2xl">
      <h1 className="text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">Settings</h1>
      <p className="text-muted mt-3 text-[0.9375rem] leading-relaxed">
        Your name, how Vertsai looks, your coach, and where to get help.
      </p>
    </header>
  );
}

function Section({ id, title, line, children }: { id: string; title: string; line: string; children: React.ReactNode }) {
  return (
    <section className="border-line border-t py-8" aria-labelledby={id}>
      <h2 id={id} className="text-text text-[1.0625rem] font-medium">
        {title}
      </h2>
      <p className="text-muted mt-1.5 max-w-xl text-small leading-relaxed">{line}</p>
      <div className="mt-5 max-w-2xl">{children}</div>
    </section>
  );
}

/**
 * Billing (King, 2026-10-14): the plan and where it stands, with Stripe's own page for the card,
 * invoices and cancelling. `children` is the panel (components/app/trial/BillingScreen). Shown only
 * while billing is switched on; the anchor #billing is where Stripe sends the trader back.
 */
export function SettingsBilling({ children }: { children: React.ReactNode }) {
  return (
    <Section id="billing" title="Billing" line="Your plan and where it stands. Your card, invoices and cancelling are managed securely on Stripe.">
      {children}
    </Section>
  );
}

/**
 * Who is signed in, their name, and the way out. `children` is the signed-in identity (the
 * page) or a placeholder of the same shape (the loading screen).
 */
export function SettingsAccount({ children }: { children: React.ReactNode }) {
  return (
    <Section id="account" title="Account" line="Your name is how Vertsai shows you. Your email comes from how you sign in.">
      {children}
    </Section>
  );
}

/** The identity row with nothing in it, for the moment before the session says who it is. */
export function IdentityPlaceholder() {
  return (
    <div aria-hidden="true" className="motion-safe:animate-pulse">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          <span className="bg-surface-raised size-14 shrink-0 rounded-full" />
          <span className="min-w-0 flex-1">
            <span className="relative block text-[1.0625rem]">
              &nbsp;
              <span className="bg-surface absolute inset-y-1 left-0 w-36 rounded-md" />
            </span>
            <span className="relative block text-small">
              &nbsp;
              <span className="bg-surface absolute inset-y-1 left-0 w-52 rounded-md" />
            </span>
          </span>
        </div>
        <span className="border-line-strong inline-flex h-11 shrink-0 items-center gap-2 rounded-full border px-5 text-small font-medium text-transparent">
          <LogOut className="size-4" strokeWidth={1.75} />
          Sign out
        </span>
      </div>
      <p className="text-faint mt-4 text-[0.75rem]">Signed in on this device. Signing out ends the session here.</p>
    </div>
  );
}

/**
 * Two miniature Vertsai screens to choose between. A form with two submit buttons, so it
 * works with no client JavaScript: the theme is a server-rendered attribute. `theme` null
 * marks neither (a loading screen that could not read the theme cookie); the page always knows.
 */
export function SettingsAppearance({ theme }: { theme: Theme | null }) {
  return (
    <Section
      id="appearance"
      title="Appearance"
      line="Vertsai opens in dark. Choose light and it stays light, on this browser and on your account, until you change it back."
    >
      <form action={setThemeAction}>
        <fieldset className="grid max-w-md grid-cols-2 gap-3">
          <legend className="sr-only">Theme</legend>
          {(["light", "dark"] as const).map((t) => {
            const on = theme === t;
            return (
              <button
                key={t}
                type="submit"
                name="theme"
                value={t}
                aria-pressed={on}
                className="group focus-visible:outline-accent rounded-xl text-left focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <Miniature theme={t} on={on} />
                <span className="mt-2.5 flex items-center gap-2 text-small">
                  <span className={cn("grid size-4 place-items-center rounded-full", on ? "bg-accent text-bg" : "border-line-strong border")}>
                    {on ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : null}
                  </span>
                  <span className={on ? "text-text font-medium" : "text-muted"}>{t === "light" ? "Light" : "Dark"}</span>
                </span>
              </button>
            );
          })}
        </fieldset>
      </form>
    </Section>
  );
}

/* A sidebar, a heading and two cards, in that theme's own colours. */
function Miniature({ theme, on }: { theme: Theme; on: boolean }) {
  const light = theme === "light";
  return (
    <span
      aria-hidden="true"
      className={cn(
        "relative block aspect-[16/10] overflow-hidden rounded-xl transition-shadow duration-150",
        on ? "shadow-[0_0_0_2px_var(--color-accent)]" : "shadow-[0_0_0_1px_var(--color-line-strong)] group-hover:shadow-[0_0_0_1px_var(--color-text)]",
        light ? "bg-[#f6f7f8]" : "bg-[#0b0c0d]",
      )}
    >
      <span className={cn("absolute inset-y-0 left-0 w-[22%] border-r", light ? "border-black/10 bg-white" : "border-white/10 bg-[#111314]")}>
        <span className="absolute top-[12%] left-[18%] h-[5%] w-[55%] rounded-full bg-[#1dbf8c]" />
        {[30, 42, 54, 66].map((top) => (
          <span key={top} className={cn("absolute left-[18%] h-[4%] w-[50%] rounded-full", light ? "bg-black/15" : "bg-white/15")} style={{ top: `${top}%` }} />
        ))}
      </span>
      <span className={cn("absolute top-[14%] left-[30%] h-[7%] w-[34%] rounded-full", light ? "bg-black/70" : "bg-white/80")} />
      <span className={cn("absolute top-[34%] left-[30%] h-[46%] w-[36%] rounded-lg border", light ? "border-black/10 bg-white" : "border-white/10 bg-[#16191b]")}>
        <span className="absolute bottom-[18%] left-[12%] h-[40%] w-[10%] rounded-sm bg-[#1dbf8c]" />
        <span className="absolute bottom-[18%] left-[30%] h-[25%] w-[10%] rounded-sm bg-[#1dbf8c]/70" />
        <span className="absolute bottom-[18%] left-[48%] h-[55%] w-[10%] rounded-sm bg-[#1dbf8c]" />
      </span>
      <span className={cn("absolute top-[34%] left-[70%] h-[46%] w-[22%] rounded-lg border", light ? "border-black/10 bg-white" : "border-white/10 bg-[#16191b]")} />
    </span>
  );
}

/**
 * Which coach and which style, chosen right here (King, 2026-10-14: change style and coach in
 * Settings "without having to take you all the way to Vertsai Coach"). Each choice is a submit
 * button, as the theme miniatures are: it saves at once (saveCoachChoiceAction,
 * saveCoachStyleAction, the same stores Coach's own screens write) and the page shows the new
 * choice. Coach's own screens are unchanged. `coach` undefined is the loading screen (not known
 * yet); null is a trader who has not chosen one, who sets their coach up in Coach first.
 */
export function SettingsCoach({ coach, style }: { coach: Coach | null | undefined; style: { id: StyleId; label: string; hint: string; example: string } | null }) {
  return (
    <Section id="coach" title="Your coach" line="Who coaches you in Vertsai Coach, and how they speak to you.">
      {coach === undefined ? (
        <div aria-hidden="true" className="motion-safe:animate-pulse flex flex-col gap-5">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {[0, 1].map((i) => (
              <span key={i} className="border-line flex h-[4.5rem] items-center gap-3 rounded-2xl border px-3">
                <span className="bg-surface-raised size-11 shrink-0 rounded-full" />
                <span className="bg-surface-raised h-4 w-24 rounded-md" />
              </span>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3].map((i) => (
              <span key={i} className="border-line h-11 w-32 rounded-full border" />
            ))}
          </div>
        </div>
      ) : coach ? (
        <div className="flex flex-col gap-6">
          <div>
            <p className="text-text text-small font-medium">Coach</p>
            <form action={saveCoachChoiceAction} className="mt-2.5 grid gap-2.5 sm:grid-cols-2">
              {COACHES.map((c) => {
                const on = c.id === coach.id;
                return (
                  <button
                    key={c.id}
                    type="submit"
                    name="coach"
                    value={c.id}
                    aria-pressed={on}
                    className={cn(
                      "focus-visible:outline-accent-ink flex min-w-0 cursor-pointer items-center gap-3 rounded-2xl border px-3 py-3 text-left transition-colors duration-150 focus-visible:outline-2",
                      on ? "border-accent/55 bg-accent/[0.06]" : "border-line hover:border-line-strong",
                    )}
                  >
                    <CoachPortrait coach={c} size={44} />
                    <span className="min-w-0 flex-1">
                      <span className="text-text block text-[0.9375rem] font-medium">{c.displayName}</span>
                      <span className="text-muted block text-[0.75rem] leading-snug">{c.tagline}</span>
                    </span>
                    {on ? <Check className="text-accent-ink size-4 shrink-0" strokeWidth={2.5} aria-hidden="true" /> : null}
                  </button>
                );
              })}
            </form>
          </div>
          <div>
            <p className="text-text text-small font-medium">How {coach.displayName} speaks to you</p>
            <form action={saveCoachStyleAction} className="mt-2.5 flex flex-wrap gap-2">
              {STYLES.map((st) => {
                const on = st.id === style?.id;
                return (
                  <button
                    key={st.id}
                    type="submit"
                    name="style"
                    value={st.id}
                    aria-pressed={on}
                    title={st.hint}
                    className={cn(
                      "focus-visible:outline-accent-ink inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full border px-4 text-small font-medium transition-colors duration-150 focus-visible:outline-2",
                      on ? "border-accent/50 bg-accent/10 text-accent-ink" : "border-line-strong text-text/85 hover:bg-text/5",
                    )}
                  >
                    {on ? <Check className="size-3.5" strokeWidth={2.5} aria-hidden="true" /> : null}
                    {st.label}
                  </button>
                );
              })}
            </form>
            <p className="text-muted mt-3 text-small leading-relaxed">
              {style ? (
                <>
                  {style.hint}. <span className="text-text/80">&ldquo;{style.example}&rdquo;</span>
                </>
              ) : (
                "No style chosen yet. Pick one and your coach uses it from your next message."
              )}
            </p>
          </div>
          <p className="text-faint text-[0.75rem]">Saved as soon as you choose. Conversations you&apos;ve already started keep the coach they began with.</p>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
          <p className="text-muted min-w-0 flex-1 basis-64 text-small">No coach chosen yet. You choose one, and how they speak to you, in Coach.</p>
          <Link href="/app/ai-coach/choose" className="bg-text text-bg inline-flex h-11 shrink-0 items-center rounded-full px-5 text-small font-semibold">
            Choose a coach
          </Link>
        </div>
      )}
    </Section>
  );
}

const HELP = [
  { label: "Privacy", hint: "What Vertsai keeps, and why", href: "/privacy" },
  { label: "Terms", hint: "The terms you use Vertsai under", href: "/terms" },
];

export function SettingsHelp() {
  return (
    <Section id="help" title="Help and legal" line="Something not working, or a question: write to us. And what Vertsai keeps about you, and why.">
      <ul className="border-line -mt-1 border-t">
        {/* SUP-001: support is Sophia in the app, with the email fallback under it (Victoria's wording). */}
        <li className="border-line border-b">
          <Link href="/app/support" className="group flex items-center gap-4 py-3.5">
            <span className="min-w-0 flex-1">
              <span className="text-text flex items-center gap-2 text-small font-medium">
                {ASK_SOPHIA} <SophiaBadge />
              </span>
              <span className="text-faint block text-[0.8125rem]">Questions about your account and how Vertsai works</span>
            </span>
            <ArrowUpRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors duration-150" aria-hidden="true" />
          </Link>
          <p className="text-faint pb-3.5 text-[0.8125rem]">
            If Sophia isn&apos;t working, email <a href={`mailto:${CONTACT_EMAIL}`} className="s-link">{CONTACT_EMAIL}</a>.
          </p>
        </li>
        {HELP.map(({ label, hint, href }) => (
          <li key={href} className="border-line border-b">
            <Link href={href} className="group flex items-center gap-4 py-3.5">
              <span className="min-w-0 flex-1">
                <span className="text-text block text-small font-medium">{label}</span>
                <span className="text-faint block text-[0.8125rem]">{hint}</span>
              </span>
              <ArrowUpRight className="text-faint group-hover:text-text size-4 shrink-0 transition-colors duration-150" aria-hidden="true" />
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
