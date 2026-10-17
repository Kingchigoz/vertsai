/**
 * SUP-001: Sophia's knowledge base. Sophia answers ONLY from articles that are approved (Ava's
 * approval, recorded on the article). The shipped set (kb-articles.ts) is the approved snapshot of
 * Ava's KB v0.2.6; when no approved article answers a question, Sophia offers a person.
 *
 * Retrieval picks an approved article on the server, with no model: matching never sends a chat
 * anywhere. Sophia's answer is that article's text, cited by title. Only once an approved article
 * has matched, and only when a model is configured (lib/support/provider, Gemini through
 * Firebase), the question and that one article are sent to the model, which may only reword that
 * article (lib/support/prompt). If the model fails or returns nothing, the article's own text is
 * the answer; either way the reply ends with the article's title (lib/support/service askSophia).
 * With no match, no model is called and Sophia offers a person.
 */
import { APPROVED_ARTICLES } from "./kb-articles.ts";

export interface KbArticle {
  id: string;
  version: number;
  title: string;
  body: string;
  keywords: string[];
  /** Eligible to answer. The KB-wide sign-off is the snapshot's approvalStatus (kb-snapshot.ts). */
  approved: boolean;
  /** Who approved this article and when, where an article carries its own approval. */
  approvedBy?: string | null;
  approvedAt?: string | null;
  /** The snapshot's articles carry Noah's verification instead, while the KB sign-off is pending. */
  verifiedBy?: string;
  verifiedAt?: string;
}

const named = (who: unknown, when: unknown): boolean => typeof who === "string" && who.trim() !== "" && typeof when === "string" && !Number.isNaN(Date.parse(when));
const unset = (value: unknown): boolean => value === undefined || value === null;

export class KbArticleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KbArticleError";
  }
}

const ID = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** Checks the shape of every entry; throws on a malformed one so a bad article never ships silently. */
export function validateArticles(input: readonly unknown[]): KbArticle[] {
  const seen = new Set<string>();
  return input.map((raw, index) => {
    const a = raw as Partial<KbArticle>;
    const where = `article ${index}`;
    if (!a || typeof a !== "object") throw new KbArticleError(`${where}: not an object`);
    if (typeof a.id !== "string" || !ID.test(a.id)) throw new KbArticleError(`${where}: bad id`);
    if (seen.has(a.id)) throw new KbArticleError(`${where}: duplicate id ${a.id}`);
    seen.add(a.id);
    if (!Number.isInteger(a.version) || (a.version as number) < 1) throw new KbArticleError(`${a.id}: bad version`);
    if (typeof a.title !== "string" || !a.title.trim()) throw new KbArticleError(`${a.id}: missing title`);
    if (typeof a.body !== "string" || !a.body.trim()) throw new KbArticleError(`${a.id}: missing body`);
    if (!Array.isArray(a.keywords) || !a.keywords.every((k) => typeof k === "string")) throw new KbArticleError(`${a.id}: bad keywords`);
    if (typeof a.approved !== "boolean") throw new KbArticleError(`${a.id}: approved must be true or false`);
    if (a.approved) {
      const approval = named(a.approvedBy, a.approvedAt);
      const verification = unset(a.approvedBy) && unset(a.approvedAt) && named(a.verifiedBy, a.verifiedAt);
      if (!approval && !verification) throw new KbArticleError(`${a.id}: an approved article needs approvedBy and approvedAt, or verifiedBy and verifiedAt`);
    }
    return a as KbArticle;
  });
}

/** Only approved articles are ever offered. */
export function approvedArticles(input: readonly unknown[] = APPROVED_ARTICLES): KbArticle[] {
  return validateArticles(input).filter((a) => a.approved);
}

/* "vertsai" is in nearly every article, so on its own it says nothing about which one answers. */
const STOP = new Set("a an and are as at be can do does for from have how i in is it me my of on or the to what when where which who why will with you your vertsai".split(" "));

export function terms(text: string): string[] {
  return [...new Set(text.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((t) => t.length > 1 && !STOP.has(t)))];
}

/** Minimum score for an article to count as an answer; below it Sophia offers a person. */
export const MATCH_THRESHOLD = 3;

export function scoreArticle(question: string, article: KbArticle): number {
  const q = terms(question);
  const title = new Set(terms(article.title));
  const keys = new Set(article.keywords.flatMap(terms));
  const body = new Set(terms(article.body));
  return q.reduce((sum, t) => sum + (title.has(t) ? 2 : 0) + (keys.has(t) ? 2 : 0) + (body.has(t) ? 1 : 0), 0);
}

export function bestArticle(question: string, articles: readonly KbArticle[]): KbArticle | null {
  let best: KbArticle | null = null;
  let bestScore = 0;
  for (const article of articles) {
    if (!article.approved) continue;
    const score = scoreArticle(question, article);
    if (score > bestScore) {
      best = article;
      bestScore = score;
    }
  }
  return bestScore >= MATCH_THRESHOLD && best && matchedTerms(question, best) >= MIN_MATCHED_TERMS ? best : null;
}

/** At least two different words of the question must appear in the article, so one shared word never picks it. */
export const MIN_MATCHED_TERMS = 2;

export function matchedTerms(question: string, article: KbArticle): number {
  const words = new Set([...terms(article.title), ...article.keywords.flatMap(terms), ...terms(article.body)]);
  return terms(question).filter((t) => words.has(t)).length;
}
