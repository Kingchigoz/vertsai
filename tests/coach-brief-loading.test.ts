import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { briefDestination } from "../app/app/ai-coach/brief/brief-destination.ts";
import {
  MARK_LIFETIME_MS,
  briefLoadingFrame,
  markBriefEntry,
  settleBriefEntry,
  type BriefPresentation,
} from "../components/app/coach/brief-entry.ts";
import { EMPTY_PROFILE, type CoachProfile } from "../lib/coach.ts";

/*
 * The coaching brief is one address with two faces — the end of setup ("Theo is ready.") and the
 * confirmed brief ("Your coaching brief", under a 40px row back to Coach) — and only the stored
 * profile, read by the page on the server, decides which. Its loading screen used to draw one
 * guessed frame for both, so a confirmed brief reloaded 40–59px lower than its skeleton and the end
 * of setup's card landed 19–40px off.
 *
 * Now the loading screen draws a face only when the link that led there knew it, and otherwise
 * the neutral frame, which draws nothing either face would move. These tests run entries into the
 * brief through the real pieces — the mark, the loading screen's choice, its settling, and the
 * page's own decision — and pin the rule the whole design rests on:
 *
 *   THE MARK IS A PRESENTATION HINT. THE STORED PROFILE IS THE AUTHORITY.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const src = (path: string) => readFileSync(join(ROOT, path), "utf8");

const answered: CoachProfile = {
  ...EMPTY_PROFILE,
  coachId: "male",
  preferredName: "Emmanuel",
  experience: "few-years",
  goal: "funded",
  focus: ["exits", "patience"],
  style: "direct",
  rhythm: "end-of-day",
};
const confirmed: CoachProfile = { ...answered, completedAt: "2026-10-01T20:00:00.000Z" };
const unconfirmed: CoachProfile = answered;
const halfAnswered: CoachProfile = { ...answered, goal: null };
const noCoach: CoachProfile = { ...answered, coachId: null };

const T = 1_000_000;

/**
 * One entry into the brief, as the browser and the server play it: a click may mark (`mark`); the
 * loading screen, if it is drawn (`loader`), reads the frame as it mounts and settles the entry; the
 * page reads the stored profile and decides; the page, if it mounts (`page`), settles the entry.
 */
function enter({ mark, at = T, loader = true, loaderAt = at + 15, page = true, profile }: { mark?: BriefPresentation; at?: number; loader?: boolean; loaderAt?: number; page?: boolean; profile: CoachProfile }) {
  if (mark) markBriefEntry(mark, at);
  const frame = loader ? briefLoadingFrame(loaderAt) : null;
  if (loader) settleBriefEntry();
  const destination = briefDestination(profile);
  if (page && !("redirect" in destination)) settleBriefEntry();
  return { frame, destination };
}

afterEach(() => settleBriefEntry());

describe("the server decides the brief from the stored profile, whatever the mark", () => {
  it("decides from the profile alone: it takes nothing else", () => {
    assert.equal(briefDestination.length, 1);
    assert.deepEqual(briefDestination(confirmed), { presentation: "completed" });
    assert.deepEqual(briefDestination(unconfirmed), { presentation: "setup" });
    assert.deepEqual(briefDestination(noCoach), { redirect: "/app/ai-coach/choose" });
    assert.match((briefDestination(halfAnswered) as { redirect: string }).redirect, /^\/app\/ai-coach\/setup\?stage=/);
  });

  it("a completed mark does not make an unconfirmed profile completed", () => {
    const { frame, destination } = enter({ mark: "completed", profile: unconfirmed });
    assert.equal(frame, "completed", "the wait is drawn as the link expected");
    assert.deepEqual(destination, { presentation: "setup" }, "the page shows what the profile says");
    assert.equal(unconfirmed.completedAt, null, "and nothing about the profile changed");
  });

  it("a completed mark cannot open the brief for a profile that has not answered every stage, or has no coach", () => {
    assert.match((enter({ mark: "completed", profile: halfAnswered }).destination as { redirect: string }).redirect, /^\/app\/ai-coach\/setup\?stage=/);
    assert.deepEqual(enter({ mark: "completed", profile: noCoach }).destination, { redirect: "/app/ai-coach/choose" });
  });

  it("a setup mark does not undo a confirmed profile", () => {
    const { frame, destination } = enter({ mark: "setup", profile: confirmed });
    assert.equal(frame, "setup");
    assert.deepEqual(destination, { presentation: "completed" });
  });

  it("no server code reads the mark", () => {
    for (const path of ["app/app/ai-coach/brief/page.tsx", "app/app/ai-coach/brief/brief-destination.ts", "app/app/ai-coach/actions.ts", "app/app/ai-coach/(workspace)/layout.tsx", "app/app/ai-coach/(workspace)/page.tsx", "app/app/ai-coach/setup/page.tsx", "app/app/ai-coach/choose/page.tsx", "app/app/ai-coach/coach/page.tsx", "lib/coach.ts", "lib/firestore/coach.ts"]) {
      const code = src(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      assert.doesNotMatch(code, /brief-entry|briefLoadingFrame|markBriefEntry/, path);
    }
    assert.match(src("app/app/ai-coach/brief/page.tsx"), /const destination = briefDestination\(profile\);\s*if \("redirect" in destination\) redirect\(destination\.redirect\);/);
    assert.match(src("app/app/ai-coach/brief/page.tsx"), /const confirmed = destination\.presentation === "completed";/);
  });

  it("the mark is kept nowhere but the page's memory: no address, cookie, storage or request", () => {
    for (const path of ["components/app/coach/brief-entry.ts", "components/app/coach/CoachBriefEntry.tsx"]) {
      const code = src(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      assert.doesNotMatch(code, /cookie|localStorage|sessionStorage|history\.|searchParams|fetch\(|"use server"|firestore/i, path);
    }
  });
});

describe("what the loading screen draws", () => {
  it("missing mark: the neutral frame, for either face", () => {
    assert.equal(enter({ profile: confirmed }).frame, "neutral");
    assert.equal(enter({ profile: unconfirmed }).frame, "neutral");
  });

  it("setup mark: the end of setup's frame; completed mark: the confirmed brief's", () => {
    assert.equal(enter({ mark: "setup", profile: unconfirmed }).frame, "setup");
    assert.equal(enter({ mark: "completed", profile: confirmed }).frame, "completed");
  });

  it("an expired mark is ignored: a wait that outlasts it is neutral, never a guess", () => {
    assert.equal(enter({ mark: "completed", loaderAt: T + MARK_LIFETIME_MS - 1, profile: confirmed }).frame, "completed");
    assert.equal(enter({ mark: "completed", loaderAt: T + MARK_LIFETIME_MS, profile: confirmed }).frame, "neutral");
    assert.equal(enter({ mark: "completed", loaderAt: T - 1, profile: confirmed }).frame, "neutral", "a clock that moved back marks nothing");
  });

  it("a reload, or any entry no link marked, starts with no mark", () => {
    settleBriefEntry();
    assert.equal(briefLoadingFrame(T), "neutral");
  });
});

describe("the mark lasts one entry", () => {
  it("is settled by the loading screen as it mounts: the next, unmarked entry (browser Back) is neutral", () => {
    enter({ mark: "completed", profile: confirmed });
    assert.equal(enter({ at: T + 1000, profile: confirmed }).frame, "neutral");
  });

  it("is settled by the brief itself when its loading screen was never drawn", () => {
    enter({ mark: "completed", loader: false, profile: confirmed });
    assert.equal(enter({ at: T + 1000, profile: unconfirmed }).frame, "neutral");
  });

  it("repeated entries: each click marks its own, and the last click wins", () => {
    assert.equal(enter({ mark: "completed", profile: confirmed }).frame, "completed");
    assert.equal(enter({ mark: "setup", at: T + 2000, profile: unconfirmed }).frame, "setup");
    markBriefEntry("completed", T + 3000);
    assert.equal(enter({ mark: "setup", at: T + 3001, profile: unconfirmed }).frame, "setup");
  });

  it("an interrupted entry (abandoned before anything mounted) can shape only an unmarked entry within the window, and then only its frame", () => {
    markBriefEntry("completed", T);
    const inherited = enter({ at: T + 1000, loaderAt: T + 1000, profile: unconfirmed });
    assert.equal(inherited.frame, "completed", "the documented limit: the other face's frame, briefly");
    assert.deepEqual(inherited.destination, { presentation: "setup" }, "while the page still shows what the profile says");
    markBriefEntry("completed", T);
    assert.equal(enter({ at: T + MARK_LIFETIME_MS + 1, loaderAt: T + MARK_LIFETIME_MS + 1, profile: unconfirmed }).frame, "neutral");
  });

  it("the components keep that lifecycle: read once on mount and settle; the page settles on mount", () => {
    const entry = src("components/app/coach/CoachBriefEntry.tsx");
    assert.match(entry, /const \[frame\] = useState\(\(\) => briefLoadingFrame\(\)\);\s*useEffect\(\(\) => settleBriefEntry\(\), \[\]\);/);
    assert.match(entry, /export function BriefEntrySettled\(\) \{\s*useEffect\(\(\) => settleBriefEntry\(\), \[\]\);\s*return null;/);
    assert.match(src("app/app/ai-coach/brief/page.tsx"), /<BriefEntrySettled \/>/);
    assert.match(src("app/app/ai-coach/brief/loading.tsx"), /export default CoachBriefLoading;/);
  });
});

describe("which links may mark, and what", () => {
  /* What Cancel and Keep mark: the brief's own rule, applied to the profile their screen was drawn with. */
  const markedBy = (profile: CoachProfile) => {
    const destination = briefDestination(profile);
    return "presentation" in destination ? destination.presentation : null;
  };

  for (const [name, profile] of [["confirmed", confirmed], ["unconfirmed", unconfirmed]] as const) {
    it(`${name} Cancel and Keep: the frame is the face the page then shows`, () => {
      const { frame, destination } = enter({ mark: markedBy(profile)!, profile });
      assert.deepEqual(destination, { presentation: frame });
    });
  }

  it("Cancel and Keep take the face from that rule, and only where they lead into the brief", () => {
    const setup = src("components/app/coach/CoachSetup.tsx");
    assert.match(setup, /const cancelling = editing \? briefDestination\(profile\) : null;/);
    assert.match(setup, /onClick=\{cancelsTo \? briefEntryClick\(cancelsTo\) : undefined\}/);
    assert.match(setup, /const backHref = editing \? "\/app\/ai-coach\/brief" :/, "Cancel leads into the brief only when editing");
    assert.equal(setup.match(/briefEntryClick\(/g)?.length, 1, "setup's Back to an earlier stage, and its forms, mark nothing");
    const keep = src("app/app/ai-coach/coach/page.tsx");
    assert.match(keep, /if \(!profileAnswered\(profile\)\) redirect\("\/app\/ai-coach\/choose"\);/);
    assert.match(keep, /const keepsTo = briefDestination\(profile\);/);
    assert.match(src("components/app/CoachChooser.tsx"), /href="\/app\/ai-coach\/brief"\s*onClick=\{briefPresentation \? briefEntryClick\(briefPresentation\) : undefined\}/);
  });

  it("the confirmed room marks completed; it is drawn only for a complete profile", () => {
    for (const file of ["CoachRoom.tsx", "CoachOpening.tsx", "ConversationContext.tsx"]) {
      const room = src(`components/app/coach/room/${file}`);
      assert.ok((room.match(/<CoachBriefLink /g)?.length ?? 0) >= 1, file);
      assert.doesNotMatch(room, /<Link href="\/app\/ai-coach\/brief"/, file);
    }
    assert.match(src("components/app/coach/CoachBriefEntry.tsx"), /onClick=\{briefEntryClick\("completed"\)\}/);
    assert.match(src("app/app/ai-coach/(workspace)/layout.tsx"), /if \(!profileComplete\(profile\)\) \{\s*return <CoachChoiceScreen/);
  });

  it("a modified click (new tab or window) marks nothing", () => {
    assert.match(src("components/app/coach/CoachBriefEntry.tsx"), /if \(event\.button === 0 && !event\.defaultPrevented && !event\.metaKey && !event\.ctrlKey && !event\.shiftKey && !event\.altKey\) \{\s*markBriefEntry\(presentation\);/);
  });
});

describe("the end of setup: a form whose action decides where it leads", () => {
  it("successful or slow: it marks nothing, so the wait is neutral and the page shows the end of setup", () => {
    const { frame, destination } = enter({ profile: unconfirmed });
    assert.equal(frame, "neutral");
    assert.deepEqual(destination, { presentation: "setup" });
    assert.equal(enter({ loaderAt: T + 60_000, profile: unconfirmed }).frame, "neutral");
  });

  it("failed: nothing navigates and nothing was marked, so the next entry is unaffected", () => {
    assert.equal(briefLoadingFrame(T), "neutral");
    assert.equal(enter({ mark: "completed", at: T + 10, profile: confirmed }).frame, "completed");
  });

  it("the actions are untouched: they read the profile, save, and redirect as before", () => {
    const actions = src("app/app/ai-coach/actions.ts");
    assert.match(actions, /if \(profileAnswered\(before\)\) redirect\("\/app\/ai-coach\/brief"\);/);
    assert.doesNotMatch(actions, /brief-entry|presentation/);
  });
});

describe("the frames", () => {
  const entry = src("components/app/coach/CoachBriefEntry.tsx");
  const chrome = src("components/app/coach/CoachBriefChrome.tsx");
  const frame = (name: string) => entry.slice(entry.indexOf(`function ${name}`), entry.indexOf("\n}\n", entry.indexOf(`function ${name}`)));

  it("neutral: the brief's column and its first band only — the band a confirmed brief's row back fills, and the end of setup's top margin", () => {
    const neutral = frame("NeutralBriefLoading");
    assert.match(neutral, /className=\{BRIEF_PAGE\}/);
    assert.match(neutral, /<p role="status" aria-live="polite" className="text-muted -ml-2 inline-flex h-10 items-center gap-2 px-2 text-small">/);
    assert.match(chrome, /-ml-2 inline-flex h-10 items-center gap-2 rounded-full px-2 text-small/, "the same box as the row back to Coach");
    assert.doesNotMatch(neutral, /BriefBackLink|<h1|BRIEF_GRID|BRIEF_CARD|Enter|BriefReturnLink|aside/, "nothing either face would move, and no action of either");
  });

  it("completed: the confirmed brief's own pieces", () => {
    const completed = frame("CompletedBriefLoading");
    for (const piece of ["<BriefBackLink />", "<h1 className={BRIEF_HEADING}>{CONFIRMED_BRIEF_HEADING}</h1>", "<ConfirmedBriefIntro coach={<CoachName />} />", "<SignatureColumn action={<BriefReturnLink />} />"]) assert.ok(completed.includes(piece), piece);
  });

  it("setup: the end of setup's own pieces, and no way to confirm from a brief not yet shown", () => {
    const setup = frame("SetupBriefLoading");
    assert.match(setup, /<SetupBriefHeading coach=\{<CoachName \/>\} \/>/);
    assert.match(setup, /<SetupBriefIntro \/>/);
    assert.doesNotMatch(setup, /BriefBackLink|<form|<button|confirmBriefAction|BriefReturnLink/);
    const page = src("app/app/ai-coach/brief/page.tsx");
    assert.match(page, /\{confirmed \? CONFIRMED_BRIEF_HEADING : <SetupBriefHeading coach=\{coach\.displayName\} \/>\}/);
    assert.match(page, /\{confirmed \? <ConfirmedBriefIntro coach=\{coach\.displayName\} \/> : <SetupBriefIntro \/>\}/);
  });

  it("neither draws the trader's own words, and neither guesses where the column under the card goes", () => {
    for (const name of ["CompletedBriefLoading", "SetupBriefLoading"]) assert.doesNotMatch(frame(name), /Theo|Nora|CoachPortrait|CoachBriefSheet|profile/);
    assert.match(entry, /<aside className=\{cn\(BRIEF_ASIDE, "hidden lg:block"\)\}>/);
  });
});

describe("a phone's width holds the trader's longest accepted words", () => {
  it("the brief's sentences and the signature wrap a 40-letter name or an unbroken note", () => {
    assert.match(src("components/app/coach/CoachBriefSheet.tsx"), /<p className=\{cn\("mt-2 break-words",/);
    assert.match(src("components/app/coach/CoachBriefChrome.tsx"), /export const SIGN_OFF = "[^"]*\bbreak-words\b/);
  });

  it("no column under the card can be widened by its content", () => {
    const chrome = src("components/app/coach/CoachBriefChrome.tsx");
    assert.match(chrome, /export const BRIEF_ASIDE = "min-w-0 /);
    assert.match(chrome, /export const SIGNATURE_TEXT = "min-w-0 /);
    assert.match(src("app/app/ai-coach/brief/page.tsx"), /<div className="min-w-0">/);
  });
});
