import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  buildPrivacyExport, collectSourceCollectionNames, countExportDocuments,
  EXPORT_EXCLUSIONS, EXPORT_MAP, findUnaccountedCollections, INTERNAL_NOTES_REVIEW,
  normaliseTrialEmail, parsePrivacyExportArgs, parseUserScopedCollectionsFromRules,
  resolveExportPath, SECRET_STRIP_PATTERNS, stripComments,
  SUP001_SUPPORT_COLLECTIONS, SUPPORT_ISSUE_ADMIN_FIELDS, trialLedgerKey,
} from "../lib/privacy/export.ts";
import { main } from "../scripts/privacy-export.ts";
import { PrivacyFakeFirestore } from "./helpers/privacy-fake-firestore.ts";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const now = new Date("2026-10-17T22:04:05.000Z");
const uidA = "user-a-synthetic";
const uidB = "user-b-synthetic";
const reviewNote = "King reviews internal notes before sending and removes anything that names another person.";
const sections = ["profile", "settings", "trades", "accounts", "journal", "reviews", "coach", "playbook", "calendar", "insights", "billing", "imports", "support", "other"];
const direct = ["preferences", "trades", "accounts", "reviews", "setups", "dayNotes", "dayNoteUsage", "calendarEvents", "calendarNotes", "coachConversations", "coachCommitments", "coachUsage", "coachMeta", "development", "developmentFocuses", "insights", "insightsUsage", "billing", "imports", "importSessions", "importSessionArchives", "importMappings", "importFinancialGroups", "importEnrichments", "importLearningPrivate", "importWorkerAccounts", "importWorkflowMeta"];
const nested: Record<string, string[]> = {
  trades: ["journal", "screenshots"], accounts: ["days", "financeEntries", "financeEvaluations", "payoutAllocations", "financeSettings", "importIdentity", "executionClaims"],
  setups: ["revisions", "examples"], imports: ["items", "plan"], importSessions: ["source", "state", "preview", "handoff", "learningOffers"],
  importEnrichments: ["proof"], importLearningPrivate: ["cohorts"],
};
const secretValues = ["secret-fcm-A", "secret-api-A", "secret-appcheck-A", "secret-concurrency-A", "secret-array-refresh-A", "secret-auth-A", "secret-password-A", "secret-private-A", "secret-credential-A", "secret-cookie-A", "secret-push-A", "secret-id-A", "secret-access-A", "secret-key-A", "secret-secret-A", "secret-review-concurrency-A", "secret-trade-concurrency-A"];

function seeded() {
  const entries: [string, Record<string, unknown>][] = [];
  const seededCollections = new Set<string>();
  function seed(path: string, data: Record<string, unknown>) {
    entries.push([path, { ...data }]);
    seededCollections.add(path.split("/").at(-2)!);
  }
  for (const [uid, email, marker] of [[uidA, "a@example.test", "only-A-content"], [uidB, "b@example.test", "only-B-content"]]) {
    const root = `users/${uid}`;
    const data = { uid, email, marker };
    seed(root, data);
    for (const name of direct) {
      const id = name === "preferences" || name === "billing" ? "current" : "record";
      seed(`${root}/${name}/${id}`, data);
      for (const child of nested[name] ?? []) seed(`${root}/${name}/${id}/${child}/entry`, { ...data, marker: `${marker}-${child}` });
    }
    seed(`${root}/preferences/coach`, { ...data, coachProfile: true });
    seed(`${root}/billing/trialNote`, data);
    const suffix = uid === uidA ? "A" : "B";
    for (const name of SUP001_SUPPORT_COLLECTIONS) seed(`${name}/${uid}-record`, {
      ...data, text: name === "supportNotes" ? `internal-${marker}-note` : `${marker}-${name}`,
      ...(name === "supportIssues" ? {
        summary: `summary-${suffix}`, status: "team on it", ownerEmail: `owner-admin-${suffix}@example.test`,
        evidence: `evidence-marker-${suffix}`, holdReason: suffix === "A" ? "chargeback" : "refund_dispute",
        holdPlacedBy: `hold-placer-${suffix}@example.test`, holdStartedAt: new Date(`2026-10-${suffix === "A" ? "11" : "12"}T00:00:00Z`),
        holdReviewedAt: new Date(`2026-10-${suffix === "A" ? "13" : "14"}T00:00:00Z`),
        kingApproval: { recordedBy: `king-approval-marker-${suffix}`, recordedAt: now, reference: `approval-reference-${suffix}` },
        routedTo: `routed-marker-${suffix}@example.test`, duplicateOf: `duplicate-marker-${suffix}`,
      } : {}),
      ...(name === "supportAudit" ? { detail: `audit-marker-${suffix}` } : {}),
    });
    Object.assign(entries.find(([path]) => path === `${root}/trades/record/screenshots/entry`)![1], {
      storagePath: `${root}/trades/record/screenshots/entry/original.png`,
      previewPath: `${root}/trades/record/screenshots/entry/preview.webp`, status: "ready",
    });
    Object.assign(entries.find(([path]) => path === `${root}/setups/record/examples/entry`)![1], {
      storagePath: `${root}/setups/record/examples/entry/original.jpg`, status: "pending",
    });
    seed(`trialLedger/${trialLedgerKey(email)}`, data);
    seed(`coachTrialReplies/${trialLedgerKey(email)}`, data);
    seed(`coachTrialReplies/uid-${uid}`, data);
  }
  assert.deepEqual([...seededCollections].sort(), Object.keys(EXPORT_MAP).sort(), "seed every mapped collection, including all nested names");
  const db = new PrivacyFakeFirestore(entries);
  Object.assign(db.documents.get(`users/${uidA}`)!, { fcmToken: secretValues[0], authorization: secretValues[5], password: secretValues[6], privateKey: secretValues[7], credential: secretValues[8], sessionCookie: secretValues[9], pushToken: secretValues[10], idToken: secretValues[11], accessToken: secretValues[12], api_key: secretValues[13], secret: secretValues[14] });
  Object.assign(db.documents.get(`users/${uidA}/preferences/current`)!, { apiKey: secretValues[1], nested: { appCheckToken: secretValues[2], retained: "keep me" }, list: [{ refreshToken: secretValues[4], retained: 42 }] });
  Object.assign(db.documents.get(`users/${uidA}/accounts/record`)!, { tradeFinancialMutationToken: secretValues[3] });
  Object.assign(db.documents.get(`users/${uidA}/reviews/record`)!, { reviewMutationToken: secretValues[15] });
  Object.assign(db.documents.get(`users/${uidA}/trades/record`)!, { tradeMutationToken: secretValues[16] });
  return db;
}

// Copied verbatim from owen/sup-001 firestore.rules additions. Five admin-only
// blocks are deny-all; their user scope is established by SUPPORT_COLLECTIONS.
const supportRules = `
    match /supportChats/{chatId} {
      allow read: if request.auth != null && resource.data.uid == request.auth.uid;
      allow write: if false;
    }
    match /supportMessages/{messageId} {
      allow read: if request.auth != null && resource.data.uid == request.auth.uid;
      allow write: if false;
    }
    match /supportIssues/{issueId} {
      allow read, write: if false;
    }
    match /supportNotes/{noteId} {
      allow read, write: if false;
    }
    match /supportAudit/{entryId} {
      allow read, write: if false;
    }
    match /supportSharedItems/{itemId} {
      allow read, write: if false;
    }
    match /supportUsage/{usageId} {
      allow read, write: if false;
    }
`;

describe("EXPORT-001 read-only privacy export", () => {
  it("exports every mapped collection with all required sections and only A's content", async () => {
    const db = seeded();
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.deepEqual(Object.keys(result.sections).sort(), [...sections].sort());
    assert.equal(result.exportVersion, 1);
    assert.equal(result.uid, uidA);
    assert.equal(result.generatedAt, now.toISOString());
    const serialized = JSON.stringify(result);
    for (const forbidden of [uidB, "b@example.test", "only-B-content", "internal-only-B-content-note", "owner-admin-B@example.test", "evidence-marker-B", "hold-placer-B@example.test", "audit-marker-B", "refund_dispute", "2026-10-12T00:00:00.000Z", "2026-10-14T00:00:00.000Z", "king-approval-marker-B", "approval-reference-B", "routed-marker-B@example.test", "duplicate-marker-B"]) assert.ok(!serialized.includes(forbidden), forbidden);
    for (const name of Object.keys(EXPORT_MAP)) assert.ok(serialized.includes(name), `exported ${name}`);
    assert.equal(result.sections.settings.length, 1);
    assert.equal(result.sections.coach.profile.preferences[0].id, "coach");
    assert.equal(result.sections.coach.profile.coachMeta.length, 1);
    for (const key of ["commitments", "chats", "usage"] as const) assert.equal(result.sections.coach[key].length, 1);
    assert.equal(result.sections.coach.development.development.length, 1);
    assert.equal(result.sections.coach.development.developmentFocuses.length, 1);
    assert.equal(result.sections.trades[0].subcollections.journal, undefined);
    assert.equal(result.sections.trades[0].subcollections.screenshots.length, 1);
    assert.equal(result.sections.journal.trades[0].tradeId, "record");
    assert.equal(result.sections.journal.trades[0].path, `users/${uidA}/trades/record/journal/entry`);
    assert.equal(result.sections.billing.trialLedger.length, 1);
    assert.equal(result.sections.billing.coachTrialReplies.length, 2);
    for (const name of direct.filter((name) => name.startsWith("import"))) assert.ok(result.sections.imports[name].length > 0);
    for (const rows of Object.values(result.sections.support)) assert.equal(rows.length, 1);
    assert.deepEqual(Object.keys(result.sections.support), ["issues", "chats", "messages", "sharedItems", "usage"]);
    assert.deepEqual(db.queryCalls.map(({ path, field, op, value }) => [path, field, op, value]), SUP001_SUPPORT_COLLECTIONS.map((name) => [name, "uid", "==", uidA]));
    assert.deepEqual(result.warnings, []);
    assert.deepEqual(db.writes, []);
  });

  it("keeps internal notes separate from every sections subtree", async () => {
    const result = await buildPrivacyExport(seeded(), uidA, { now });
    assert.equal(result.internal_notes.notes.length, 1);
    assert.equal((result.internal_notes.notes[0].data as Record<string, unknown>).text, "internal-only-A-content-note");
    assert.equal(INTERNAL_NOTES_REVIEW, reviewNote);
    assert.equal(result.internal_notes.reviewNote, reviewNote);
    assert.ok(!JSON.stringify(result.sections).includes("internal-only-A-content-note"));
    assert.ok(!JSON.stringify(result.sections).includes("supportNotes"));
    assert.equal(EXPORT_MAP.supportAudit, "internal_notes.audit");
    assert.equal(result.internal_notes.audit.length, 1);
    assert.equal((result.internal_notes.audit[0].data as Record<string, unknown>).detail, "audit-marker-A");
    assert.deepEqual(SUPPORT_ISSUE_ADMIN_FIELDS, ["ownerEmail", "evidence", "holdReason", "holdStartedAt", "holdPlacedBy", "holdReviewedAt", "kingApproval", "routedTo"]);
    assert.deepEqual(result.internal_notes.issue_admin_fields, {
      [`${uidA}-record`]: { path: `supportIssues/${uidA}-record`, fields: {
        ownerEmail: "owner-admin-A@example.test", evidence: "evidence-marker-A", holdReason: "chargeback",
        holdStartedAt: "2026-10-11T00:00:00.000Z", holdPlacedBy: "hold-placer-A@example.test", holdReviewedAt: "2026-10-13T00:00:00.000Z",
        kingApproval: { recordedBy: "king-approval-marker-A", recordedAt: now.toISOString(), reference: "approval-reference-A" },
        routedTo: "routed-marker-A@example.test",
      } },
    });
    const issue = result.sections.support.issues[0].data as Record<string, unknown>;
    assert.equal(issue.summary, "summary-A");
    assert.equal(issue.status, "team on it");
    assert.equal(issue.duplicateOf, "duplicate-marker-A");
    assert.ok(!Object.hasOwn(result.internal_notes.issue_admin_fields[`${uidA}-record`].fields, "duplicateOf"));
    assert.ok(!Object.hasOwn(result.sections.support, "audit"));
    const publicSections = JSON.stringify(result.sections);
    for (const field of SUPPORT_ISSUE_ADMIN_FIELDS) assert.ok(!publicSections.includes(field), field);
    for (const marker of ["owner-admin-A@example.test", "evidence-marker-A", "chargeback", "hold-placer-A@example.test", "2026-10-11T00:00:00.000Z", "2026-10-13T00:00:00.000Z", "audit-marker-A", "king-approval-marker-A", "approval-reference-A", "routed-marker-A@example.test"]) {
      assert.ok(JSON.stringify(result.internal_notes).includes(marker), marker);
      assert.ok(!publicSections.includes(marker), marker);
    }
  });

  it("lists exactly A's original and preview files, sorted by path", async () => {
    const result = await buildPrivacyExport(seeded(), uidA, { now });
    const example = `users/${uidA}/setups/record/examples/entry`;
    const screenshot = `users/${uidA}/trades/record/screenshots/entry`;
    assert.deepEqual(result.storage_files_for_manual_download, [
      { path: `${example}/original.jpg`, kind: "original", parent: "setups", parentId: "record", recordCollection: "examples", recordId: "entry", recordPath: example, status: "pending" },
      { path: `${screenshot}/original.png`, kind: "original", parent: "trades", parentId: "record", recordCollection: "screenshots", recordId: "entry", recordPath: screenshot, status: "ready" },
      { path: `${screenshot}/preview.webp`, kind: "preview", parent: "trades", parentId: "record", recordCollection: "screenshots", recordId: "entry", recordPath: screenshot, status: "ready" },
    ]);
    assert.ok(!JSON.stringify(result).includes(uidB));
  });

  it("omits foreign storage paths from the checklist and never discloses them in warnings", async () => {
    const db = seeded();
    const foreignPath = `users/${uidB}/trades/record/screenshots/foreign/original.png`;
    Object.assign(db.documents.get(`users/${uidA}/trades/record/screenshots/entry`)!, { previewPath: foreignPath });
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.equal(result.storage_files_for_manual_download.length, 2);
    assert.ok(!JSON.stringify(result.storage_files_for_manual_download).includes(uidB));
    assert.deepEqual(result.warnings, ["Omitted manual download file: storage path did not belong to the requested account."]);
    assert.ok(!JSON.stringify(result.warnings).includes(foreignPath));
    assert.ok(!JSON.stringify(result.warnings).includes(uidB));
  });

  it("finds storage fields anywhere in the subtree before stripping and de-duplicates paths", async () => {
    const path = `users/${uidA}/misc/original.png`;
    const profilePreview = `users/${uidA}/profile/preview.webp`;
    const recordPath = `users/${uidA}/accounts/missing/days/day`;
    const db = new PrivacyFakeFirestore([
      [`users/${uidA}`, { nested: [{ previewPath: profilePreview }] }],
      [recordPath, { secretContainer: [{ storagePath: path }, { storagePath: path }], previewPath: "", ignored: { storagePath: 42, previewPath: null } }],
    ]);
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.deepEqual(result.storage_files_for_manual_download, [
      { path, kind: "original", parent: null, parentId: null, recordCollection: null, recordId: "day", recordPath, status: null },
      { path: profilePreview, kind: "preview", parent: null, parentId: null, recordCollection: null, recordId: uidA, recordPath: `users/${uidA}`, status: null },
    ]);
    assert.ok(!JSON.stringify(result.sections).includes(path));
  });

  it("keeps present null admin fields, omits absent ones, and strips moved secrets", async () => {
    const db = new PrivacyFakeFirestore([
      ["supportIssues/with-fields", { uid: uidA, summary: "kept", ownerEmail: null, evidence: { text: "kept-evidence", accessToken: "moved-secret" } }],
      ["supportIssues/no-fields", { uid: uidA, summary: "also-kept" }],
      ["supportAudit/entry", { uid: uidA, detail: { text: "audit-kept", apiKey: "audit-secret" } }],
    ]);
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.deepEqual(result.internal_notes.issue_admin_fields, {
      "with-fields": { path: "supportIssues/with-fields", fields: { ownerEmail: null, evidence: { text: "kept-evidence" } } },
    });
    assert.deepEqual(result.internal_notes.audit[0].data, { uid: uidA, detail: { text: "audit-kept" } });
    for (const secret of ["moved-secret", "audit-secret"]) assert.ok(!JSON.stringify(result).includes(secret));
    assert.deepEqual(result.stripped.map(({ path }) => path).sort(), ["supportAudit/entry#detail.apiKey", "supportIssues/with-fields#evidence.accessToken"]);
  });

  it("provides all empty sections and nested groups for an account with no data", async () => {
    const db = seeded();
    const result = await buildPrivacyExport(db, "user-c-synthetic", { now });
    assert.deepEqual(Object.keys(result.sections).sort(), [...sections].sort());
    assert.deepEqual(result.sections.profile, {});
    for (const key of ["settings", "trades", "accounts", "reviews", "playbook", "calendar"] as const) assert.deepEqual(result.sections[key], []);
    for (const rows of Object.values(result.sections.journal)) assert.deepEqual(rows, []);
    for (const rows of Object.values(result.sections.coach.profile)) assert.deepEqual(rows, []);
    for (const rows of Object.values(result.sections.coach.development)) assert.deepEqual(rows, []);
    for (const key of ["commitments", "chats", "usage"] as const) assert.deepEqual(result.sections.coach[key], []);
    for (const group of [result.sections.billing, result.sections.imports, result.sections.insights, result.sections.support]) {
      for (const rows of Object.values(group)) assert.deepEqual(rows, []);
    }
    assert.deepEqual(result.internal_notes.notes, []);
    assert.deepEqual(result.internal_notes.audit, []);
    assert.deepEqual(result.internal_notes.issue_admin_fields, {});
    assert.deepEqual(result.storage_files_for_manual_download, []);
    assert.equal(countExportDocuments(result.sections), 0);
    assert.ok(result.warnings.some((warning) => warning.includes("email")));
    assert.deepEqual(db.writes, []);
  });

  it("strips secrets recursively with paths and useful reasons", async () => {
    const result = await buildPrivacyExport(seeded(), uidA, { now });
    for (const value of secretValues) assert.ok(!JSON.stringify(result).includes(value));
    const fields = ["fcmToken", "apiKey", "appCheckToken", "tradeFinancialMutationToken", "refreshToken", "authorization", "password", "privateKey", "credential", "sessionCookie", "pushToken", "idToken", "accessToken", "api_key", "secret", "reviewMutationToken", "tradeMutationToken"];
    assert.equal(result.stripped.length, fields.length);
    for (const field of fields) {
      const removal = result.stripped.find((entry) => entry.field === field);
      assert.ok(removal, field);
      assert.ok(removal.reason.length > 10);
      assert.ok(removal.path.startsWith(`users/${uidA}`));
    }
    assert.ok(result.stripped.some(({ path }) => path.endsWith("#nested.appCheckToken")));
    assert.ok(result.stripped.some(({ path }) => path.endsWith("#list[0].refreshToken")));
    assert.equal(result.stripped.find(({ field }) => field === "tradeFinancialMutationToken")?.reason, "internal write-concurrency token");
    assert.equal(result.stripped.find(({ field }) => field === "reviewMutationToken")?.reason, "internal write-concurrency token");
    assert.equal(result.stripped.find(({ field }) => field === "tradeMutationToken")?.reason, "internal write-concurrency token");
    assert.ok(JSON.stringify(result.sections.settings).includes("keep me"));
    assert.ok(SECRET_STRIP_PATTERNS.some(({ pattern }) => pattern.test("APPCheckTOKEN")));
  });

  it("drops and warns on foreign support results even if the query misbehaves", async () => {
    const db = seeded();
    db.ignoreWhere = true;
    const result = await buildPrivacyExport(db, uidA, { now });
    for (const forbidden of [uidB, "b@example.test", "only-B-content"]) assert.ok(!JSON.stringify(result).includes(forbidden));
    assert.equal(result.warnings.filter((warning) => warning.includes("uid did not match")).length, 7);
    assert.deepEqual(db.writes, []);
  });

  it("preserves unknown direct collections and arbitrarily deep or missing-parent descendants", async () => {
    const db = new PrivacyFakeFirestore([
      [`users/${uidA}/newPersonalContent/item`, { text: "unknown-own-content" }],
      [`users/${uidA}/accounts/missing/days/missing/annotations/deep`, { text: "deep-own-content" }],
      [`users/${uidA}/supportNotes/internal`, { text: "unexpected-internal-note" }],
      [`users/${uidA}/accounts/missing/supportNotes/internal`, { text: "nested-internal-note" }],
      [`users/${uidA}/__proto__/item`, { text: "prototype-named-collection-content" }],
    ]);
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.ok(JSON.stringify(result.sections.other.newPersonalContent).includes("unknown-own-content"));
    assert.ok(result.warnings.some((warning) => warning.includes("newPersonalContent")));
    assert.ok(JSON.stringify(result.sections.accounts).includes("deep-own-content"));
    assert.equal(result.sections.accounts[0].data, null);
    assert.ok(!JSON.stringify(result.sections).includes("unexpected-internal-note"));
    assert.ok(JSON.stringify(result.internal_notes).includes("unexpected-internal-note"));
    assert.ok(!JSON.stringify(result.sections).includes("nested-internal-note"));
    assert.ok(JSON.stringify(result.internal_notes).includes("nested-internal-note"));
    assert.ok(JSON.stringify(result.sections.other).includes("prototype-named-collection-content"));
    assert.deepEqual(db.writes, []);
  });

  it("serializes Firestore values without SDK imports or lost byte information", async () => {
    const db = new PrivacyFakeFirestore();
    db.documents.set(`users/${uidA}`, {
      date: now, timestamp: { toDate: () => now }, ref: db.doc(`users/${uidA}/trades/t`),
      point: { latitude: 53.5, longitude: -113.5 }, bytes: Buffer.from([0, 1, 255]),
      array: [null, 123n, Number.POSITIVE_INFINITY],
    });
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.deepEqual("data" in result.sections.profile ? result.sections.profile.data : null, {
      date: now.toISOString(), timestamp: now.toISOString(), ref: `users/${uidA}/trades/t`,
      point: { latitude: 53.5, longitude: -113.5 }, bytes: { encoding: "base64", value: "AAH/" }, array: [null, "123", "Infinity"],
    });
    assert.doesNotThrow(() => JSON.stringify(result));
    assert.equal(countExportDocuments(result.sections), 1);
  });

  it("reproduces the billing normalization and independently computed sha256", () => {
    const sample = "  A.Lice+trial@GoogleMail.com  ";
    assert.equal(normaliseTrialEmail(sample), "alice@gmail.com");
    // Independently computed with Python hashlib over the literal b"alice@gmail.com".
    const expected = "0beaac69d53e38d275aadd405b7f414dee8c268979fdcd8381ce1434328f91de";
    assert.equal(trialLedgerKey(sample), expected);
    assert.equal(normaliseTrialEmail(" A.B+tag@Example.TEST "), "a.b@example.test");
    assert.equal(normaliseTrialEmail(" NO-AT "), "no-at");
  });

  it("contains no Firestore write calls and its fake traps every prohibited write", () => {
    const prohibited = /\.(?:set|update|create|delete|batch|add)\s*\(|\b(?:runTransaction|bulkWriter|recursiveDelete)\b/;
    for (const path of ["lib/privacy/export.ts", "scripts/privacy-export.ts"]) {
      assert.doesNotMatch(stripComments(readFileSync(join(repo, path), "utf8")), prohibited, path);
    }
    const db = new PrivacyFakeFirestore();
    const targets = [db, db.doc(`users/${uidA}`), db.collection("supportChats"), db.collection("supportChats").where("uid", "==", uidA)];
    const methods = ["set", "update", "create", "delete", "batch", "runTransaction", "bulkWriter", "recursiveDelete", "add"];
    for (const target of targets) for (const method of methods) assert.throws(() => (target as unknown as Record<string, () => void>)[method](), /Forbidden write/);
    assert.equal(db.writes.length, targets.length * methods.length);
  });
});

describe("EXPORT-001 offline CLI safeguards and coverage", () => {
  it("ignores stray privacy export directories", () => {
    assert.ok(readFileSync(join(repo, ".gitignore"), "utf8").split(/\r?\n/).includes("privacy-exports/"));
  });

  it("resolves outside output directories and default filenames; rejects repository and symlink paths", () => {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), "export-001-")));
    try {
      const home = join(temp, "home");
      const options = { repoRoot: repo, uid: uidA, now, home };
      assert.equal(resolveExportPath(options), join(home, "Developer", "vertsai-tmp", "privacy-exports", `${uidA}-20261017T220405Z.json`));
      const outside = join(temp, "outside");
      mkdirSync(outside);
      assert.equal(resolveExportPath({ ...options, out: outside }), join(outside, `${uidA}-20261017T220405Z.json`));
      assert.equal(resolveExportPath({ ...options, out: join(temp, "new-directory") }), join(temp, "new-directory", `${uidA}-20261017T220405Z.json`));
      assert.equal(resolveExportPath({ ...options, out: join(outside, "custom.json") }), join(outside, "custom.json"));
      for (const path of [repo, join(repo, "privacy.json"), join(repo, "nonexistent-dir", "file.json")]) assert.throws(() => resolveExportPath({ ...options, out: path }), /outside the repository/);
      const link = join(temp, "link-into-repo");
      symlinkSync(repo, link, "dir");
      assert.throws(() => resolveExportPath({ ...options, out: join(link, "new-directory", "export.json") }), /outside the repository/);
      const fileLink = join(temp, "file.json");
      symlinkSync(join(repo, "tsconfig.json"), fileLink);
      assert.throws(() => resolveExportPath({ ...options, out: fileLink }), /outside the repository/);
      assert.throws(() => resolveExportPath({ ...options, out: join(outside, "data.json"), repoRoots: [outside] }), /outside the repository/);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("requires both explicit uid and project before initializing admin, and imports the script safely", async () => {
    for (const args of [[], ["--uid", uidA], ["--project", "synthetic-project"]]) {
      assert.throws(() => parsePrivacyExportArgs(args), /--uid.*--project/);
      await assert.rejects(main(args), /--uid.*--project/);
    }
    assert.deepEqual(parsePrivacyExportArgs(["--project", "synthetic-project", "--uid", uidA, "--out", "/private/tmp/export.json"]), { uid: uidA, project: "synthetic-project", out: "/private/tmp/export.json" });
    for (const args of [["--uid", "../invalid", "--project", "p"], ["--uid", uidA, "--project", "p", "--project", "q"], ["--unknown", "value"], ["--uid"]]) assert.throws(() => parsePrivacyExportArgs(args));
    // Output rejection is before even importing firebase-admin.
    await assert.rejects(main(["--uid", uidA, "--project", "synthetic-project", "--out", join(repo, "forbidden.json")]), /outside the repository/);
  });

  it("accounts for the real rules, real source scan, and all declared future support collections", () => {
    const rulesText = readFileSync(join(repo, "firestore.rules"), "utf8");
    const sourceNames = collectSourceCollectionNames(repo);
    for (const name of ["trades", "setups", "screenshots", "examples", "coachTrialReplies", "cohorts", "voters", "exposures"]) assert.ok(sourceNames.includes(name), name);
    assert.deepEqual(findUnaccountedCollections({ rulesText, sourceNames, declared: SUP001_SUPPORT_COLLECTIONS }), []);
    assert.deepEqual(Object.keys(EXPORT_EXCLUSIONS).sort(), ["_importSourceCleanup", "_importWorkerQuarantine", "_importWorkerQueue", "_importWorkerSlots", "exposures", "importLearningCohorts", "importLearningTransitions", "voters"].sort());
    assert.ok(Object.values(EXPORT_EXCLUSIONS).every((reason) => reason.length > 30));
  });

  it("parses all seven copied SUP-001 rule blocks, nested user paths, and detects omissions", () => {
    assert.deepEqual(parseUserScopedCollectionsFromRules(supportRules), [...SUP001_SUPPORT_COLLECTIONS].sort());
    const rulesText = `service cloud.firestore {
      match /databases/{database}/documents {
        match /{document=**} { allow read, write: if false; }
        match /users/{uid} {
          match /trades/{tradeId} { match /newThing/{id} { allow read: if true; } }
        }
        match /flatPersonal/{id} { allow read: if resource.data.uid == request.auth.uid; }
        match /publicArticles/{id} { allow read: if true; }
        // match /users/{uid}/commentOnly/{id} { allow read: if true; }
      }
    }`;
    assert.deepEqual(parseUserScopedCollectionsFromRules(rulesText), ["flatPersonal", "newThing", "trades", "users"]);
    assert.deepEqual(parseUserScopedCollectionsFromRules("match /users/{uid}/newThing/{id} { allow read: if true; }"), ["newThing", "users"]);
    assert.deepEqual(findUnaccountedCollections({ rulesText, sourceNames: [], declared: [] }), ["flatPersonal", "newThing"]);
    assert.deepEqual(findUnaccountedCollections({ rulesText: "", sourceNames: ["fabricatedSourceName"], declared: [] }), ["fabricatedSourceName"]);
    assert.deepEqual(parseUserScopedCollectionsFromRules(readFileSync(join(repo, "firestore.rules"), "utf8")), []);
  });

  it("scans source literals and dynamic scope/collection constants without comments, tests, or env files", () => {
    const temp = mkdtempSync(join(tmpdir(), "export-001-scan-"));
    try {
      mkdirSync(join(temp, "lib", "firestore"), { recursive: true });
      mkdirSync(join(temp, "lib", "support"), { recursive: true });
      mkdirSync(join(temp, "app"));
      mkdirSync(join(temp, "scripts"));
      writeFileSync(join(temp, "lib", "sample.ts"), `db.collection("literalOne"); db.collectionGroup('literalTwo'); // db.collection("commentOnly")\n/* db.collection('blockOnly') */`);
      writeFileSync(join(temp, "lib", "sample.test.ts"), `db.collection("testOnly")`);
      writeFileSync(join(temp, "app", "page.tsx"), `db.collection('fromApp')`);
      writeFileSync(join(temp, "scripts", "old.mjs"), `db.collection('fromScript')`);
      writeFileSync(join(temp, "lib", "firestore", "screenshots.ts"), `interface Scope { parent: "parentOne" | "parentTwo"; child: "childOne" | "childTwo"; }`);
      writeFileSync(join(temp, "lib", "coach-cap.ts"), `export const COACH_TRIAL_COLLECTION = 'trialConstant';`);
      writeFileSync(join(temp, "lib", "support", "model.ts"), `export const SUPPORT_COLLECTIONS = { notes: 'futureNotes', chats: 'futureChats' } as const;`);
      assert.deepEqual(collectSourceCollectionNames(temp), ["childOne", "childTwo", "fromApp", "fromScript", "futureChats", "futureNotes", "literalOne", "literalTwo", "parentOne", "parentTwo", "trialConstant"]);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("keeps the runbook's exact CR-013 letter bytes and internal-note review step", () => {
    const runbook = readFileSync(join(repo, "docs/runbooks/privacy-export.md"));
    const expected = readFileSync(join(repo, "tests/fixtures/cr-013-section-c-letter.txt"));
    const startMarker = Buffer.from("```text\nSubject: Your Vertsai data\n");
    const fence = runbook.indexOf(startMarker);
    assert.ok(fence >= 0);
    const start = fence + Buffer.byteLength("```text\n");
    const end = runbook.indexOf(Buffer.from("```"), start);
    assert.ok(runbook.subarray(start, end).equals(expected));
    assert.ok(expected.subarray(-8).equals(Buffer.from("Vertsai\n")));
    assert.ok(!expected.toString().includes("{if billing live"));
    assert.ok(!expected.toString().endsWith("\n\n"));
    assert.ok(runbook.toString().includes(`4. ${reviewNote}\n`));
    assert.ok(runbook.toString().includes("{if billing live: - Our payment provider processes your payment details. We don't hold your card number.}"));
  });
});
