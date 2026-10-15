"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal } from "@/lib/billing/access";
import { listAccounts } from "@/lib/firestore/accounts";
import { insightProposalInput } from "@/lib/development/insight-source";
import { manualInput } from "@/lib/development/scope";
import { FocusChangedError, changeFocus, proposalFor, startFocus, type LifecycleAction } from "@/lib/development/store";
import { isSafeFocusId } from "@/lib/development/stored";
import { markPresence } from "@/lib/presence-server";

/**
 * Development's writes. Every one is the trader's explicit choice, from the verified session's
 * uid, against their own accounts. Nothing here calls a language model.
 *
 * Starting a focus never trusts the form for anything but references: the Insight is re-read from
 * the stored report, the manual choices are re-resolved, the starting point is recomputed from the
 * trades, and the result must match what the trader confirmed (`basis`) or nothing is written.
 */

export interface StartFocusState {
  error: string | null;
  /** The history changed between seeing the proposal and confirming it: show it again. */
  changed?: boolean;
  /** Another focus is current and the trader did not choose to replace it. */
  conflict?: boolean;
}

const text = (form: FormData, name: string) => {
  const v = form.get(name);
  return typeof v === "string" ? v.slice(0, 256) : "";
};

export async function startFocusAction(_state: StartFocusState, form: FormData): Promise<StartFocusState> {
  const user = await getSessionUser();
  if (!user) return { error: "Your session has ended. Sign in again to start a focus." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { error: refusal };
  const owned = await listAccounts(user.uid);

  const input =
    text(form, "source") === "insight"
      ? await insightProposalInput(user.uid, text(form, "scope"), text(form, "ref"), owned)
      : manualInput(text(form, "family"), text(form, "limit"), text(form, "account"), owned, text(form, "hour"));
  if (!input) return { error: "That focus can't be started any more. Go back to Development and choose again." };

  const replace = text(form, "replace");
  let result;
  try {
    const proposal = await proposalFor(user.uid, input, owned);
    result = await startFocus(user.uid, proposal, text(form, "basis"), isSafeFocusId(replace) ? replace : null);
  } catch (error) {
    console.error("[development] could not start a focus", error instanceof Error ? error.name : "unknown");
    return { error: "That didn't start. Nothing was changed, so try again." };
  }
  if (!result.ok) {
    if (result.reason === "changed") return { error: "Your history changed while you were reading this. Here is the proposal as it stands now.", changed: true };
    if (result.reason === "conflict") return { error: "You are already working on a focus. Choose whether to set it aside first.", conflict: true };
    return { error: "That focus can't be started right now." };
  }
  /* The next Development loading frame draws the workspace, not the first run. */
  await markPresence(user.uid, { development: true });
  revalidatePath("/app/development");
  redirect(`/app/development${result.existing ? "?already=1" : ""}`);
}

export type ChangeFocusResult = { ok: true } | { ok: false; error: string };

const ACTIONS: readonly LifecycleAction[] = ["pause", "resume", "complete", "set-aside", "keep-going", "reset-baseline"];

export async function changeFocusAction(focusId: string, revision: number, action: LifecycleAction): Promise<ChangeFocusResult> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Your session has ended. Sign in again." };
  const refusal = await paidAccessRefusal(user.uid);
  if (refusal) return { ok: false, error: refusal };
  if (!isSafeFocusId(focusId) || !Number.isSafeInteger(revision) || !ACTIONS.includes(action)) return { ok: false, error: "That can't be done." };
  try {
    await changeFocus(user.uid, focusId, revision, action, await listAccounts(user.uid));
    if (action === "complete" || action === "set-aside") await markPresence(user.uid, { development: false });
  } catch (error) {
    if (error instanceof FocusChangedError) return { ok: false, error: "This focus changed in another window. Here it is as it stands." };
    console.error("[development] could not change a focus", error instanceof Error ? error.name : "unknown");
    return { ok: false, error: "That didn't save. Nothing was changed, so try again." };
  }
  revalidatePath("/app/development");
  return { ok: true };
}
