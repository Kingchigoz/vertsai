/**
 * SUP-001: turning Ava's knowledge base (markdown articles with front matter) into the approved
 * snapshot Sophia answers from (lib/support/kb-snapshot.ts, written by
 * scripts/build-support-kb-snapshot.mts). Pure: text in, articles and exclusions out.
 *
 * Only APPROVED content loads. In KB v0.2.6 "approved" means a line Noah verified against the
 * production code (marked "verified (Noah, code 039977d"), in an article whose status is verified.
 * Excluded, with the reason recorded:
 *   - articles whose status is a placeholder, PENDING APPROVAL, draft or UNVERIFIED, or ambiguous
 *     (anything not starting "verified (");
 *   - non-article files (internal: BLOCKERS, CHANGELOG, SOURCES, reviews, staged, verification,
 *     tests, launch-checklist, planned-features, and the escalation/intake guides for staff);
 *   - sections and lines tagged [DEPENDS ON ...], [GATE ...], UNVERIFIED, PENDING APPROVAL,
 *     placeholder or ⚠; text not marked verified; blockquoted notes; staff guidance (escalation,
 *     names of the team, register/blocker ids, "don't ..." instructions, cross-references);
 *   - anything on a topic listed in the article's verification_needed (VERIFICATION_TOPICS).
 */

export const VERIFIED_MARK = "verified (Noah, code 039977d";

export interface KbSourceFile {
  path: string;
  text: string;
}

export interface SnapshotArticle {
  id: string;
  version: number;
  title: string;
  body: string;
  keywords: string[];
  /** Eligible to answer: a line Noah verified, inside the approved scope. Not the KB sign-off. */
  approved: true;
  verifiedBy: string;
  verifiedAt: string;
  source: string;
}

export interface Exclusion {
  source: string;
  scope: "file" | "article" | "section" | "line";
  what: string;
  reason: string;
}

export interface FrontMatter {
  id: string;
  title: string;
  status: string;
  verificationNeeded: string[];
}

/** Files that are never article content, by path. */
const INTERNAL_FILE = /(^|\/)(BLOCKERS|CHANGELOG|SOURCES)\.md$|(^|\/)(reviews|staged|verification|tests)\/|(^|\/)(launch-checklist|planned-features|escalation-paths|intake-checklist|index)\.md$/i;

/** Tags that exclude whatever carries them. */
const TAG = /\[DEPENDS ON|\[GATE|UNVERIFIED|PENDING APPROVAL|placeholder|⚠|\bTBD\b/i;

/** Staff guidance and internal references: never trader text. */
const INTERNAL = /escalat|\b(Noah|Atlas|Ava|King|Victoria|Marco|Whisky|Ethan|Jade)\b|\bB-[A-Z]\d|\bCR-\d|\bE\d+[a-z]\b|\bdon'?t (claim|quote|name|answer|point|say|state|present|speculate)\b|\bnever (write|name|give)\b|\bsay "|findings|Incident Response|\bdefect\b|this release|\bstaged\b|\bthe trader\b/i;

/** Topics each article lists under verification_needed, as patterns (Ava's v0.2.6 front matter). */
export const VERIFICATION_TOPICS: Record<string, { pattern: RegExp; reason: string }[]> = {
  "KB-001": [
    { pattern: /wording|Firebase settings/i, reason: "verification_needed: Firebase verification-email wording" },
    { pattern: /\bHome\b/i, reason: "verification_needed: what the Home screen shows" },
  ],
  "KB-002": [
    { pattern: /undo|whole import batch|delete.*import/i, reason: "verification_needed: undo/delete an import batch" },
    { pattern: /background (processing|worker)|Explicit continuation/i, reason: "verification_needed: whether the background-processing banner shows in production" },
    { pattern: /export from Trade The Pool|export steps/i, reason: "verification_needed: Trade The Pool export steps" },
    { pattern: /example rows/i, reason: "verification_needed: Generic CSV example rows" },
    { pattern: /job-code/i, reason: "verification_needed: remaining generic job-code messages" },
  ],
  "KB-003": [
    { pattern: /\bHome\b/i, reason: "verification_needed: Home screen contents" },
    { pattern: /\bBilling\b/i, reason: "verification_needed: whether Billing shows in production" },
    { pattern: /\bInsights\b/i, reason: "Insights live status is in verification_needed (KB-004, KB-008)" },
  ],
  "KB-004": [
    { pattern: /what it reads|entries, exits|journal text/i, reason: "verification_needed: what data the Coach uses" },
    { pattern: /delet/i, reason: "verification_needed: deleting a Coach conversation" },
    { pattern: /persona/i, reason: "verification_needed: Nora vs Theo differences" },
    { pattern: /trial/i, reason: "verification_needed: trial reply cap (excluded from trader text)" },
    { pattern: /\bInsights\b/i, reason: "verification_needed: Insights live status" },
  ],
  "KB-005": [
    { pattern: /banner|billing/i, reason: "verification_needed: banner/billing visibility in production" },
    { pattern: /undo|import batch/i, reason: "verification_needed: undo an import batch" },
    { pattern: /support chat/i, reason: "out of date: Ask Sophia is the in-app support (SUP-001)" },
  ],
  "KB-006": [
    { pattern: /email (itself|wording)|template|new-password page/i, reason: "verification_needed: Firebase email templates" },
    { pattern: /links or blocks/i, reason: "verification_needed: Firebase linking of Google vs email" },
    { pattern: /re-sign-in|confirmation email/i, reason: "verification_needed: re-sign-in and confirmation emails" },
    { pattern: /deletion is a manual|manual (process|request)/i, reason: "verification_needed: real manual account-deletion process" },
    { pattern: /Passwords are handled|never sees them|Google shares/i, reason: "verification_needed: passwords / Google profile data (RC diff only)" },
  ],
};

/**
 * Retrieval keywords per snapshot section: plain words a trader might use for that section, so the
 * server-side match (lib/support/kb) finds it. Never shown to traders; they only help pick an
 * approved section. A section not listed has no keywords (title and body still match).
 */
export const RETRIEVAL_KEYWORDS: Record<string, string[]> = {
  "kb-001-create-an-account": ["sign up", "signup", "register", "password length", "google account"],
  "kb-001-add-a-trading-account": ["new trading account", "add account", "funded", "cash account", "prop"],
  "kb-001-add-trades": ["manually", "by hand", "type in", "enter trades"],
  "kb-002-two-ways-to-add-trades": ["import button", "manually", "type in", "add trade"],
  "kb-002-limits": ["file size", "rows", "large file", "duplicates", "skipped"],
  "kb-002-generic-csv": ["columns", "date format", "csv", "futures", "options", "forex"],
  "kb-002-trade-the-pool": ["ttp", "desktop export", "refused", "filled orders"],
  "kb-003-the-menu": ["menu", "screens", "navigation"],
  "kb-003-settings": ["settings", "dark mode", "light mode", "display name", "sign out"],
  "kb-004-what-it-is": ["ai coach", "coach do", "choose coach"],
  "kb-004-limits": ["how long a conversation can be", "conversation length", "conversation full", "messages per conversation", "pinned conversations"],
  "kb-005-known-limitations": ["broker sync", "sync", "automatically", "connect broker"],
  "kb-006-signing-in": ["log in", "login", "sign in", "session"],
  "kb-006-forgot-password": ["reset password", "forgot", "reset link"],
  "kb-006-verifying-your-email": ["verify email", "verification"],
  "kb-006-stuck-on-checking-sign-in": ["stuck", "checking sign-in", "spinning", "loading"],
  "kb-006-changing-your-details": ["change name", "change password"],
};

export function parseFrontMatter(text: string): { front: FrontMatter | null; body: string } {
  const match = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!match) return { front: null, body: text };
  const lines = match[1]!.split("\n");
  const value = (key: string) => lines.find((l) => l.startsWith(`${key}:`))?.slice(key.length + 1).trim() ?? "";
  const verificationNeeded: string[] = [];
  const start = lines.findIndex((l) => l.startsWith("verification_needed:"));
  if (start >= 0) {
    for (const line of lines.slice(start + 1)) {
      if (!/^\s+-\s/.test(line)) break;
      verificationNeeded.push(line.replace(/^\s+-\s/, "").trim());
    }
  }
  return { front: { id: value("id"), title: value("title"), status: value("status"), verificationNeeded }, body: text.slice(match[0].length) };
}

/** Splits a line into [text, parenthetical-source] pairs; the last pair's source may be null. */
function segments(line: string): { text: string; src: string | null }[] {
  const out: { text: string; src: string | null }[] = [];
  let i = 0;
  let text = "";
  while (i < line.length) {
    if (line.startsWith("(src:", i)) {
      let depth = 0;
      let j = i;
      for (; j < line.length; j++) {
        if (line[j] === "(") depth++;
        else if (line[j] === ")" && --depth === 0) break;
      }
      out.push({ text, src: line.slice(i, j + 1) });
      text = "";
      i = j + 1;
    } else {
      text += line[i];
      i++;
    }
  }
  out.push({ text, src: null });
  return out;
}

const tidy = (s: string) =>
  s
    .replace(/\s*See KB-\d+[^.]*\./g, "")
    .replace(/\s*\(KB-\d+\)/g, "")
    .replace(/^Copy:\s*/, "The screen shows: ")
    .replace(/\s*\((UI text, quoted verbatim[^)]*)\)/g, "")
    .replace(/\s+/g, " ")
    .replace(/\s+([.,;:])(?=\s|$)/g, "$1")
    .trim();

const slug = (s: string) =>
  s.toLowerCase().replace(/`[^`]*`/g, "").replace(/\(src:.*$/, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");

const headingText = (h: string) =>
  tidy(segments(h.replace(/^#+\s*/, "")).map((s) => s.text).join(" ").replace(/`([^`]*)`/g, "$1").replace(/\s*\(\d+ screens[^)]*\)/, ""));

export interface FilterResult {
  articles: SnapshotArticle[];
  excluded: Exclusion[];
}

export function filterKnowledgeBase(files: readonly KbSourceFile[], { verifiedAt }: { verifiedAt: string }): FilterResult {
  const articles: SnapshotArticle[] = [];
  const excluded: Exclusion[] = [];
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (INTERNAL_FILE.test(file.path) || !/(^|\/)articles\/\d\d-[^/]+\.md$/.test(file.path)) {
      excluded.push({ source: file.path, scope: "file", what: file.path, reason: "internal or non-article file" });
      continue;
    }
    const { front, body } = parseFrontMatter(file.text);
    if (!front || !front.id) {
      excluded.push({ source: file.path, scope: "article", what: file.path, reason: "ambiguous: no front matter id" });
      continue;
    }
    const label = `${front.id} ${front.title}`;
    if (/placeholder|PENDING APPROVAL|draft|UNVERIFIED/i.test(front.status) || /PENDING APPROVAL/.test(body)) {
      excluded.push({ source: file.path, scope: "article", what: label, reason: `status: ${front.status}` });
      continue;
    }
    if (!/^verified \(/i.test(front.status)) {
      excluded.push({ source: file.path, scope: "article", what: label, reason: `ambiguous status: ${front.status}` });
      continue;
    }
    const topics = VERIFICATION_TOPICS[front.id] ?? [];
    let heading: string | null = null;
    let headingVerified = false;
    let headingSkip: string | null = null;
    let columns: string[] | null = null;
    let kept: string[] = [];
    const flush = () => {
      if (heading && kept.length) {
        const title = `${front.title}: ${headingText(heading)}`;
        const id = `${front.id.toLowerCase()}-${slug(headingText(heading).replace(/^\d+\.\s*/, "").replace(/\s*\(.*\)\s*/g, " "))}`;
        articles.push({
          id,
          version: 1,
          title,
          body: kept.join("\n"),
          keywords: RETRIEVAL_KEYWORDS[id] ?? [],
          approved: true,
          /* Noah's verification only. The KB sign-off (Ava as KB owner, then Marco) is the snapshot's
             approvalStatus, written by scripts/build-support-kb-snapshot.mts, never stamped here. */
          verifiedBy: "Noah (verified against production code 039977d)",
          verifiedAt,
          source: `${file.path} (${front.id})`,
        });
      }
      kept = [];
    };
    const drop = (what: string, reason: string): void => {
      excluded.push({ source: file.path, scope: "line", what: tidy(what).slice(0, 120), reason });
    };
    const keepText = (raw: string): void => {
      const text = tidy(raw.replace(/^\s*(-|\d+\.)\s*/, ""));
      if (text.length < 12) return drop(raw, "fragment too short to answer from");
      if (TAG.test(text)) return drop(text, "tagged (DEPENDS ON / GATE / UNVERIFIED / placeholder)");
      if (INTERNAL.test(text)) return drop(text, "staff guidance or internal reference");
      const topic = topics.find((t) => t.pattern.test(text) || t.pattern.test(heading ?? ""));
      if (topic) return drop(text, topic.reason);
      kept.push(`- ${text}`);
    };
    for (const line of body.split("\n")) {
      if (/^##\s/.test(line) || (/^#\s/.test(line) && !heading)) {
        flush();
        heading = line;
        headingVerified = line.includes(VERIFIED_MARK);
        headingSkip = TAG.test(line) ? "tagged section" : null;
        columns = null;
        if (headingSkip) excluded.push({ source: file.path, scope: "section", what: headingText(line), reason: headingSkip });
        continue;
      }
      if (/^#\s/.test(line) || !line.trim()) {
        columns = /^\|/.test(line) ? columns : null;
        continue;
      }
      if (!heading || headingSkip) continue;
      if (/^>/.test(line)) {
        drop(line, "blockquoted note (internal)");
        continue;
      }
      if (/^\|/.test(line)) {
        const cells = line.split("|").slice(1, -1).map((c) => c.trim());
        if (cells.every((c) => /^-+$/.test(c))) continue;
        if (!columns) {
          columns = cells;
          continue;
        }
        const rowVerified = headingVerified || line.includes(VERIFIED_MARK);
        if (!rowVerified) {
          drop(cells.join(" | "), "not marked verified");
          continue;
        }
        if (TAG.test(line)) {
          drop(cells.join(" | "), "tagged (DEPENDS ON / GATE / UNVERIFIED / placeholder)");
          continue;
        }
        const shown = cells.filter((_, i) => !/^(#|source|what to tell.*)$/i.test(columns![i] ?? ""));
        keepText(shown.join(": "));
        continue;
      }
      columns = null;
      if (TAG.test(line)) {
        drop(line, "tagged (DEPENDS ON / GATE / UNVERIFIED / placeholder)");
        continue;
      }
      const parts = segments(line);
      const hasSrc = parts.some((p) => p.src !== null);
      for (const part of parts) {
        const verified = part.src ? part.src.includes(VERIFIED_MARK) : !hasSrc && headingVerified;
        if (!part.text.trim()) continue;
        if (!verified) {
          drop(part.text, part.src ? "source not code-verified" : "not marked verified");
          continue;
        }
        keepText(part.text);
      }
    }
    flush();
  }
  return { articles, excluded };
}
