/**
 * The language model's one job in Insights: wording findings Vertsai already made.
 *
 * It is handed at most INTERPRETED_MAX published findings, each with the figures Vertsai computed,
 * and asked for one short thing per finding: why it is worth the trader's attention. It never sees
 * trades, never decides what is a finding, never titles one, and never states a figure at all: the
 * evidence beside it already shows every number. Every reply is checked here, item by item, and an
 * item that fails is dropped in favour of Vertsai's own wording. Nothing is ever partly trusted.
 *
 * ─── Why the model does not write titles ────────────────────────────────────────────
 *
 * It did, at first. Shown "QA Pullback against your other trades", it wrote "QA Pullback has
 * outperformed your other setups": no invented figure, no causation, and still wrong, because it
 * changed what was compared. No deterministic check can catch every such rewording, so the title,
 * which states exactly what Vertsai measured, stays Vertsai's own.
 *
 * ─── The one summary ──────────────────────────────────────────────────────────────
 *
 * In the same request, when at least SUMMARY_MIN_FINDINGS findings are sent, the model also writes
 * "What Vertsai sees": two to four sentences connecting those findings into the bigger picture.
 * It sees exactly what the per-finding wording sees (the published findings, never a trade) and
 * is held to the same rules and more: no figures, findings side by side and never one causing
 * another, no psychology, no prediction, no advice, and every finding kept to the scope it was
 * found in. Accounts reach the model only as letters ({A}, {B}), never by name; the names are put
 * back on screen (lib/insights/view briefingText), so a name the model never saw cannot be
 * misquoted, and renaming an account rewords nothing. The summary names the findings it used, and
 * is refused unless every one of them was sent and every one-account finding it used is named by
 * its account. A refused summary is simply absent: the findings stand without it.
 *
 * Pure: building the request and reading the response are separate from sending it
 * (lib/insights/provider), so both are tested without a network.
 */

import { INTERPRETATION_RULES } from "./directive.ts";
import type { Insight, InsightSummary, InsightWording, InsightsReport } from "./types.ts";

/** Bumped whenever the prompt changes what wording would come back. */
export const INSIGHTS_PROMPT_VERSION = 7;
export const INTERPRETED_MAX = 5;
export const PROMPT_BUDGET = 9_000;
export const WHY_MAX = 260;
/** A summary connects findings: with fewer than this many, each finding already says it all. */
export const SUMMARY_MIN_FINDINGS = 2;
export const SUMMARY_MIN = 60;
export const SUMMARY_MAX = 340;
export const SUMMARY_SENTENCES = 3;

export const interpretationVersion = (report: Pick<InsightsReport, "datasetVersion" | "engineVersion">) =>
  `${report.datasetVersion}:${report.engineVersion}:${INSIGHTS_PROMPT_VERSION}`;

/** Everything Vertsai says about one finding, as text: what the model may use, and what its figures are checked against. */
export function evidenceText(insight: Insight): string {
  return [
    `Title: ${insight.title}`,
    `What Vertsai saw: ${insight.observation}`,
    ...insight.evidence.facts.map((f) => `- ${f.label}: ${f.value}`),
    insight.comparison ? `Compared with: ${insight.comparison.label}` : null,
    `Vertsai's own note on why it matters: ${insight.whyItMatters}`,
  ]
    .filter(Boolean)
    .join("\n");
}

export interface InterpretationPrompt {
  system: string;
  user: string;
  ids: string[];
  /** Whether a summary was asked for. */
  summary: boolean;
  /** The letter each account was given ({A} → account id). Empty in one account's view. */
  accounts: Record<string, string>;
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** A letter per account the findings name, in the order they first appear. */
function lettersFor(findings: readonly Insight[]): Record<string, string> {
  const byAccount = new Map<string, string>();
  for (const insight of findings) {
    const ids = insight.origin?.kind === "account" ? [insight.origin.accountId] : insight.origin?.kind === "accounts" ? insight.origin.accountIds : [];
    for (const id of ids) if (!byAccount.has(id) && byAccount.size < LETTERS.length) byAccount.set(id, LETTERS[byAccount.size]!);
  }
  return Object.fromEntries([...byAccount].map(([id, letter]) => [letter, id]));
}

/** Where a finding was found, for All accounts: the scope the summary must keep. */
function whereLine(insight: Insight, letterOf: ReadonlyMap<string, string>, acrossAccounts: boolean): string | null {
  if (!acrossAccounts || !insight.origin) return null;
  if (insight.origin.kind === "trader") return "Where: across the trader's trading as a whole";
  if (insight.origin.kind === "account") return `Where: only in account {${letterOf.get(insight.origin.accountId)}}`;
  return `Where: separately in ${insight.origin.accountIds.length} accounts, ${insight.origin.accountIds.map((id) => `{${letterOf.get(id)}}`).join(" and ")}, each measured on its own`;
}

export function buildInterpretationPrompt(report: Pick<InsightsReport, "insights"> & Partial<Pick<InsightsReport, "scope">>): InterpretationPrompt | null {
  const findings = report.insights.slice(0, INTERPRETED_MAX);
  if (!findings.length) return null;
  const acrossAccounts = report.scope?.kind === "all";
  const accounts = acrossAccounts ? lettersFor(findings) : {};
  const letterOf = new Map(Object.entries(accounts).map(([letter, id]) => [id, letter]));

  const blocks: string[] = [];
  const ids: string[] = [];
  let used = 0;
  for (const insight of findings) {
    const block = [
      `FINDING id=${insight.id} (${insight.polarity === "strength" ? "a strength" : "an opportunity"}, ${insight.confidence} evidence)`,
      whereLine(insight, letterOf, acrossAccounts),
      evidenceText(insight),
    ]
      .filter(Boolean)
      .join("\n");
    if (used + block.length > PROMPT_BUDGET) break;
    blocks.push(block);
    ids.push(insight.id);
    used += block.length;
  }
  const summary = ids.length >= SUMMARY_MIN_FINDINGS;

  const system = [
    "You write the short wording for Vertsai Insights: findings Vertsai discovered in one trader's own trading history.",
    "",
    "RULES:",
    ...INTERPRETATION_RULES.map((rule) => `- ${rule}`),
    "",
    "FOR EACH FINDING, WRITE:",
    `- why: one or two sentences, at most ${WHY_MAX} characters, on why it is worth their attention and what it suggests looking at. Speak to the trader as "you".`,
    "- No numbers of any kind: the trader sees every figure beside your words. Describe the finding by what it is about, using Vertsai's own words for what was compared (for example \"your other trades\", \"your other days\"), never a different comparison. Never name an account.",
    ...(summary
      ? [
          "",
          "THEN WRITE ONE SUMMARY ACROSS THE FINDINGS:",
          `- text: two or three short sentences, at most ${SUMMARY_MAX} characters, giving the bigger picture of the trader's trading right now: the overall direction, what is working, and what is worth attention. Pick the two or three findings that together tell that picture and connect them; do not walk through the findings one by one, and leave out any that add nothing to it. Speak to the trader as "you".`,
          "- Use only the findings below. Never add a pattern, comparison, period, figure or claim that is not in them.",
          "- Describe each finding in its own words: say what its title says (for example \"strongest day\", \"results slip\"), never a stronger, weaker or different quality. \"Strongest\" is not \"most consistent\", and \"results slip\" is not \"results slip the most\". Do not rank findings against each other in any way: never say that one matters most, is the biggest, main or primary one, or deserves the most attention. Vertsai has already decided which finding leads; you only connect them.",
          "- Findings sit side by side. Never say or imply that one finding explains, causes, drives, follows from or leads to another. Join them with words like \"separately\", \"meanwhile\", \"while\" or \"and\".",
          "- No predictions about what will happen, and no advice about what to trade or do.",
          ...(acrossAccounts
            ? [
                "- Keep each finding exactly to the scope its Where line gives. A finding from one account must name that account with its letter in braces exactly as written, for example {A}, and must never be described as true of all the trader's trading. Only a finding found across the trader's trading as a whole may be described that way. Use no other braces.",
                "- Name each account as few times as you can: group what belongs to one account together rather than repeating its letter.",
              ]
            : []),
          "- uses: the ids of the findings the summary draws on, at least two, exactly as given.",
        ]
      : []),
    "",
    summary
      ? 'Reply with JSON only: {"items":[{"id":"<the finding id>","why":"..."}],"summary":{"text":"...","uses":["<finding id>","<finding id>"]}}. One item per finding, ids exactly as given.'
      : 'Reply with JSON only: {"items":[{"id":"<the finding id>","why":"..."}]}. One item per finding, ids exactly as given.',
  ].join("\n");
  return { system, user: blocks.join("\n\n"), ids, summary, accounts };
}

/* ─────────────────────────────────────────────────────────────── checking ───── */

const NUMBER = /\d[\d,]*(?:\.\d+)?/gu;
const normalise = (n: string) => n.replace(/,/gu, "").replace(/^0+(?=\d)/u, "").replace(/\.0+$/u, "");

/** Numbers in `text` that appear nowhere in `evidence`. A figure the model made up. Kept as a second line of defence. */
export function unsupportedFigures(text: string, evidence: string): string[] {
  const known = new Set((evidence.match(NUMBER) ?? []).map(normalise));
  return [...new Set((text.match(NUMBER) ?? []).map(normalise))].filter((n) => !known.has(n));
}

/**
 * Words that claim a cause, diagnose a state of mind, or give a trade instruction. Deterministic,
 * so the directive's limits are enforced on what came back, not on trust in what was asked.
 */
const FORBIDDEN =
  /\b(because|caus(?:e|es|ed|ing)|due to|leads? to|led to|results? in|that'?s why|emotion\w*|fear\w*|greed\w*|revenge|tilt\w*|frustrat\w*|anxi\w*|impatien\w*|overconfiden\w*|fomo|you feel|you felt|psycholog\w*|buy|sell|guarantee\w*|always|never)\b/iu;

/** Joining findings by cause, in more ways than FORBIDDEN lists: the summary is where this is most tempting. */
const CAUSAL =
  /\b(driv(?:e|es|en|ing)|drove|result(?:s|ed|ing)? (?:from|in)|attribut\w*|as a result|thanks to|owing to|therefore|hence|so that|explain\w*|stems? from|fuel\w*|trigger\w*|because of|on account of|reason\w*)\b/iu;

/** No prediction, advice or sweeping history in the summary: it states what is, in the records Vertsai read. */
const SUMMARY_FORBIDDEN = /\b(will|going to|expect\w*|predict\w*|forecast\w*|should|must|ever|mindset|confiden\w*|nervous\w*|stress\w*|disciplin\w*|patien\w*|greedy|afraid|worr\w*)\b/iu;

/**
 * Ranking findings against each other. Which finding leads is Vertsai's deterministic ranking, shown
 * on the page; the summary only connects findings, so it may not name one the most important.
 */
const RANKING =
  /\b(?:the most|most (?:deserv\w*|important|significant|pressing|urgent|critical|notable|concerning|worth\w*)|matters? (?:the )?(?:most|more)|more (?:important|pressing|urgent|significant|serious)|above all|most of all|biggest|primary|foremost|chief|prioriti\w*|(?:top|first|highest|main) priority|main (?:issue|problem|concern|weakness|area|thing|focus|finding|one)|key (?:issue|problem|concern|weakness|area|finding)|(?:clearest|strongest|largest|greatest|weakest|single|real) (?:area|issue|concern|problem|weakness|thing|finding|signal|opportunity|one))\b/iu;

/** A claim about consistency is a claim of its own: only a consistency finding may back it ("strongest" is not "most consistent"). */
const CONSISTENCY = /\b(consisten\w*|stead\w*|reliab\w*|stable|stability|dependab\w*)\b/iu;

/** Words that claim something about all of the trader's trading: only a whole-trading finding may back them. */
const TRADER_WIDE = /\b(across (?:all (?:of )?)?your (?:trading|accounts)|all (?:of )?your (?:trading|accounts)|overall|in general|across the board|everywhere|every account|as a trader)\b/iu;

export function forbiddenWording(text: string): boolean {
  return FORBIDDEN.test(text) || CAUSAL.test(text);
}

/**
 * The summary, kept only if every check passes; otherwise null. Exported for tests: it is the one
 * place that decides whether model text about several findings reaches the trader.
 */
export function readSummary(value: unknown, report: Pick<InsightsReport, "insights">, prompt: Pick<InterpretationPrompt, "ids" | "summary" | "accounts">): InsightSummary | null {
  if (!prompt.summary || !isObject(value) || typeof value.text !== "string" || !Array.isArray(value.uses)) return null;
  const uses = [...new Set(value.uses.filter((id): id is string => typeof id === "string"))];
  if (uses.length !== value.uses.length || uses.length < SUMMARY_MIN_FINDINGS || !uses.every((id) => prompt.ids.includes(id))) return null;
  const text = tidy(value.text);
  if (text.length < SUMMARY_MIN || text.length > SUMMARY_MAX || /\d/u.test(text) || text.includes("!")) return null;
  if ((text.match(/[.?](?:\s|$)/gu) ?? []).length > SUMMARY_SENTENCES) return null;
  if (forbiddenWording(text) || SUMMARY_FORBIDDEN.test(text)) return null;
  if (RANKING.test(text)) return null;
  /* Braces only as account letters that were given, and every one-account finding used is named by its own. */
  const letters = [...text.matchAll(/\{([^}]*)\}/gu)].map((m) => m[1]!);
  if (text.replace(/\{[A-Z]\}/gu, "").match(/[{}]/u) || !letters.every((l) => l in prompt.accounts)) return null;
  const byId = new Map(report.insights.map((i) => [i.id, i]));
  const used = uses.map((id) => byId.get(id)).filter((i): i is Insight => Boolean(i));
  if (used.length !== uses.length) return null;
  const letterOf = new Map(Object.entries(prompt.accounts).map(([letter, id]) => [id, letter]));
  for (const insight of used) {
    if (insight.origin?.kind === "account" && Object.keys(prompt.accounts).length && !letters.includes(letterOf.get(insight.origin.accountId) ?? "")) return null;
  }
  if (CONSISTENCY.test(text) && !used.some((i) => i.family === "consistency")) return null;
  /* A claim about all of the trader's trading needs a finding about all of it. */
  if (TRADER_WIDE.test(text) && !used.some((i) => !i.origin || i.origin.kind === "trader")) return null;
  return { text, uses, accounts: Object.fromEntries(letters.map((l) => [l, prompt.accounts[l]!])) };
}

const tidy = (text: string) =>
  text
    .replace(/\s*[—–]\s*/gu, ", ")
    .replace(/[*#_`]/gu, "")
    .replace(/\s+/gu, " ")
    .trim();

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** The text of a Gemini response, without thought parts, or null when there is none to read. */
export function responseText(body: unknown): string | null {
  if (!isObject(body) || !Array.isArray(body.candidates) || !isObject(body.candidates[0])) return null;
  const candidate = body.candidates[0];
  if (typeof candidate.finishReason === "string" && candidate.finishReason !== "STOP") return null;
  if (!isObject(candidate.content) || !Array.isArray(candidate.content.parts)) return null;
  const text = candidate.content.parts
    .filter((part): part is Record<string, unknown> => isObject(part) && typeof part.text === "string" && part.thought !== true)
    .map((part) => part.text as string)
    .join("");
  return text.trim() || null;
}

export interface ReadInterpretation {
  items: Record<string, InsightWording>;
  /** Items that came back and were refused (bad shape, unknown id, invented figure, forbidden wording). */
  refused: number;
  /** "What Vertsai sees", when it was asked for and passed every check. */
  summary: InsightSummary | null;
}

/** The wording the model returned, keeping only items that pass every check. Never throws. */
export function readInterpretation(
  body: unknown,
  report: Pick<InsightsReport, "insights">,
  prompt: Pick<InterpretationPrompt, "ids" | "summary" | "accounts">,
): ReadInterpretation | null {
  const ids = prompt.ids;
  const raw = responseText(body);
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.replace(/^```(?:json)?\s*/u, "").replace(/\s*```$/u, ""));
  } catch {
    return null;
  }
  if (!isObject(parsed) || !Array.isArray(parsed.items)) return null;
  const byId = new Map(report.insights.map((insight) => [insight.id, insight]));
  const allowed = new Set(ids);
  const items: Record<string, InsightWording> = {};
  let refused = 0;
  for (const item of parsed.items) {
    if (!isObject(item) || typeof item.id !== "string" || typeof item.why !== "string") {
      refused += 1;
      continue;
    }
    const insight = byId.get(item.id);
    if (!insight || !allowed.has(item.id) || items[item.id]) {
      refused += 1;
      continue;
    }
    const why = tidy(item.why);
    const ok =
      why.length >= 20 &&
      why.length <= WHY_MAX &&
      !/\d/u.test(why) &&
      !/[{}]/u.test(why) &&
      unsupportedFigures(why, evidenceText(insight)).length === 0 &&
      !forbiddenWording(why);
    if (!ok) {
      refused += 1;
      continue;
    }
    items[item.id] = { why };
  }
  return { items, refused, summary: readSummary(parsed.summary, report, prompt) };
}
