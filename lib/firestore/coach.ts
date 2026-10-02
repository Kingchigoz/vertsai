import "server-only";

import { cache } from "react";

import { getAdminDb } from "@/lib/firestore/admin";
import {
  COACH_PROFILE_VERSION,
  readCoachProfile,
  type CoachId,
  type CoachProfile,
} from "@/lib/coach";

/**
 * What a trader has told their coach, stored beside their other preferences.
 *
 * One document per trader, beneath their own uid, written only by server code that took the
 * uid from the verified session. It holds the trader's intent and preferences and nothing
 * Vertsai already keeps elsewhere: not their account name or email, not their trades,
 * setups, Development focus or results, and not the coach's own name or artwork, which
 * belong to the catalogue in lib/coach and are looked up by the stored id.
 */
function coachDoc(uid: string) {
  return getAdminDb().collection("users").doc(uid).collection("preferences").doc("coach");
}

export async function getCoachProfile(uid: string): Promise<CoachProfile> {
  const snapshot = await coachDoc(uid).get();
  return readCoachProfile(snapshot.exists ? snapshot.data() : undefined);
}

/**
 * getCoachProfile, once per server render. The Coach workspace's layout decides whether the
 * trader has set up their coach and its page then draws them; this makes that one read.
 * Never shared between requests, so every navigation reads the stored profile afresh.
 */
export const getRequestCoachProfile = cache(getCoachProfile);

/** The fields setup writes, each already checked by validateStage or readCoachId. */
export type CoachProfilePatch = Partial<
  Pick<CoachProfile, "coachId" | "preferredName" | "experience" | "goal" | "focus" | "style" | "rhythm" | "note">
>;

const WRITABLE = ["coachId", "preferredName", "experience", "goal", "focus", "style", "rhythm", "note"] as const;

/**
 * Merges one stage's answers in. Only the known fields are written, so a caller cannot add
 * anything else to the document, and the stage's other fields are left as they were.
 */
export async function saveCoachProfile(uid: string, patch: CoachProfilePatch): Promise<void> {
  const fields: Record<string, unknown> = {};
  for (const key of WRITABLE) if (key in patch) fields[key] = patch[key] ?? null;
  await coachDoc(uid).set(
    { ...fields, version: COACH_PROFILE_VERSION, updatedAt: new Date().toISOString() },
    { merge: true },
  );
}

export async function chooseCoach(uid: string, coachId: CoachId): Promise<void> {
  await saveCoachProfile(uid, { coachId });
}

/**
 * Confirms the brief. The first confirmation is kept: editing a brief later moves
 * `updatedAt` and leaves `completedAt` saying when the trader first set their coach up.
 */
export async function completeCoachProfile(uid: string, profile: CoachProfile): Promise<void> {
  const now = new Date().toISOString();
  await coachDoc(uid).set(
    { completedAt: profile.completedAt ?? now, version: COACH_PROFILE_VERSION, updatedAt: now },
    { merge: true },
  );
}
