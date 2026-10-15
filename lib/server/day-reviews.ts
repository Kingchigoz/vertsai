import "server-only";

import { getReview } from "@/lib/firestore/reviews";

/** Inputs are trades already read under the session owner, never caller-supplied ids. */
export async function readDayReviews(uid: string, trades: readonly { id: string }[]) {
  const reviews = new Map<string, "yes" | "partly" | "no" | null>();
  const ids = [...new Set(trades.map((trade) => trade.id))];
  // Keep Firestore concurrency bounded without dropping a busy day's later trades.
  for (let start = 0; start < ids.length; start += 50) {
    const found = await Promise.all(ids.slice(start, start + 50).map(async (id) => {
      const review = await getReview(uid, id);
      return [id, review?.adherence ?? null] as const;
    }));
    for (const [id, answer] of found) reviews.set(id, answer);
  }
  return reviews;
}
