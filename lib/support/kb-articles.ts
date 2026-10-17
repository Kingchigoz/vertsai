/**
 * SUP-001: the approved knowledge base Sophia answers from.
 *
 * EMPTY ON PURPOSE. No approved support content exists in the repository, and none is invented
 * here. Each article Ava approves is added below in this shape (lib/support/kb validates it):
 *
 *   { id: "reset-password", version: 1, title: "...", body: "...", keywords: ["..."],
 *     approved: true, approvedBy: "Ava", approvedAt: "2026-10-18" }
 *
 * Until then Sophia says she has no approved answer and offers "Talk to a person".
 */
export const APPROVED_ARTICLES: readonly unknown[] = [];
