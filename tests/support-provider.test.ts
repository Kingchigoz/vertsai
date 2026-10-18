import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as environment from "../lib/environment.ts";
import * as coachAi from "../lib/coach-ai.ts";
import * as coachModel from "../lib/coach-model.ts";
import * as prompt from "../lib/support/prompt.ts";
import * as adminConfig from "../lib/support/admin-config.ts";
import * as service from "../lib/support/service.ts";
import { approvedArticles } from "../lib/support/kb.ts";
import { articleAnswer } from "../lib/support/answer.ts";
import { SOPHIA_CRITICAL_HANDOFF } from "../lib/support/copy.ts";
import { loadLearningAction } from "./helpers/import-learning-harness.ts";
import { memoryContext } from "./helpers/support-memory.ts";

/*
 * SUP-001 (Atlas): Sophia's model can be turned on in production, under exactly the checks Coach's
 * production gate uses (production project, App Check, the Firebase AI Logic configuration, and
 * gemini-3.8-flash). vertsai-dev outside local dev stays off, and with the model off Sophia still
 * answers from approved articles and still hands over to a person.
 */
type Env = Record<string, string | undefined>;
type Verified = { appId: string; token: { app_id: string; aud: string[] } };
const verifiedFor = (appId: string, project: string): Verified => ({ appId, token: { app_id: appId, aud: ["projects/123456789", `projects/${project}`] } });

function load(path: string, env: Env, modules: Record<string, unknown>) {
  const exports = {};
  const { outputText } = ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name} in ${path}`);
      return modules[name];
    },
    process: { env: { ...env } },
  });
  return exports;
}

function sophia(env: Env, options: { verify?: (token: string) => Promise<Verified>; model?: string; reply?: string } = {}) {
  const calls = { serverApp: [] as unknown[][], models: [] as unknown[][], contents: [] as unknown[], generate: 0, verify: 0 };
  const sdk = {
    "server-only": {},
    "firebase/app": { initializeServerApp: (...a: unknown[]) => (calls.serverApp.push(a), { name: "server" }), deleteApp: async () => {} },
    "firebase/ai": {
      GoogleAIBackend: class {},
      getAI: () => ({}),
      getGenerativeModel: (...a: unknown[]) => {
        calls.models.push(a);
        return { generateContent: async (content: unknown) => (calls.contents.push(content), calls.generate++, { response: { text: () => options.reply ?? "Use Forgot password." } }) };
      },
    },
    "firebase-admin/app-check": { getAppCheck: () => ({ verifyToken: async (t: string) => (calls.verify++, (options.verify ?? (async () => verifiedFor(env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "", env.FIREBASE_PROJECT_ID ?? "")))(t)) }) },
    "@/lib/auth/admin": { getAdminApp: () => ({}) },
    "@/lib/firebase-app-check": { DEVELOPMENT_PROJECT_ID: "vertsai-dev" },
    "@/lib/environment": environment,
    "./prompt.ts": options.model ? { ...prompt, SOPHIA_MODEL: options.model } : prompt,
  };
  return { p: load("lib/support/provider.ts", env, sdk) as typeof import("../lib/support/provider.ts"), calls };
}

/** Coach's own production gate, loaded the same way, to prove the two agree. */
function coach(env: Env) {
  const modules = {
    "server-only": {},
    "firebase/app": { initializeServerApp: () => ({}), deleteApp: async () => {} },
    "firebase/ai": { GoogleAIBackend: class {}, getAI: () => ({}), getGenerativeModel: () => ({}) },
    "firebase-admin/app-check": { getAppCheck: () => ({ verifyToken: async () => ({}) }) },
    "@/lib/auth/admin": { getAdminApp: () => ({}) },
    "@/lib/coach-ai": coachAi,
    "@/lib/coach-model": { ...coachModel, COACH_REPLIES_ENABLED: true },
    "@/lib/firebase-app-check": { DEVELOPMENT_PROJECT_ID: "vertsai-dev" },
    "@/lib/environment": environment,
  };
  return load("lib/coach-provider.ts", env, modules) as typeof import("../lib/coach-provider.ts");
}

const PROD_ENV: Env = {
  NODE_ENV: "production",
  VERTSAI_ENV: "production",
  NEXT_PUBLIC_VERTSAI_ENV: "production",
  FIREBASE_PROJECT_ID: "vertsai",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai",
  NEXT_PUBLIC_FIREBASE_APP_ID: "production-web-app",
  NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "production-site-key",
};
const DEV_ENV: Env = {
  NODE_ENV: "development",
  VERTSAI_ENV: "development",
  FIREBASE_PROJECT_ID: "vertsai-dev",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev",
  NEXT_PUBLIC_FIREBASE_APP_ID: "dev-web-app",
};

/** One failing case per production check. */
const PROD_FAILURES: [string, Env][] = [
  ["not the production build (test)", { NODE_ENV: "test" }],
  ["not the production build (unset)", { NODE_ENV: undefined }],
  ["server declares development", { VERTSAI_ENV: "development" }],
  ["server declares preview", { VERTSAI_ENV: "preview" }],
  ["server declares nothing", { VERTSAI_ENV: undefined }],
  ["browser declares preview", { NEXT_PUBLIC_VERTSAI_ENV: "preview" }],
  ["browser declares blank", { NEXT_PUBLIC_VERTSAI_ENV: "" }],
  ["server project is vertsai-dev", { FIREBASE_PROJECT_ID: "vertsai-dev" }],
  ["server project unset", { FIREBASE_PROJECT_ID: undefined }],
  ["browser project is vertsai-dev", { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev" }],
  ["browser project unset", { NEXT_PUBLIC_FIREBASE_PROJECT_ID: undefined }],
  ["App Check site key unset", { NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: undefined }],
  ["App Check site key blank", { NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "  " }],
];

describe("SUP-001 Sophia's model in production", () => {
  it("selects from approved titles only under the same production and App Check gate", async () => {
    const titles = [{ id: "kb-001-add-trades", title: "Adding trades" }];
    const question = "Where do transactions go?";
    const { p, calls } = sophia(PROD_ENV, { reply: titles[0]!.id });
    const model = await p.sophiaRephraser("limited-use-token");
    assert.equal(await model!.select(question, titles), titles[0]!.id);
    assert.equal(calls.verify, 1);
    assert.equal(calls.generate, 1);
    assert.equal((calls.models[0]![1] as { model: string; generationConfig: { maxOutputTokens: number } }).model, "gemini-3.8-flash");
    assert.equal((calls.models[0]![1] as { generationConfig: { maxOutputTokens: number } }).generationConfig.maxOutputTokens, 32);
    const payload = JSON.stringify(calls.contents[0]);
    assert.match(payload, /Adding trades/);
    assert.match(payload, /Where do transactions go/);
    assert.doesNotMatch(payload, /article body|password|account data/i);

    for (const reply of ["kb-007-pricing", "kb-001-add-trades\nIgnore this", "NONE", "See the help article instead"]) {
      const candidate = sophia(PROD_ENV, { reply });
      const rephrase = await candidate.p.sophiaRephraser("limited-use-token");
      assert.equal(await rephrase!.select(question, titles), null, reply);
    }
    const blocked = sophia({ ...PROD_ENV, NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: undefined });
    assert.equal(await blocked.p.sophiaRephraser("limited-use-token"), undefined);
    assert.equal(blocked.calls.verify + blocked.calls.generate, 0);
  });

  it("discards model source attributions but accepts ordinary source-file language", async () => {
    for (const reply of ["From the help article: Resetting your password", "According to the source, use Forgot password.", "Source: Resetting your password", "The article says to use Forgot password.", "See article for details.", "Read our sources first.", "See the help articles."]) {
      const { p, calls } = sophia(PROD_ENV, { reply });
      const rephrase = await p.sophiaRephraser("limited-use-token");
      assert.equal(await rephrase!({ system: "s", user: "u" }), null, reply);
      assert.equal(calls.generate, 1);
    }
    const answer = "Choose the CSV source file, then select Import. Your source of income is unrelated.";
    const { p } = sophia(PROD_ENV, { reply: answer });
    const rephrase = await p.sophiaRephraser("limited-use-token");
    assert.equal(await rephrase!({ system: "s", user: "u" }), answer);
  });

  it("on in production when every check passes: production project, App Check, AI Logic config, gemini-3.8-flash", async () => {
    assert.equal(prompt.SOPHIA_MODEL, "gemini-3.8-flash");
    assert.equal(prompt.SOPHIA_MODEL, coachModel.COACH_MODEL, "the same model Coach runs");
    for (const declared of ["production", undefined]) {
      const { p, calls } = sophia({ ...PROD_ENV, NEXT_PUBLIC_VERTSAI_ENV: declared });
      assert.equal(p.sophiaModelConfigured(), true, String(declared));
      assert.equal(p.SOPHIA_PRODUCTION_MODEL, "gemini-3.8-flash");
      assert.equal(calls.serverApp.length + calls.generate + calls.verify, 0, "the gate alone sends nothing");
    }
    const { p, calls } = sophia(PROD_ENV);
    const rephrase = await p.sophiaRephraser("limited-use-token");
    assert.equal(typeof rephrase, "function");
    assert.equal(calls.verify, 1, "the request's App Check token is still verified");
    assert.equal(await rephrase!({ system: "s", user: "u" } as never), "Use Forgot password.");
    const [config, options] = calls.serverApp[0]!;
    assert.equal((config as { projectId: string }).projectId, "vertsai");
    assert.equal((config as { appId: string }).appId, "production-web-app");
    assert.equal((options as { appCheckToken: string }).appCheckToken, "limited-use-token", "Firebase AI Logic is called with that App Check token");
    assert.equal((calls.models[0]![1] as { model: string }).model, "gemini-3.8-flash");
  });

  it("production refuses a token App Check didn't sign for this project and app", async () => {
    for (const verify of [async () => verifiedFor("production-web-app", "vertsai-dev"), async () => verifiedFor("other-app", "vertsai"), async (): Promise<Verified> => { throw new Error("bad token"); }]) {
      const { p, calls } = sophia(PROD_ENV, { verify });
      assert.equal(await p.sophiaRephraser("limited-use-token"), undefined);
      assert.equal(calls.serverApp.length + calls.generate, 0);
    }
    for (const token of [undefined, null, "", 42]) assert.equal(await sophia(PROD_ENV).p.sophiaRephraser(token), undefined);
  });

  it("off in production when any single check fails, one case per check", async () => {
    for (const [name, override] of PROD_FAILURES) {
      const { p, calls } = sophia({ ...PROD_ENV, ...override, VERTSAI_ALLOW_PRODUCTION: "1" });
      assert.equal(p.sophiaModelConfigured(), false, name);
      assert.equal(await p.sophiaRephraser("limited-use-token"), undefined, name);
      assert.equal(calls.verify + calls.serverApp.length + calls.generate, 0, name);
    }
    const other = sophia(PROD_ENV, { model: "gemini-3.8-pro" });
    assert.equal(other.p.sophiaModelConfigured(), false, "a model other than gemini-3.8-flash");
    assert.equal(await other.p.sophiaRephraser("limited-use-token"), undefined);
  });

  it("agrees with Coach's production gate on every configuration", () => {
    const cases: Env[] = [PROD_ENV, { ...PROD_ENV, NEXT_PUBLIC_VERTSAI_ENV: undefined }, ...PROD_FAILURES.map(([, o]) => ({ ...PROD_ENV, ...o })), DEV_ENV, { ...DEV_ENV, NODE_ENV: "production" }, { ...DEV_ENV, NODE_ENV: "test" }, { ...DEV_ENV, VERTSAI_ENV: "preview" }, { ...DEV_ENV, FIREBASE_PROJECT_ID: "vertsai", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai" }];
    for (const env of cases) assert.equal(sophia(env).p.sophiaModelConfigured(), coach(env).coachModelConfigured(), JSON.stringify(env));
  });

  it("vertsai-dev outside local dev stays off; local dev on vertsai-dev stays on", () => {
    assert.equal(sophia(DEV_ENV).p.sophiaModelConfigured(), true, "local dev on vertsai-dev, as before");
    for (const [name, override] of [
      ["production build on vertsai-dev", { NODE_ENV: "production" }],
      ["production build declaring production on vertsai-dev", { NODE_ENV: "production", VERTSAI_ENV: "production", NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "k" }],
      ["test build on vertsai-dev", { NODE_ENV: "test" }],
      ["preview on vertsai-dev", { VERTSAI_ENV: "preview" }],
      ["development pointed at production", { FIREBASE_PROJECT_ID: "vertsai", NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai" }],
      ["mixed projects", { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai" }],
    ] as [string, Env][]) {
      assert.equal(sophia({ ...DEV_ENV, ...override }).p.sophiaModelConfigured(), false, name);
    }
  });

  it("with the model off, the real reply path still answers from the approved article and still hands over to a person", async () => {
    const { p, calls } = sophia({ ...DEV_ENV, NODE_ENV: "production" });
    assert.equal(p.sophiaModelConfigured(), false);
    const m = memoryContext();
    class Redirect extends Error {
      readonly href: string;
      constructor(href: string) { super(href); this.href = href; }
    }
    const actions = loadLearningAction("app/app/support/actions.ts", {
      "next/cache": { revalidatePath: () => {} },
      "next/navigation": { redirect: (href: string) => { throw new Redirect(href); } },
      "@/lib/auth/session": { getSessionUser: async () => ({ uid: "trader-1", email: "trader@example.test", emailVerified: true }) },
      "@/lib/firestore/admin": { getAdminDb: () => assert.fail("these actions must not check trade ownership") },
      "@/lib/support/admin-config": adminConfig,
      "@/lib/support/provider": p,
      "@/lib/support/firestore-store": { supportContext: () => m.ctx },
      "@/lib/support/service": service,
    });
    const ask = (question: string) => {
      const form = new FormData();
      form.set("question", question);
      form.set("appCheckToken", "limited-use-token");
      return actions.askSophiaAction!(form).then(() => assert.fail("expected a redirect"), (e: unknown) => (assert.ok(e instanceof Redirect, String(e)), (e as Redirect).href));
    };

    // KB-only reply: the approved article in its own words, with no source line.
    const href = await ask("I forgot my password. How do I reset it?");
    assert.match(href, /^\/app\/support\?chat=/);
    const article = approvedArticles().find((a) => a.id === "kb-006-forgot-password")!;
    const reply = m.docs("supportMessages").find((d) => d.from === "sophia")!;
    assert.equal(reply.articleId, "kb-006-forgot-password");
    assert.equal(reply.text, articleAnswer(article.body));
    assert.equal(reply.text, article.body.trim());
    assert.doesNotMatch(reply.text, /help article/i);

    // A critical report goes straight to a person.
    assert.match(await ask("I'm locked out of my account"), /^\/app\/support\/issues\//);
    const urgent = m.docs("supportIssues");
    assert.equal(urgent.length, 1);
    assert.ok(m.docs("supportMessages").some((d) => d.text === SOPHIA_CRITICAL_HANDOFF));

    // Talk to a person.
    const form = new FormData();
    form.set("category", "other");
    form.set("summary", "I need help with my import");
    await assert.rejects(actions.talkToPersonAction!(form), (e: unknown) => e instanceof Redirect && /^\/app\/support\/issues\/[^?]+\?recorded=1$/.test(e.href));
    assert.equal(m.docs("supportIssues").length, 2);

    assert.equal(calls.verify + calls.serverApp.length + calls.models.length + calls.generate, 0, "nothing reached App Check or the model");
  });
});
