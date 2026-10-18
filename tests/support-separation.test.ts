import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

/*
 * SUP-001: Sophia is fully separate from AI Coach (code, prompts, data, limits), never reads
 * trade fields or journal data, and talks to no outside service except Gemini through Firebase AI Logic
 * in lib/support/provider.ts. Every import in support code must be on this allow-list, so a new
 * dependency fails here until someone decides it belongs.
 */
function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : /\.(ts|tsx|mts)$/.test(name) ? [path] : [];
  });
}

const SUPPORT = [...walk("lib/support"), ...walk("lib/deletion"), ...walk("app/app/support"), ...walk("app/app/admin"), ...walk("components/app/support"), "scripts/redelete-after-restore.mts"];
const COACH = [
  ...walk("lib").filter((f) => /^lib\/(coach[^/]*\.ts|firestore\/coach[^/]*\.ts)$/.test(f)),
  ...walk("app/app/ai-coach"),
  ...walk("components/app/coach"),
];

const imports = (file: string) => [...readFileSync(file, "utf8").matchAll(/(?:^|\n)\s*(?:import|export)\b[^;]*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)|^\s*import\s+["']([^"']+)["']/gm)].map((m) => m[1] ?? m[2] ?? m[3]!);

const ALLOWED: RegExp[] = [
  /^\.\.?\//,
  /^@\/lib\/support\//,
  /^@\/lib\/deletion\//,
  /^@\/components\/app\/support\//,
  /^@\/app\/app\/support\/actions$/,
  /^@\/components\/ui\/(Button|Card)$/,
  /^@\/components\/layout\/AppPage$/,
  /^@\/lib\/auth\/(session|admin)$/,
  /^@\/lib\/firestore\/admin$/,
  /^@\/lib\/contact$/,
  /^@\/lib\/time\/mountain-day$/,
  /^@\/lib\/firebase-app-check$/,
  /^@\/lib\/environment$/,
  /^next\/(cache|navigation|link)$/,
  /^(react|server-only|lucide-react)$/,
  // For useFormStatus in components/app/support/SophiaAskForm.tsx.
  /^react-dom$/,
  /^firebase\/(app|ai|app-check)$/,
  /^firebase-admin\/(firestore|app-check)$/,
  /^node:(module|url|crypto)$/,
];
/** Account-deletion wiring alone may reach these services; Sophia remains isolated. */
const DELETION_IMPORTS = ["@/lib/firestore/import-learning", "@/lib/firestore/storage", "@/lib/billing/stripe"];
const DELETION_CAP_FILE = "lib/deletion/user-data.ts";
const DELETION_CAP_IMPORT = 'import { COACH_CAP_MARKER, readCount } from "../coach-cap.ts";';

function assertDeletionCapBoundary(source: string) {
  assert.deepEqual(source.match(/^import .* from ["']\.\.\/coach-cap\.ts["'];$/gm), [DELETION_CAP_IMPORT]);
  assert.equal(source.match(/\bCOACH_CAP_MARKER\b/g)?.length, 3, "only the import and existing-marker preservation may name the cap");
  assert.match(source, /if \(collection === "trialLedger" && data\.coachCap === COACH_CAP_MARKER\) kept\.coachCap = COACH_CAP_MARKER;/);
}

describe("SUP-001 separation", () => {
  it("allows react-dom itself but blocks its subpaths and similarly named modules", () => {
    assert.ok(ALLOWED.some((r) => r.test("react-dom")));
    for (const spec of ["react-dom/server", "react-dom/client", "react-dom-x"]) {
      assert.ok(!ALLOWED.some((r) => r.test(spec)), spec);
    }
  });

  it("found the support and Coach files", () => {
    assert.ok(SUPPORT.length > 20, String(SUPPORT.length));
    assert.ok(COACH.length > 10, String(COACH.length));
  });

  it("support code imports only allow-listed modules (no Coach, no trades, no journal, no other services)", () => {
    for (const file of SUPPORT) {
      for (const spec of imports(file)) {
        if (file === "lib/deletion/server.ts" && DELETION_IMPORTS.includes(spec)) continue;
        if (file === DELETION_CAP_FILE && spec === "../coach-cap.ts") {
          assertDeletionCapBoundary(readFileSync(file, "utf8"));
          continue;
        }
        assert.ok(ALLOWED.some((r) => r.test(spec)), `${file} imports ${spec}: not on the support allow-list`);
        assert.doesNotMatch(spec, /coach|insights|trade|journal|calendar|accounts|finance|playbook/i, `${file} imports ${spec}`);
      }
    }
  });

  it("Coach code never imports support code", () => {
    for (const file of COACH) {
      for (const spec of imports(file)) assert.doesNotMatch(spec, /support|deletion/i, `${file} imports ${spec}`);
    }
  });

  it("Sophia's prompt, model module and limits are her own", () => {
    const all = SUPPORT.map((f) => [f, readFileSync(f, "utf8")] as const);
    for (const [file, source] of all) {
      if (file === DELETION_CAP_FILE) assertDeletionCapBoundary(source);
      const inspected = file === DELETION_CAP_FILE ? source.replaceAll("COACH_CAP_MARKER", "preservedTrialCap") : source;
      assert.doesNotMatch(inspected, /DAILY_REPLY_LIMIT|COACH_[A-Z_]+|coachUsage|usageDay\(|reserveDailyReply|coach-provider|coachRequest/, `${file} touches Coach's limits or prompt`);
    }
    assert.match(readFileSync("lib/support/rate-limit.ts", "utf8"), /export const SOPHIA_DAILY_LIMIT = \d+;/);
    assert.match(readFileSync("lib/support/prompt.ts", "utf8"), /export const SOPHIA_SYSTEM_PROMPT = /);
  });

  it("server code reads only Sophia's own collections, except the session-owned trade existence check", () => {
    for (const file of SUPPORT) {
      // SCAN-02 deletion owns the full user tree; this restriction still applies to
      // every Sophia module and all remaining deletion/restore modules.
      if (["lib/deletion/steps.ts", "lib/deletion/user-data.ts"].includes(file)) continue;
      // The action may check this exact owned document; all other storage remains isolated.
      const source = file === "app/app/support/actions.ts"
        ? readFileSync(file, "utf8").replace('getAdminDb().doc(`users/${uid}/trades/${tradeId}`).get()', "ownedTradeExists")
        : readFileSync(file, "utf8");
      assert.doesNotMatch(source, /collection\(\s*["'`](?!support|tombstones)/, `${file} names a non-support collection`);
      assert.doesNotMatch(source, /["'`]users\/|\.collection\(["'`]users["'`]\)|["'`]trades["'`]|tradeJournals|journals["'`]|getAdminDb\(\)\.collection(?!\(collection\))/, `${file} references trade or journal storage`);
    }
    const store = readFileSync("lib/support/firestore-store.ts", "utf8");
    assert.match(store, /db\.collection\(collection\)/);
    assert.match(store, /collection: SupportCollection/, "the store only accepts Sophia's collection names");
  });

  it("Sophia's only outside processor is Gemini; account deletion alone may reach Stripe", () => {
    for (const file of SUPPORT) {
      const source = readFileSync(file, "utf8");
      assert.doesNotMatch(source, /\bfetch\(|XMLHttpRequest|axios|https?:\/\/(?!vertsai)|sendMail|nodemailer|@google\/|openai|anthropic/i, `${file} makes or names another outside call`);
      // Account deletion must cancel billing; Sophia itself still cannot reach Stripe.
      if (!["lib/deletion/server.ts", "lib/deletion/steps.ts", "lib/deletion/stripe.ts"].includes(file)) {
        assert.doesNotMatch(source, /stripe/i, `${file} reaches billing`);
      }
      if (file !== "lib/support/provider.ts") assert.doesNotMatch(source, /firebase\/ai/, `${file} reaches the model outside the provider`);
    }
    const provider = readFileSync("lib/support/provider.ts", "utf8");
    assert.match(provider, /getAI\(app, \{ backend: new GoogleAIBackend\(\) \}\)/, "the existing backend, nothing new configured");
    assert.match(readFileSync("lib/firebase-ai.ts", "utf8"), /backend: new GoogleAIBackend\(\)/);
    assert.match(readFileSync("lib/support/incident.ts", "utf8"), /void issue;\n\}/, "the incident hook does nothing yet");
  });
});
