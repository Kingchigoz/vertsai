import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  DEFAULT_THEME,
  THEMES,
  readTheme,
  resolveTheme,
} from "../lib/theme.ts";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const css = read("app/globals.css");
const shell = read("app/app/layout.tsx");
const root = read("app/layout.tsx");
const sidebar = read("components/layout/Sidebar.tsx");
const chooser = read("components/app/CoachChooser.tsx");
const developmentFirstRun = read("components/app/DevelopmentFirstRun.tsx");
const playbookFirstRun = read("components/app/PlaybookFirstRun.tsx");
const coachPage = read("components/app/coach/CoachChoiceScreen.tsx");
const settings = read("app/app/settings/settings-screen.tsx");
const settingsPage = read("app/app/settings/page.tsx");
const action = read("app/app/settings/actions.ts");
const sessionRoute = read("app/api/auth/session/route.ts");
const session = read("lib/auth/session.ts");
const themeCookie = read("lib/theme-cookie.ts");

describe("the two themes", () => {
  it("offers exactly light and dark, and opens in light", () => {
    assert.deepEqual([...THEMES], ["light", "dark"]);
    assert.equal(DEFAULT_THEME, "light");
  });

  it("accepts the ids it issued", () => {
    assert.equal(readTheme("light"), "light");
    assert.equal(readTheme("dark"), "dark");
  });

  /*
   * A cookie is user-writable, so every value that is not one of the two must land on "no
   * opinion" rather than on a theme. Null and not "light" specifically: the caller has to be
   * able to tell "never chose" from "chose light", because the stored account preference is
   * only consulted for the first of those.
   */
  it("returns nothing rather than guessing", () => {
    for (const bad of ["", "LIGHT", "system", "auto", "light ", undefined, null, 1, ["dark"], {}]) {
      assert.equal(readTheme(bad), null, `${JSON.stringify(bad)} is not a choice`);
    }
  });
});

describe("deciding which theme to render", () => {
  it("prefers what this browser was told", () => {
    assert.equal(resolveTheme("dark", "light"), "dark");
    assert.equal(resolveTheme("light", "dark"), "light");
  });

  it("falls back to the account when the browser has never been told", () => {
    assert.equal(resolveTheme(undefined, "dark"), "dark");
    assert.equal(resolveTheme("nonsense", "dark"), "dark");
  });

  it("gives light to someone who has never chosen anywhere", () => {
    assert.equal(resolveTheme(undefined, null), "light");
    assert.equal(resolveTheme(undefined, undefined), "light");
  });

  /*
   * The operating system is never an input. A laptop that turns dark at sunset must not
   * overrule a trader who chose light, so there is deliberately nothing to consult.
   */
  it("never consults the operating system", () => {
    for (const source of [css, root, shell, sidebar]) {
      assert.doesNotMatch(source, /prefers-color-scheme/);
    }
  });
});

/* ── the token layer ──────────────────────────────────────────────────────────── */

describe("the theme layer", () => {
  /*
   * The approved dark environment is the unqualified block and must stay that way. Light is
   * added after it, so lifting the light block is the whole of the way back and dark cannot
   * regress by accident — which is why these assert the literal text rather than the effect.
   */
  it("leaves the approved dark environment as the plain environment", () => {
    assert.match(css, /\[data-environment="depth"\] \{/, "the environment is still a theme layer");
    for (const [token, value] of [
      ["--color-bg", "#001119"],
      ["--color-surface", "#071d27"],
      ["--color-line", "#102b36"],
      ["--color-rail", "#001018"],
      ["--color-selected", "#002128"],
    ]) {
      assert.ok(
        css.includes(`${token}: ${value};`),
        `${token} is still the approved ${value}`,
      );
    }
  });

  it("adds light as a layer on the same element, after dark", () => {
    const depth = css.indexOf('[data-environment="depth"] {');
    const light = css.indexOf('[data-environment="depth"][data-theme="light"] {');
    assert.ok(light > depth, "light is declared after dark, so it wins when present");
  });

  /*
   * The hairlines are the trap. In the base theme they are white at low alpha, which on a
   * white ground is not a faint line — it is no line at all.
   */
  it("restates the hairlines for light rather than inheriting them", () => {
    const block = css.slice(css.indexOf('[data-environment="depth"][data-theme="light"] {'));
    for (const token of ["--color-line", "--color-line-strong", "--color-text", "--color-bg"]) {
      assert.ok(block.includes(`${token}:`), `light restates ${token}`);
    }
  });

  /*
   * An environment that re-points the ground has to re-point what is read against it. This
   * was a real bug: the shell set a background and inherited <body>'s ink, which was
   * invisible only for as long as both themes were dark.
   */
  it("makes each environment state its own ink", () => {
    const blockAfter = (selector: string) => {
      const start = css.indexOf(selector);
      return css.slice(start, css.indexOf("\n}", start));
    };
    for (const selector of [
      '[data-environment="depth"] {',
      '[data-environment="depth"][data-theme="light"] {',
    ]) {
      assert.match(
        blockAfter(selector),
        /\n {2}color: var\(--color-text\);/,
        `${selector} declares the ink read against its own ground`,
      );
    }
  });

  /* Ink on an emerald fill cannot be the ground once the ground is white. */
  it("gives emerald fills an ink of their own", () => {
    assert.match(css, /--color-on-accent:/);
    assert.doesNotMatch(read("components/ui/Button.tsx"), /text-bg\b/);
    assert.doesNotMatch(chooser, /text-bg\b/);
  });
});

/* ── artwork ──────────────────────────────────────────────────────────────────── */

describe("the two sets of artwork", () => {
  /*
   * The rail's plate letters nothing, and the two renders of it are a surface: a mountain
   * lit for a dark room and one lit for a bright one. That one is chosen per theme is right.
   */
  it("chooses a rail plate per theme instead of filtering one into the other", () => {
    assert.match(sidebar, /import mountainDark from "@\/public\/brand\/mountain\.png"/);
    assert.match(sidebar, /import mountainLight from "@\/public\/brand\/mountain-light\.png"/);
    assert.match(sidebar, /const mountain = theme === "light" \? mountainLight : mountainDark/);
  });

  /*
   * ─── The coach is not a surface ──────────────────────────────────────────────────
   *
   * The cards used to be chosen per theme too, and that was the bug: turning the lights on
   * swapped the character a trader had picked for a different render of them. A coach is
   * who they are in both themes. This asserts the choice cannot be made — one import per
   * coach, no light file named anywhere, and no theme reaching the component at all — which
   * is the only version of this that stays fixed.
   */
  it("shows the same coach artwork in both themes", () => {
    assert.match(chooser, /import coachTheo from "@\/public\/brand\/coach-theo\.png"/);
    assert.match(chooser, /import coachNora from "@\/public\/brand\/coach-nora\.png"/);
    assert.match(chooser, /const artwork = COACH_ART\[coach\.id\];/);

    assert.doesNotMatch(chooser, /-light\.png/);
    /* No theme prop, no theme key, no theme branch — checked as code, not as prose. */
    assert.doesNotMatch(chooser, /theme:|theme=\{|\[theme\]|theme === "light"/);
    assert.doesNotMatch(read("lib/coach.ts"), /artLight|coachArt/);
    /* The page passes a theme only to the shared mountain behind the workspace, never to the choice. */
    assert.doesNotMatch(read("components/app/coach/CoachChoiceScreen.tsx"), /<CoachChooser[^>]*theme/);
  });

  /*
   * The same reasoning as the rail's, for the same kind of subject. The Development room is
   * a place, not a person: a night room lit by its lamp and a day room lit through its
   * window, which differ by where the light comes from and not by how much of it there is.
   * A filtered copy of either would keep the other's shadows, so this asserts that the
   * choice is made from two files and that no filter is reachable from this component.
   */
  it("chooses a Development room per theme instead of filtering one into the other", () => {
    assert.match(
      developmentFirstRun,
      /import developmentRoom from "@\/public\/brand\/development-room\.png"/,
    );
    assert.match(
      developmentFirstRun,
      /import developmentRoomLight from "@\/public\/brand\/development-room-light\.png"/,
    );
    assert.match(developmentFirstRun, /dark: \{ asset: developmentRoom,/);
    assert.match(developmentFirstRun, /light: \{ asset: developmentRoomLight,/);
    /* The code, not the prose: a filter would arrive as a utility or an inline style. */
    assert.doesNotMatch(
      developmentFirstRun,
      /\[filter|filter:|\bgrayscale-|\binvert-|\bsaturate-|\bbrightness-|\bcontrast-/,
    );
  });

  /*
   * The Playbook desk, on the same terms as the Development room. One plate per theme:
   * the notebook photographed by lamplight and the same notebook in daylight, which
   * differ by where the light falls rather than by how much of it there is.
   */
  it("chooses a Playbook desk per theme instead of filtering one into the other", () => {
    assert.match(
      playbookFirstRun,
      /import playbookDesk from "@\/public\/brand\/playbook-desk\.png"/,
    );
    assert.match(
      playbookFirstRun,
      /import playbookDeskLight from "@\/public\/brand\/playbook-desk-light\.png"/,
    );
    assert.match(playbookFirstRun, /dark: \{ asset: playbookDesk,/);
    assert.match(playbookFirstRun, /light: \{ asset: playbookDeskLight,/);
    /* The code, not the prose: a filter would arrive as a utility or an inline style. */
    assert.doesNotMatch(
      playbookFirstRun,
      /\[filter|filter:|\bgrayscale-|\binvert-|\bsaturate-|\bbrightness-|\bcontrast-/,
    );
    assert.match(playbookFirstRun, /unoptimized=\{PLAYBOOK_ARTWORK_IS_DIRECT\}/);
  });

  it("content-hashes fixed artwork in production and serves it directly in development", () => {
    assert.match(developmentFirstRun, /DEVELOPMENT_ARTWORK_IS_DIRECT \? room\.path : room\.asset/);
    assert.doesNotMatch(developmentFirstRun, /src="\/brand\/development-room/);
    assert.match(developmentFirstRun, /unoptimized=\{DEVELOPMENT_ARTWORK_IS_DIRECT\}/);
    assert.match(sidebar, /unoptimized=\{FIXED_ARTWORK_IS_DIRECT\}/);
    assert.match(chooser, /unoptimized=\{FIXED_ARTWORK_IS_DIRECT\}/);
  });

  /* The correction belongs to the environment, so the component carries no branch for it. */
  it("keeps the plate's correction in the environment, not the component", () => {
    assert.match(css, /--rail-plate-filter:/);
    assert.match(sidebar, /\[filter:var\(--rail-plate-filter\)\]/);
    assert.doesNotMatch(sidebar, /saturate\(0\.54\)/, "no hardcoded correction left behind");
  });
});

/* ── choosing, and remembering ────────────────────────────────────────────────── */

describe("choosing a theme", () => {
  it("is a real control in Settings, working without client javascript", () => {
    assert.match(settings, /action=\{setThemeAction\}/);
    assert.match(settings, /name="theme"/);
    assert.match(settings, /aria-pressed/);
    assert.doesNotMatch(settings, /"use client"/);
    // The page draws that very control, with the theme it resolved.
    assert.match(settingsPage, /<SettingsAppearance theme=\{theme\} \/>/);
    assert.doesNotMatch(settingsPage, /"use client"/);
  });

  /* Identity comes from the session and never from the form. */
  it("takes no uid from the caller", () => {
    assert.match(action, /requireUid/);
    assert.match(action, /getSessionUser/);
    assert.doesNotMatch(action, /formData\.get\("uid"\)/);
  });

  it("writes both the cookie that renders and the preference that remembers", () => {
    assert.match(action, /setThemeCookie\(theme\)/);
    assert.match(action, /setThemePreference/);
    assert.match(action, /revalidatePath\("\/", "layout"\)/);
  });

  it("does not publish a browser choice when the account write failed", () => {
    assert.ok(
      action.indexOf("await setThemePreference(uid, theme)") <
        action.indexOf("await setThemeCookie(theme)"),
    );
  });

  /* A value that was never issued is not a choice, and nothing is written for it. */
  it("writes nothing for a value it never issued", () => {
    assert.match(action, /readTheme\(formData\.get\("theme"\)\)/);
    assert.match(action, /if \(!theme\) return;/);
  });

  /* Server-rendered, so the page cannot arrive in one theme and repaint into the other. */
  it("decides the theme on the server, before any markup is sent", () => {
    assert.match(root, /await cookies\(\)/);
    assert.match(root, /data-theme=\{theme\}/);
    assert.match(shell, /data-theme=\{theme\}/);
  });

  /*
   * The Coach page used to resolve the theme for the sole purpose of picking which render
   * of the coach to show. The coach is one picture in both themes now, so the choice reads
   * no theme at all. The workspace a trader reaches after setup asks, through the same
   * helper as every other workspace, only to draw the shared mountain.
   */
  it("reads no theme for the choice, because the artwork does not depend on one", () => {
    assert.match(coachPage, /<CoachChooser initial=\{chosen\} mode=\{mode\} briefPresentation=\{briefPresentation\} \/>/);
    assert.doesNotMatch(coachPage, /getThemePreference|readTheme|resolveTheme|THEME_COOKIE/);
    assert.match(read("app/app/ai-coach/(workspace)/layout.tsx"), /<WorkspaceBackdrop theme=\{await workspaceTheme\(user\.uid\)\}>/);
  });

  it("does not read Firestore when a valid cookie has already decided the shell", () => {
    assert.match(shell, /readTheme\(cookieTheme\) \? null : await getThemePreference/);
  });
});

describe("a theme cookie belongs to the authenticated session", () => {
  it("uses one protected cookie policy everywhere", () => {
    assert.match(themeCookie, /httpOnly: true/);
    assert.match(themeCookie, /secure: process\.env\.NODE_ENV === "production"/);
    assert.match(themeCookie, /sameSite: "lax"/);
    assert.match(themeCookie, /path: "\/"/);
  });

  it("returns the verified uid from session minting rather than accepting one from input", () => {
    assert.match(session, /return \{ kind: decision\.kind, uid: decoded\.uid \}/);
    assert.match(sessionRoute, /\(\{ idToken \} = await request\.json\(\)\)/);
    assert.doesNotMatch(sessionRoute, /\(\{[^}]*uid[^}]*\} = await request\.json\(\)\)/);
  });

  it("refreshes the cookie from the account on sign-in and normal session renewal", () => {
    assert.match(sessionRoute, /getThemePreference\(uid\)/);
    assert.match(sessionRoute, /setThemeCookie/);
    assert.match(sessionRoute, /\?\? DEFAULT_THEME/);
  });

  it("clears the browser hint on logout so it cannot leak to the next user", () => {
    const clear = sessionRoute.slice(sessionRoute.indexOf("export async function DELETE"));
    assert.match(clear, /await clearSession\(\)/);
    assert.match(clear, /await clearThemeCookie\(\)/);
  });

  it("never lets optional theme synchronization reject a valid session", () => {
    const afterMint = sessionRoute.slice(sessionRoute.indexOf("let uid: string"));
    assert.match(afterMint, /try \{[\s\S]*getThemePreference\(uid\)[\s\S]*\} catch \{/);
    assert.match(afterMint, /The signed-in shell can still resolve the account preference directly/);
    assert.ok(
      afterMint.indexOf("return NextResponse.json({ ok: true })") >
        afterMint.indexOf("getThemePreference(uid)"),
    );
  });
});
