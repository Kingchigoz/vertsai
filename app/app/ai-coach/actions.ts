"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import {
  SETUP_STAGES,
  firstIncompleteStage,
  profileAnswered,
  readCoachId,
  readStage,
  validateStage,
  type StageErrors,
} from "@/lib/coach";
import {
  chooseCoach as storeCoach,
  completeCoachProfile,
  getCoachProfile,
  saveCoachProfile,
} from "@/lib/firestore/coach";

/**
 * Coach setup mutations.
 *
 * Each is a public POST endpoint, so each establishes the trader itself from the verified
 * session cookie (no action takes a uid) and checks every field against the catalogue in
 * lib/coach before anything is written. What a hand-written request can do is exactly what
 * the screens can: pick one of the two coaches and answer the questions with the listed
 * options.
 */
async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fai-coach");
  return user.uid;
}

export interface StageFormState {
  errors: StageErrors;
  /** Shown beside the action when the save itself failed; the answers stay on screen. */
  failed?: string;
}

const SAVE_FAILED = "That didn't save. Your answers are still here, so try again.";

/** Choosing, or changing, the coach. Setup continues to You; a change from the brief returns to it. */
export async function chooseCoachAction(_state: StageFormState, formData: FormData): Promise<StageFormState> {
  const uid = await requireUid();
  const coachId = readCoachId(formData.get("coach"));
  if (!coachId) return { errors: {}, failed: "Choose a coach to continue." };

  const profile = await getCoachProfile(uid);
  try {
    await storeCoach(uid, coachId);
  } catch (error) {
    console.error("[coach] could not save the chosen coach", error);
    return { errors: {}, failed: SAVE_FAILED };
  }
  revalidatePath("/app/ai-coach", "layout");
  if (profileAnswered(profile)) redirect("/app/ai-coach/brief");
  redirect(`/app/ai-coach/setup?stage=${firstIncompleteStage(profile) ?? "you"}`);
}

/**
 * One setup stage. Moves on to the next unanswered stage, or to the brief once every stage
 * is answered. Editing a confirmed brief always returns to it.
 */
export async function saveStageAction(_state: StageFormState, formData: FormData): Promise<StageFormState> {
  const uid = await requireUid();
  const stage = readStage(formData.get("stage"));
  if (!stage) return { errors: {}, failed: SAVE_FAILED };

  const result = validateStage(stage, {
    preferredName: formData.get("preferredName"),
    experience: formData.get("experience"),
    goal: formData.get("goal"),
    focus: formData.getAll("focus"),
    style: formData.get("style"),
    rhythm: formData.get("rhythm"),
    note: formData.get("note") ?? "",
  });
  if (!result.ok) return { errors: result.errors };

  const before = await getCoachProfile(uid);
  /* Setup starts with a coach; a stage posted without one goes back to choosing. */
  if (!before.coachId) redirect("/app/ai-coach/choose");

  try {
    await saveCoachProfile(uid, result.values);
  } catch (error) {
    console.error(`[coach] could not save the ${stage} stage`, error);
    return { errors: {}, failed: SAVE_FAILED };
  }
  revalidatePath("/app/ai-coach", "layout");

  if (profileAnswered(before)) redirect("/app/ai-coach/brief");
  const after = { ...before, ...result.values };
  const next = firstIncompleteStage(after);
  if (next) {
    /* Never skip a stage the trader has not seen: the next one in order, unless it is answered. */
    const order = SETUP_STAGES.map((s) => s.id);
    const following = order[order.indexOf(stage) + 1];
    redirect(`/app/ai-coach/setup?stage=${following && order.indexOf(following) <= order.indexOf(next) ? following : next}`);
  }
  redirect("/app/ai-coach/brief");
}

/** Confirming the brief: the coach is set up. */
export async function confirmBriefAction(): Promise<void> {
  const uid = await requireUid();
  const profile = await getCoachProfile(uid);
  if (!profile.coachId) redirect("/app/ai-coach/choose");
  if (!profileAnswered(profile)) redirect(`/app/ai-coach/setup?stage=${firstIncompleteStage(profile) ?? "you"}`);

  await completeCoachProfile(uid, profile);
  revalidatePath("/app/ai-coach", "layout");
  redirect("/app/ai-coach");
}
