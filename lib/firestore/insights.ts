import "server-only";

import { getAdminDb } from "@/lib/firestore/admin";
import { countTradesForAccount } from "@/lib/firestore/trades";
import {
  buildInsightFacts,
  insightsKey,
  isCoherentFactorSet,
  resolveTradeLimit,
  type CountedTrade,
  type InsightFacts,
  type ReviewedTrade,
} from "@/lib/trading/insights";
import {
  attributableSetup,
  isAdherence,
  isExecutionQuality,
  isReviewFactor,
  setupProvenance,
  storedSetupContext,
  type ReviewFactor,
  type StoredSetupContext,
} from "@/lib/trading/review";
import { isExactInstant } from "@/lib/trading/executions";
import { isCurrency } from "@/lib/trading/money";
import { isSetupId, isSetupRevision } from "@/lib/trading/playbook";

/**
 * Reading the evidence Insights are built from.
 *
 * ─── Scope is the path, and the trade is authoritative ─────────────────────────────
 *
 * Trades are read from users/{uid}/trades filtered to one accountId, and their reviews
 * are fetched by trade id. The review carries no account of its own on purpose: the
 * trade owns that fact, so a refiled trade takes its review's evidence with it and there
 * is no second copy to fall out of step.
 *
 * ─── Bounded, and honest about it ──────────────────────────────────────────────────
 *
 * The most recent resolveTradeLimit() trades, newest trading day first. The cap is
 * operational: no figure here is defined in terms of it, and the window is returned
 * alongside the facts so a bounded answer can say it is bounded rather than implying a
 * lifetime. The total is counted separately by a server-side aggregation, which bills
 * roughly one read per thousand index entries scanned rather than one per document.
 *
 * ─── Tolerant where the review repository is strict ────────────────────────────────
 *
 * Everything below is parsed defensively and nothing is guessed. One unreadable document
 * costs its own evidence and no more: a trade whose review cannot be parsed is counted as
 * unreviewed, and a review whose provenance cannot be established still contributes what
 * the trader said about their own execution while being attributed to no setup. That is
 * the opposite posture to getReview(), which refuses a malformed document outright — one
 * of these hands a trader back their own record, and the other summarises four hundred.
 */

export interface InsightScope {
  accountId: string;
  /** May lower the operational cap. It cannot raise it; see resolveTradeLimit. */
  maxTrades?: number;
}

/* ──────────────────────────────────────────────────────────────── the cache ───── */

/**
 * Computed answers, held in this process and keyed by exactly what produced them.
 *
 * ─── Why a key and not a clock ─────────────────────────────────────────────────────
 *
 * The key carries both of the account's mutation tokens, so a trade or a review written
 * anywhere changes it and the previous entry simply stops being addressable. Correctness
 * never depends on the age of an entry. There is no window in which a trader can review a
 * trade, open Insights and be shown a figure from before they answered — that behaviour
 * was rejected on purpose, and this is what replaces it rather than a shorter version of
 * the same bet.
 *
 * ─── What the TTL is for ───────────────────────────────────────────────────────────
 *
 * Memory, not freshness. A stale entry is unreachable the moment its key changes, so the
 * only thing left to manage is that dead entries should not accumulate in a long-lived
 * process. Both bounds below exist for that and for nothing else.
 *
 * ─── Why it lives here and not in a shared store ───────────────────────────────────
 *
 * Nothing is persisted and nothing crosses a process boundary. A cold instance recomputes
 * from Firestore, which is correct and merely costs what an uncached read costs. The
 * alternative — a durable shared cache — would mean one trader's trading record sitting
 * outside their own document tree in exchange for a saving this phase does not need.
 */
const CACHE_MAX_ENTRIES = 64;
const CACHE_TTL_MS = 10 * 60 * 1000;

const cache = new Map<string, { storedAt: number; facts: InsightFacts }>();

/**
 * Makes a computed answer unable to change after it is computed.
 *
 * One object is handed to every caller that hits the same key, so without this a caller
 * that sorted a list in place — the sort every table does — would silently reorder what
 * the next request receives, and a figure overwritten by one page would be read as
 * canonical by the next. Freezing is preferred to cloning on the way out because the
 * result genuinely is immutable: it is a record of what the evidence said at one moment,
 * and nothing downstream has any business editing it.
 */
function deepFreeze<T>(value: T): T {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const held of Object.values(value)) deepFreeze(held);
  return value;
}

function cacheGet(key: string): InsightFacts | null {
  const entry = cache.get(key);
  if (!entry) return null;

  if (Date.now() - entry.storedAt > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }

  // Re-insert so Map's insertion order is least-recently-used first.
  cache.delete(key);
  cache.set(key, entry);
  return entry.facts;
}

function cachePut(key: string, facts: InsightFacts): void {
  cache.delete(key);
  cache.set(key, { storedAt: Date.now(), facts: deepFreeze(facts) });

  while (cache.size > CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (oldest.done) break;
    cache.delete(oldest.value);
  }
}

/**
 * The cache key for one account's Insights.
 *
 * Two independent mutation domains, both already recorded on the account document: the
 * trade path bumps one and the review path bumps the other. A trader who reviews a trade
 * and opens Insights sees the answer they just gave, because the key changed.
 *
 * An account written before either token existed reads as a fixed sentinel, which is
 * stable and therefore cacheable rather than a cause of permanent misses. It is also the
 * one shape that cannot collide with a real token: a UUID is never the word "none".
 */
export async function insightsCacheKey(
  uid: string,
  accountId: string,
  maxTrades?: number,
): Promise<string> {
  const snapshot = await getAdminDb()
    .collection("users")
    .doc(uid)
    .collection("accounts")
    .doc(accountId)
    .get();

  const data = snapshot.data() ?? {};

  return insightsKey({
    uid,
    accountId,
    tradeToken: typeof data.tradeMutationToken === "string" ? data.tradeMutationToken : "none",
    reviewToken: typeof data.reviewMutationToken === "string" ? data.reviewMutationToken : "none",
    maxTrades: resolveTradeLimit(maxTrades),
  });
}

/* ─────────────────────────────────────────────────────────────── the reading ───── */

/** A stored review, read shallowly. A malformed one is skipped, never guessed at. */
interface StoredReview {
  adherence: string;
  execution: string;
  /** Null where the stored answer contradicts itself or is not a list at all. */
  factors: readonly ReviewFactor[] | null;
  context: StoredSetupContext;
  /**
   * Null where the stored value is not an exact instant.
   *
   * Provenance inference orders it against the trade's association time, which requires
   * a value that names a moment. A bare date or a wall-clock time with no offset parses
   * and names none, so it is refused here rather than resolved leniently into an answer
   * about which setup a trader was talking about.
   */
  updatedAt: string | null;
}

/**
 * A stored factor answer, or null where there is not one that can be trusted whole.
 *
 * ─── All of it, or none of it ──────────────────────────────────────────────────────
 *
 * The persisted array is one answer to one question, not a bag of independent claims. If
 * part of it cannot be read, what survives is not a smaller version of what the trader
 * said — it is an unknown fraction of it, and there is no way to tell which. Counting
 * ["hesitation", 123] as ["hesitation"] would present a damaged answer with exactly the
 * confidence of an intact one, and the count it feeds is the single number describing how
 * often that trader notices a thing about themselves.
 *
 * So an unknown element refuses the whole answer rather than being dropped from it. That
 * is stricter than the rest of this reader, and deliberately: elsewhere a malformed field
 * costs its own figure, while here a malformed element would silently corrupt a figure
 * that still looked complete.
 *
 * Refused for the same reason: a set that contradicts itself — "none" beside a named
 * factor — and a repeated id, both of which validateReviewInput() rejects when a trader
 * submits one and neither of which any write path can produce.
 *
 * An absent field is not malformed. It is a review with no factor answer at all, and it
 * contributes none rather than being read as "named nothing", which is what an empty
 * array means and is a different thing to have said.
 */
function readFactors(value: unknown): readonly ReviewFactor[] | null {
  if (!Array.isArray(value)) return null;
  if (!value.every((factor) => isReviewFactor(factor))) return null;

  const factors = value as readonly ReviewFactor[];
  return isCoherentFactorSet(factors) ? factors : null;
}

function readReview(data: FirebaseFirestore.DocumentData): StoredReview | null {
  if (!isAdherence(data.adherence) || !isExecutionQuality(data.execution)) return null;

  return {
    adherence: data.adherence,
    execution: data.execution,
    factors: readFactors(data.factors),
    context: storedSetupContext(data),
    updatedAt: isExactInstant(data.updatedAt) ? data.updatedAt : null,
  };
}

/** The trade's own link, read shallowly for provenance. */
function readSetupLink(
  data: FirebaseFirestore.DocumentData,
): { setupId: string; revision: number; associatedAt: string | null } | null {
  const setup: unknown = data.setup;
  if (typeof setup !== "object" || setup === null || Array.isArray(setup)) return null;

  const link = setup as { setupId?: unknown; revision?: unknown; associatedAt?: unknown };
  // The playbook's own rules. A link that could never have addressed a real revision is
  // not a weaker basis for inference; it is not one.
  if (!isSetupId(link.setupId) || !isSetupRevision(link.revision)) return null;

  return {
    setupId: link.setupId,
    revision: link.revision,
    // Only ever used to order two instants. Anything else cannot, so it is not offered.
    associatedAt: isExactInstant(link.associatedAt) ? link.associatedAt : null,
  };
}

/**
 * One account's evidence, bounded and scoped.
 *
 * A cache probe first — one account document, which is also where the mutation tokens
 * live, so the lookup and the invalidation check are the same read. On a miss, two more
 * reads in shape: a page of trades, then their reviews in one batched get. Reviews are
 * requested only for trades that were read, so nothing outside the window is fetched and
 * nothing outside this account can be reached.
 */
export async function readInsightFacts(
  uid: string,
  scope: InsightScope,
): Promise<InsightFacts> {
  const limit = resolveTradeLimit(scope.maxTrades);
  const key = await insightsCacheKey(uid, scope.accountId, limit);

  const cached = cacheGet(key);
  if (cached) return cached;

  const facts = await loadInsightFacts(uid, scope.accountId, limit);
  cachePut(key, facts);
  return facts;
}

async function loadInsightFacts(
  uid: string,
  accountId: string,
  limit: number,
): Promise<InsightFacts> {
  const db = getAdminDb();
  const trades = db.collection("users").doc(uid).collection("trades");

  const snapshot = await trades
    .where("accountId", "==", accountId)
    .orderBy("tradingDay", "desc")
    .limit(limit)
    .get();

  if (snapshot.empty) {
    return buildInsightFacts([], [], await countTradesForAccount(uid, accountId));
  }

  const reviewsCollection = db.collection("users").doc(uid).collection("reviews");
  const reviewDocs = await db.getAll(
    ...snapshot.docs.map((doc) => reviewsCollection.doc(doc.id)),
  );
  const reviews = new Map(
    reviewDocs
      .filter((doc) => doc.exists)
      .map((doc) => [doc.id, readReview(doc.data() ?? {})] as const),
  );

  const reviewed: ReviewedTrade[] = [];
  const counted: CountedTrade[] = [];

  for (const doc of snapshot.docs) {
    const data = doc.data();
    const tradingDay = typeof data.tradingDay === "string" ? data.tradingDay : "";
    const review = reviews.get(doc.id) ?? null;

    if (!review) {
      counted.push({ tradeId: doc.id, tradingDay });
      continue;
    }

    /*
     * What the adherence answer was about, decided by the domain rather than here. An
     * answer whose context cannot be established is still evidence about the trader — it
     * is simply not evidence about any setup, so it carries no attributable id.
     */
    const provenance = setupProvenance(review, { setup: readSetupLink(data) });

    /*
     * A trade whose stored money cannot be read is still a reviewed trade. What the
     * trader said about their own execution does not become less true because a figure
     * beside it is corrupt, and dropping the whole row would quietly understate how much
     * of their trading they have actually reviewed. The money is withheld instead, and
     * the comparison that would have used it refuses itself by name.
     */
    reviewed.push({
      tradeId: doc.id,
      accountId,
      currency: isCurrency(data.currency) ? data.currency : null,
      netPnlMinor: Number.isSafeInteger(data.netPnlMinor) ? data.netPnlMinor : null,
      tradingDay,
      adherence: review.adherence as ReviewedTrade["adherence"],
      execution: review.execution as ReviewedTrade["execution"],
      factors: review.factors,
      attributableSetupId: attributableSetup(provenance)?.setupId ?? null,
    });
  }

  return buildInsightFacts(reviewed, counted, await countTradesForAccount(uid, accountId));
}
