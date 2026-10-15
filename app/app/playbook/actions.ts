"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import { paidAccessRefusal } from "@/lib/billing/access";
import { markPresence } from "@/lib/presence-server";
import {
  MalformedSetupError,
  SetupConflictError,
  SetupInUseError,
  createSetup,
  deleteSetup,
  getSetup,
  listSetups,
  purgeSetupRevisions,
  setSetupFavorite,
  setSetupStatus,
  updateSetup,
} from "@/lib/firestore/setups";
import {
  abandonSetupExampleUpload,
  deleteSetupExample,
  finalizeSetupExampleUpload,
  purgeSetupExamples,
  reserveSetupExampleUpload,
  signSetupExample,
  updateSetupExample,
} from "@/lib/firestore/setup-examples";
import { ScreenshotStorageError } from "@/lib/firestore/screenshots";
import { countTradesForSetup } from "@/lib/firestore/trades";
import { describeRefusal } from "@/lib/trading/screenshots";
import {
  MAX_SETUP_NOTES,
  RULE_SECTIONS,
  detailsOf,
  distinctLabels,
  reuseLabel,
  validateSetupInput,
  type SetupDraft,
  type SetupFormState,
  type SetupInput,
} from "@/lib/trading/playbook";

/**
 * Playbook mutations.
 *
 * A Server Action is a public POST endpoint against the page that declares it. Next
 * checks the request origin against the host and encrypts the action id, but the body
 * is whatever the caller chose to send, so every function here begins the same way:
 * identity comes from getSessionUser(), the verified HTTP-only session cookie, and no
 * function accepts a uid.
 *
 * That uid is then the only thing the repository is given. A setup id in a body is
 * re-resolved beneath it, so an id belonging to another trader simply does not resolve
 * and the mutation stops — the same model Accounts and Trades use.
 *
 * Nothing here writes a Trade. Playbook records what was supposed to happen; Trades
 * records what did. Permanent deletion reads an owned aggregate only to refuse removal
 * while a Trade still references the setup.
 */
async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fplaybook");
  return user.uid;
}

function text(formData: FormData, key: string): string {
  const raw = formData.get(key);
  return typeof raw === "string" ? raw : "";
}

/** Server-generated ids only; nothing shaped otherwise is looked up at all. */
function isSafeId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(value);
}

/**
 * Reads the rule sections out of the form.
 *
 * Each section arrives as parallel id and text arrays. The id travels with the rule so
 * an edit keeps its identity — a rule whose wording changed is the same rule — and a
 * blank id marks one the trader has just added, which the repository then names.
 */
function readSetupForm(formData: FormData): SetupInput {
  const rules: SetupInput["rules"] = {};

  for (const section of RULE_SECTIONS) {
    const ids = formData.getAll(`rule.${section}.id`);
    const texts = formData.getAll(`rule.${section}.text`);

    rules[section] = texts.map((value, index) => ({
      id: typeof ids[index] === "string" ? (ids[index] as string) : "",
      text: typeof value === "string" ? value : "",
    }));
  }

  const all = (key: string) =>
    formData.getAll(key).filter((value): value is string => typeof value === "string");

  return {
    name: text(formData, "name"),
    market: text(formData, "market"),
    direction: text(formData, "direction"),
    description: text(formData, "description"),
    rules,
    details: {
      setupType: text(formData, "setupType"),
      tradingStyle: text(formData, "tradingStyle"),
      timeframes: all("timeframe"),
      bestConditions: all("bestCondition"),
      avoidWhen: all("avoidWhen"),
      notes: text(formData, "notes"),
    },
  };
}

/**
 * Files a typed type or style under the spelling the trader already uses.
 *
 * "breakout" and "Breakout" are one type, and the Playbook's filters must treat them as
 * one. The comparison is against this trader's own setups only; nobody else's
 * vocabulary is ever read.
 */
async function withKnownSpellings(uid: string, draft: SetupDraft): Promise<SetupDraft> {
  if (!draft.details) return draft;
  const setups = await listSetups(uid).catch(() => []);
  const types = distinctLabels(setups.map((setup) => detailsOf(setup).setupType));
  const styles = distinctLabels(setups.map((setup) => detailsOf(setup).tradingStyle));
  const { setupType, tradingStyle } = draft.details;
  return {
    ...draft,
    details: {
      ...draft.details,
      setupType: setupType === null ? null : reuseLabel(setupType, types),
      tradingStyle: tradingStyle === null ? null : reuseLabel(tradingStyle, styles),
    },
  };
}

function describeFailure(error: unknown): string {
  if (error instanceof ScreenshotStorageError) return error.message;
  if (error instanceof MalformedSetupError && /not found/i.test(error.message)) {
    return "That setup no longer exists.";
  }
  console.error(`[playbook] ${error instanceof Error ? error.message : "unknown error"}`);
  return "Something went wrong. Nothing was changed.";
}

/* ──────────────────────────────────────────────────────────── the setup ───── */

export async function createSetupAction(
  _previous: SetupFormState,
  formData: FormData,
): Promise<SetupFormState> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { errors: {}, message: refusal };

  const result = validateSetupInput(readSetupForm(formData));
  if (!result.ok) return { errors: result.errors, message: "Check the highlighted fields." };

  let setupId: string;
  try {
    setupId = await createSetup(uid, await withKnownSpellings(uid, result.draft));
  } catch (error) {
    return { errors: {}, message: describeFailure(error) };
  }
  /* What the Playbook's loading screen may now assume: this trader has a setup (lib/presence). */
  await markPresence(uid, { setups: true });

  revalidatePath("/app/playbook");
  /*
   * A chart chosen on the form cannot upload before the setup exists. So when one is
   * waiting, the form is told the new id, uploads the chart through the same pipeline the
   * setup page uses, and then opens the setup itself.
   */
  if (text(formData, "chartPending") === "1") {
    return { errors: {}, message: null, createdId: setupId };
  }
  redirect(`/app/playbook/${setupId}?created=1`);
}

export async function updateSetupAction(
  setupId: string,
  _previous: SetupFormState,
  formData: FormData,
): Promise<SetupFormState> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { errors: {}, message: refusal };
  if (!isSafeId(setupId)) return { errors: {}, message: "That setup no longer exists." };

  const revision = Number(text(formData, "revision"));
  if (!Number.isSafeInteger(revision) || revision < 1) {
    return { errors: {}, message: "Reload this setup before saving.", conflict: true };
  }

  const result = validateSetupInput(readSetupForm(formData));
  if (!result.ok) return { errors: result.errors, message: "Check the highlighted fields." };

  try {
    await updateSetup(uid, setupId, await withKnownSpellings(uid, result.draft), revision);
  } catch (error) {
    if (error instanceof SetupConflictError) {
      return { errors: {}, message: error.message, conflict: true };
    }
    return { errors: {}, message: describeFailure(error) };
  }

  revalidatePath("/app/playbook");
  revalidatePath(`/app/playbook/${setupId}`);
  revalidatePath("/app/trades");
  redirect(`/app/playbook/${setupId}?saved=1`);
}

/**
 * Saves a setup's notes from its own page (edited in place, approved redesign 2026-10-14).
 *
 * Everything else about the setup is written back exactly as read, through the same
 * revision check the edit form uses, so notes typed here can never overwrite an edit made
 * in another tab: that is refused with "Reload".
 */
export async function saveSetupNotesAction(
  _previous: { message: string | null; saved: boolean },
  formData: FormData,
): Promise<{ message: string | null; saved: boolean }> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { message: refusal, saved: false };
  const setupId = text(formData, "setupId");
  if (!isSafeId(setupId)) return { message: "That setup no longer exists.", saved: false };

  const setup = await getSetup(uid, setupId).catch(() => null);
  if (!setup) return { message: "That setup no longer exists.", saved: false };

  const revision = Number(text(formData, "revision"));
  if (!Number.isSafeInteger(revision) || revision < 1) {
    return { message: "Reload this setup before saving.", saved: false };
  }

  const notes = text(formData, "notes").trim();
  if (notes.length > MAX_SETUP_NOTES) {
    return { message: `Notes are at most ${MAX_SETUP_NOTES} characters.`, saved: false };
  }

  try {
    await updateSetup(
      uid,
      setupId,
      {
        name: setup.name,
        market: setup.market,
        direction: setup.direction,
        description: setup.description,
        rules: setup.rules,
        details: { ...detailsOf(setup), notes: notes === "" ? null : notes },
      },
      revision,
    );
  } catch (error) {
    if (error instanceof SetupConflictError) {
      return { message: "This setup changed somewhere else. Reload the page, then save your notes again.", saved: false };
    }
    return { message: describeFailure(error), saved: false };
  }

  revalidatePath(`/app/playbook/${setupId}`);
  revalidatePath(`/app/playbook/${setupId}/edit`);
  return { message: null, saved: true };
}

/**
 * Stars a setup, or clears it. Never moves the setup's revision; see setSetupFavorite.
 */
export async function setSetupFavoriteAction(formData: FormData): Promise<void> {
  const uid = await requireUid();
  if (await paidAccessRefusal(uid)) return;
  const setupId = text(formData, "setupId");
  if (!isSafeId(setupId)) return;

  try {
    await setSetupFavorite(uid, setupId, text(formData, "favorite") === "1");
  } catch (error) {
    console.error(`[playbook] star not saved: ${error instanceof Error ? error.message : "unknown error"}`);
    return;
  }

  revalidatePath("/app/playbook");
  revalidatePath(`/app/playbook/${setupId}`);
}

/**
 * Retires a setup, or brings it back.
 *
 * Reversible, and deliberately the ordinary way to stop trading something. Nothing is
 * destroyed — the setup remains the explanation for every trade taken with it, which is
 * why this exists as a distinct act rather than as a gentler kind of deletion.
 */
export async function setSetupStatusAction(formData: FormData): Promise<void> {
  const uid = await requireUid();
  if (await paidAccessRefusal(uid)) return;
  const setupId = text(formData, "setupId");
  const status = text(formData, "status") === "archived" ? "archived" : "active";

  if (!isSafeId(setupId)) return;
  // Resolved beneath this uid, so a foreign id is simply not found.
  if (!(await getSetup(uid, setupId).catch(() => null))) return;

  await setSetupStatus(uid, setupId, status);

  revalidatePath("/app/playbook");
  revalidatePath(`/app/playbook/${setupId}`);
  revalidatePath("/app/trades");
}

/**
 * Removes a setup permanently, and the charts that defined it.
 *
 * Not the primary way to retire one and not presented as such. The typed confirmation
 * is the same weight Accounts asks for, because this is the same kind of loss: a single
 * button is not a decision, and retyping the name is.
 *
 * The examples cascade afterwards, for the same reasons a trade's screenshots do —
 * Firestore does not remove a document's subcollections, and object storage cannot join
 * the transaction. The setup goes first so its evidence is never destroyed for a record
 * that then failed to delete.
 */
export async function deleteSetupAction(
  _previous: { message: string | null },
  formData: FormData,
): Promise<{ message: string | null }> {
  const uid = await requireUid();
  const setupId = text(formData, "setupId");
  if (!isSafeId(setupId)) return { message: "That setup no longer exists." };

  const setup = await getSetup(uid, setupId).catch(() => null);
  if (!setup) return { message: "That setup no longer exists." };

  if (text(formData, "confirmName").trim() !== setup.name.trim()) {
    return { message: "The name did not match. Type the setup name exactly to confirm." };
  }

  /*
   * Refused while trades are filed under it.
   *
   * Deleting the setup would leave those trades naming a record that no longer exists —
   * their frozen revisions live beneath it, and Firestore does not delete a document's
   * subcollections, so what would survive is a link to nothing and an orphan. Archiving
   * is what retiring a setup means, and it keeps every one of those trades intact.
   *
   * The count gives the confirmation screen an exact message. deleteSetup repeats a
   * bounded usage check inside its transaction; this preliminary count alone cannot
   * close the race with a Trade being associated at the same moment.
   */
  let usedBy: number;
  try {
    usedBy = await countTradesForSetup(uid, setupId);
  } catch {
    return { message: "Vertsai could not check which trades use this setup. Nothing was deleted." };
  }
  if (usedBy > 0) {
    return {
      message:
        usedBy === 1
          ? "One trade is filed under this setup, so deleting it would break that trade's record. Archive it instead — the setup stays, and so does the trade."
          : `${usedBy} trades are filed under this setup, so deleting it would break their records. Archive it instead — the setup stays, and so do the trades.`,
    };
  }

  try {
    await deleteSetup(uid, setupId);
    /* That may have been the last setup: not known until the Playbook reads again (lib/presence). */
    await markPresence(uid, { setups: null });
  } catch (error) {
    if (error instanceof SetupInUseError) {
      return {
        message:
          "A trade was filed under this setup before deletion completed. Nothing was deleted. Archive it instead.",
      };
    }
    return { message: describeFailure(error) };
  }

  try {
    const cleanup = await purgeSetupExamples(uid, setupId);
    if (cleanup.orphanedPrefix) {
      console.error(
        `[playbook] setup ${setupId} deleted but its example files remain at ${cleanup.orphanedPrefix}`,
      );
    }
  } catch (error) {
    console.error(
      `[playbook] example cleanup failed for deleted setup ${setupId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }

  try {
    await purgeSetupRevisions(uid, setupId);
  } catch (error) {
    console.error(
      `[playbook] revision cleanup failed for deleted setup ${setupId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }

  revalidatePath("/app/playbook");
  redirect("/app/playbook?deleted=1");
}

/* ────────────────────────────────────────────────────────────── examples ───── */

/**
 * Every page that shows a setup's screenshots: the setup, its edit form (where the gallery
 * is) and the library (where the cover is). A Server Action's revalidation refreshes the
 * page the trader is on only when that page is one of these paths.
 */
function revalidateScreenshots(setupId: string) {
  revalidatePath(`/app/playbook/${setupId}`);
  revalidatePath(`/app/playbook/${setupId}/edit`);
  revalidatePath("/app/playbook");
}

/**
 * Example actions.
 *
 * The same three-step upload a trade's screenshots use, over the same pipeline: reserve
 * a slot and a one-shot signed URL, PUT the bytes straight to Cloud Storage, then ask
 * the server to read back what actually landed and record it. The server never takes
 * the browser's word for the type, the size or the dimensions.
 */
export async function reserveExampleAction(
  setupId: string,
  input: {
    declaredType: string;
    byteSize: number;
    filename: string | null;
    classification: string;
    caption: string;
  },
): Promise<
  | { ok: true; screenshotId: string; uploadUrl: string; headers: Record<string, string> }
  | { ok: false; message: string }
> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { ok: false, message: refusal };
  if (!isSafeId(setupId)) return { ok: false, message: "That setup no longer exists." };

  try {
    const result = await reserveSetupExampleUpload(uid, setupId, input);
    return result.ok ? result : { ok: false, message: describeRefusal(result.refusal) };
  } catch (error) {
    return { ok: false, message: describeFailure(error) };
  }
}

export async function finalizeExampleAction(
  setupId: string,
  exampleId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { ok: false, message: refusal };
  if (!isSafeId(setupId)) return { ok: false, message: "That setup no longer exists." };

  try {
    const result = await finalizeSetupExampleUpload(uid, setupId, exampleId);
    if (!result.ok) return { ok: false, message: describeRefusal(result.refusal) };
  } catch (error) {
    return { ok: false, message: describeFailure(error) };
  }

  revalidateScreenshots(setupId);
  return { ok: true };
}

export async function abandonExampleAction(setupId: string, exampleId: string): Promise<void> {
  const uid = await requireUid();
  if (!isSafeId(setupId)) return;

  try {
    await abandonSetupExampleUpload(uid, setupId, exampleId);
  } catch (error) {
    console.error(
      `[playbook] abandon failed for ${exampleId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
  }
}

export async function updateExampleAction(
  setupId: string,
  exampleId: string,
  input: { classification: string; caption: string },
): Promise<{ ok: true } | { ok: false; message: string }> {
  const uid = await requireUid();
  const refusal = await paidAccessRefusal(uid);
  if (refusal) return { ok: false, message: refusal };
  if (!isSafeId(setupId)) return { ok: false, message: "That setup no longer exists." };

  try {
    const result = await updateSetupExample(uid, setupId, exampleId, input);
    if (!result.ok) return result;
  } catch (error) {
    return { ok: false, message: describeFailure(error) };
  }

  revalidateScreenshots(setupId);
  return { ok: true };
}

export async function deleteExampleAction(
  setupId: string,
  exampleId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const uid = await requireUid();
  if (!isSafeId(setupId)) return { ok: false, message: "That setup no longer exists." };

  try {
    await deleteSetupExample(uid, setupId, exampleId);
  } catch (error) {
    return { ok: false, message: describeFailure(error) };
  }

  revalidateScreenshots(setupId);
  return { ok: true };
}

/** A fresh, short-lived URL for the full-resolution chart, minted only when one is opened. */
export async function signExampleAction(
  setupId: string,
  exampleId: string,
): Promise<string | null> {
  const uid = await requireUid();
  if (!isSafeId(setupId)) return null;

  try {
    return await signSetupExample(uid, setupId, exampleId, "original");
  } catch (error) {
    console.error(
      `[playbook] could not sign example ${exampleId}: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    );
    return null;
  }
}
