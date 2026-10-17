import { hash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";

/** Deliberately exposes only Firestore reads; usable without Next.js or server-only. */
export interface ReadDocument {
  readonly id: string;
  readonly path: string;
  get(): Promise<ReadSnapshot>;
  collection(name: string): ReadCollection;
  listCollections(): Promise<ReadCollection[]>;
}
export interface ReadSnapshot {
  readonly id: string;
  readonly exists: boolean;
  readonly ref: ReadDocument;
  data(): Record<string, unknown> | undefined;
}
export interface ReadQuery {
  get(): Promise<{ docs: ReadSnapshot[] }>;
  where(field: string, op: "==", value: unknown): ReadQuery;
}
export interface ReadCollection extends ReadQuery {
  readonly id: string;
  readonly path: string;
  doc(id: string): ReadDocument;
  // Includes missing parent documents that still have subcollections.
  listDocuments(): Promise<ReadDocument[]>;
}
export interface ReadFirestore {
  collection(name: string): ReadCollection;
  doc(path: string): ReadDocument;
}

// Mirrors owen/sup-001 lib/support/model.ts SUPPORT_COLLECTIONS. After SUP-001
// merges, rules (a) and source scanning (b) cover these names automatically.
export const SUP001_SUPPORT_COLLECTIONS = [
  "supportChats", "supportIssues", "supportMessages", "supportSharedItems",
  "supportNotes", "supportAudit", "supportUsage",
] as const;

export const EXPORT_MAP: Readonly<Record<string, string>> = {
  users: "profile", preferences: "settings / coach.profile",
  trades: "trades", screenshots: "trades (nested)", journal: "journal",
  accounts: "accounts", days: "accounts (nested)", financeEntries: "accounts (nested)",
  financeEvaluations: "accounts (nested)", payoutAllocations: "accounts (nested)",
  financeSettings: "accounts (nested)", importIdentity: "accounts (nested)", executionClaims: "accounts (nested)",
  dayNotes: "journal.dayNotes", calendarNotes: "journal.calendarNotes", reviews: "reviews",
  coachMeta: "coach.profile.coachMeta", coachCommitments: "coach.commitments",
  coachConversations: "coach.chats", coachUsage: "coach.usage",
  development: "coach.development.development", developmentFocuses: "coach.development.developmentFocuses",
  setups: "playbook", revisions: "playbook (nested)", examples: "playbook (nested)",
  calendarEvents: "calendar", insights: "insights.insights", insightsUsage: "insights.insightsUsage",
  dayNoteUsage: "insights.dayNoteUsage", billing: "billing.billing", trialLedger: "billing.trialLedger",
  coachTrialReplies: "billing.coachTrialReplies", imports: "imports.imports", items: "imports (nested)",
  plan: "imports (nested)", importSessions: "imports.importSessions", source: "imports (nested)",
  state: "imports (nested)", preview: "imports (nested)", handoff: "imports (nested)",
  learningOffers: "imports (nested)", importSessionArchives: "imports.importSessionArchives",
  importMappings: "imports.importMappings", importFinancialGroups: "imports.importFinancialGroups",
  importEnrichments: "imports.importEnrichments", proof: "imports (nested)",
  importLearningPrivate: "imports.importLearningPrivate", cohorts: "imports (nested)",
  importWorkerAccounts: "imports.importWorkerAccounts", importWorkflowMeta: "imports.importWorkflowMeta",
  supportIssues: "support.issues", supportChats: "support.chats", supportMessages: "support.messages",
  supportSharedItems: "support.sharedItems", supportAudit: "internal_notes.audit", supportUsage: "support.usage",
  supportNotes: "internal_notes.notes",
};
const queueReason = "Operational job queues/slots: transient, hold no user content beyond ids, deleted after processing.";
const aggregateReason = "Cross-user aggregate learning statistics; per-user markers are one-way hashes, not attributable without re-identification. The user's own importLearningPrivate record IS exported.";
export const EXPORT_EXCLUSIONS: Readonly<Record<string, string>> = {
  _importWorkerQueue: queueReason, _importSourceCleanup: queueReason,
  _importWorkerQuarantine: queueReason, _importWorkerSlots: queueReason,
  importLearningCohorts: aggregateReason, voters: aggregateReason,
  exposures: aggregateReason, importLearningTransitions: aggregateReason,
};

/** First matching pattern supplies the human explanation in stripped[]. */
export const SECRET_STRIP_PATTERNS = [
  { pattern: /mutationToken/i, reason: "internal write-concurrency token" },
  { pattern: /(?:fcm|push|messaging).*token/i, reason: "push/messaging token: credential, not personal information" },
  { pattern: /token/i, reason: "authentication/integrity token: credential, not personal information" },
  { pattern: /secret|api_?key/i, reason: "API key/secret" },
  { pattern: /password|private_?key|credential|session_?cookie|authorization/i, reason: "authentication credential: not personal information" },
] as const;
export const INTERNAL_NOTES_REVIEW = "King reviews internal notes before sending and removes anything that names another person.";
export const SUPPORT_ISSUE_ADMIN_FIELDS = [
  "ownerEmail", "evidence", "holdReason", "holdStartedAt", "holdPlacedBy", "holdReviewedAt",
  "kingApproval", "routedTo",
] as const;
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
interface StrippedField { path: string; field: string; reason: string }
export interface ExportDocument { id: string; path: string; data: Json; subcollections: Record<string, ExportDocument[]> }
export interface ManualDownloadFile {
  path: string;
  kind: "original" | "preview";
  parent: "trades" | "setups" | null;
  parentId: string | null;
  recordCollection: "screenshots" | "examples" | null;
  recordId: string;
  recordPath: string;
  status: "pending" | "ready" | null;
}

function jsonValue(value: unknown, docPath: string, fieldPath: string, stripped: StrippedField[]): Json {
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : String(value);
  if (typeof value === "bigint") return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Uint8Array) return { encoding: "base64", value: Buffer.from(value).toString("base64") };
  if (Array.isArray(value)) return value.map((v, i) => jsonValue(v, docPath, `${fieldPath}[${i}]`, stripped));
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    if (typeof obj.toDate === "function") return (obj.toDate() as Date).toISOString();
    if (typeof obj.path === "string" && typeof obj.get === "function" && typeof obj.collection === "function") return obj.path;
    if (typeof obj.latitude === "number" && typeof obj.longitude === "number") return { latitude: obj.latitude, longitude: obj.longitude };
    return Object.fromEntries(Object.entries(obj).flatMap(([field, item]) => {
      const path = fieldPath ? `${fieldPath}.${field}` : field;
      const rule = SECRET_STRIP_PATTERNS.find(({ pattern }) => pattern.test(field));
      if (rule) {
        stripped.push({ path: `${docPath}#${path}`, field, reason: rule.reason });
        return [];
      }
      return [[field, jsonValue(item, docPath, path, stripped)]];
    }));
  }
  return String(value);
}

/** Copied from billing/entitlement.ts normaliseTrialEmail (used by billing/access.ts). */
export function normaliseTrialEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const at = trimmed.lastIndexOf("@");
  if (at <= 0) return trimmed;
  let local = trimmed.slice(0, at);
  let domain = trimmed.slice(at + 1);
  const plus = local.indexOf("+");
  if (plus > 0) local = local.slice(0, plus);
  if (domain === "googlemail.com") domain = "gmail.com";
  if (domain === "gmail.com") local = local.replaceAll(".", "");
  return `${local}@${domain}`;
}
export function trialLedgerKey(email: string): string {
  return hash("sha256", normaliseTrialEmail(email), "hex");
}
function validateUid(uid: string): void {
  if (!uid || uid === "." || uid === ".." || /[/\\\x00-\x1f\x7f]/.test(uid)) throw new Error("A valid single-segment --uid is required.");
}
const IMPORT_COLLECTIONS = ["imports", "importSessions", "importSessionArchives", "importMappings", "importFinancialGroups", "importEnrichments", "importLearningPrivate", "importWorkerAccounts", "importWorkflowMeta"] as const;

export async function buildPrivacyExport(db: ReadFirestore, uid: string, { now }: { now: Date }) {
  validateUid(uid);
  const stripped: StrippedField[] = [];
  const warnings: string[] = [];
  const root = db.doc(`users/${uid}`);
  const snapshot = await root.get();
  const nestedInternalNotes: ExportDocument[] = [];
  const audit: ExportDocument[] = [];
  const issueAdminFields: Record<string, { path: string; fields: Json }> = {};
  const storageFiles: ManualDownloadFile[] = [];
  function collectStorageFiles(data: unknown, ref: ReadDocument): void {
    const segments = ref.path.split("/");
    const parentIndex = segments.findIndex((segment, index) => index >= 2 && index % 2 === 0 && (segment === "trades" || segment === "setups"));
    const parent = parentIndex >= 0 ? segments[parentIndex] as "trades" | "setups" : null;
    const collection = segments.at(-2);
    const recordCollection = collection === "screenshots" || collection === "examples" ? collection : null;
    const status = data && typeof data === "object" && "status" in data && (data.status === "pending" || data.status === "ready") ? data.status : null;
    function visit(value: unknown): void {
      if (!value || typeof value !== "object" || value instanceof Date || value instanceof Uint8Array) return;
      if (Array.isArray(value)) { value.forEach(visit); return; }
      const object = value as Record<string, unknown>;
      if (typeof object.toDate === "function" || (typeof object.get === "function" && typeof object.collection === "function")) return;
      for (const [field, item] of Object.entries(object)) {
        if ((field === "storagePath" || field === "previewPath") && typeof item === "string" && item.trim()) {
          if (!item.startsWith(`users/${uid}/`)) {
            warnings.push("Omitted manual download file: storage path did not belong to the requested account.");
          } else {
            storageFiles.push({ path: item, kind: field === "storagePath" ? "original" : "preview", parent, parentId: parentIndex >= 0 ? segments[parentIndex + 1] : null, recordCollection, recordId: ref.id, recordPath: ref.path, status });
          }
        }
        visit(item);
      }
    }
    visit(data);
  }
  function exportData(data: Record<string, unknown> | undefined, ref: ReadDocument): Json {
    if (ref.path.startsWith(`${root.path}/`) || ref.path === root.path) collectStorageFiles(data, ref);
    if (ref.path.split("/").at(-2) !== "supportIssues" || !data) return jsonValue(data, ref.path, "", stripped);
    const adminFields = Object.fromEntries(SUPPORT_ISSUE_ADMIN_FIELDS.filter((field) => Object.hasOwn(data, field)).map((field) => [field, data[field]]));
    if (Object.keys(adminFields).length) {
      Object.defineProperty(issueAdminFields, ref.id, { value: { path: ref.path, fields: jsonValue(adminFields, ref.path, "", stripped) }, enumerable: true, configurable: true });
    }
    return jsonValue(Object.fromEntries(Object.entries(data).filter(([field]) => !(SUPPORT_ISSUE_ADMIN_FIELDS as readonly string[]).includes(field))), ref.path, "", stripped);
  }
  async function readDocument(ref: ReadDocument, supplied?: ReadSnapshot): Promise<ExportDocument> {
    const snap = supplied ?? await ref.get();
    const subcollections: Record<string, ExportDocument[]> = {};
    for (const child of (await ref.listCollections()).sort((a, b) => a.id.localeCompare(b.id))) {
      const documents = await readCollection(child);
      if (child.id === "supportNotes") {
        nestedInternalNotes.push(...documents);
        warnings.push("Unexpected nested supportNotes moved to internal_notes for review.");
      } else if (child.id === "supportAudit") {
        audit.push(...documents);
        warnings.push("Unexpected nested supportAudit moved to internal_notes for review.");
      } else {
        Object.defineProperty(subcollections, child.id, { value: documents, enumerable: true });
      }
    }
    return { id: ref.id, path: ref.path, data: snap.exists ? exportData(snap.data(), ref) : null, subcollections };
  }
  async function readCollection(collection: ReadCollection): Promise<ExportDocument[]> {
    const docs: ExportDocument[] = [];
    for (const ref of (await collection.listDocuments()).sort((a, b) => a.id.localeCompare(b.id))) docs.push(await readDocument(ref));
    return docs;
  }
  const owned: Record<string, ExportDocument[]> = {};
  for (const collection of (await root.listCollections()).sort((a, b) => a.id.localeCompare(b.id))) {
    Object.defineProperty(owned, collection.id, { value: await readCollection(collection), enumerable: true });
  }
  const rows = (name: string) => owned[name] ?? [];
  const journalTrades: (ExportDocument & { tradeId: string })[] = [];
  const trades = rows("trades").map((trade) => {
    const { journal, ...subcollections } = trade.subcollections;
    for (const entry of journal ?? []) journalTrades.push({ ...entry, tradeId: trade.id });
    return { ...trade, subcollections };
  });
  const support: Record<string, ExportDocument[]> = { issues: [], chats: [], messages: [], sharedItems: [], usage: [] };
  const notes: ExportDocument[] = [...nestedInternalNotes];
  for (const name of SUP001_SUPPORT_COLLECTIONS) {
    const docs = (await db.collection(name).where("uid", "==", uid).get()).docs;
    for (const doc of docs.sort((a, b) => a.id.localeCompare(b.id))) {
      if (doc.data()?.uid !== uid) {
        // Do not include the foreign document path, uid, or contents even in warnings.
        warnings.push(`Dropped ${name} document: uid did not match the requested account.`);
        continue;
      }
      // Sophia's model is flat: do not follow any unscoped support descendants.
      const item: ExportDocument = { id: doc.id, path: doc.ref.path, data: exportData(doc.data(), doc.ref), subcollections: {} };
      if (name === "supportNotes") notes.push(item);
      else if (name === "supportAudit") audit.push(item);
      else support[EXPORT_MAP[name].split(".")[1]].push(item);
    }
  }
  const billing = { billing: rows("billing"), trialLedger: [] as ExportDocument[], coachTrialReplies: [] as ExportDocument[] };
  const email = snapshot.data()?.email;
  const ledgerKey = typeof email === "string" && email.trim() ? trialLedgerKey(email) : null;
  if (!ledgerKey) warnings.push("Profile email unavailable; email-keyed trialLedger and coachTrialReplies records could not be derived.");
  for (const [name, ids] of [
    ["trialLedger", ledgerKey ? [ledgerKey] : []],
    ["coachTrialReplies", [...(ledgerKey ? [ledgerKey] : []), `uid-${uid}`]],
  ] as const) {
    for (const id of ids) {
      const ref = db.collection(name).doc(id);
      const doc = await ref.get();
      if (doc.exists) billing[name].push({ id, path: ref.path, data: jsonValue(doc.data(), ref.path, "", stripped), subcollections: {} });
    }
  }
  const directNames = ["preferences", "trades", "accounts", "dayNotes", "calendarNotes", "reviews", "coachMeta", "coachCommitments", "coachConversations", "coachUsage", "development", "developmentFocuses", "setups", "calendarEvents", "insights", "insightsUsage", "dayNoteUsage", "billing", ...IMPORT_COLLECTIONS];
  const other: Record<string, ExportDocument[]> = {};
  for (const name of Object.keys(owned)) {
    if (!directNames.includes(name)) {
      // Internal notes must never be exposed through the catch-all either.
      if (name === "supportNotes") {
        notes.push(...rows(name));
        warnings.push("Unexpected user-scoped supportNotes moved to internal_notes for review.");
      } else if (name === "supportAudit") {
        audit.push(...rows(name));
        warnings.push("Unexpected user-scoped supportAudit moved to internal_notes for review.");
      } else {
        Object.defineProperty(other, name, { value: rows(name), enumerable: true });
        warnings.push(`Unmapped direct user collection exported in sections.other: ${name}`);
      }
    }
  }
  return {
    exportVersion: 1, uid, generatedAt: now.toISOString(),
    sections: {
      profile: snapshot.exists ? { id: uid, path: root.path, data: exportData(snapshot.data(), root) } : {},
      settings: rows("preferences").filter((doc) => doc.id !== "coach"), trades, accounts: rows("accounts"),
      journal: { trades: journalTrades, dayNotes: rows("dayNotes"), calendarNotes: rows("calendarNotes") },
      reviews: rows("reviews"),
      coach: { profile: { preferences: rows("preferences").filter((doc) => doc.id === "coach"), coachMeta: rows("coachMeta") }, commitments: rows("coachCommitments"), chats: rows("coachConversations"), usage: rows("coachUsage"), development: { development: rows("development"), developmentFocuses: rows("developmentFocuses") } },
      playbook: rows("setups"), calendar: rows("calendarEvents"),
      insights: { insights: rows("insights"), insightsUsage: rows("insightsUsage"), dayNoteUsage: rows("dayNoteUsage") },
      billing, imports: Object.fromEntries(IMPORT_COLLECTIONS.map((name) => [name, rows(name)])), support, other,
    },
    internal_notes: { notes, audit, issue_admin_fields: issueAdminFields, reviewNote: INTERNAL_NOTES_REVIEW },
    storage_files_for_manual_download: [...new Map(storageFiles.map((file) => [file.path, file])).values()].sort((a, b) => a.path.localeCompare(b.path)), stripped,
    exclusions: Object.entries(EXPORT_EXCLUSIONS).map(([collection, reason]) => ({ collection, reason })), warnings,
  };
}

/** Strip comments while preserving string literals, including quoted URLs. */
export function stripComments(source: string): string {
  return source.replace(/("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g, (match, literal: string | undefined) => literal ?? match.replace(/[^\r\n]/g, " "));
}

export function parseUserScopedCollectionsFromRules(rulesText: string): string[] {
  const source = stripComments(rulesText);
  interface Match { path: string[]; body: string; bodyStart: number; parent?: Match }
  const matches: Match[] = [];
  // A brace stack distinguishes match blocks from variable braces in match paths.
  const stack: ({ match?: Match })[] = [];
  const token = /\bmatch\s+(\/[^\s]+)\s*\{|[{}]/g;
  let current: Match | undefined;
  let result: RegExpExecArray | null;
  while ((result = token.exec(source))) {
    if (result[1]) {
      const entry: Match = { path: result[1].split("/").filter(Boolean), body: "", bodyStart: token.lastIndex, parent: current };
      stack.push({ match: entry });
      matches.push(entry);
      current = entry;
      // Record body bounds without mistaking {variable} in paths for blocks.
      entry.body = source.slice(token.lastIndex);
    } else if (result[0] === "{") stack.push({});
    else {
      const closed = stack.pop();
      if (closed?.match) {
        closed.match.body = source.slice(closed.match.bodyStart, result.index);
        current = closed.match.parent;
      }
    }
  }
  const names: string[] = [];
  for (const entry of matches) {
    const full: string[] = [];
    const lineage: Match[] = [];
    for (let node: Match | undefined = entry; node; node = node.parent) lineage.unshift(node);
    for (const node of lineage) full.push(...node.path);
    const start = full[0] === "databases" && full[2] === "documents" ? 3 : 0;
    const path = full.slice(start);
    const userScoped = path[0] === "users" && /^\{[^}=]+\}$/.test(path[1] ?? "");
    for (let i = 0; i + 1 < path.length; i += 2) {
      const name = path[i];
      if (!/^[\w-]+$/.test(name) || !/^\{[^}=]+\}$/.test(path[i + 1])) continue;
      // SUP-001's five admin-only deny blocks have no uid expression. Their known
      // user ownership comes from SUPPORT_COLLECTIONS, not a client read permission.
      const knownSupport = (SUP001_SUPPORT_COLLECTIONS as readonly string[]).includes(name);
      if (userScoped || (i === 0 && (/request\.auth\.uid|resource\.data\.uid/.test(entry.body) || knownSupport))) names.push(name);
    }
  }
  return [...new Set(names)].sort();
}

export function collectSourceCollectionNames(repoRoot: string): string[] {
  const names: string[] = [];
  function walk(directory: string): void {
    if (!existsSync(directory)) return;
    for (const item of readdirSync(directory, { withFileTypes: true })) {
      if (item.isSymbolicLink() || /^(?:tests?|__tests__|fixtures|node_modules|\.agent)$/.test(item.name)) continue;
      const path = join(directory, item.name);
      if (item.isDirectory()) walk(path);
      else if (/\.(?:[cm]?[jt]s|tsx)$/.test(item.name) && !/\.(?:test|spec)\./.test(item.name)) {
        const source = stripComments(readFileSync(path, "utf8"));
        for (const match of source.matchAll(/\.collection(?:Group)?\s*\(\s*["']([^"']+)["']\s*\)/g)) names.push(match[1]);
        if (relative(repoRoot, path) === join("lib", "firestore", "screenshots.ts")) {
          for (const field of source.matchAll(/\b(?:parent|child)\s*:\s*((?:["'][\w-]+["']\s*\|\s*)*["'][\w-]+["'])/g)) {
            for (const literal of field[1].matchAll(/["']([\w-]+)["']/g)) names.push(literal[1]);
          }
        }
        // Also handles SUP-001's constant-based collection access after it merges.
        if (relative(repoRoot, path) === join("lib", "support", "model.ts")) {
          const block = /\bSUPPORT_COLLECTIONS\s*=\s*\{([\s\S]*?)\}/.exec(source)?.[1] ?? "";
          for (const literal of block.matchAll(/:\s*["']([^"']+)["']/g)) names.push(literal[1]);
        }
        if (relative(repoRoot, path) === join("lib", "coach-cap.ts")) {
          const literal = /\bCOACH_TRIAL_COLLECTION\s*=\s*["']([^"']+)["']/.exec(source);
          if (literal) names.push(literal[1]);
        }
      }
    }
  }
  for (const base of ["lib", "app", "scripts"]) walk(join(repoRoot, base));
  return [...new Set(names)].sort();
}
export function findUnaccountedCollections({ rulesText, sourceNames, declared = SUP001_SUPPORT_COLLECTIONS }: { rulesText: string; sourceNames: readonly string[]; declared?: readonly string[] }): string[] {
  return [...new Set([...parseUserScopedCollectionsFromRules(rulesText), ...sourceNames, ...declared])]
    .filter((name) => !Object.hasOwn(EXPORT_MAP, name) && !Object.hasOwn(EXPORT_EXCLUSIONS, name)).sort();
}

/** Resolve symlinks even when the output itself does not exist yet. */
export function resolveThroughExistingAncestor(path: string): string {
  let ancestor = resolve(path);
  const missing: string[] = [];
  while (!existsSync(ancestor)) {
    if (dirname(ancestor) === ancestor) throw new Error("Cannot resolve output path.");
    missing.unshift(basename(ancestor));
    ancestor = dirname(ancestor);
  }
  return resolve(realpathSync(ancestor), ...missing);
}
export function assertOutsideRepository(target: string, repoRoots: readonly string[]): string {
  const resolved = resolveThroughExistingAncestor(target);
  for (const root of repoRoots) {
    const delta = relative(realpathSync(root), resolved);
    if (!delta || (delta !== ".." && !delta.startsWith(`..${sep}`) && !isAbsolute(delta))) throw new Error("Privacy export output must be outside the repository.");
  }
  return resolved;
}
export function resolveExportPath({ out, repoRoot, repoRoots = [], home, uid, now }: { out?: string; repoRoot: string; repoRoots?: readonly string[]; home: string; uid: string; now: Date }): string {
  validateUid(uid);
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const filename = `${uid}-${stamp}.json`;
  let target = out ? resolve(out) : join(home, "Developer", "vertsai-tmp", "privacy-exports");
  const canonical = resolveThroughExistingAncestor(target);
  const directory = existsSync(canonical) ? statSync(canonical).isDirectory() : !extname(target) || target.endsWith(sep);
  if (directory) target = join(target, filename);
  return assertOutsideRepository(target, [repoRoot, ...repoRoots]);
}
export function parsePrivacyExportArgs(args: readonly string[]): { uid: string; project: string; out?: string } {
  const values: Record<string, string> = {};
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i];
    const value = args[i + 1];
    if (!["--uid", "--project", "--out"].includes(flag) || !value?.trim() || value.startsWith("--") || Object.hasOwn(values, flag)) throw new Error("Expected --uid <uid> --project <id> [--out <file-or-directory>].");
    values[flag] = value;
  }
  if (!values["--uid"] || !values["--project"]) throw new Error("Both --uid and --project are required; there is no default project.");
  validateUid(values["--uid"]);
  return { uid: values["--uid"], project: values["--project"], ...(values["--out"] ? { out: values["--out"] } : {}) };
}

/** Document counts, including descendants; never examines or prints field values. */
export function countExportDocuments(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + countExportDocuments(item), 0);
  const record = value as Record<string, unknown>;
  if (typeof record.path === "string" && typeof record.id === "string" && Object.hasOwn(record, "data")) return (record.data === null ? 0 : 1) + countExportDocuments(record.subcollections);
  return Object.values(record).reduce<number>((sum, item) => sum + countExportDocuments(item), 0);
}
