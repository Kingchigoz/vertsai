import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  COACHES,
  EMPTY_PROFILE,
  FOCUS_AREAS,
  MAX_FOCUS,
  NAME_MAX,
  NOTE_MAX,
  STYLES,
  briefClauses,
  briefSummary,
  firstIncompleteStage,
  listPhrase,
  profileAnswered,
  profileComplete,
  reachableStage,
  readCoachProfile,
  readFocus,
  readNote,
  readPreferredName,
  validateStage,
  type CoachProfile,
} from "../lib/coach.ts";
import { briefDestination } from "../app/app/ai-coach/brief/brief-destination.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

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

/* ─────────────────────────────────────────────────────────── validation ───── */

describe("what the trader tells their coach is checked", () => {
  it("takes a name of 1 to 40 characters, trimmed, on one line", () => {
    assert.equal(readPreferredName("  Emmanuel  "), "Emmanuel");
    assert.equal(readPreferredName("Ama   Mensah"), "Ama Mensah");
    assert.equal(readPreferredName("x".repeat(NAME_MAX)), "x".repeat(NAME_MAX));
    for (const bad of ["", "   ", "x".repeat(NAME_MAX + 1), "line\nbreak", "tab\tname", null, 7, ["Emma"]]) {
      assert.equal(readPreferredName(bad), null, JSON.stringify(bad));
    }
  });

  it("takes one to three distinct focus areas, and nothing else", () => {
    assert.deepEqual(readFocus(["patience", "exits"]), ["exits", "patience"], "kept in catalogue order");
    assert.deepEqual(readFocus(["exits", "exits"]), ["exits"]);
    assert.deepEqual(readFocus([]), []);
    assert.equal(readFocus(["discipline", "entries", "exits", "risk"]), null, "four is one too many");
    assert.equal(readFocus(["profitability"]), null, "profitability is a goal, not a focus");
    assert.equal(readFocus("exits"), null);
    assert.equal(FOCUS_AREAS.length, 8);
    assert.equal(MAX_FOCUS, 3);
  });

  it("keeps the note optional, and at most 500 characters", () => {
    assert.deepEqual(readNote(""), { ok: true, note: null });
    assert.deepEqual(readNote("   "), { ok: true, note: null });
    assert.deepEqual(readNote(undefined), { ok: true, note: null });
    assert.deepEqual(readNote("Stop overtrading.\r\nFridays."), { ok: true, note: "Stop overtrading.\nFridays." });
    assert.deepEqual(readNote("x".repeat(NOTE_MAX)), { ok: true, note: "x".repeat(NOTE_MAX) });
    assert.deepEqual(readNote("x".repeat(NOTE_MAX + 1)), { ok: false });
    assert.deepEqual(readNote("bell\u0007"), { ok: false });
  });

  it("validates each stage as a whole, with a message per missing answer", () => {
    assert.deepEqual(validateStage("you", { preferredName: "Ama", experience: "new", goal: "learn" }), {
      ok: true,
      values: { preferredName: "Ama", experience: "new", goal: "learn" },
    });
    const you = validateStage("you", { preferredName: "", experience: "veteran", goal: null });
    assert.equal(you.ok, false);
    assert.deepEqual(Object.keys(!you.ok ? you.errors : {}).sort(), ["experience", "goal", "preferredName"]);

    assert.equal(validateStage("focus", { focus: [] }).ok, false);
    assert.equal(validateStage("focus", { focus: ["a", "b"] }).ok, false);
    assert.deepEqual(validateStage("focus", { focus: ["risk"] }), { ok: true, values: { focus: ["risk"] } });

    assert.deepEqual(validateStage("rhythm", { style: "direct", rhythm: "weekly", note: "" }), {
      ok: true,
      values: { style: "direct", rhythm: "weekly", note: null },
    });
    const rhythm = validateStage("rhythm", { style: "loud", rhythm: "hourly", note: "x".repeat(501) });
    assert.deepEqual(Object.keys(!rhythm.ok ? rhythm.errors : {}).sort(), ["note", "rhythm", "style"]);
  });

  /* A stored document from another version, or a hand-edited one, reads as unanswered. */
  it("reads a stored profile field by field, and never fails on one it doesn't recognise", () => {
    assert.deepEqual(readCoachProfile(undefined), EMPTY_PROFILE);
    assert.deepEqual(readCoachProfile("nonsense"), EMPTY_PROFILE);
    const odd = readCoachProfile({ coachId: "theo", preferredName: 4, focus: ["exits", "nope"], style: "direct", completedAt: "yesterday" });
    assert.equal(odd.coachId, null, "a display name is not an id");
    assert.equal(odd.preferredName, null);
    assert.deepEqual(odd.focus, []);
    assert.equal(odd.style, "direct");
    assert.equal(odd.completedAt, null);
  });
});

/* ─────────────────────────────────────────────────────────────── stages ───── */

describe("moving through setup", () => {
  it("knows the first stage still to answer", () => {
    assert.equal(firstIncompleteStage({ ...EMPTY_PROFILE, coachId: "female" }), "you");
    assert.equal(firstIncompleteStage({ ...answered, focus: [] }), "focus");
    assert.equal(firstIncompleteStage({ ...answered, rhythm: null }), "rhythm");
    assert.equal(firstIncompleteStage(answered), null);
  });

  it("never opens a stage ahead of where the trader has reached", () => {
    const started = { ...EMPTY_PROFILE, coachId: "male" as const };
    assert.equal(reachableStage(started, "rhythm"), "you");
    assert.equal(reachableStage(started, null), "you");
    const throughYou = { ...answered, focus: [], style: null, rhythm: null };
    assert.equal(reachableStage(throughYou, "you"), "you", "going back is always fine");
    assert.equal(reachableStage(throughYou, "focus"), "focus");
    assert.equal(reachableStage(throughYou, "rhythm"), "focus");
    assert.equal(reachableStage(answered, "you"), "you", "once done, every stage is open");
  });

  it("is complete only once a coach and every answer are in, and the brief is confirmed", () => {
    assert.equal(profileAnswered(answered), true);
    assert.equal(profileComplete(answered), false, "answered is not yet confirmed");
    assert.equal(profileComplete({ ...answered, completedAt: "2026-10-01T20:00:00.000Z" }), true);
    assert.equal(profileAnswered({ ...answered, coachId: null }), false);
  });
});

/* ──────────────────────────────────────────────────────────────── brief ───── */

describe("the coaching brief", () => {
  it("says only what the trader chose, in plain sentences", () => {
    const text = briefClauses(answered).map((clause) => clause.text);
    assert.deepEqual(text, [
      "Theo is your coach.",
      "Call me Emmanuel.",
      "I've been trading for a few years.",
      "A good year means getting funded and staying funded.",
      "We'll work on exits and patience.",
      "Be direct with me.",
      "Check in at the end of each trading day.",
    ]);
  });

  it("names the coach from the catalogue, by id", () => {
    assert.equal(briefClauses({ ...answered, coachId: "female" })[0].text, "Nora is your coach.");
  });

  it("adds the note last, only when there is one", () => {
    assert.equal(briefClauses(answered).some((clause) => clause.key === "note"), false);
    const withNote = briefClauses({ ...answered, note: "I overtrade on Fridays." });
    assert.deepEqual(withNote.at(-1), { key: "note", stage: "rhythm", text: "I overtrade on Fridays.", pending: "" });
  });

  it("holds a faint place for every answer still to come", () => {
    const clauses = briefClauses({ ...EMPTY_PROFILE, coachId: "male" });
    assert.equal(clauses.filter((clause) => clause.text === null).length, 6);
    for (const clause of clauses) assert.ok(clause.pending.length > 0);
  });

  it("joins lists the way a person would", () => {
    assert.equal(listPhrase(["exits"]), "exits");
    assert.equal(listPhrase(["exits", "patience"]), "exits and patience");
    assert.equal(listPhrase(["entries", "exits", "risk management"]), "entries, exits and risk management");
    assert.equal(briefSummary(answered), "Exits and patience · End of each day");
  });
});

/* ─────────────────────────────────────────────── honest about the product ───── */

describe("Theo and Nora say only what is written for them", () => {
  /*
   * Every line is written in advance and chosen by the trader's own picks. None of them may
   * sound like analysis of the trader's trading: there is nothing that reads it yet.
   */
  const ANALYSIS = /\b(your (last|recent) trades?|win rate|P&L|\d+%|I (noticed|analy[sz]ed|can see)|based on your)\b/i;

  it("has every line, for both coaches, and none of them claims analysis", () => {
    for (const coach of COACHES) {
      const lines = [coach.lines.you, coach.lines.focus, coach.lines.rhythm, coach.lines.signOff("Ama"), ...Object.values(coach.lines.onFocus)];
      assert.equal(Object.keys(coach.lines.onFocus).length, FOCUS_AREAS.length, `${coach.displayName} answers every focus area`);
      for (const line of lines) {
        assert.ok(line.length > 0);
        assert.doesNotMatch(line, ANALYSIS, `${coach.displayName}: ${line}`);
        assert.doesNotMatch(line, /—|–/, "no dashes as decoration");
      }
      assert.match(coach.lines.signOff("Ama"), /Ama/);
    }
  });

  it("writes the style examples as examples, conditional and about no one", () => {
    for (const style of STYLES) assert.doesNotMatch(style.example, ANALYSIS, style.id);
    const setup = read("components/app/coach/CoachSetup.tsx");
    assert.match(setup, /<figcaption className="label text-faint">For example<\/figcaption>/);
  });

  /*
   * Coaching conversation is real now, and its boundary is the point: the language model is
   * reached only from the server, only through one adapter, and nothing anywhere writes a
   * reply in the coach's name that the model did not write.
   */
  it("reaches the model only from the server, through one adapter, and fakes no reply", () => {
    const walk = (dir: string): string[] =>
      readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`],
      );
    const files = [
      ...walk("components/app/coach"),
      ...walk("app/app/ai-coach"),
      "lib/coach.ts",
      "lib/coach-room.ts",
      "lib/coach-facts.ts",
      "lib/coach-ai.ts",
      "lib/coach-reply.ts",
      "lib/coach-errors.ts",
      "lib/coach-model.ts",
    ];
    for (const file of files) {
      const source = read(file);
      assert.doesNotMatch(source, /openai|anthropic|@ai-sdk|generateText|streamText|EventSource|\/api\/chat|generativelanguage|firebase\/ai/i, file);
    }
    /* One transport: Firebase AI Logic, on the server, with no Gemini key anywhere. */
    const provider = read("lib/coach-provider.ts");
    assert.match(provider, /^import "server-only";/);
    assert.match(provider, /from "firebase\/ai"/);
    assert.doesNotMatch(provider, /generativelanguage|GEMINI_API_KEY|GEMINI_MODEL|x-goog-api-key/);
    /* The only coach message the model is credited with is the text it returned, stored once under its attempt. */
    const repository = read("lib/firestore/coach-conversations.ts");
    assert.equal(repository.match(/newMessage\("coach", "model"/g)?.length, 1);
    assert.match(repository, /newMessage\("coach", "model", text, new Date\(\)\.toISOString\(\), attemptId\)/);
    assert.match(read("lib/coach-reply.ts"), /deps\.complete\(uid, request\.conversationId, attempt\.id, result\.text\)/);
    assert.doesNotMatch(read("app/app/ai-coach/conversation-actions.ts"), /newMessage\("coach", "model"/);
  });

  it("promises nothing the product does not do", () => {
    const brief = read("app/app/ai-coach/brief/page.tsx") + read("components/app/coach/CoachBriefChrome.tsx");
    const setup = read("components/app/coach/CoachSetup.tsx");
    assert.match(read("components/app/coach/CoachBriefChrome.tsx"), /coaches from this brief and from what Vertsai records/);
    assert.match(read("app/app/ai-coach/brief/page.tsx"), /<BriefNote coach=\{coach\.displayName\} \/>/);
    assert.match(setup, /Tells your coach when you'd like to go over things together\./);
    for (const source of [brief, setup, read("components/app/coach/room/CoachOpening.tsx")]) {
      assert.doesNotMatch(source, /24\/7|in Settings|Chat now|comes online|when coaching sessions open/i);
    }
  });

  it("leaves specific habits to Development", () => {
    assert.match(read("components/app/coach/CoachSetup.tsx"), /Specific habits and your progress live in/);
  });
});

/* ──────────────────────────────────────────────────────────────── screens ───── */

describe("the setup screens", () => {
  const setup = read("components/app/coach/CoachSetup.tsx");
  const setupPage = read("app/app/ai-coach/setup/page.tsx");
  const briefPage = read("app/app/ai-coach/brief/page.tsx");
  const actions = read("app/app/ai-coach/actions.ts");

  it("asks with real form controls a keyboard and a screen reader understand", () => {
    assert.match(setup, /<fieldset/);
    assert.match(setup, /<legend/);
    assert.match(setup, /type="radio"/);
    assert.match(setup, /type="checkbox"/);
    assert.match(setup, /aria-current=\{here \? "step" : undefined\}/);
    assert.match(setup, /maxLength=\{NAME_MAX\}/);
    assert.match(setup, /maxLength=\{NOTE_MAX\}/);
    assert.match(setup, /disabled=\{full\}/, "a fourth focus area cannot be picked");
    assert.match(setup, /tabIndex=\{-1\}/, "focus moves to each new stage's question");
  });

  it("goes back by link and forward by saving, and never on with an answer missing", () => {
    assert.match(setup, /disabled=\{!ready \|\| pending\}/);
    assert.match(setup, /<Link\s+href=\{backHref\}/);
    assert.match(setup, /useActionState<StageFormState, FormData>\(saveStageAction/);
  });

  it("opens only stages the trader has reached, and only with a coach chosen", () => {
    assert.match(setupPage, /if \(!profile\.coachId\) redirect\("\/app\/ai-coach\/choose"\)/);
    assert.match(setupPage, /reachableStage\(profile, requested\)/);
    /* The brief decides through brief-destination, from the stored profile: an unanswered stage is where it sends the trader. */
    assert.match(briefPage, /const destination = briefDestination\(profile\);\s*if \("redirect" in destination\) redirect\(destination\.redirect\);/);
    const unanswered = { ...answered, goal: null };
    assert.ok(firstIncompleteStage(unanswered));
    assert.deepEqual(briefDestination(unanswered), { redirect: `/app/ai-coach/setup?stage=${firstIncompleteStage(unanswered)}` });
    assert.deepEqual(briefDestination({ ...answered, coachId: null }), { redirect: "/app/ai-coach/choose" });
  });

  it("takes the trader from the session in every action, and checks every field", () => {
    assert.match(actions, /^"use server";/);
    assert.equal(actions.match(/await requireUid\(\)/g)?.length, 3);
    assert.doesNotMatch(actions, /formData\.get\("uid"\)|uid: string\)/);
    assert.match(actions, /validateStage\(stage,/);
    assert.match(actions, /readCoachId\(formData\.get\("coach"\)\)/);
  });

  it("shows the full artwork only on the choose screen", () => {
    for (const source of [setup, briefPage, read("components/app/coach/room/CoachRoom.tsx"), read("components/app/coach/room/CoachOpening.tsx")]) {
      assert.doesNotMatch(source, /coach\.art\b|coach-theo|coach-nora/, "a portrait, never the card");
    }
    assert.match(setup, /<CoachPortrait coach=\{coach\} size=\{44\}/);
  });

  it("keeps a phone's actions at hand without covering the questions", () => {
    assert.match(setup, /sticky bottom-0[^"]*sm:static/);
    assert.match(setup, /env\(safe-area-inset-bottom\)/);
  });

  it("honours reduced motion: every transition is opt-in", () => {
    for (const source of [setup, briefPage, read("components/app/coach/CoachBriefSheet.tsx")]) {
      for (const [whole] of source.matchAll(/\b(?:starting:translate|starting:scale|animate-trace)[^\s"]*/g)) {
        assert.ok(source.includes(`motion-safe:${whole}`), `${whole} is gated on motion-safe`);
      }
    }
  });
});

/* ───────────────────────────────────────────────────────── loading shapes ───── */

/*
 * A trader who has set up their coach must never see the choose screen on the way back
 * to their workspace. That happened when one address served both screens and its loading
 * boundary guessed between them from a cookie, and when that boundary also wrapped the
 * brief and setup routes. Each screen now has its own route and its own skeleton.
 */
describe("every Coach screen loads behind its own skeleton", () => {
  const exists = (path: string) => {
    try {
      read(path);
      return true;
    } catch {
      return false;
    }
  };

  it("has no loading boundary above the Coach screens that could stand in for the wrong one", () => {
    assert.equal(exists("app/app/ai-coach/loading.tsx"), false);
    assert.equal(exists("app/app/ai-coach/page.tsx"), false);
  });

  it("shows the workspace only the workspace's skeleton, and decides nothing from a cookie", () => {
    const loading = read("app/app/ai-coach/(workspace)/loading.tsx");
    assert.match(loading, /<CoachOpeningSkeleton \/>/);
    assert.doesNotMatch(loading, /CoachLoading|cookies\(|vertsai_coach/);
    const page = read("app/app/ai-coach/(workspace)/page.tsx");
    assert.match(page, /if \(!profileComplete\(profile\)\)/, "the stored profile decides");
    assert.doesNotMatch(page, /CoachChooser/);
  });

  it("shows the choice's skeleton only in front of the choice", () => {
    assert.match(read("app/app/ai-coach/choose/loading.tsx"), /export default CoachLoading;/);
    assert.match(read("app/app/ai-coach/choose/page.tsx"), /if \(profileAnswered\(profile\)\) redirect\(profile\.completedAt \? "\/app\/ai-coach" : "\/app\/ai-coach\/brief"\)/);
    for (const route of ["setup", "brief", "coach"]) assert.ok(exists(`app/app/ai-coach/${route}/loading.tsx`), `${route} has its own skeleton`);
  });

  /* Changing coach is not the first run: its skeleton never welcomes a trader who already has a coach. */
  it("loads changing coach behind its own skeleton, never the first-run welcome", () => {
    assert.match(read("app/app/ai-coach/coach/loading.tsx"), /export default CoachChangeSkeleton;/);
    const screen = read("components/app/coach/CoachChoiceScreen.tsx");
    const skeleton = screen.slice(screen.indexOf("export function CoachChangeSkeleton"));
    assert.match(skeleton, /Change your <span/);
    assert.doesNotMatch(skeleton.slice(0, skeleton.indexOf("function Underscore")), /Welcome/);
    assert.match(read("app/app/ai-coach/coach/page.tsx"), /if \(!profileAnswered\(profile\)\) redirect\("\/app\/ai-coach\/choose"\)/);
  });

  /*
   * A trader new to Coach must never see the workspace's skeleton. The completion check lives
   * in the workspace's layout, which a loading.tsx in the same folder never covers, so it runs
   * before that skeleton exists and sends them on to their own screen.
   */
  it("decides who reaches the workspace before its skeleton is drawn, and shows the choice in place", () => {
    const layout = read("app/app/ai-coach/(workspace)/layout.tsx");
    assert.match(layout, /const profile = await getRequestCoachProfile\(user\.uid\);/);
    assert.match(layout, /if \(!profileComplete\(profile\)\) \{\s*return <CoachChoiceScreen mode=\{profile\.coachId \? "resume" : "start"\} chosen=\{profile\.coachId\} \/>;/);
    assert.match(layout, /<CoachRoom uid=\{user\.uid\} coach=\{coachById\(profile\.coachId\)!\}>\s*\{children\}\s*<\/CoachRoom>/);
    const code = layout.replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(code, /redirect\("\/app\/ai-coach\/(choose|setup|brief)/, "no hop through an empty frame");
    assert.doesNotMatch(code, /import[^;]*Skeleton/, "nothing of the room is drawn for a trader new to Coach");
    assert.match(read("app/app/ai-coach/(workspace)/page.tsx"), /getRequestCoachProfile\(user\.uid\)/, "one read per request");
    assert.match(read("lib/firestore/coach.ts"), /export const getRequestCoachProfile = cache\(getCoachProfile\);/);
  });

  /* Each skeleton is its destination's own column, with the trader's own content still to come. */
  it("draws the opening and a conversation behind skeletons of their own shape", () => {
    const opening = read("components/app/coach/room/CoachOpening.tsx");
    const skeleton = opening.slice(opening.indexOf("export function CoachOpeningSkeleton"));
    assert.match(skeleton, /data-route-loading="Vertsai Coach"/);
    assert.match(skeleton, /<div aria-hidden="true">/, "nothing in it is announced twice");
    assert.match(skeleton, /max-w-\[46rem\]/, "the opening's own column");
    assert.match(opening.slice(0, opening.indexOf("export function CoachOpeningSkeleton")), /max-w-\[46rem\]/);
    assert.doesNotMatch(skeleton, /<button|<a |href=/, "nothing in it can be followed");
    assert.match(read("app/app/ai-coach/(workspace)/conversations/[id]/loading.tsx"), /<ConversationSkeleton \/>/);
    assert.match(read("components/app/coach/room/ConversationSkeleton.tsx"), /data-route-loading="Conversation"/);
  });

  it("keeps the portrait placeholder the portrait's own circle", () => {
    const opening = read("components/app/coach/room/CoachOpening.tsx");
    const portrait = opening.match(/<span className="([^"]*size-\[72px\][^"]*)" \/>/)?.[1] ?? "";
    assert.match(portrait, /\brounded-full\b/);
    assert.match(portrait, /\bring-1\b/);
  });

  it("keeps no completion hint in a cookie", () => {
    for (const file of ["lib/coach.ts", "app/app/ai-coach/actions.ts"]) {
      assert.doesNotMatch(read(file), /vertsai_coach|COACH_READY_COOKIE|cookies\(\)/, file);
    }
  });

  it("sends changing coach to its own route, and an unchosen coach to the choose route", () => {
    assert.match(read("components/app/coach/CoachBriefSheet.tsx"), /"\/app\/ai-coach\/coach"/);
    assert.match(read("app/app/ai-coach/setup/page.tsx"), /redirect\("\/app\/ai-coach\/choose"\)/);
  });
});

/* The new files stay in Coach's own folders. */
it("adds Coach files only under Coach's own paths", () => {
  const walk = (dir: string): string[] =>
    readdirSync(dir).flatMap((entry) => {
      const path = join(dir, entry);
      return statSync(path).isDirectory() ? walk(path) : [path];
    });
  const root = new URL("..", import.meta.url).pathname;
  const files = walk(join(root, "components/app/coach")).map((path) => path.slice(root.length));
  assert.deepEqual(files.sort(), [
    "components/app/coach/CoachBriefChrome.tsx",
    "components/app/coach/CoachBriefEntry.tsx",
    "components/app/coach/CoachBriefSheet.tsx",
    "components/app/coach/CoachChoiceScreen.tsx",
    "components/app/coach/CoachPortrait.tsx",
    "components/app/coach/CoachSetup.tsx",
    "components/app/coach/brief-entry.ts",
    "components/app/coach/room/ChooseSheet.tsx",
    "components/app/coach/room/CoachOpening.tsx",
    "components/app/coach/room/CoachRoom.tsx",
    "components/app/coach/room/Commitments.tsx",
    "components/app/coach/room/Composer.tsx",
    "components/app/coach/room/ConversationContext.tsx",
    "components/app/coach/room/ConversationList.tsx",
    "components/app/coach/room/ConversationSkeleton.tsx",
    "components/app/coach/room/ConversationView.tsx",
    "components/app/coach/room/FactSheetView.tsx",
    "components/app/coach/room/Messages.tsx",
    "components/app/coach/room/OpeningStart.tsx",
    "components/app/coach/room/RoomMobileBar.tsx",
    "components/app/coach/room/Sheet.tsx",
    "components/app/coach/room/StartForm.tsx",
    "components/app/coach/room/Starters.tsx",
    "components/app/coach/room/TradeCoachEntry.tsx",
    "components/app/coach/room/parts.tsx",
  ]);
});
