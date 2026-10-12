import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import { coachById, type CoachProfile } from "../lib/coach.ts";
import * as ai from "../lib/coach-ai.ts";
import * as model from "../lib/coach-model.ts";
import * as environment from "../lib/environment.ts";
import type { CoachMessage, Conversation } from "../lib/coach-room.ts";

const { HISTORY_WINDOW, coachRequest, modelTurns, readGeminiResponse, systemInstruction, tidyReply } = ai;

const profile: CoachProfile = {
  coachId: "female",
  preferredName: "Ama",
  experience: "few-years",
  goal: "funded",
  focus: ["exits", "patience"],
  style: "analytical",
  rhythm: "end-of-day",
  note: "I trade the New York open.",
  completedAt: "2026-10-01T00:00:00.000Z",
  updatedAt: null,
};
const conversation: Pick<Conversation, "subject" | "facts" | "factsAt"> = {
  subject: { kind: "trade", tradeId: "t1" },
  facts: { headline: "GRML short, Tue 29 Sep, MAX50", sections: [{ title: "The trade", rows: [{ label: "Net result", value: "+$654.60" }] }], gaps: ["This trade hasn't been reviewed in Vertsai yet."] },
  factsAt: "2026-10-05T00:13:00.000Z",
};
const msg = (role: "trader" | "coach", text: string, i = 0): CoachMessage => ({ id: `${role}${i}`, role, origin: role === "trader" ? "trader" : "written", text, at: "2026-10-05T00:00:00.000Z" });

describe("what the coach's model is told", () => {
  const system = systemInstruction(coachById("female")!, profile, conversation, [{ text: "Hold winners to target" }]);

  it("is the trader's own coach, working from their own brief", () => {
    assert.match(system, /You are Nora/);
    assert.match(system, /Name: Ama\./);
    assert.match(system, /Wants help with exits and patience\./);
    assert.match(system, /Coaching style they asked for: Analytical\./);
    assert.match(system, /"I trade the New York open\."/);
    assert.match(system, /- Hold winners to target/);
  });

  it("is given Vertsai's facts exactly as the trader sees them, and told they are Vertsai's", () => {
    assert.match(system, /WHAT VERTSAI SHOWS \(computed by Vertsai/);
    assert.match(system, /- Net result: \+\$654\.60/);
    assert.match(system, /This trade hasn't been reviewed in Vertsai yet\./);
  });

  it("is forbidden to compute or invent figures, give signals, or claim to have seen more", () => {
    assert.match(system, /Never calculate, estimate or invent one/);
    assert.match(system, /Do not give trade signals, price predictions/);
    assert.match(system, /Never claim to have seen trades, charts, screenshots or history that are not above/);
    assert.match(system, /Evaluation capital is simulated/);
    assert.match(system, /Never use em dashes/);
  });
});

describe("the conversation as the model reads it", () => {
  it("always starts with the trader, alternates, and keeps only the recent window", () => {
    const turns = modelTurns([msg("coach", "What were you seeing?"), msg("trader", "A breakdown.", 1), msg("trader", "And I was calm.", 2)]);
    assert.deepEqual(turns.map((t) => t.role), ["user", "model", "user"]);
    assert.equal(turns[2].text, "A breakdown.\n\nAnd I was calm.");
    const long = Array.from({ length: HISTORY_WINDOW + 10 }, (_, i) => msg(i % 2 ? "coach" : "trader", `m${i}`, i));
    assert.ok(modelTurns(long).length <= HISTORY_WINDOW + 1);
    assert.equal(modelTurns(long).at(-1)!.text, `m${HISTORY_WINDOW + 9}`);
  });

  it("is sent as a Firebase AI Logic request with the instructions apart from the turns", () => {
    const body = coachRequest({ system: "system text", turns: [{ role: "user", text: "hi" }] });
    assert.equal(body.systemInstruction, "system text");
    assert.deepEqual(body.contents, [{ role: "user", parts: [{ text: "hi" }] }]);
    assert.ok(body.generationConfig.maxOutputTokens <= 1000);
  });
});

describe("what comes back", () => {
  it("is the reply text, or a plain reason there is none", () => {
    assert.deepEqual(readGeminiResponse({ candidates: [{ content: { parts: [{ text: "What did you plan?" }] }, finishReason: "STOP" }] }), { ok: true, text: "What did you plan?" });
    assert.deepEqual(readGeminiResponse({ promptFeedback: { blockReason: "SAFETY" } }), { ok: false, reason: "blocked" });
    assert.deepEqual(readGeminiResponse({ candidates: [{ finishReason: "SAFETY" }] }), { ok: false, reason: "blocked" });
    assert.deepEqual(readGeminiResponse({ candidates: [] }), { ok: false, reason: "empty" });
    assert.deepEqual(readGeminiResponse("nonsense"), { ok: false, reason: "malformed" });
  });

  it("reads a malformed response as malformed, without throwing, and a cleaned-away one as empty", () => {
    for (const body of [{ candidates: [{ content: { parts: {} } }] }, { candidates: [{ content: { parts: [null] } }] }, { candidates: [null] }, { candidates: "x" }, { promptFeedback: "x" }, []]) {
      assert.deepEqual(readGeminiResponse(body), { ok: false, reason: "malformed" }, JSON.stringify(body));
    }
    assert.deepEqual(readGeminiResponse({ candidates: [{ content: { parts: [{ text: "#" }] }, finishReason: "STOP" }] }), { ok: false, reason: "empty" });
  });

  it("refuses a reply cut off by the output limit rather than storing it half-said", () => {
    assert.deepEqual(readGeminiResponse({ candidates: [{ content: { parts: [{ text: "You held the stop, but" }] }, finishReason: "MAX_TOKENS" }] }), { ok: false, reason: "truncated" });
  });

  it("never includes the model's own thinking", () => {
    const result = readGeminiResponse({ candidates: [{ content: { parts: [{ text: "plan…", thought: true }, { text: "Here's my answer." }] } }] });
    assert.deepEqual(result, { ok: true, text: "Here's my answer." });
  });

  it("is held to the house style: no em dashes, no markdown emphasis or headings", () => {
    assert.equal(tidyReply("## Thoughts\nYou held it — **well** done."), "Thoughts\nYou held it, well done.");
  });
});

/*
 * The provider itself, run against stand-ins for the Firebase SDKs that record what they are
 * asked: no network, no credentials, no Gemini call.
 */
type Verified = { appId: string; token: { app_id: string; aud: string[] } };
const verifiedFor = (appId: string, project: string): Verified => ({ appId, token: { app_id: appId, aud: ["projects/123456789", `projects/${project}`] } });

function provider(env: Record<string, string | undefined>, overrides: { enabled?: boolean; verify?: (token: string) => Promise<Verified> } = {}) {
  const calls: { serverApp: unknown[]; getAI: unknown[]; getGenerativeModel: unknown[]; generateContent: unknown[]; deleted: number; envRead: string[] } = {
    serverApp: [],
    getAI: [],
    getGenerativeModel: [],
    generateContent: [],
    deleted: 0,
    envRead: [],
  };
  const exports = {};
  const source = readFileSync(new URL("../lib/coach-provider.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const modules: Record<string, unknown> = {
    "server-only": {},
    "firebase/app": {
      initializeServerApp: (...args: unknown[]) => (calls.serverApp.push(args), { name: "server" }),
      deleteApp: async () => void (calls.deleted += 1),
    },
    "firebase/ai": {
      GoogleAIBackend: class {},
      getAI: (...args: unknown[]) => (calls.getAI.push(args), {}),
      getGenerativeModel: (...args: unknown[]) => {
        calls.getGenerativeModel.push(args);
        return { generateContent: async (request: unknown) => (calls.generateContent.push(request), { response: { candidates: [{ content: { parts: [{ text: "ok" }] }, finishReason: "STOP" }] } }) };
      },
    },
    "firebase-admin/app-check": { getAppCheck: () => ({ verifyToken: overrides.verify ?? (async () => verifiedFor("web-app", "vertsai-dev")) }) },
    "@/lib/auth/admin": { getAdminApp: () => ({}) },
    "@/lib/coach-ai": ai,
    "@/lib/coach-model": { ...model, COACH_REPLIES_ENABLED: overrides.enabled ?? model.COACH_REPLIES_ENABLED },
    "@/lib/firebase-app-check": { DEVELOPMENT_PROJECT_ID: "vertsai-dev" },
    "@/lib/environment": environment,
  };
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    process: { env: new Proxy(env, { get: (target, key: string) => (calls.envRead.push(key), target[key]) }) },
  });
  return { p: exports as typeof import("../lib/coach-provider.ts"), calls };
}

const DEV_ENV = {
  NODE_ENV: "development",
  VERTSAI_ENV: "development",
  FIREBASE_PROJECT_ID: "vertsai-dev",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev",
  NEXT_PUBLIC_FIREBASE_APP_ID: "web-app",
};
const PROD_ENV = {
  NODE_ENV: "production",
  VERTSAI_ENV: "production",
  NEXT_PUBLIC_VERTSAI_ENV: "production",
  FIREBASE_PROJECT_ID: "vertsai",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai",
  NEXT_PUBLIC_FIREBASE_APP_ID: "production-web-app",
  NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "production-site-key",
};
const SAMPLING = ["temperature", "topK", "topP", "frequencyPenalty", "presencePenalty", "candidateCount"];

describe("the model adapter", () => {
  it("preserves development replies only when enabled and connected to vertsai-dev", () => {
    assert.equal(model.COACH_REPLIES_ENABLED, true);
    assert.equal(provider(DEV_ENV, { enabled: false }).p.coachModelConfigured(), false);
    assert.equal(provider(DEV_ENV, { enabled: true }).p.coachModelConfigured(), true);
    assert.equal(provider({ ...DEV_ENV, NODE_ENV: "production" }, { enabled: true }).p.coachModelConfigured(), false);
    assert.equal(provider({ ...DEV_ENV, FIREBASE_PROJECT_ID: "vertsai", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai" }, { enabled: true }).p.coachModelConfigured(), false);
  });

  it("enables configured production, including the browser production fallback, without dispatching a reply", () => {
    for (const declared of ["production", undefined]) {
      const { p, calls } = provider({ ...PROD_ENV, NEXT_PUBLIC_VERTSAI_ENV: declared });
      assert.equal(p.coachModelConfigured(), true);
      assert.equal(calls.serverApp.length, 0);
      assert.equal(calls.generateContent.length, 0);
    }
    assert.equal(provider(PROD_ENV, { enabled: false }).p.coachModelConfigured(), false);
  });

  it("refuses preview, mixed environments/projects, missing configuration and blank production site keys", () => {
    const invalid: Record<string, string | undefined>[] = [
      { NODE_ENV: "development" }, { NODE_ENV: "test" }, { NODE_ENV: undefined },
      { VERTSAI_ENV: "development" }, { VERTSAI_ENV: "preview" }, { VERTSAI_ENV: undefined },
      { NEXT_PUBLIC_VERTSAI_ENV: "development" }, { NEXT_PUBLIC_VERTSAI_ENV: "preview" },
      { NEXT_PUBLIC_VERTSAI_ENV: "" }, { NEXT_PUBLIC_VERTSAI_ENV: "invalid" },
      { FIREBASE_PROJECT_ID: "vertsai-dev" }, { FIREBASE_PROJECT_ID: undefined },
      { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev" }, { NEXT_PUBLIC_FIREBASE_PROJECT_ID: undefined },
      { FIREBASE_PROJECT_ID: "vertsai-dev", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev" },
      { NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: undefined },
      { NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "" }, { NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "  " },
    ];
    for (const override of invalid) {
      assert.equal(provider({ ...PROD_ENV, ...override, VERTSAI_ALLOW_PRODUCTION: "1" }).p.coachModelConfigured(), false, JSON.stringify(override));
    }
  });

  it("production still accepts only its own verified App Check token and rejects SDK verification failures", async () => {
    const verify = async () => verifiedFor(PROD_ENV.NEXT_PUBLIC_FIREBASE_APP_ID, "vertsai");
    assert.equal(await provider(PROD_ENV, { verify }).p.verifyCoachAppCheck("production-token"), true);
    for (const verify of [
      async () => verifiedFor("other-web-app", "vertsai"),
      async () => verifiedFor(PROD_ENV.NEXT_PUBLIC_FIREBASE_APP_ID, "vertsai-dev"),
      async () => { throw new Error("invalid signature or expired token"); },
    ]) {
      assert.equal(await provider(PROD_ENV, { verify }).p.verifyCoachAppCheck("invalid-token"), false);
    }
  });

  it("calls the one approved model through Firebase AI Logic, carrying the App Check token, with no sampling settings", async () => {
    const { p, calls } = provider(DEV_ENV);
    const response = await p.dispatchCoachPrompt({ system: "system text", turns: [{ role: "user", text: "hi" }] }, "app-check-token");
    assert.deepEqual(ai.readGeminiResponse(response), { ok: true, text: "ok" });
    assert.equal((calls.serverApp[0] as [unknown, { appCheckToken: string }])[1].appCheckToken, "app-check-token");
    const [, params, options] = calls.getGenerativeModel[0] as [unknown, { model: string; systemInstruction: string; generationConfig: Record<string, unknown> }, { timeout: number }];
    assert.equal(params.model, model.COACH_MODEL);
    assert.equal(params.systemInstruction, "system text");
    assert.deepEqual(Object.keys(params.generationConfig).sort(), [...model.COACH_GENERATION_KEYS].sort());
    for (const key of SAMPLING) assert.ok(!(key in params.generationConfig), `${key} is not sent`);
    assert.deepEqual(params.generationConfig.thinkingConfig, { thinkingLevel: "LOW" });
    assert.equal(options.timeout, model.COACH_REQUEST_TIMEOUT_MS);
    assert.equal(calls.generateContent.length, 1);
    assert.equal(calls.deleted, 1, "the per-request app is released");
    assert.ok(!calls.envRead.some((key) => /GEMINI/.test(key)), "no Gemini key or model is read from the environment");
  });

  it("accepts only an App Check token for this web app and this project, and never throws", async () => {
    assert.equal(await provider(DEV_ENV).p.verifyCoachAppCheck("t"), true);
    /* Wrong app. */
    assert.equal(await provider(DEV_ENV, { verify: async () => verifiedFor("another-app", "vertsai-dev") }).p.verifyCoachAppCheck("t"), false);
    assert.equal(await provider(DEV_ENV, { verify: async () => ({ appId: "web-app", token: { app_id: "another-app", aud: ["projects/vertsai-dev"] } }) }).p.verifyCoachAppCheck("t"), false);
    /* Wrong project, including production. */
    assert.equal(await provider(DEV_ENV, { verify: async () => verifiedFor("web-app", "vertsai") }).p.verifyCoachAppCheck("t"), false);
    assert.equal(await provider(DEV_ENV, { verify: async () => ({ appId: "web-app", token: { app_id: "web-app", aud: [] } }) }).p.verifyCoachAppCheck("t"), false);
    /* Signature, expiry or issuer refused by the Admin SDK. */
    assert.equal(await provider(DEV_ENV, { verify: async () => { throw new Error("bad signature"); } }).p.verifyCoachAppCheck("t"), false);
    /* Nothing configured to bind to. */
    assert.equal(await provider({ ...DEV_ENV, NEXT_PUBLIC_FIREBASE_APP_ID: undefined }).p.verifyCoachAppCheck("t"), false);
    assert.equal(await provider({ ...DEV_ENV, FIREBASE_PROJECT_ID: undefined }).p.verifyCoachAppCheck("t"), false);
  });
});
