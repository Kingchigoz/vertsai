"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { privacyOfficer } from "@/lib/support/admin-config";
import { sophiaRephraser } from "@/lib/support/provider";
import { supportContext } from "@/lib/support/firestore-store";
import { askSophia, endChat, shareTrade, talkToPerson, traderReopenIssue, traderReplyToIssue } from "@/lib/support/service";

/**
 * SUP-001: the trader's Sophia actions. Identity comes only from the verified session cookie; no
 * action takes a uid. They stay open after a trial ends (a locked-out trader must still reach a
 * person; tests/paid-actions). None reads a trade, a journal or anything of Coach's.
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

export async function askSophiaAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  const rephrase = await sophiaRephraser(formData.get("appCheckToken"));
  const result = await askSophia(supportContext(), trader, { chatId: field(formData, "chatId"), question: formData.get("question") }, { rephrase, privacyOfficer: privacyOfficer() });
  revalidatePath("/app/support");
  if (result.issueId) redirect(`/app/support/issues/${encodeURIComponent(result.issueId)}`);
  const params = new URLSearchParams();
  if (result.chatId) params.set("chat", result.chatId);
  if (result.limited) params.set("limited", "1");
  redirect(`/app/support${params.size ? `?${params}` : ""}`);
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
  const issue = await talkToPerson(
    supportContext(),
    trader,
    { chatId: field(formData, "chatId"), category: formData.get("category"), summary: formData.get("summary") },
    { privacyOfficerHolder: privacyOfficer() },
  );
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

/** Shares ONE trade, by reference, with this chat or issue. The trade itself is never read here. */
export async function shareTradeAction(formData: FormData): Promise<void> {
  const trader = await requireTrader();
  const issueId = field(formData, "issueId");
  const chatId = field(formData, "chatId");
  await shareTrade(supportContext(), trader.uid, { issueId, chatId }, field(formData, "tradeId"));
  revalidatePath(issueId ? `/app/support/issues/${issueId}` : "/app/support");
}
