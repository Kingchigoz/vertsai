import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import * as environment from "../lib/environment.ts";

type Env = Record<string, string | undefined>;

class FakeReCaptchaEnterpriseProvider {
  readonly siteKey: string;
  constructor(siteKey: string) {
    this.siteKey = siteKey;
  }
}
class FakeCustomProvider {
  readonly options: unknown;
  constructor(options: unknown) {
    this.options = options;
  }
}

/* Loads lib/firebase-app-check.ts against a given env and hostname, with the Firebase SDK faked. */
function appCheck(env: Env, hostname = "localhost") {
  const calls = { initializeAppCheck: [] as [unknown, { provider: unknown; isTokenAutoRefreshEnabled: boolean }][] };
  const globals: { FIREBASE_APPCHECK_DEBUG_TOKEN?: boolean | string } = {};
  const exports = {};
  const source = readFileSync(new URL("../lib/firebase-app-check.ts", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
  const modules: Record<string, unknown> = {
    "firebase/app-check": {
      CustomProvider: FakeCustomProvider,
      ReCaptchaEnterpriseProvider: FakeReCaptchaEnterpriseProvider,
      initializeAppCheck: (...args: [unknown, { provider: unknown; isTokenAutoRefreshEnabled: boolean }]) => (calls.initializeAppCheck.push(args), { appCheck: true }),
    },
    "@/lib/environment": environment,
    "@/lib/firebase": { getFirebaseApp: () => ({ name: "app" }) },
  };
  runInNewContext(outputText, {
    exports,
    require: (name: string) => {
      assert.ok(name in modules, `unexpected import ${name}`);
      return modules[name];
    },
    process: { env },
    window: { location: { hostname } },
    globalThis: globals,
  });
  return { m: exports as typeof import("../lib/firebase-app-check.ts"), calls, globals };
}

const PROD_ENV: Env = {
  NODE_ENV: "production",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai",
  NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: "site-key",
};
const DEV_ENV: Env = {
  NODE_ENV: "development",
  NEXT_PUBLIC_VERTSAI_ENV: "development",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev",
};

describe("App Check provider selection", () => {
  it("uses reCAPTCHA Enterprise with auto-refresh in production when the site key is set, once", () => {
    const { m, calls } = appCheck(PROD_ENV, "vertsai.com");
    const first = m.getFirebaseAppCheck();
    assert.equal(m.getFirebaseAppCheck(), first);
    assert.equal(calls.initializeAppCheck.length, 1);
    const [, options] = calls.initializeAppCheck[0];
    assert.ok(options.provider instanceof FakeReCaptchaEnterpriseProvider);
    assert.equal((options.provider as FakeReCaptchaEnterpriseProvider).siteKey, "site-key");
    assert.equal(options.isTokenAutoRefreshEnabled, true);
  });

  it("throws naming NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY in production without a key, and never falls back to debug", () => {
    for (const key of [undefined, "", "  "]) {
      const { m, calls, globals } = appCheck({ ...PROD_ENV, NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY: key }, "localhost");
      assert.throws(() => m.getFirebaseAppCheck(), /NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY is not set/);
      assert.equal(calls.initializeAppCheck.length, 0);
      assert.equal(globals.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
    }
  });

  it("keeps the debug provider for localhost against vertsai-dev, and refuses elsewhere in development", () => {
    const { m, calls, globals } = appCheck(DEV_ENV, "localhost");
    m.getFirebaseAppCheck();
    assert.equal(globals.FIREBASE_APPCHECK_DEBUG_TOKEN, true);
    const [, options] = calls.initializeAppCheck[0];
    assert.ok(options.provider instanceof FakeCustomProvider);
    assert.equal(options.isTokenAutoRefreshEnabled, false);

    assert.throws(() => appCheck(DEV_ENV, "vertsai.com").m.getFirebaseAppCheck(), /only configured for local development/);
    assert.throws(() => appCheck({ ...DEV_ENV, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai" }).m.getFirebaseAppCheck(), /only configured for local development/);
  });

  it("never enables a debug token in production, even on localhost or with one pre-set", () => {
    for (const hostname of ["localhost", "vertsai.com"]) {
      const loaded = appCheck(PROD_ENV, hostname);
      loaded.globals.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
      loaded.m.getFirebaseAppCheck();
      assert.equal(loaded.globals.FIREBASE_APPCHECK_DEBUG_TOKEN, undefined);
      assert.ok(loaded.calls.initializeAppCheck[0][1].provider instanceof FakeReCaptchaEnterpriseProvider);
    }
    /* A production build pointed at the dev project is refused by lib/environment.ts, not attested. */
    assert.throws(() => appCheck({ ...PROD_ENV, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "vertsai-dev" }).m.getFirebaseAppCheck(), /production project/);
  });
});
