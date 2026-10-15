"use server";

import { revalidatePath } from "next/cache";
import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal } from "@/lib/billing/access";
import {
  JournalConflictError, JournalParentMissingError, MalformedTradeJournalError,
  getTradeJournal, saveTradeJournal,
} from "@/lib/firestore/trade-journals";
import { validateJournalSaveInput, type JournalSaveResult, type JournalLoadResult } from "@/lib/trading/trade-journal";

export async function saveJournalAction(tradeId: string, source: unknown): Promise<JournalSaveResult> {
  const user = await getSessionUser();
  if (!user) return { status: "unavailable", message: "Sign in again before saving your journal. Your draft is retained." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { status: "unavailable", message: refusal };
  const checked = validateJournalSaveInput(source);
  if (!checked.ok) return { status: "invalid", errors: checked.errors, message: "Check the journal fields." };
  try {
    const journal = await saveTradeJournal(user.uid, tradeId, source);
    revalidatePath(`/app/trades/${tradeId}`);
    return { status: "saved", journal };
  } catch (error) {
    if (error instanceof JournalConflictError) return { status: "conflict", current: error.current, message: error.message };
    if (error instanceof JournalParentMissingError) return { status: "unavailable", message: "That trade is unavailable. Your draft is retained." };
    if (error instanceof MalformedTradeJournalError) return { status: "error", message: "The journal could not be read or saved. Your draft is retained." };
    return { status: "error", message: "The journal could not be saved. Your draft is retained; try again." };
  }
}

export async function loadJournalAction(tradeId: string): Promise<JournalLoadResult> {
  const user = await getSessionUser();
  if (!user) return { status: "unavailable", message: "Sign in again to read this journal." };
  try {
    return { status: "loaded", journal: await getTradeJournal(user.uid, tradeId) };
  } catch (error) {
    if (error instanceof JournalParentMissingError) return { status: "unavailable", message: "That trade is unavailable." };
    return { status: "error", message: "The journal could not be read. Try again." };
  }
}
