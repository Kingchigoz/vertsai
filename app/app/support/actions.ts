"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { getAdminDb } from "@/lib/firestore/admin";
import { privacyOfficer } from "@/lib/support/admin-config";
import { sophiaRephraser } from "@/lib/support/provider";
import { supportContext } from "@/lib/support/firestore-store";
import { SupportIssueLimitReached, SupportNotFound, askSophia, endChat, shareTrade, talkToPerson, traderChatView, traderReopenIssue, traderReplyToIssue } from "@/lib/support/service";

/**
 * SUP-001: the trader's Sophia actions. Identity comes only from the verified session cookie; no
 * action takes a uid. They stay open after a trial ends (a locked-out trader must still reach a
 * person; tests/paid-actions). Trade sharing checks existence only; no trade fields, journals or
 * anything of Coach's are read.
 */
async function requireTrader(): Promise<{ uid: string; email: string | null }> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fsupport");
  return { uid: user.uid, email: user.email };
}

const field = (formData: FormData, name: string): string | null => {
  const value = formData.get(name);
  return typeof value === "string" && value.trim() ? value.trim() : null;
};

/** What the compact popup needs back from a question; the full page never sees it (it redirects). */
export interface SophiaPopupResult {
  chatId: string | null;
  issueId: string | null;
  limited: boolean;
  /** The trader already has the most open issues allowed; the popup says so instead of redirecting. */
  issueLimit: boolean;
}

/** One chat as the popup shows it: only this trader's own messages, serializable. */
export interface SophiaPopupChat {
  id: string;
  ended: boolean;
  issueId: string | null;
  messages: { id: string; from: "trader" | "sophia" | "team"; text: string }[];
}

export async function askSophiaAction(formData: FormData): Promise<SophiaPopupResult | void> {
  const trader = await requireTrader();
  const rephrase = await sophiaRephraser(formData.get("appCheckToken"));
  let result;
  try {
    result = await askSophia(supportContext(), trader, { chatId: field(formData, "chatId"), question: formData.get("question"), requestId: formData.get("requestId") }, { rephrase, select: rephrase?.select, privacyOfficer: privacyOfficer() });
  } catch (error) {
    if (error instanceof SupportIssueLimitReached) {
      /* The popup stays where it is and shows the limit; the full page keeps its redirect. */
      if (formData.get("surface") === "popup") return { chatId: field(formData, "chatId"), issueId: null, limited: false, issueLimit: true };
      redirect("/app/support?issueLimit=1");
    }
    throw error;
  }
  revalidatePath("/app/support");
  /* The compact popup stays where it is: same answer, same limits, no navigation. */
  if (formData.get("surface") === "popup") return { chatId: result.chatId, issueId: result.issueId, limited: result.limited, issueLimit: false };
  if (result.issueId) redirect(`/app/support/issues/${encodeURIComponent(result.issueId)}`);
  const params = new URLSearchParams();
  if (result.chatId) params.set("chat", result.chatId);
  if (result.limited) params.set("limited", "1");
  redirect(`/app/support${params.size ? `?${params}` : ""}`);
}

/** Read-only: the popup's view of one of the trader's own chats; null when it is not theirs or gone. */
export async function sophiaChatAction(chatId: string): Promise<SophiaPopupChat | null> {
  const trader = await requireTrader();
  try {
    const chat = await traderChatView(supportContext(), trader.uid, chatId);
    return { id: chat.id, ended: chat.ended, issueId: chat.issueId, messages: chat.messages.map((m) => ({ id: m.id, from: m.from, text: m.text })) };
  } catch (error) {
    if (error instanceof SupportNotFound) return null;
    throw error;
  }
}

export async function endChatAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  const chatId = field(formData, "chatId");
  if (chatId) await endChat(supportContext(), trader.uid, chatId);
  revalidatePath("/app/support");
  redirect("/app/support");
}

export async function talkToPersonAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  let issue;
  try {
    issue = await talkToPerson(
      supportContext(),
      trader,
      { chatId: field(formData, "chatId"), category: formData.get("category"), summary: formData.get("summary") },
      { privacyOfficerHolder: privacyOfficer() },
    );
  } catch (error) {
    if (error instanceof SupportIssueLimitReached) redirect("/app/support?issueLimit=1");
    throw error;
  }
  revalidatePath("/app/support");
  redirect(`/app/support/issues/${encodeURIComponent(issue.id)}?recorded=1`);
}

export async function traderReplyAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  const issueId = field(formData, "issueId");
  if (!issueId) return;
  await traderReplyToIssue(supportContext(), trader.uid, issueId, formData.get("message"));
  revalidatePath(`/app/support/issues/${issueId}`);
}

export async function traderReopenAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  const issueId = field(formData, "issueId");
  if (!issueId) return;
  await traderReopenIssue(supportContext(), trader.uid, issueId);
  revalidatePath(`/app/support/issues/${issueId}`);
}

/** Shares ONE owned trade by reference; only existence is checked, never its fields. */
export async function shareTradeAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  const issueId = field(formData, "issueId");
  const chatId = field(formData, "chatId");
  await shareTrade(supportContext(), trader.uid, { issueId, chatId }, field(formData, "tradeId"), async (uid, tradeId) => {
    const snap = await getAdminDb().doc(`users/${uid}/trades/${tradeId}`).get();
    return snap.exists;
  });
  revalidatePath(issueId ? `/app/support/issues/${issueId}` : "/app/support");
}
