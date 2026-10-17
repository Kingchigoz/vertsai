import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it } from "node:test";
import {
  buildPrivacyExport, checkCompleteness, collectSourceCollectionNames, countExportDocuments,
  EXPORT_EXCLUSIONS, EXPORT_MAP, findUnaccountedCollections, INTERNAL_NOTES_REVIEW,
  normaliseTrialEmail, parsePrivacyExportArgs, parseUserScopedCollectionsFromRules, parseWorktreeRoots,
  resolveExportPath, SECRET_STRIP_PATTERNS, stripComments,
  SUP001_SUPPORT_COLLECTIONS, SUPPORT_ISSUE_ADMIN_FIELDS, TOKEN_COUNT_KEEP, trialLedgerKey,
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
    const segments = path.split("/");
    const name = segments.at(-2)!;
    const parentKey = `${segments.at(-4)}/${name}`;
    seededCollections.add(Object.hasOwn(EXPORT_MAP, parentKey) ? parentKey : name);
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
        kingApproval: { recordedBy: `recorder-marker-${suffix}@example.test`, recordedAt: now, reference: `whisky-ref-marker-${suffix} free text` },
        routedTo: `privacy-officer-marker-${suffix}@example.test`, duplicateOf: `duplicate-marker-${suffix}`,
        deadlineAt: new Date(`2026-10-${suffix === "A" ? "21" : "22"}T04:05:06.000Z`),
        privacyDueAt: new Date(`2026-11-${suffix === "A" ? "16" : "17"}T07:08:09.000Z`),
        privacyOfficer: true, privacyRequest: true,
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

// Exercises the parser with both owner-read and deny-all support rule forms.
// The real rules are deny-all for all seven collections; their user scope is
// established by SUPPORT_COLLECTIONS and checked against the real rules below.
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
    for (const forbidden of [uidB, "b@example.test", "only-B-content", "internal-only-B-content-note", "owner-admin-B@example.test", "evidence-marker-B", "hold-placer-B@example.test", "audit-marker-B", "refund_dispute", "2026-10-12T00:00:00.000Z", "2026-10-14T00:00:00.000Z", "recorder-marker-B@example.test", "whisky-ref-marker-B free text", "privacy-officer-marker-B@example.test", "duplicate-marker-B", "2026-10-22T04:05:06.000Z", "2026-11-17T07:08:09.000Z"]) assert.ok(!serialized.includes(forbidden), forbidden);
    for (const name of Object.keys(EXPORT_MAP)) assert.ok(serialized.includes(name.split("/").at(-1)!), `exported ${name}`);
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
    for (const [parent, children] of Object.entries(nested).filter(([parent]) => parent.startsWith("import"))) {
      for (const child of children) assert.equal(result.sections.imports[parent][0].subcollections[child][0].path, `users/${uidA}/${parent}/record/${child}/entry`);
    }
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
    assert.deepEqual(SUPPORT_ISSUE_ADMIN_FIELDS, ["ownerEmail", "evidence", "holdReason", "holdStartedAt", "holdPlacedBy", "holdReviewedAt", "kingApproval", "routedTo", "deadlineAt", "privacyDueAt"]);
    assert.deepEqual(result.internal_notes.issue_admin_fields, {
      [`${uidA}-record`]: { path: `supportIssues/${uidA}-record`, fields: {
        ownerEmail: "owner-admin-A@example.test", evidence: "evidence-marker-A", holdReason: "chargeback",
        holdStartedAt: "2026-10-11T00:00:00.000Z", holdPlacedBy: "hold-placer-A@example.test", holdReviewedAt: "2026-10-13T00:00:00.000Z",
        kingApproval: { recordedBy: "recorder-marker-A@example.test", recordedAt: now.toISOString(), reference: "whisky-ref-marker-A free text" },
        routedTo: "privacy-officer-marker-A@example.test",
        deadlineAt: "2026-10-21T04:05:06.000Z", privacyDueAt: "2026-11-16T07:08:09.000Z",
      } },
    });
    const issue = result.sections.support.issues[0].data as Record<string, unknown>;
    assert.equal(issue.summary, "summary-A");
    assert.equal(issue.status, "team on it");
    assert.equal(issue.duplicateOf, "duplicate-marker-A");
    assert.equal(issue.privacyOfficer, true);
    assert.equal(issue.privacyRequest, true);
    const adminFields = result.internal_notes.issue_admin_fields[`${uidA}-record`].fields as Record<string, unknown>;
    assert.equal((adminFields.kingApproval as Record<string, unknown>).recordedBy, "recorder-marker-A@example.test");
    for (const field of ["summary", "status", "duplicateOf", "privacyOfficer", "privacyRequest"]) assert.ok(!Object.hasOwn(adminFields, field), field);
    assert.ok(!Object.hasOwn(result.sections.support, "audit"));
    const publicSections = JSON.stringify(result.sections);
    for (const field of SUPPORT_ISSUE_ADMIN_FIELDS) assert.ok(!publicSections.includes(field), field);
    for (const marker of ["owner-admin-A@example.test", "evidence-marker-A", "chargeback", "hold-placer-A@example.test", "2026-10-11T00:00:00.000Z", "2026-10-13T00:00:00.000Z", "recorder-marker-A@example.test", "whisky-ref-marker-A free text", "privacy-officer-marker-A@example.test", "2026-10-21T04:05:06.000Z", "2026-11-16T07:08:09.000Z"]) {
      assert.ok(JSON.stringify(result.internal_notes.issue_admin_fields).includes(marker), marker);
      assert.ok(!publicSections.includes(marker), marker);
    }
    assert.ok(!publicSections.includes("audit-marker-A"));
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

  it("keeps storage checklists account-scoped when user uids share a prefix", async () => {
    const ownPath = "users/user-a/trades/t1/screenshots/s1/original.png";
    const foreignPath = "users/user-ab/trades/t9/screenshots/s9/original.png";
    const db = new PrivacyFakeFirestore([
      ["users/user-a", { email: "prefix-a@example.test" }],
      ["users/user-ab", { email: "prefix-ab@example.test" }],
      ["users/user-a/trades/t1/screenshots/s1", { storagePath: ownPath }],
      ["users/user-a/trades/t1/screenshots/planted", { storagePath: foreignPath }],
      ["users/user-ab/trades/t9/screenshots/s9", { storagePath: foreignPath, text: "prefix-user-ab-only-content" }],
      ["coachTrialReplies/uid-user-a", { uid: "user-a", text: "prefix-a-coachTrialReplies-marker" }],
      ["coachTrialReplies/uid-user-ab", { uid: "user-ab", text: "prefix-ab-coachTrialReplies-marker" }],
    ]);
    const foreignMarkers = ["prefix-ab-coachTrialReplies-marker"];
    for (const name of SUP001_SUPPORT_COLLECTIONS) {
      const marker = `prefix-ab-${name}-marker`;
      db.documents.set(`${name}/user-ab-record`, { uid: "user-ab", text: marker });
      foreignMarkers.push(marker);
    }
    db.ignoreWhere = true;
    const result = await buildPrivacyExport(db, "user-a", { now });
    assert.deepEqual(result.storage_files_for_manual_download.map(({ path }) => path), [ownPath]);
    // The planted record belongs to user-a and remains in its exported subtree.
    const screenshots = result.sections.trades[0].subcollections.screenshots;
    assert.deepEqual(screenshots.map(({ id }) => id), ["planted", "s1"]);
    assert.deepEqual(screenshots.find(({ id }) => id === "planted")!.data, { storagePath: foreignPath });
    assert.ok(!JSON.stringify(result).includes("prefix-user-ab-only-content"));
    const serialized = JSON.stringify(result);
    for (const marker of foreignMarkers) assert.ok(!serialized.includes(marker), marker);
    assert.ok(!serialized.includes('"user-ab"'));
    assert.deepEqual(result.sections.billing.coachTrialReplies.map(({ id }) => id), ["uid-user-a"]);
    assert.ok(!serialized.includes("uid-user-ab"));
    assert.deepEqual(result.warnings, [
      "Omitted manual download file: storage path did not belong to the requested account.",
      ...SUP001_SUPPORT_COLLECTIONS.map((name) => `Dropped ${name} document: uid did not match the requested account.`),
    ]);
    assert.ok(!JSON.stringify(result.warnings).includes("users/user-ab/"));
    assert.ok(!JSON.stringify(result.warnings).includes("user-ab"));
    assert.deepEqual(db.writes, []);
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

  it("retains finite numeric token counts while stripping strings and credentials", async () => {
    const db = new PrivacyFakeFirestore();
    db.documents.set(`users/${uidA}`, {
      outputTokens: 123, inputTokens: 0, totalTokens: 123, promptTokenCount: 7, candidatesTokenCount: 9,
      nested: [{ outputTokens: "abc", fcmToken: "synthetic-push-token", totalTokens: Infinity }],
    });
    const result = await buildPrivacyExport(db, uidA, { now });
    assert.deepEqual("data" in result.sections.profile ? result.sections.profile.data : null, {
      outputTokens: 123, inputTokens: 0, totalTokens: 123, promptTokenCount: 7, candidatesTokenCount: 9, nested: [{}],
    });
    assert.deepEqual(result.stripped.map(({ field }) => field), ["outputTokens", "fcmToken", "totalTokens"]);
    assert.equal(TOKEN_COUNT_KEEP("outputTokens", 123), true);
    for (const [field, value] of [["outputTokens", "abc"], ["outputTokens", NaN], ["promptTokenCount", Infinity], ["fcmToken", 123]] as const) assert.equal(TOKEN_COUNT_KEEP(field, value), false);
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
      for (let ancestor = temp; ; ancestor = dirname(ancestor)) {
        assert.equal(existsSync(join(ancestor, ".git")), false, `fake home ancestor ${ancestor}`);
        if (dirname(ancestor) === ancestor) break;
      }
      const options = { repoRoot: repo, uid: uidA, now, home };
      assert.equal(resolveExportPath(options), join(home, "Developer", "vertsai-tmp", "privacy-exports", `${uidA}-20261017T220405Z.json`));
      const outside = join(temp, "outside");
      mkdirSync(outside);
      assert.equal(resolveExportPath({ ...options, out: outside }), join(outside, `${uidA}-20261017T220405Z.json`));
      assert.equal(resolveExportPath({ ...options, out: join(temp, "new-directory") }), join(temp, "new-directory", `${uidA}-20261017T220405Z.json`));
      assert.equal(resolveExportPath({ ...options, out: join(outside, "custom.json") }), join(outside, "custom.json"));
      for (const path of [repo, join(repo, "privacy.json"), join(repo, "nonexistent-dir", "file.json")]) assert.throws(() => resolveExportPath({ ...options, out: path }), /outside every git working tree/);
      const link = join(temp, "link-into-repo");
      symlinkSync(repo, link, "dir");
      assert.throws(() => resolveExportPath({ ...options, out: join(link, "new-directory", "export.json") }), /outside every git working tree/);
      const fileLink = join(temp, "file.json");
      symlinkSync(join(repo, "tsconfig.json"), fileLink);
      assert.throws(() => resolveExportPath({ ...options, out: fileLink }), /outside every git working tree/);
      assert.throws(() => resolveExportPath({ ...options, out: join(outside, "data.json"), repoRoots: [outside] }), /outside every git working tree/);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("refuses every checkout, worktree file, listed root, and relative escape into a git tree", () => {
    const temp = realpathSync(mkdtempSync(join(tmpdir(), "export-001-git-")));
    try {
      const options = { repoRoot: repo, uid: uidA, now, home: join(temp, "home") };
      const checkout = join(temp, "leak-sibling-test");
      mkdirSync(join(checkout, ".git"), { recursive: true });
      mkdirSync(join(checkout, "existing"));
      const worktree = join(temp, "worktree");
      mkdirSync(worktree);
      writeFileSync(join(worktree, ".git"), "gitdir: /synthetic/no-read-needed\n");
      const listed = join(temp, "listed-without-marker");
      mkdirSync(listed);
      const listedAlias = join(temp, "listed-alias");
      symlinkSync(listed, listedAlias, "dir");
      for (const out of [join(checkout, "existing", "export.json"), join(checkout, "missing", "nested", "export.json"), join(worktree, "missing", "export.json")]) {
        assert.throws(() => resolveExportPath({ ...options, out }), /outside every git working tree/);
      }
      assert.throws(() => resolveExportPath({ ...options, out: join(listed, "export.json"), worktreeRoots: [listedAlias] }), /outside every git working tree/);
      assert.doesNotThrow(() => resolveExportPath({ ...options, out: join(temp, "safe", "export.json"), worktreeRoots: [join(temp, "missing-root")] }));
      // Exercise a real ../ escape without creating anything beside another worktree.
      const escape = relative(repo, join(checkout, "missing", "export.json"));
      assert.ok(escape.startsWith("../"));
      assert.throws(() => resolveExportPath({ ...options, out: join(repo, escape) }), /outside every git working tree/);
      const worktreeRoots = parseWorktreeRoots(execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: repo, encoding: "utf8" }));
      for (const sibling of ["vertsai", "vertsai-fin-sheet"]) {
        const out = join(repo, "..", sibling, "leak.json");
        if (existsSync(dirname(out))) assert.throws(() => resolveExportPath({ ...options, out, worktreeRoots }), /outside every git working tree/);
      }
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("purely parses porcelain worktree roots, including spaces and missing roots", () => {
    assert.deepEqual(parseWorktreeRoots("worktree /tmp/main\nHEAD abc\nbranch refs/heads/main\n\nworktree /tmp/with space\nHEAD def\ndetached\n\nworktree /missing/root\nprunable stale\n"), ["/tmp/main", "/tmp/with space", "/missing/root"]);
    assert.deepEqual(parseWorktreeRoots(""), []);
  });

  it("requires both explicit uid and project before initializing admin, and imports the script safely", async () => {
    for (const args of [[], ["--uid", uidA], ["--project", "synthetic-project"]]) {
      assert.throws(() => parsePrivacyExportArgs(args), /--uid.*--project/);
      await assert.rejects(main(args), /--uid.*--project/);
    }
    assert.deepEqual(parsePrivacyExportArgs(["--project", "synthetic-project", "--confirm-production", "--uid", uidA, "--out", "/private/tmp/export.json"]), { uid: uidA, project: "synthetic-project", out: "/private/tmp/export.json" });
    for (const args of [["--uid", "../invalid", "--project", "p"], ["--uid", uidA, "--project", "p", "--project", "q"], ["--unknown", "value"], ["--uid"]]) assert.throws(() => parsePrivacyExportArgs(args));
    // Output rejection is before even importing firebase-admin.
    await assert.rejects(main(["--uid", uidA, "--project", "synthetic-project", "--confirm-production", "--out", join(repo, "forbidden.json")]), /outside every git working tree/);
  });

  it("requires production confirmation for every project except exactly vertsai-dev", async () => {
    const production = ["--uid", uidA, "--project", "vertsai"];
    for (const project of ["vertsai", "Vertsai", "vertsai ", "projects/vertsai", "vertsai-dev ", "synthetic-project"]) {
      const args = ["--uid", uidA, "--project", project];
      const error = { message: "Projects other than vertsai-dev require --confirm-production." };
      assert.throws(() => parsePrivacyExportArgs(args), error);
      await assert.rejects(main(args), error);
      assert.deepEqual(parsePrivacyExportArgs([...args, "--confirm-production"]), { uid: uidA, project });
      assert.deepEqual(parsePrivacyExportArgs(["--confirm-production", ...args]), { uid: uidA, project });
    }
    for (const flags of [[], ["--confirm-production"]]) assert.deepEqual(parsePrivacyExportArgs(["--uid", uidA, "--project", "vertsai-dev", ...flags]), { uid: uidA, project: "vertsai-dev" });
    for (const flags of [["--confirm-production", "yes"], ["--confirm-production", "--confirm-production"]]) assert.throws(() => parsePrivacyExportArgs([...production, ...flags]));
  });

  it("accounts for the real rules, real source scan, and all declared future support collections", () => {
    const rulesText = readFileSync(join(repo, "firestore.rules"), "utf8");
    const sourceNames = collectSourceCollectionNames(repo);
    for (const name of ["trades", "setups", "screenshots", "examples", "coachTrialReplies", "cohorts", "voters", "exposures"]) assert.ok(sourceNames.includes(name), name);
    assert.deepEqual(checkCompleteness({ repoRoot: repo, rulesText }), { unaccountedNames: [], nonLiteralCalls: [] });
    assert.deepEqual(findUnaccountedCollections({ rulesText, sourceNames, declared: SUP001_SUPPORT_COLLECTIONS }), []);
    assert.deepEqual(Object.keys(EXPORT_EXCLUSIONS).sort(), ["_importSourceCleanup", "_importWorkerQuarantine", "_importWorkerQueue", "_importWorkerSlots", "importLearningCohorts/exposures", "importLearningCohorts", "importLearningTransitions", "importLearningCohorts/voters"].sort());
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
    assert.deepEqual(findUnaccountedCollections({ rulesText, sourceNames: [], declared: [] }), ["flatPersonal", "trades/newThing"]);
    assert.deepEqual(findUnaccountedCollections({ rulesText: "", sourceNames: ["fabricatedSourceName"], declared: [] }), ["fabricatedSourceName"]);
    assert.deepEqual(parseUserScopedCollectionsFromRules(readFileSync(join(repo, "firestore.rules"), "utf8")), [
      "supportAudit", "supportChats", "supportIssues", "supportMessages", "supportNotes", "supportSharedItems", "supportUsage",
    ]);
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

  for (const [label, source, names, calls] of [
    ["backtick collection", 'db.collection(\n  `newThing`\n)', ["newThing"], []],
    ["document path", 'db.doc(\n  "newThing/x"\n)', ["newThing"], []],
    ["unallowlisted constant", 'const NAME = "newThing"; db.collection(\n NAME\n)', [], ["lib/mutation.ts:1 NAME"]],
  ] as const) {
    it(`fails completeness for a new ${label}`, () => {
      const temp = mkdtempSync(join(tmpdir(), "export-001-mutation-"));
      try {
        mkdirSync(join(temp, "lib"));
        writeFileSync(join(temp, "lib", "mutation.ts"), source);
        assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }), { unaccountedNames: names, nonLiteralCalls: calls });
      } finally { rmSync(temp, { recursive: true, force: true }); }
    });
  }

  it("matches non-literal allowlist entries by exact file and trimmed expression", () => {
    const temp = mkdtempSync(join(tmpdir(), "export-001-allowlist-"));
    try {
      mkdirSync(join(temp, "lib", "firestore"), { recursive: true });
      const file = join(temp, "lib", "firestore", "screenshots.ts");
      writeFileSync(file, "ref.collection(\n  scope.parent\n);");
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }), { unaccountedNames: [], nonLiteralCalls: [] });
      writeFileSync(join(temp, "lib", "other.ts"), "ref.collection(\n  scope.parent\n);");
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }).nonLiteralCalls, ["lib/other.ts:1 scope.parent"]);
      writeFileSync(file, "ref.collection(scope.parent || fallback(1, 2));");
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }).nonLiteralCalls, ["lib/firestore/screenshots.ts:1 scope.parent || fallback(1, 2)", "lib/other.ts:1 scope.parent"]);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("scans multiline templates, literal doc prefixes, and ignores text posing as calls", () => {
    const temp = mkdtempSync(join(tmpdir(), "export-001-literals-"));
    try {
      mkdirSync(join(temp, "lib"));
      writeFileSync(join(temp, "lib", "sample.ts"), [
        'db.collectionGroup(\n `trades`\n); db.doc("users/x"); ref.doc(\'accounts/x\');',
        'db.doc(`users/${uid}`); ref.doc(`importSessions/${id}/state/draft`);',
        'ref.doc(`${unknown}/ignored/x`); ref.doc(`ignored${unknown}/x`);',
        'const decoy = "db.collection(\'decoy\')"; // db.collection("commentOnly")',
        'db.collection(`users/${uid}`); db.collectionGroup(choose("a", "b"));',
      ].join("\n"));
      assert.deepEqual(collectSourceCollectionNames(temp), ["accounts", "importSessions", "trades", "users"]);
      const result = checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] });
      assert.deepEqual(result.unaccountedNames, []);
      assert.deepEqual(result.nonLiteralCalls, ['lib/sample.ts:7 `users/${uid}`', 'lib/sample.ts:7 choose("a", "b")']);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("requires plain keys at Firestore roots and permits parent-keyed nested collections", () => {
    const temp = mkdtempSync(join(tmpdir(), "export-001-parents-"));
    try {
      mkdirSync(join(temp, "lib"));
      const file = join(temp, "lib", "sample.ts");
      for (const receiver of ["getAdminDb()", "db", "db()", "firestore", "getFirestore(app)"]) {
        writeFileSync(file, `${receiver}\n.collection(\n "items"\n);`);
        assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }), { unaccountedNames: ["items"], nonLiteralCalls: [] }, receiver);
      }
      writeFileSync(file, 'db.collectionGroup(`items`);');
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }).unaccountedNames, ["items"]);
      writeFileSync(file, 'ref.collection("items"); ref.collection("state");');
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: "", declared: [] }), { unaccountedNames: [], nonLiteralCalls: [] });
      const rules = (parent: string) => `match /users/{uid}/${parent}/{id}/state/{stateId} { allow read: if true; }`;
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: rules("importSessions"), declared: [] }).unaccountedNames, []);
      assert.deepEqual(checkCompleteness({ repoRoot: temp, rulesText: rules("imports"), declared: [] }).unaccountedNames, ["imports/state"]);
    } finally { rmSync(temp, { recursive: true, force: true }); }
  });

  it("requires the manual deletion-log check and delivery within the same deadline", () => {
    const runbook = readFileSync(join(repo, "docs/runbooks/privacy-export.md"), "utf8");
    const step = runbook.match(/^6\. \*\*Deletion-log check \(mandatory\)\.\*\*[\s\S]*?(?=^7\. )/m)?.[0];
    assert.ok(step, "deletion-log check must follow storage downloads and precede delivery");
    assert.match(runbook, /^5\. King downloads/m);
    assert.match(runbook, /^7\. Deliver/m);
    assert.match(runbook, /^8\. Record/m);
    for (const text of [
      "The deletion-log check for the uid is mandatory on every request, and King logs it with the request.",
      "Any hold copy with information that isn't in the export goes into the response, including when its live record is gone.",
      "King pulls it by hand, Victoria checks it, and it all goes out within the same 30 days.",
      "Asking Victoria happens inside that deadline, never instead of it.",
      "Deletion-log hold records contain only the hold reason and dates already shown in the issue's audit trail.",
      "Tombstones for the uid go into the response as a short plain list: the record type deleted, when, and why, with no internal ids.",
      "For the \"why\" in the tombstone list, King takes the reason from the deletion request itself, because the tombstone doesn't store a reason.",
      "The same manual path covers a request about an account that's already deleted, where deletion-log may be the only data left.",
      "Identity is checked under CR-013 A.2 by sign-in email match.",
      "EXPORT-003",
    ]) assert.ok(step.includes(text), text);
    assert.doesNotMatch(runbook, /stop and ask Victoria/i);
    assert.ok(runbook.includes("Every project except exactly `vertsai-dev` requires `--confirm-production`"));
    assert.ok(runbook.includes("--project vertsai --confirm-production"));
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
