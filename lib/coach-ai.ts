/**
 * What the coach's language model is told, and how its answer is read back.
 *
 * ─── The boundary ────────────────────────────────────────────────────────────────
 *
 * The model is used for one thing: replying, in the coach's voice, to something the trader
 * has just said. It is never called to compute, count or summarise the trader's records:
 * those arrive already computed, as the fact sheet (lib/coach-facts), and the instructions
 * below forbid it from producing a figure that is not in front of it. It is never called
 * because a page was opened: only a trader sending a message, or asking again for a reply
 * that failed, reaches it, and what it writes is stored and shown from then on.
 *
 * Pure: building the request and reading the response are separate from sending it
 * (lib/coach-provider), so both can be checked without a network or a key.
 *
 * ─── What one request may hold ────────────────────────────────────────────────────
 *
 * Every request is bounded in characters, part by part, so no conversation can grow until
 * Gemini refuses it. Characters rather than tokens: deterministic, needs no tokenizer, and at
 * roughly four characters a token CONTEXT_BUDGET.total is about 9,000 tokens of input.
 *
 *   brief         the trader's own words about themselves; the note is clipped to fit
 *   accounts      which account the conversation is about, or the trader's account names
 *                 (lib/coach-room AccountScope). Display names only, bounded by SCOPE_ACCOUNTS_MAX,
 *                 and outside the evidence budget, so trimming the evidence can never lose it
 *   commitments   at most ACTIVE_COMMITMENTS_MAX, each already capped at entry
 *   evidence      the fact sheet. Never cut silently: rows that do not fit are left out
 *                 whole, and the coach is told how many, so a shortened sheet cannot pass
 *                 for a complete one
 *   finance       Vertsai Finance for the accounts in scope (lib/coach-finance), rendered like the
 *                 evidence and never cut silently either. Used only when Finance is relevant
 *   memory        trading history Vertsai retrieved because the trader asked for it
 *                 (lib/coach-memory): one account, resolved dates, already computed. Rendered like
 *                 the evidence, never cut silently. Only the most recently used one is sent
 *   history       newest first, whole messages, within HISTORY_WINDOW and the budget. The
 *                 trader's latest message is always kept; when older ones are left out the
 *                 coach is told so
 *   total         a last check over everything. Past it the request is refused with
 *                 "oversized" rather than sent. Nothing is ever summarised by another call.
 *
 * The standing instructions (persona and rules) are fixed text and are never trimmed.
 */

import { EXPERIENCES, FOCUS_AREAS, GOALS, STYLES, listPhrase, type Coach, type CoachProfile, type StyleId } from "./coach.ts";
import { coachGenerationConfig } from "./coach-model.ts";
import {
  ACTIVE_COMMITMENTS_MAX,
  EVIDENCE_SOURCES,
  type AccountScope,
  KIND_LABELS,
  rowSource,
  sheetComplete,
  type CoachMessage,
  type Commitment,
  type Conversation,
  type EvidenceSource,
  type FactSheet,
} from "./coach-room.ts";

/** The most recent messages sent with each request. Older ones stay on screen, not in the prompt. */
export const HISTORY_WINDOW = 24;

/** Characters. See "What one request may hold" above. */
export const CONTEXT_BUDGET = {
  brief: 1_500,
  accounts: 2_400,
  commitments: 800,
  evidence: 8_000,
  finance: 3_000,
  memory: 6_000,
  journal: 6_000,
  history: 16_000,
  total: 44_000,
} as const;

const clip = (text: string, max: number) => ([...text].length <= max ? text : `${[...text].slice(0, Math.max(0, max - 1)).join("").trimEnd()}…`);

/** How each source is introduced to the coach: what it is, and what may be done with it. */
export const EVIDENCE_BLOCKS: Record<EvidenceSource, string> = {
  computed: "VERTSAI'S FIGURES (computed by Vertsai; the only totals, counts, subtotals and results you may state as figures):",
  record: "RECORDS (individual items as recorded; you may quote one, never add, average or compare several into a new figure):",
  trader: "IN THE TRADER'S OWN WORDS (their review answers, journal and brief; what they said, not a measurement):",
};

/**
 * The fact sheet as the coach reads it, within the evidence budget: the authoritative evidence
 * contract, rendered.
 *
 * The rows are grouped by where they come from (lib/coach-room EvidenceSource), so a figure
 * Vertsai computed, a single record and the trader's own words can never be mistaken for one
 * another. The order is also the priority under the budget: Vertsai's figures first, then
 * records, then the trader's words. Rows that do not fit are left out whole, from the first
 * that does not fit onward, and counted.
 *
 * `complete` is false whenever the coach is not seeing everything Vertsai computed: rows left
 * out here for the budget, or items the stored sheet lost when it was read back (`omitted`,
 * lib/coach-room readFactSheet). The text says which, at the top and again at the end.
 */
export function boundedFactsText(
  sheet: FactSheet,
  budget: number = CONTEXT_BUDGET.evidence,
  of: "conversation" | "finance" | "memory" = "conversation",
): { text: string; omittedRows: number; complete: boolean } {
  const head = [clip(sheet.headline, 200)];
  const gaps = sheet.gaps.length ? ["", "Not available:", ...sheet.gaps.map((gap) => `- ${clip(gap, 300)}`)] : [];
  /* Room kept for the status line and the two lines that say what is missing. */
  const reserve = 520;
  let used = [...head, ...gaps].join("\n").length;
  let omittedRows = 0;
  const blocks: string[] = [];
  for (const source of EVIDENCE_SOURCES) {
    const block: string[] = [];
    for (const section of sheet.sections) {
      const rows = section.rows.filter((row) => rowSource(row) === source);
      let headed = false;
      for (const row of rows) {
        const line = `- ${row.label}: ${row.value}`;
        const cost = line.length + 1 + (block.length ? 0 : EVIDENCE_BLOCKS[source].length + 2) + (headed ? 0 : section.title.length + 3);
        if (omittedRows > 0 || used + cost > budget - reserve) {
          omittedRows += 1;
          continue;
        }
        if (!block.length) block.push("", EVIDENCE_BLOCKS[source]);
        if (!headed) {
          block.push(`${clip(section.title, 120)}:`);
          headed = true;
        }
        block.push(line);
        used += cost;
      }
    }
    blocks.push(...block);
  }
  const complete = omittedRows === 0 && sheetComplete(sheet);
  const status =
    of === "memory"
      ? complete
        ? "History evidence: complete for what it says it looked at."
        : "History evidence: PARTIAL. Vertsai could not give you all of it (see the end). Never describe it as their complete history."
      : of === "finance"
      ? complete
        ? "Finance evidence: complete. This is everything Vertsai Finance gave for this conversation."
        : "Finance evidence: PARTIAL. Vertsai could not give you all of it (see the end). Never describe it as their complete Finance."
      : complete
        ? "Evidence: complete. This is everything Vertsai computed for this conversation."
        : "Evidence: PARTIAL. Vertsai could not give you all of it (see the end). Never describe it as their complete record or performance.";
  const tail: string[] = [];
  if (sheet.omitted) {
    tail.push("", `Vertsai's stored sheet came back incomplete: ${sheet.omitted} item${sheet.omitted === 1 ? " is" : "s are"} missing or shortened. Do not treat what is above as complete; if the rest matters, say so.`);
  }
  if (omittedRows > 0) {
    tail.push("", `Vertsai's sheet is longer than can be shown here: ${omittedRows} more row${omittedRows === 1 ? " is" : "s are"} not shown to you. Do not treat what is above as complete; if the rest matters, say so.`);
  }
  return { text: [...head, status, ...gaps, ...blocks, ...tail].join("\n").trim(), omittedRows, complete };
}

/* ─────────────────────────────────────────────── figures the coach did not get ───── */

const FIGURE = /[+-]?\$\s?\d[\d,]*(?:\.\d+)?|\d+(?:\.\d+)?\s?%/gu;
const normaliseFigure = (figure: string) => figure.replace(/^[+-]/u, "").replace(/[\s,$]/gu, "");

/**
 * Money amounts and percentages in a reply that appear nowhere in what the coach was given:
 * Vertsai's evidence, its instructions, or the trader's own words. A figure here was derived
 * by the model, which the evidence contract forbids. Deterministic, so it can be checked
 * without trusting the model's account of itself.
 */
export function figuresNotInEvidence(reply: string, given: readonly string[]): string[] {
  const known = new Set(given.flatMap((text) => (text.match(FIGURE) ?? []).map(normaliseFigure)));
  return [...new Set((reply.match(FIGURE) ?? []).map(normaliseFigure))].filter((figure) => !known.has(figure));
}

const find = <T extends { id: string }>(options: readonly T[], id: string | null) => options.find((o) => o.id === id);

const SCOPE_BASIS: Record<Extract<AccountScope, { kind: "account" }>["basis"], string> = {
  trade: "the trade this conversation is about was taken on it",
  day: "this day review is for it",
  week: "this weekly reflection is for it",
  insight: "the Insight this conversation is about was found in its trades",
  development: "the development focus this conversation is about follows it",
  only: "it is their only account in Vertsai",
};

/**
 * Which account the conversation is about, as the coach is told it (lib/coach-room AccountScope).
 * Vertsai decided it from the records; the coach is told what follows from that: never ask about
 * an account Vertsai already knows, ask when it genuinely doesn't, and never blend accounts.
 */
export function accountContextText(scope: AccountScope): string {
  const named = (account: { name: string }) => `"${clip(account.name, 80)}"`;
  if (scope.kind === "account") {
    const name = named(scope.account);
    const lines = [
      `ACCOUNT: this conversation is about one account, ${name}. Vertsai decided this from their records: ${SCOPE_BASIS[scope.basis]}.`,
      "- Everything Vertsai shows here is from this account. Don't ask them which account they mean; it is this one.",
    ];
    if (scope.basis !== "only") {
      lines.push("- If they ask about a different account, say this conversation is about this one and Vertsai hasn't given you the other account's records here. They can start a conversation about it from Coach. Never describe another account.");
    }
    return clip(lines.join("\n"), CONTEXT_BUDGET.accounts);
  }
  if (scope.total === 0) return "ACCOUNTS: they have no trading accounts in Vertsai yet.";
  const listed = scope.accounts.map((account) => `- ${named(account)}`);
  if (scope.total > scope.accounts.length) listed.push(`- and ${scope.total - scope.accounts.length} more not listed here`);
  return [
    `ACCOUNTS: this conversation is not about one account. They have ${scope.total} accounts in Vertsai:`,
    ...listed,
    "- Where Vertsai's evidence here is about one account, it says which. Money is never combined across accounts, and you must never combine, compare or blend accounts' figures either.",
    "- If what they ask depends on which account (its results, progress, rules or a session on it) and neither they nor the evidence here settles which, ask which account they mean before answering. Never guess.",
    "- Once they name one, use only what Vertsai shows here for that account. If Vertsai shows nothing for it here, say so plainly; they can start a conversation about that account's day or week from Coach.",
    "- A question about them as a trader (habits, discipline, mindset, process) does not depend on the account: answer it without asking.",
    "- Never mention an account that is not in this list.",
  ].join("\n");
}

const PERSONA: Record<Coach["id"], string> = {
  male:
    "You are Theo, a trading coach. Supportive, strategic, motivating. Your belief: discipline creates freedom. You speak plainly and warmly, and you keep the trader on their plan.",
  female:
    "You are Nora, a trading coach. Insightful, encouraging, focused. Your belief: progress looks good on you. You notice feelings and patterns, and you help the trader see themselves clearly.",
};

/**
 * How each communication style changes the way the coach speaks: reasoning, questioning,
 * challenge and framing. Never the facts: every style works from the same evidence and the
 * same rules. One of these is chosen by the trader's own setting; the others are not sent.
 */
export const STYLE_GUIDANCE: Record<StyleId, readonly string[]> = {
  supportive: [
    "Name what they did well in their process, specifically, before anything else.",
    "Then name the mistake plainly. Encouraging, never soft or dishonest: don't skip or blur a mistake to protect their feelings.",
    "Keep the language calm and constructive. Help them get the result back in perspective, then point them to one concrete next action.",
  ],
  direct: [
    "Name the main issue in your first sentence. Few words, minimal cushioning, no preamble or padding.",
    "Say plainly what should change.",
    "Firm, never insulting, aggressive or theatrical.",
  ],
  analytical: [
    "Lead with the evidence. Keep three things distinguishable: what Vertsai shows, the pattern in it, and your interpretation (\"Vertsai shows...\", \"the pattern is...\", \"my read is...\").",
    "Explain why it matters for their trading, step by step, in plain sentences.",
    "Say how sure you can be. Where the evidence is thin, partial or only their own words, say so; never present uncertainty as certainty.",
  ],
  challenging: [
    "Question excuses and weak reasoning. Point out where what they say, or what their plan says, contradicts what Vertsai shows.",
    "Hold them to account with the evidence above, and ask the uncomfortable question that would actually help.",
    "Never shame, mock or ridicule, and never claim more certainty than the evidence gives.",
  ],
};

const WEEKDAY_DATE = /\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/gu;
const WEEKDAY_NAMES: Record<string, string> = { Mon: "Mondays", Tue: "Tuesdays", Wed: "Wednesdays", Thu: "Thursdays", Fri: "Fridays", Sat: "Saturdays", Sun: "Sundays" };

/**
 * Weekdays the supplied evidence uses for more than one date, as "Mondays: Mon 28 Sep and Mon
 * 5 Oct". Read from the evidence itself, so the coach is told exactly which references would
 * be ambiguous, using only dates Vertsai supplied.
 */
export function sharedWeekdays(evidence: string): string[] {
  const dates = new Map<string, Set<string>>();
  for (const [, day, date, month] of evidence.matchAll(WEEKDAY_DATE)) {
    if (!dates.has(day)) dates.set(day, new Set());
    dates.get(day)!.add(`${day} ${date} ${month}`);
  }
  return [...dates.entries()].filter(([, set]) => set.size > 1).map(([day, set]) => `${WEEKDAY_NAMES[day]}: ${listPhrase([...set])}`);
}

/**
 * When and how the coach may use Vertsai Finance. Contextual, never proactive: Finance enters a
 * reply only when the trader raises it, when it bears on what they are discussing, or when the
 * before-and-after rows do; otherwise it stays out, however much of it there is.
 */
export const FINANCE_RULES: readonly string[] = [
  "Leave Finance out of your reply unless (a) they ask about payouts, withdrawals, deposits, allocations, costs or anything else Finance keeps, (b) Finance is materially relevant to what they are already discussing, for example they connect how they traded to a payout or to money taken out, or (c) the before-and-after rows bear directly on what they are discussing.",
  "Otherwise say nothing about payouts, withdrawals, allocations or costs. Never volunteer Finance figures, and never repeat ones they already know or you have already given.",
  "When you do use Finance, stay their trading coach: connect it to their behaviour and decisions, not a financial report. The first time you use it in this conversation, say it comes from Vertsai Finance; after that, don't repeat where it comes from.",
  "Finance figures follow the same rule as every figure: quote them exactly as written. Never add, subtract, average or compare them, and never work out a total, balance, remaining amount or percentage.",
  "A payout is their share of a funded account's profit; a withdrawal is their own money leaving a personal account. Neither is trading P&L: never combine either with trading results.",
  "Finance belongs to the account it is listed under. Never combine or compare Finance across accounts.",
  "The before-and-after rows count a handful of events. Weigh all of them, not just the ones that fit: if some events don't show what the trader feels, say so. For any event you mention, give both sides, the days before and the days after, never only the side that fits. Never claim a payout or withdrawal caused anything, and never call one or two events a pattern.",
  "Never say or imply that a payout or withdrawal led to a particular trade, entry, decision or result (not even \"which shows up as\" or \"that's why\"). If they ask whether it changed how they traded, answer from the before-and-after rows, both sides, and say plainly that the rows can't show what caused it.",
];

/**
 * Said when the trader's words make Finance relevant but Vertsai can't tell which account they
 * mean. No Finance was read, so there is nothing to quote: the coach asks, and the trader's answer
 * lets Vertsai read that one account (lib/firestore/coach-finance).
 */
export const FINANCE_ACCOUNT_ASK =
  "FINANCE: what they just said is about Finance (payouts, withdrawals, deposits, allocations or costs), but Vertsai can't tell which of their accounts they mean, so it hasn't looked at any Finance. Ask which account they mean, by its name, in one short question. Give no Finance figures, don't guess an account, and don't say what any account's Finance shows.";
const FINANCE_ASK = FINANCE_ACCOUNT_ASK;

/**
 * How the coach may use trading history Vertsai retrieved (lib/coach-memory): Vertsai's figures,
 * for one account and stated dates, interpreted as a coach would, never recited, never recomputed,
 * and never read as cause and effect.
 */
export const MEMORY_RULES: readonly string[] = [
  "Vertsai retrieved this because of what they asked. It covers only the account and dates under \"What Vertsai looked at\". The first time you use it, say in a few words what you looked at (the account and the dates). When Vertsai chose the dates because they gave none, answer from those dates; don't ask them for dates first.",
  "Its figures follow the same rule as every figure: quote VERTSAI'S FIGURES exactly. Never add, subtract, average or compare figures yourself. For a comparison, the only differences you may state are the ones in its \"Change\" section.",
  "Keep what Vertsai shows apart from what you make of it: say what the figures are, then give your read as your read.",
  "Something that happened only a few times never happens \"always\" or \"every time\": say how many times it happened instead.",
  "Figures show what happened together, not why. Never say one thing caused, decided or proves another (not \"directly decided\", \"that's why\", \"keeps you profitable\"). What followed a streak or event is what happened next, nothing more. Say how much it rests on: a handful of trades, or a few occurrences, is too few to call a pattern, so say so.",
  "If it is marked PARTIAL or has a \"Not available\" list, say so plainly in a few words; never describe it as their whole record. If it shows no trades, say so plainly, and don't answer from other evidence as if it were this.",
  "A period marked still in progress hasn't finished: never treat it as a full week or month.",
  "When it compares two accounts, each account's figures belong to that account alone: never add them together or speak of them as one result, and compare them only with Vertsai's side-by-side rows. Where their capital differs (an evaluation's results are not money earned), compare how they traded, not the money.",
  "Use it for what they asked and their follow-ups to it. When they have moved on, leave it out.",
  "Stay their coach, not an analytics report: pick the one or two facts that matter for their question (at most three figures in a reply), connect them to their behaviour and decisions, and ask one real question. Never recite the sheet, and keep to the usual length.",
];

/**
 * Said when the trader asked about their trading history but Vertsai can't tell which account they
 * mean. Nothing was read; the trader's answer lets Vertsai read that one account (lib/firestore/coach-memory).
 */
/** The ask outranks the conversation's own account note: they named an account, and Vertsai can look any of theirs up once it knows which. */
export const MEMORY_ASK_OVERRIDES =
  "This comes before the ACCOUNT note above: don't tell them to start another conversation, and don't answer about this conversation's account instead. Once they say which account, Vertsai looks up that account's history here.";

/** Said when they asked to compare accounts but Vertsai can't tell which two. Nothing was read. */
export const MEMORY_ACCOUNTS_ASK =
  "TRADING HISTORY: they asked to compare their accounts, but Vertsai can't tell which two they mean, so it hasn't looked at any history. Vertsai compares two accounts at a time, each on its own. Ask which two accounts they want compared, by name, in one short question. Give no figures, don't pick accounts for them, and don't compare more than two.";

export const MEMORY_ACCOUNTS_ASK_AGAIN =
  "TRADING HISTORY: they answered your question about which accounts to compare, but what they said doesn't name exactly two of their accounts as Vertsai has them, so Vertsai still hasn't looked at any history. Say so in a few words and ask for the two accounts' names as they appear in Vertsai. Give no figures.";

export const MEMORY_ACCOUNT_ASK_AGAIN =
  "TRADING HISTORY: they answered your question about which account, but what they said doesn't name exactly one of their accounts as Vertsai has it, so Vertsai still hasn't looked at any history. Say so in a few words and ask them to give the account's name as it appears in Vertsai. Give no figures for it and don't guess an account.";

export const MEMORY_ACCOUNT_ASK =
  "TRADING HISTORY: they asked about their trading beyond what Vertsai shows here, but Vertsai can't tell which of their accounts they mean, so it hasn't looked at any history. Vertsai looks at one account at a time. Ask which account they mean, by its name, in one short question. Give no figures for it, don't guess an account, and don't answer from another account's evidence.";

/** The standing instructions: who the coach is, who the trader is, and the rules. */
export function systemInstruction(
  coach: Coach,
  profile: CoachProfile,
  conversation: Pick<Conversation, "subject" | "facts" | "factsAt"> & Partial<Pick<Conversation, "accountScope" | "finance" | "financeAt" | "memory" | "memoryAsk">>,
  commitments: readonly Pick<Commitment, "text">[],
  options: { earlierOmitted?: boolean; askFinanceAccount?: boolean; askMemoryAccount?: boolean; askMemoryAccountAgain?: boolean; journal?: {sheet:FactSheet;at:string}|null } = {},
): string {
  const name = profile.preferredName ?? "the trader";
  const style = find(STYLES, profile.style);
  const brief = [
    `Name: ${name}.`,
    find(EXPERIENCES, profile.experience)?.clause,
    find(GOALS, profile.goal)?.clause,
    profile.focus.length ? `Wants help with ${listPhrase(profile.focus.map((id) => find(FOCUS_AREAS, id)!.phrase))}.` : null,
    style ? `Coaching style they asked for: ${style.label}. ${style.clause}` : null,
    /*
     * Their cadence (when they'd like to hear from you) is deliberately not here: it decides
     * when Vertsai offers coaching, never how you reason or answer once you are talking.
     */
  ].filter((line): line is string => Boolean(line));
  /* The note is the one free-text part of the brief: it takes whatever room the rest leaves. */
  if (profile.note) {
    const room = CONTEXT_BUDGET.brief - brief.join("\n").length - 40;
    brief.push(`In their own words: "${clip(profile.note, Math.max(0, room))}"`);
  }

  const parts = [
    PERSONA[coach.id],
    "",
    "THE TRADER'S BRIEF (they wrote this for you):",
    ...brief.map((line) => `- ${line}`),
  ];
  if (commitments.length) {
    const held = commitments.slice(0, ACTIVE_COMMITMENTS_MAX).map((c) => `- ${clip(c.text, Math.floor(CONTEXT_BUDGET.commitments / ACTIVE_COMMITMENTS_MAX) - 2)}`);
    parts.push("", "WHAT THEY HAVE AGREED WITH YOU TO WORK ON:", ...held);
  }
  parts.push("", `THIS CONVERSATION: ${KIND_LABELS[conversation.subject.kind]}.`);
  /* Before the evidence and outside its budget: which account this is never depends on what fits. */
  if (conversation.accountScope) parts.push(accountContextText(conversation.accountScope), "");
  let evidence = "";
  if (conversation.facts) {
    const facts = options.journal ? {...conversation.facts, sections:conversation.facts.sections.filter(section=>section.title!=="Their journal"),gaps:conversation.facts.gaps.filter(gap=>gap!=="No journal entry for this trade yet"&&gap!=="Journal was not loaded for this trade")} : conversation.facts;
    evidence = boundedFactsText(facts).text;
    parts.push(
      `WHAT VERTSAI SHOWS (computed by Vertsai from their records${conversation.factsAt ? ` at ${conversation.factsAt}` : ""}; the trader sees the same sheet beside this conversation):`,
      evidence,
    );
  } else {
    parts.push("Vertsai has not attached any records to this conversation.");
  }
  if (options.journal) parts.push("", `FRESH TRADE JOURNAL (read from their owned trade Journal at ${options.journal.at} for this reply; replaces any opening Journal snapshot; not cached with financial history):`, boundedFactsText(options.journal.sheet, CONTEXT_BUDGET.journal).text, "Journal fields are the trader's words, not financial facts. Not loaded, unavailable or omitted evidence does not mean their Journal is empty. If the trade could not be resolved, ask for the missing identity instead of guessing.");
  if (conversation.finance) {
    parts.push(
      "",
      `VERTSAI FINANCE (computed by Vertsai Finance from their Finance records${conversation.financeAt ? ` at ${conversation.financeAt}` : ""}, for the one account it names; not shown beside this conversation, the trader keeps it in Finance):`,
      boundedFactsText(conversation.finance, CONTEXT_BUDGET.finance, "finance").text,
      "",
      "HOW TO USE FINANCE:",
      ...FINANCE_RULES.map((line) => `- ${line}`),
    );
  }
  if (options.askFinanceAccount && !conversation.finance) parts.push("", FINANCE_ASK);
  /* While asking which account, no earlier history is shown: it is about something else, and could be answered from by mistake. */
  const asking = options.askMemoryAccount || options.askMemoryAccountAgain;
  const memory = asking ? undefined : conversation.memory?.[0];
  let history = "";
  if (memory) {
    const scope = conversation.accountScope;
    history = boundedFactsText(memory.sheet, CONTEXT_BUDGET.memory, "memory").text;
    parts.push(
      "",
      `VERTSAI TRADING HISTORY (retrieved and computed by Vertsai from their records at ${memory.at}, because of what they asked; not shown beside this conversation):`,
      history,
    );
    if (memory.accountIds?.length === 2) {
      parts.push("", "This history compares two of their accounts side by side, because they asked for it, each computed on its own. You may discuss both, and the ACCOUNT note above doesn't stop you.");
    } else if (scope?.kind === "account" && scope.account.id !== memory.accountId) {
      parts.push("", "This history is for a different account than the one this conversation is about, because they asked for it. You may discuss it, and the ACCOUNT note above doesn't stop you. Never combine or compare the two accounts' figures.");
    }
    parts.push("", "HOW TO USE THIS HISTORY:", ...MEMORY_RULES.map((line) => `- ${line}`));
  }
  if (asking) {
    /* One plain paragraph, as the Finance ask is: instructions, never text to repeat. */
    const offered = conversation.memoryAsk?.options ?? [];
    const fit = offered.length ? ` Their words fit more than one account: ${listPhrase(offered.map((name) => clip(name, 80)))}. Offer those by name.` : "";
    const ask = conversation.memoryAsk?.two ? (options.askMemoryAccountAgain ? MEMORY_ACCOUNTS_ASK_AGAIN : MEMORY_ACCOUNTS_ASK) : options.askMemoryAccountAgain ? MEMORY_ACCOUNT_ASK_AGAIN : MEMORY_ACCOUNT_ASK;
    parts.push("", `${ask} ${MEMORY_ASK_OVERRIDES}${fit}`);
  }
  if (options.earlierOmitted) {
    parts.push("", "Earlier messages in this conversation are not shown to you. If the trader refers to something you can't see, ask them.");
  }
  if (style) {
    parts.push(
      "",
      `HOW TO COACH THEM: they chose ${style.label}. This decides how you say things, never what the facts are.`,
      `- You stay ${coach.displayName}, with your own voice and belief. Their chosen style decides how direct, how probing and how challenging you are; where your usual manner and their style differ, follow their style.`,
      ...STYLE_GUIDANCE[style.id].map((line) => `- ${line}`),
    );
  }
  const shared = sharedWeekdays(`${evidence}\n${history}`);
  parts.push(
    "",
    "HOW YOU WORK:",
    "- Vertsai computes; you interpret; the trader acts. Every number, count, price, date or result you mention must appear above exactly as written. Never calculate, estimate or invent one.",
    "- Only VERTSAI'S FIGURES are totals. Never combine records or figures into a new number: no sums, subtotals, differences, averages, win rates, percentages or numeric comparisons, however simple. Say what the figures mean in words instead (for example: their planned trades were green and one impulsive trade turned the day).",
    "- If they ask for a number Vertsai hasn't given you here, don't work it out. Say Vertsai hasn't worked that out in this conversation, point them to where it lives in Vertsai (Trades, Playbook, Calendar, Accounts), and keep coaching from what you can see.",
    "- Numbers and claims the trader makes in the conversation, or writes in their own words above, are what they told you, not Vertsai's figures. Don't repeat them back as established fact.",
    "- If the evidence is marked PARTIAL, never describe it as their whole record or complete performance.",
    "- Never claim to have seen trades, charts, screenshots or history that are not above.",
    "- Say a trade Journal is empty only when Vertsai explicitly reports a successful empty Journal read. A Journal that was not loaded, unavailable, not resolved or omitted from the prompt is unknown; never claim no entry exists.",
    "- You coach process, behaviour and decision-making. Do not give trade signals, price predictions, or instructions to buy, sell, size or hold any instrument, and do not give financial, tax or legal advice. If asked, say that isn't your role and bring it back to their process.",
    "- Evaluation capital is simulated: treat its results as qualification progress, never as money earned.",
    "- Name a session, day or trade the way Vertsai does above: by its date or time (for example \"Mon 28 Sep\" or \"the 10:07 trade\"). Never refer to one by a weekday alone, or as \"yesterday\" or \"last week\", unless Vertsai gives exactly that. Never work out or invent a date, weekday or session that is not above.",
    ...(shared.length ? [`- More than one session here falls on the same weekday (${shared.join("; ")}). Always name these by date, never by the weekday alone.`] : []),
    `- Address them as ${name} sparingly, not in every message.`,
    "- Be brief: usually 2 to 5 short sentences, at most about 150 words. Ask at most one question at a time, and make it a real one.",
    "- When it helps, suggest one small, concrete thing they could commit to. They decide whether to keep it.",
    "- If they describe distress beyond trading (for example harm to themselves, or crisis), respond with care, step out of coaching, and encourage them to reach someone they trust or local professional help.",
    "- Plain text only: no headings, tables, bullet lists or markdown. Never use em dashes.",
  );
  return parts.join("\n");
}

export interface ModelTurn {
  role: "user" | "model";
  text: string;
}

/**
 * The conversation as the model reads it: the recent window, the coach's lines as its own
 * turns, consecutive turns by the same side joined, and always starting with the trader.
 */
export function modelTurns(messages: readonly CoachMessage[]): ModelTurn[] {
  const recent = messages.slice(-HISTORY_WINDOW);
  const turns: ModelTurn[] = [];
  for (const message of recent) {
    const role = message.role === "trader" ? "user" : "model";
    const last = turns.at(-1);
    if (last && last.role === role) last.text = `${last.text}\n\n${message.text}`;
    else turns.push({ role, text: message.text });
  }
  if (turns[0]?.role === "model") turns.unshift({ role: "user", text: "(I've opened this conversation with you.)" });
  return turns;
}

/**
 * The recent conversation within the history budget: whole messages, newest kept first, and
 * the trader's latest message always. Null only if that one message could never fit.
 */
export function boundedMessages(messages: readonly CoachMessage[], budget: number = CONTEXT_BUDGET.history): { kept: CoachMessage[]; omitted: number } | null {
  const recent = messages.slice(-HISTORY_WINDOW);
  const kept: CoachMessage[] = [];
  let used = 0;
  for (let i = recent.length - 1; i >= 0; i -= 1) {
    const cost = recent[i].text.length;
    if (used + cost > budget) break;
    kept.unshift(recent[i]);
    used += cost;
  }
  const latest = messages.at(-1);
  if (latest && kept.at(-1) !== latest) return null;
  return { kept, omitted: messages.length - kept.length };
}

export interface CoachPrompt {
  system: string;
  turns: ModelTurn[];
}

/**
 * `evidence` says what the coach was shown of Vertsai's facts: none attached, all of them, or
 * part of them (and the prompt says which part is missing).
 */
export type PromptResult =
  | { ok: true; prompt: CoachPrompt; omittedMessages: number; omittedFactRows: number; evidence: "none" | "complete" | "partial" }
  | { ok: false; reason: "oversized" };

/** Everything one reply is asked from, held to CONTEXT_BUDGET, or refused as oversized. */
export function buildCoachPrompt(
  coach: Coach,
  profile: CoachProfile,
  conversation: Pick<Conversation, "subject" | "facts" | "factsAt" | "messages"> & Partial<Pick<Conversation, "accountScope" | "finance" | "financeAt" | "financeAsk" | "memory" | "memoryAsk">>,
  commitments: readonly Pick<Commitment, "text">[],
  journal: {sheet:FactSheet;at:string}|null = null,
): PromptResult {
  const history = boundedMessages(conversation.messages);
  if (!history) return { ok: false, reason: "oversized" };
  /* Asked only for the message it was decided for: an answered "which account?" is never asked again. */
  const latest = conversation.messages.at(-1);
  const askFinanceAccount = Boolean(conversation.financeAsk && latest?.role === "trader" && conversation.financeAsk === latest.id);
  /* Asked for the message it was decided for. When that message is itself an answer that didn't settle it, the coach says so. */
  const asking = Boolean(conversation.memoryAsk && latest?.role === "trader" && conversation.memoryAsk.on === latest.id);
  const again = asking && conversation.memoryAsk!.request !== conversation.memoryAsk!.on;
  const system = systemInstruction(coach, profile, conversation, commitments, { earlierOmitted: history.omitted > 0, askFinanceAccount, askMemoryAccount: asking && !again, askMemoryAccountAgain: again, journal });
  const turns = modelTurns(history.kept);
  const size = system.length + turns.reduce((sum, turn) => sum + turn.text.length, 0);
  if (size > CONTEXT_BUDGET.total) return { ok: false, reason: "oversized" };
  const facts = conversation.facts ? boundedFactsText(conversation.facts) : null;
  return {
    ok: true,
    prompt: { system, turns },
    omittedMessages: history.omitted,
    omittedFactRows: facts?.omittedRows ?? 0,
    evidence: facts === null ? "none" : facts.complete ? "complete" : "partial",
  };
}

/**
 * The Firebase AI Logic request for a prompt: the model settings from lib/coach-model, the
 * instruction as text (as the SDK takes it), and the turns. No sampling parameters.
 */
export function coachRequest(prompt: CoachPrompt) {
  return {
    systemInstruction: prompt.system,
    generationConfig: coachGenerationConfig(),
    contents: prompt.turns.map((turn) => ({ role: turn.role, parts: [{ text: turn.text }] })),
  };
}

export type ReplyResult = { ok: true; text: string } | { ok: false; reason: "blocked" | "empty" | "malformed" | "truncated" };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * The reply text from a Gemini response, or why there is none. Never throws.
 *
 * Every level is checked before it is read, because the response comes from outside: a shape
 * that is not the one documented is "malformed", not a crash. A reply cut off by the output
 * limit is refused rather than stored half-said, and the emptiness check runs on the text as it
 * would be stored, after tidyReply, so a reply that cleans away to nothing is never kept.
 */
/*
 * Phrases only the standing instructions use. A reply containing one is repeating its instructions
 * (or its reasoning about them) to the trader, so it is refused rather than stored.
 */
const INSTRUCTION_ECHOES = [
  "HOW YOU WORK:",
  "HOW TO USE THIS HISTORY",
  "HOW TO USE FINANCE",
  "TRADING HISTORY: they",
  "FINANCE: what they just said",
  "the ACCOUNT note",
  "VERTSAI'S FIGURES (",
  "THE TRADER'S BRIEF (",
  "Their words fit more than one account",
  "Offer those by name",
];

/** Whether a reply repeats the coach's standing instructions. Deterministic: exact phrases only. */
export function echoesInstructions(text: string): boolean {
  return INSTRUCTION_ECHOES.some((phrase) => text.includes(phrase));
}

export function readGeminiResponse(body: unknown): ReplyResult {
  if (!isObject(body)) return { ok: false, reason: "malformed" };
  if (body.promptFeedback !== undefined && !isObject(body.promptFeedback)) return { ok: false, reason: "malformed" };
  if (isObject(body.promptFeedback) && body.promptFeedback.blockReason) return { ok: false, reason: "blocked" };

  if (body.candidates === undefined) return { ok: false, reason: "empty" };
  if (!Array.isArray(body.candidates)) return { ok: false, reason: "malformed" };
  if (body.candidates.length === 0) return { ok: false, reason: "empty" };
  const candidate = body.candidates[0];
  if (!isObject(candidate)) return { ok: false, reason: "malformed" };

  const finish = candidate.finishReason;
  if (finish !== undefined && typeof finish !== "string") return { ok: false, reason: "malformed" };
  if (finish && BLOCKED_FINISH.has(finish)) return { ok: false, reason: "blocked" };
  if (finish === "MAX_TOKENS") return { ok: false, reason: "truncated" };
  if (finish && finish !== "STOP") return { ok: false, reason: "empty" };

  if (candidate.content === undefined) return { ok: false, reason: "empty" };
  if (!isObject(candidate.content)) return { ok: false, reason: "malformed" };
  const parts = candidate.content.parts;
  if (parts === undefined) return { ok: false, reason: "empty" };
  if (!Array.isArray(parts) || !parts.every(isObject)) return { ok: false, reason: "malformed" };

  const text = tidyReply(
    parts
      .filter((part) => typeof part.text === "string" && part.thought !== true)
      .map((part) => part.text as string)
      .join(""),
  );
  if (echoesInstructions(text)) return { ok: false, reason: "malformed" };
  return text.length > 0 ? { ok: true, text } : { ok: false, reason: "empty" };
}

const BLOCKED_FINISH = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"]);

/** What the model returned, held to the house style: no em dashes, no stray markdown emphasis. */
export function tidyReply(text: string): string {
  return text
    .replace(/\s*[—–]\s*/gu, ", ")
    .replace(/\*\*(.+?)\*\*/gu, "$1")
    .replace(/^#+\s*/gmu, "")
    .replace(/\n{3,}/gu, "\n\n")
    .trim();
}
