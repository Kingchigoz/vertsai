import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  PRODUCTION_PROJECT_ID,
  VERTSAI_ENVIRONMENTS,
  assertEnvironment,
  environmentRefusal,
  isVertsaiEnvironment,
} from "../lib/environment.ts";

/*
 * The guardrail that stands between a laptop and live trader data.
 *
 * It exists because a localhost session wrote into the production database and took the
 * site down. Nothing was misconfigured — the credentials were valid and the code was
 * correct — so the only thing that could have stopped it was a declared environment that
 * had to agree with the project actually configured.
 *
 * Its refusals matter more than its permissions, and are tested that way: every case below
 * that ends in "rejected" is a mistake somebody could plausibly make, and each one of them
 * failing open is the incident happening again.
 */

const DEV = "vertsai-dev";

/** Reads as the thing being asserted: does this configuration get through? */
const allowed = (claim: Parameters<typeof environmentRefusal>[0]) =>
  environmentRefusal(claim) === null;

const why = (claim: Parameters<typeof environmentRefusal>[0]) => environmentRefusal(claim) ?? "";

/* ──────────────────────────────────────────────────── the two that work ───── */

describe("configurations that are allowed to connect", () => {
  it("lets development talk to the development project", () => {
    assert.equal(allowed({ declared: "development", adminProjectId: DEV, clientProjectId: DEV }), true);
  });

  it("lets production talk to the production project", () => {
    assert.equal(
      allowed({
        declared: "production",
        adminProjectId: PRODUCTION_PROJECT_ID,
        clientProjectId: PRODUCTION_PROJECT_ID,
      }),
      true,
    );
  });

  /* Preview is a real environment even though nothing currently uses it. */
  it("lets preview talk to the development project", () => {
    assert.equal(allowed({ declared: "preview", adminProjectId: DEV }), true);
  });

  it("accepts a server that names only its own project", () => {
    assert.equal(allowed({ declared: "development", adminProjectId: DEV }), true);
  });

  it("accepts a browser that names only its own project", () => {
    assert.equal(allowed({ declared: "development", clientProjectId: DEV }), true);
  });
});

/* ────────────────────────────────────────── the crossings it must refuse ───── */

describe("crossings between environments", () => {
  /* The incident, as a test. A laptop with valid production credentials. */
  it("refuses development against the production project", () => {
    const claim = { declared: "development", adminProjectId: PRODUCTION_PROJECT_ID };
    assert.equal(allowed(claim), false);
    assert.match(why(claim), /production project/);
    assert.match(why(claim), /VERTSAI_ALLOW_PRODUCTION/, "and says how to mean it deliberately");
  });

  it("refuses preview against the production project", () => {
    assert.equal(allowed({ declared: "preview", adminProjectId: PRODUCTION_PROJECT_ID }), false);
  });

  /*
   * The other direction, which is not harmless: the live site pointed at an empty database
   * would show every trader an account with no history.
   */
  it("refuses production against the development project", () => {
    const claim = { declared: "production", adminProjectId: DEV };
    assert.equal(allowed(claim), false);
    assert.match(why(claim), /must run against the production project/);
  });

  it("refuses production against any project that is not production", () => {
    for (const project of [DEV, "vertsai-staging", "someone-elses-project"]) {
      assert.equal(allowed({ declared: "production", adminProjectId: project }), false, project);
    }
  });

  /*
   * A deliberate operation stays possible. The guardrail is against accident, not intent —
   * anyone holding a production key can reach production regardless, and pretending
   * otherwise would only push people to work around it.
   */
  it("lets a deliberate production operation through, and only with the override", () => {
    const base = { declared: "development", adminProjectId: PRODUCTION_PROJECT_ID };
    assert.equal(allowed({ ...base, allowProduction: "1" }), true);
    assert.equal(allowed({ ...base, allowProduction: true }), true);

    for (const half of ["0", "", "yes", "true", undefined, null]) {
      assert.equal(allowed({ ...base, allowProduction: half }), false, String(half));
    }
  });

  /* The override is for getting *in*, never for getting production pointed elsewhere. */
  it("does not let the override send production at a development database", () => {
    assert.equal(
      allowed({ declared: "production", adminProjectId: DEV, allowProduction: "1" }),
      false,
    );
  });
});

/* ────────────────────────────────────────────── a half-configured process ───── */

describe("the two halves disagreeing", () => {
  /*
   * The nastiest shape this takes. The browser signs in to one project, the server
   * verifies the cookie against another, and the failure reads as an auth bug rather than
   * a configuration one — so it gets debugged in the wrong place for a day.
   */
  it("refuses a browser and a server pointed at different projects", () => {
    const claim = { declared: "development", adminProjectId: PRODUCTION_PROJECT_ID, clientProjectId: DEV };
    assert.equal(allowed(claim), false);
    assert.match(why(claim), /different Firebase projects/);
  });

  it("refuses the mismatch whichever way round it is", () => {
    assert.equal(
      allowed({ declared: "development", adminProjectId: DEV, clientProjectId: PRODUCTION_PROJECT_ID }),
      false,
    );
  });

  it("refuses a mismatch even between two non-production projects", () => {
    assert.equal(
      allowed({ declared: "development", adminProjectId: DEV, clientProjectId: "vertsai-other" }),
      false,
    );
  });

  /* The mismatch is named before anything else, because it explains the others. */
  it("reports the mismatch rather than a project rule it also breaks", () => {
    const claim = { declared: "production", adminProjectId: DEV, clientProjectId: PRODUCTION_PROJECT_ID };
    assert.match(why(claim), /different Firebase projects/);
  });
});

/* ─────────────────────────────────────────────────────── failing closed ───── */

describe("what happens when something is simply absent", () => {
  /*
   * No default, on purpose. It would have to be production — which points a laptop at live
   * data — or development, which points the live site at an empty one. Both are worse than
   * an error naming the variable to set.
   */
  it("refuses a missing declaration", () => {
    for (const missing of [undefined, null, ""]) {
      const claim = { declared: missing, adminProjectId: DEV };
      assert.equal(allowed(claim), false, String(missing));
      assert.match(why(claim), /VERTSAI_ENV is not set/);
    }
    assert.match(why({ declared: undefined, adminProjectId: DEV }), /no default on purpose/);
  });

  it("refuses a declaration that is not one of the three", () => {
    for (const wrong of ["staging", "prod", "dev", "PRODUCTION", 1, true, {}]) {
      assert.equal(allowed({ declared: wrong, adminProjectId: DEV }), false, String(wrong));
    }
  });

  /*
   * The hole this module shipped with: naming no project satisfied every rule by giving
   * them nothing to disagree with. The absence of a value is not the absence of a problem.
   */
  it("refuses a configuration that names no project at all", () => {
    for (const nothing of [{}, { adminProjectId: undefined }, { clientProjectId: null }, { adminProjectId: "" }, { adminProjectId: "   " }]) {
      const claim = { declared: "development", ...nothing };
      assert.equal(allowed(claim), false, JSON.stringify(nothing));
      assert.match(why(claim), /No Firebase project is named/);
    }
  });

  it("refuses a project identity that is not a string", () => {
    for (const wrong of [42, true, {}, []]) {
      assert.equal(allowed({ declared: "development", adminProjectId: wrong }), false, String(wrong));
    }
  });
});

/* ───────────────────────────────────────────────── what it must never do ───── */

/* ──────────────────────────────────────────────────── the matrix, stated ───── */

/**
 * The four combinations that matter, and the two ways of having no answer at all.
 *
 * Written out as a table rather than as prose because this is the whole of what the
 * guardrail promises: a laptop reaches the development project and nothing else, the live
 * site reaches the production project and nothing else, and anything Vertsai cannot make
 * sense of stops rather than guessing.
 */
describe("localhost goes to dev, production goes to production", () => {
  const DEV = "vertsai-dev";
  const PROD = "vertsai";

  const verdict = (declared: unknown, project: string | undefined) =>
    environmentRefusal({ declared, adminProjectId: project, clientProjectId: project });

  it("development against the development project is allowed", () => {
    assert.equal(verdict("development", DEV), null);
  });

  it("development against the production project is blocked", () => {
    const refusal = verdict("development", PROD);
    assert.ok(refusal, "a laptop must not reach live trader data");
    assert.match(refusal!, /production project/);
    assert.doesNotMatch(refusal!, /vertsai-dev/, "and the message names the variable, not a value to copy");
  });

  it("production against the production project is allowed", () => {
    assert.equal(verdict("production", PROD), null);
  });

  it("production against the development project is blocked", () => {
    const refusal = verdict("production", DEV);
    assert.ok(refusal, "the live site must not read an empty database");
    assert.match(refusal!, /Production must run against the production project/);
  });

  /* No default, in either direction: both possible guesses are the failure this prevents. */
  it("a missing environment is refused rather than assumed", () => {
    for (const absent of [undefined, null, ""]) {
      const refusal = verdict(absent, DEV);
      assert.ok(refusal, JSON.stringify(absent));
      assert.match(refusal!, /VERTSAI_ENV is not set/);
    }
  });

  it("an environment Vertsai does not recognise is refused", () => {
    for (const wrong of ["prod", "PRODUCTION", "staging", "dev", 1, true, {}]) {
      assert.ok(verdict(wrong, DEV), JSON.stringify(wrong));
    }
  });

  /* Naming no project at all was once the way past every rule below it. */
  it("naming no project at all is refused", () => {
    assert.ok(verdict("development", undefined));
    assert.ok(verdict("development", ""));
    assert.ok(verdict("production", "   "));
  });

  /*
   * The deliberate escape hatch, and its limit. A one-off operation against production
   * from a laptop is a real need; pointing the live site at anything else never is, so the
   * override does not exist in that direction.
   */
  it("lets a deliberate operation reach production, and never the reverse", () => {
    assert.equal(
      environmentRefusal({ declared: "development", adminProjectId: PROD, allowProduction: "1" }),
      null,
      "opt in to production from a laptop",
    );
    assert.ok(
      environmentRefusal({ declared: "production", adminProjectId: DEV, allowProduction: "1" }),
      "but nothing opts production out of its own project",
    );
  });
});

describe("the shape of the module itself", () => {
  const source = readFileSync(new URL("../lib/environment.ts", import.meta.url), "utf8");

  /* A check that reads its expectation from the thing it is checking cannot check it. */
  it("anchors production to a literal rather than to configuration", () => {
    assert.equal(PRODUCTION_PROJECT_ID, "vertsai");
    assert.equal(
      /PRODUCTION_PROJECT_ID = process\.env/.test(source),
      false,
      "reading the expected project from env would defeat the whole check",
    );
  });

  /* An error that carries a credential has moved the secret into the log. */
  it("never puts a value into a refusal", () => {
    const claims = [
      { declared: "development", adminProjectId: PRODUCTION_PROJECT_ID },
      { declared: "production", adminProjectId: DEV },
      { declared: "staging", adminProjectId: DEV },
      { declared: undefined, adminProjectId: DEV },
      { declared: "development", adminProjectId: DEV, clientProjectId: "vertsai-other" },
      { declared: "development" },
    ];
    for (const claim of claims) {
      const message = why(claim);
      assert.doesNotMatch(message, /BEGIN PRIVATE KEY|iam\.gserviceaccount|AIza/, message);
    }
  });

  it("reads no environment variable of its own", () => {
    assert.equal(/process\.env/.test(source), false, "the policy is given its inputs, not fetched");
  });

  it("offers exactly three environments", () => {
    assert.deepEqual([...VERTSAI_ENVIRONMENTS], ["development", "preview", "production"]);
    assert.equal(isVertsaiEnvironment("development"), true);
    assert.equal(isVertsaiEnvironment("staging"), false);
  });

  it("throws the same refusal it reports", () => {
    const claim = { declared: "development", adminProjectId: PRODUCTION_PROJECT_ID };
    assert.throws(() => assertEnvironment(claim), (error: Error) => error.message === why(claim));
    assert.doesNotThrow(() => assertEnvironment({ declared: "development", adminProjectId: DEV }));
  });
});

/* ──────────────────────────────────────────── where it is actually wired ───── */

describe("the guard is on the path it needs to be on", () => {
  const admin = readFileSync(new URL("../lib/auth/admin.ts", import.meta.url), "utf8");
  const client = readFileSync(new URL("../lib/firebase.ts", import.meta.url), "utf8");

  /*
   * Inside the one function that reads a credential, so no caller can reach Firestore or
   * Auth by a path that skipped it.
   */
  it("runs where the server credential is read", () => {
    assert.match(admin, /assertEnvironment\(\{/);
    const credentials = admin.slice(admin.indexOf("function adminCredentials"), admin.indexOf("export function getAdminApp"));
    assert.match(credentials, /assertEnvironment/);
    assert.match(credentials, /declared: process\.env\.VERTSAI_ENV/);
  });

  /* The server is the only side that can see both halves, so it checks both. */
  it("gives the server both halves to compare", () => {
    assert.match(admin, /adminProjectId: projectId/);
    assert.match(admin, /clientProjectId: process\.env\.NEXT_PUBLIC_FIREBASE_PROJECT_ID/);
  });

  it("checks the browser's own half too", () => {
    assert.match(client, /assertEnvironment\(\{/);
    assert.match(client, /clientProjectId: firebaseConfig\.projectId/);
  });

  /*
   * Replaces a test that asserted the opposite — that the browser check was skipped when
   * NEXT_PUBLIC_VERTSAI_ENV was absent.
   *
   * That variable has never been set in production, so the browser's half of the guardrail
   * had never once run there. A check that exists and does nothing is worse than no check,
   * because it reads as covered. It runs unconditionally now, falling back to what the
   * build itself says when nothing has been declared.
   */
  it("never skips the browser check", () => {
    assert.doesNotMatch(client, /if \(declared\) \{/, "no condition around it");
    const configured = client.slice(client.indexOf("function assertConfigured"), client.indexOf("export function getFirebaseApp"));
    assert.match(configured, /assertEnvironment\(\{/, "it is reached on every configuration check");
  });

  it("falls back to what the build says, and lets a declaration win", () => {
    assert.match(client, /process\.env\.NEXT_PUBLIC_VERTSAI_ENV \?\? inferredFromBuild\(\)/);
    assert.match(client, /NODE_ENV === "production" \? "production" : "development"/);
  });

  /*
   * The server holds the credential, so it gets no such fallback. An absent VERTSAI_ENV is
   * refused there rather than inferred.
   */
  it("gives the server no fallback of its own", () => {
    const credentials = admin.slice(admin.indexOf("function adminCredentials"), admin.indexOf("export function getAdminApp"));
    assert.doesNotMatch(credentials, /NODE_ENV/, "the server infers nothing");
    assert.doesNotMatch(credentials, /\?\?/, "and defaults nothing");
  });

  it("keeps the Admin credential off the browser", () => {
    assert.equal(client.includes("FIREBASE_PRIVATE_KEY"), false);
    assert.equal(client.includes("FIREBASE_CLIENT_EMAIL"), false);
    assert.match(admin, /^import "server-only";/m);
  });
});
