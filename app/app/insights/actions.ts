"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth/session";
import { getBillingAccess } from "@/lib/billing/access";
import { getAdminDb } from "@/lib/firestore/admin";
import { listAccounts } from "@/lib/firestore/accounts";
import { buildInterpretationPrompt, readInterpretation } from "@/lib/insights/interpret";
import { INSIGHTS_LEASE_MS, INSIGHTS_MODEL } from "@/lib/insights/model";
import { dispatchInsightsPrompt, insightsModelConfigured, verifyInsightsAppCheck } from "@/lib/insights/provider";
import { decideWording } from "@/lib/insights/reservation";
import { resolveInsightScope } from "@/lib/insights/scope";
import { readStoredInsights } from "@/lib/insights/stored";
import { SETTLE_MS, insightsDoc, tradesFingerprint } from "@/lib/insights/store";
import { insightsUsageDoc as usageDoc } from "@/lib/insights/usage";
import type { InsightSummary, InsightWording, InsightsInterpretation } from "@/lib/insights/types";

/**
 * Wording for the Insights a trader is looking at: the only path in Insights that can reach the
 * language model.
 *
 * Called by the Insights page once, for a report that has findings and no wording yet. Everything
 * that decides whether a generation happens is checked here, on the server, against the stored
 * report: the trader from the verified session, the scope against their own accounts, the report
 * version the page was drawn from, a history still being written (an import in progress), an
 * existing wording, a lease held by another request, a
 * failed attempt (never retried on its own), the daily allowance, and App Check. Only then is a
 * single generation reserved in a transaction, sent, checked item by item (lib/insights/interpret)
 * and stored, so the same history is never worded twice. The same generation carries "What
 * Vertsai sees" when there are two or more findings: one request, one reservation, one lease and
 * one count against the allowance for both.
 */

export type WordingResult =
  | { ok: true; items: Record<string, InsightWording>; summary: InsightSummary | null; generated: boolean }
  | { ok: false; reason: "unavailable" | "stale" | "nothing" | "in-progress" | "failed" | "limit" | "unverified" | "settling" };

const note = (outcome: string) => console.info(`[insights] wording: ${outcome}`);

export async function wordInsightsAction(account: string, datasetVersion: string, appCheckToken?: string): Promise<WordingResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, reason: "unavailable" };
  /* No AI for a trader whose trial or subscription has ended (lib/billing; open while billing is off). */
  if (!(await getBillingAccess(user.uid)).hasPaidAccess) return { ok: false, reason: "unavailable" };
  if (typeof account !== "string" || typeof datasetVersion !== "string" || datasetVersion.length > 64) return { ok: false, reason: "stale" };
  if (!insightsModelConfigured()) return { ok: false, reason: "unavailable" };

  const scope = resolveInsightScope(account, await listAccounts(user.uid));
  if (!scope) return { ok: false, reason: "nothing" };
  const doc = insightsDoc(user.uid, scope);

  /* Cheap answers first, before any token is looked at. */
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const first = decideWording(readStoredInsights((await doc.get()).data()), datasetVersion, 0, now);
  if (first.kind === "cached") return { ok: true, items: first.items, summary: first.summary, generated: false };
  if (first.kind !== "reserve") return { ok: false, reason: first.kind };

  /* A history still being written (an import in progress) is worded once it settles, not per partial version. */
  const latest = (await tradesFingerprint(user.uid)).latest;
  if (latest && now.getTime() - Date.parse(latest) < SETTLE_MS) return { ok: false, reason: "settling" };

  if (typeof appCheckToken !== "string" || !appCheckToken || !(await verifyInsightsAppCheck(appCheckToken))) {
    note("refused, App Check not verified");
    return { ok: false, reason: "unverified" };
  }

  const attempt = randomUUID();
  const reserved = await getAdminDb().runTransaction(async (tx) => {
    const [snapshot, usage] = await Promise.all([tx.get(doc), tx.get(usageDoc(user.uid, day))]);
    const stored = readStoredInsights(snapshot.data());
    const used = typeof usage.get("count") === "number" ? (usage.get("count") as number) : 0;
    const decision = decideWording(stored, datasetVersion, used, now);
    if (decision.kind !== "reserve") return { decision, stored };
    const pending: InsightsInterpretation = { version: decision.version, status: "pending", items: {}, model: INSIGHTS_MODEL, at: now.toISOString(), leaseUntil: new Date(now.getTime() + INSIGHTS_LEASE_MS).toISOString(), attempt };
    tx.update(doc, { interpretation: pending });
    tx.set(usageDoc(user.uid, day), { count: used + 1, updatedAt: now.toISOString() }, { merge: true });
    return { decision, stored };
  });
  if (reserved.decision.kind === "cached") return { ok: true, items: reserved.decision.items, summary: reserved.decision.summary, generated: false };
  if (reserved.decision.kind !== "reserve" || !reserved.stored) return { ok: false, reason: reserved.decision.kind === "reserve" ? "stale" : reserved.decision.kind };
  const version = reserved.decision.version;
  const report = reserved.stored.report;

  let items: Record<string, InsightWording> | null = null;
  let summary: InsightSummary | null = null;
  const prompt = buildInterpretationPrompt(report);
  if (prompt) {
    try {
      const read = readInterpretation(await dispatchInsightsPrompt(prompt, appCheckToken), report, prompt);
      if (read) {
        items = read.items;
        summary = read.summary;
        note(`generated: ${Object.keys(read.items).length} kept, ${read.refused} refused, summary ${prompt.summary ? (read.summary ? "kept" : "refused") : "not asked"}`);
      } else {
        note("generated, unreadable");
      }
    } catch (error) {
      console.error("[insights] wording failed", error instanceof Error ? error.name : "unknown");
    }
  }

  /* Settled only by the request that reserved it, and only for the report it was reserved for. */
  await getAdminDb().runTransaction(async (tx) => {
    const current = readStoredInsights((await tx.get(doc)).data());
    if (!current || current.report.datasetVersion !== datasetVersion || current.interpretation?.attempt !== attempt || current.interpretation.version !== version) return;
    const settled: InsightsInterpretation = { version, status: items ? "ready" : "failed", items: items ?? {}, summary, model: INSIGHTS_MODEL, at: new Date().toISOString() };
    tx.update(doc, { interpretation: settled });
  });
  if (items) revalidatePath("/app/insights");
  return items ? { ok: true, items, summary, generated: true } : { ok: false, reason: "failed" };
}
