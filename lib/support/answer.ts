/**
 * SUP-001: what Sophia says to a question. Pure, and decided BEFORE any model call:
 * 1. a privacy request or complaint (CR-012) is never answered by Sophia: it becomes an issue for a
 *    person and she says so in fixed words;
 * 2. a trading question is refused and redirected;
 * 3. a pricing, plan, trial, refund or billing question is never answered from an article (KB-007,
 *    pricing, is not approved), nor is a question about Coach reply limits, caps, daily replies or
 *    their reset (SYN-132: the daily limit is out of trader text until billing is on), nor is who gets a trader's data or how to reach the team (KB-008 and
 *    KB-009 are not approved): Sophia offers a person;
 * 4. a simple greeting gets fixed help text; otherwise the best approved article answers without
 *    citation. An eligible keyword miss may use the gated title-only selector before offering a person.
 * The model may reword a keyword-matched article or select one approved title after a miss.
 */
import { bestArticle, type KbArticle } from "./kb.ts";
import { SOPHIA_NO_ANSWER, SOPHIA_NO_TRADING_ADVICE, SOPHIA_PRIVACY_HANDOFF, SOPHIA_SMALL_TALK } from "./copy.ts";

export type SophiaAnswer =
  | { kind: "article"; text: string; articleId: string; title: string; article: KbArticle }
  | { kind: "no-answer"; text: string; articleId: null; selectorEligible: boolean }
  | { kind: "greeting"; text: string; articleId: null }
  | { kind: "refused"; text: string; articleId: null }
  | { kind: "privacy"; text: string; articleId: null; privacyOfficer: boolean };

const DATA = "(account|data|information|info|details|records?|history|profile|chats?|conversations?|messages?|everything|emails?)";

/** Errs toward catching: a false positive only means a person answers instead of Sophia. */
const PRIVACY = [
  new RegExp(`\\b(delete|deleting|deletion|remove|erase|wipe|destroy|purge|get rid of)\\b.*\\b${DATA}\\b`, "i"),
  new RegExp(`\\b${DATA}\\b.*\\b(deleted|removed|erased|wiped)\\b`, "i"),
  new RegExp(`\\b(close|closing|cancel|terminate|deactivate)\\b.*\\baccount\\b`, "i"),
  new RegExp(`\\b(access|see|view|get|download|export|copy of|request)\\b.*\\b(my|all|personal)\\b.*\\b${DATA}\\b`, "i"),
  /\b(what|which|how much)\b.*\b(data|information|info)\b.*\b(have|hold|keep|store|stored|collect|collected)\b/i,
  new RegExp(`\\b(correct|correction|fix|update|change|amend|rectify|wrong)\\b.*\\bmy\\b.*\\b(personal|data|information|info|details|records?|name|email)\\b`, "i"),
  /\b(complain|complaint|complaining|grievance)\b/i,
  /\b(privacy|pipeda|gdpr|ccpa|data protection|privacy commissioner|personal (data|information))\b/i,
  /\bforget me\b|\bright to be forgotten\b/i,
];

/** A request for the Privacy Officer (CR-012). Also a privacy request. */
const OFFICER = [/\bprivacy (officer|contact|lead|team|person)\b/i, /\bdata protection officer\b/i, /\bdpo\b/i];

export function isPrivacyOfficerRequest(question: string): boolean {
  return OFFICER.some((pattern) => pattern.test(question));
}

export function isPrivacyRequest(question: string): boolean {
  return isPrivacyOfficerRequest(question) || PRIVACY.some((pattern) => pattern.test(question));
}

const TRADING = [
  /\b(should|would|could) i (buy|sell|short|long|enter|exit|hold|close|take)\b/i,
  /\b(buy|sell|short|long) (signal|now|here|or)\b/i,
  /\b(entry|exit) (point|price)\b/i,
  /\b(stop[- ]?loss|take[- ]?profit|position siz(e|ing)|leverage)\b/i,
  /\b(good|bad) (trade|entry|setup)\b/i,
  /\b(price|market) (target|prediction|forecast)\b/i,
  /\bwhich (stock|coin|crypto|contract|future|option|ticker)s?\b/i,
  /\b(predict|forecast)\b/i,
  /\bmy (trade|trades|p&l|pnl|losses|wins|journal|strategy)\b/i,
  /\btrading advice\b/i,
];

export function isTradingQuestion(question: string): boolean {
  return TRADING.some((pattern) => pattern.test(question));
}

/**
 * Marco: critical reports always reach a person, even at the daily limit. Deterministic, no model.
 * Returns the urgent category the report becomes, or null.
 */
const CRITICAL: { category: "security" | "payment failure" | "login failure"; pattern: RegExp }[] = [
  { category: "security", pattern: /\b(hack(ed|er)?|compromised|breach(ed)?|phish(ing)?|unauthori[sz]ed|someone (else )?(logged|signed) in|security (issue|problem)|data (leak|exposure|exposed)|exposed|(see|seeing|saw|shows?|showing) (someone|another (trader|person|user))('s)? (else's )?(data|trades|account|info))/i },
  { category: "payment failure", pattern: /\b(charged (twice|two times|double)|double[- ]charged|payment (failed|declined|didn't go through|did not go through|error)|card (was )?(declined|charged)|overcharged|wrong (amount|charge))/i },
  { category: "login failure", pattern: /\b(locked out|can'?t (log|sign) ?in|cannot (log|sign) ?in|unable to (log|sign) ?in|can'?t (get|access) (into )?my account|lost access)/i },
];

export function criticalReportCategory(question: string): "security" | "payment failure" | "login failure" | null {
  for (const { category, pattern } of CRITICAL) if (pattern.test(question)) return category;
  return null;
}

/**
 * Pricing, plans, trials, refunds and billing. KB-007 (pricing) is not approved, so no article may
 * answer these: Sophia offers a person instead (pricing questions go to the pricing owner).
 */
const PRICING = /\b(price|prices|pricing|cost|costs|how much|subscription|subscribe|subscribed|billing|billed|refunds?|discounts?|coupon|promo|trial|invoice|yearly|annual|monthly|per month|a month|cancel)\b/i;

export function isPricingQuestion(question: string): boolean {
  return PRICING.test(question);
}

/**
 * SYN-132 (KB v0.2.8): Coach daily replies, reply limits or caps, when they reset, and plans or paid
 * vs free (BILLING_PLANS). The daily limit is out of trader text until billing is on and trial wording is on hold,
 * so a person answers, even when KB-004 Limits matches. Conversation length is not caught here.
 */
const LIMITS_AND_PLANS = [
  /\b(daily|per day|a day|each day|every day)\b.*\b(repl(y|ies)|limits?|caps?)\b/i,
  /\brepl(y|ies)\b.*\b(daily|per day|a day|each day|every day|limits?|caps?|capped)\b/i,
  /\b(limits?|caps?)\b.*\b(reset|resets|resetting)\b|\b(reset|resets|resetting)\b.*\b(limits?|caps?|repl(y|ies))\b|\breset time\b/i,
];

/**
 * Plans and paid vs free, only in billing phrases: "trading plan", "plan adherence", "follow my
 * plan", "free of", "error-free" and "paid out" are trading or ordinary words and still get answers.
 */
const BILLING_PLANS = [
  /(?<!-)\b(paid|free|pro|premium|billing|subscription) plans?\b/i,
  /(?<!\b(?:follow|follows|following|followed|stick to|sticking to|stuck to|keep to|break|breaking|broke)\s)\b(my|your) plans?\b(?!\s+adherence)/i,
  /\bplans? (price|prices|pricing|cost|costs)\b/i,
  /\b(upgrade|upgrades|upgrading|upgraded|premium)\b/i,
  /(?<!-)\b(paid|free) (users?|version|versions|tier|tiers|accounts?|members?|members)\b/i,
  /\bfor free\b/i,
];

export function isLimitOrPlanQuestion(question: string): boolean {
  return LIMITS_AND_PLANS.some((pattern) => pattern.test(question)) || BILLING_PLANS.some((pattern) => pattern.test(question));
}

/**
 * Who sees or gets a trader's data (KB-008, not approved) and how to reach the team (KB-009, not
 * approved): never answered from an article. Sophia offers a person.
 */
const NOT_FROM_ARTICLES = [
  /\b(sell|sells|selling|sold|share|shares|sharing|hand|give|pass)\b.*\b(data|trades|information|info|details)\b/i,
  /\b(police|law enforcement|government|court|subpoena)\b/i,
  /\b(support|contact|your)\s+(email|e-mail|address|phone|number)\b|\b(reach|contact)\s+(you|support|the team|someone)\b|\b(human|real person|person|someone|agent)\b/i,
  /\b(chatbot|support chat|ticket)\b/i,
];

export function isNeverFromArticles(question: string): boolean {
  return NOT_FROM_ARTICLES.some((pattern) => pattern.test(question));
}

export function answerQuestion(question: string, articles: readonly KbArticle[]): SophiaAnswer {
  if (isPrivacyRequest(question)) return { kind: "privacy", text: SOPHIA_PRIVACY_HANDOFF, articleId: null, privacyOfficer: isPrivacyOfficerRequest(question) };
  if (isTradingQuestion(question)) return { kind: "refused", text: SOPHIA_NO_TRADING_ADVICE, articleId: null };
  if (isPricingQuestion(question) || isLimitOrPlanQuestion(question) || isNeverFromArticles(question)) return { kind: "no-answer", text: SOPHIA_NO_ANSWER, articleId: null, selectorEligible: false };
  if (/^\s*(?:hi|hello|hey|thanks?|thank\s+you)(?:\s*,?\s+(?:sophia|sofia|there))?[!.\s]*$/i.test(question)) return { kind: "greeting", text: SOPHIA_SMALL_TALK, articleId: null };
  const article = bestArticle(question, articles);
  if (!article) return { kind: "no-answer", text: SOPHIA_NO_ANSWER, articleId: null, selectorEligible: true };
  return { kind: "article", text: articleAnswer(article.body), articleId: article.id, title: article.title, article };
}

/**
 * What the trader reads: the answer in plain words, with no "From the help article" line (King).
 * The article still chooses and bounds the answer, and its id is kept on the stored message.
 */
export function articleAnswer(body: string): string {
  return body.trim();
}
