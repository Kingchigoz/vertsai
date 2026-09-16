"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getSessionUser } from "@/lib/auth/session";
import {
  DevelopmentConflictError,
  DevelopmentMissingError,
  MalformedDevelopmentError,
  closeDevelopment,
  declareDevelopment,
  renameDevelopment,
} from "@/lib/firestore/development";
import { validateDevelopmentDraft } from "@/lib/trading/development";
import {
  measureFromForm,
  type DevelopmentFormState,
} from "@/lib/trading/development-presentation";

/**
 * Development mutations.
 *
 * A Server Action is a public POST endpoint against the page that declares it. Next checks
 * the request origin and encrypts the action id, but the body is whatever the caller chose
 * to send — so every function here begins the same way: identity comes from getSessionUser(),
 * the verified HTTP-only session cookie, and no function accepts a uid.
 *
 * That uid is then the only thing the repository is given. A Development id in a body is
 * re-resolved beneath it, so an id belonging to another trader simply does not resolve and
 * the mutation stops. The same model Accounts, Trades and Playbook use.
 *
 * ─── Nothing here decides what counts ──────────────────────────────────────────────
 *
 * Phase 5A owns the measure, the scope, the boundary and the baseline. These functions
 * translate a form into a draft and translate a refusal into words; they never compute a
 * figure, never choose a boundary, and never write a field the repository did not ask for.
 */
async function requireUid(): Promise<string> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=%2Fapp%2Fdevelopment");
  return user.uid;
}

function text(formData: FormData, key: string): string {
  const raw = formData.get(key);
  return typeof raw === "string" ? raw : "";
}

function revision(formData: FormData): number {
  const raw = Number(text(formData, "revision"));
  return Number.isSafeInteger(raw) ? raw : 0;
}

/**
 * Begins a Development.
 *
 * ─── Why the scope is assembled here and validated there ───────────────────────────
 *
 * The form offers two radio buttons and a select, which is three fields describing one
 * decision. Assembling them into the shape the domain speaks is presentation work. Deciding
 * whether the result is admissible — whether that account exists, whether that measure is
 * one Vertsai can honestly count — is not, and is left where it was already settled.
 */
export async function createDevelopmentAction(
  _previous: DevelopmentFormState,
  formData: FormData,
): Promise<DevelopmentFormState> {
  const uid = await requireUid();

  const where = text(formData, "where");
  const scope =
    where === "account"
      ? { kind: "account", accountId: text(formData, "accountId") }
      : { kind: "all" };

  /*
   * Two fields describing one answer: which review question to follow, and — for the one
   * that has a vocabulary — which word from it. Assembling them is presentation work;
   * deciding whether the result is a measure Vertsai will honestly count is not, and is
   * left where it was already settled.
   */
  const checked = validateDevelopmentDraft({
    title: text(formData, "title"),
    measure: measureFromForm(text(formData, "watching"), text(formData, "factor")),
    scope,
  });

  if (!checked.ok) {
    /*
     * One message, on the field it is about. The domain returns a single reason because a
     * form with one text field and two choices cannot usefully fail in three ways at once.
     */
    const field = /account|scope/i.test(checked.message)
      ? "scope"
      : /measure/i.test(checked.message)
        ? "measure"
        : "title";
    return { errors: { [field]: checked.message }, message: null };
  }

  try {
    await declareDevelopment(uid, checked.draft);
  } catch (error) {
    /*
     * Losing the single slot is not an error to show a trader. They already have a
     * Development, and the page they are being sent to is the one that shows it.
     */
    if (error instanceof DevelopmentConflictError) {
      revalidatePath("/app/development");
      redirect("/app/development");
    }
    if (error instanceof MalformedDevelopmentError) {
      return {
        errors: { scope: "Vertsai cannot measure that. Choose an account you trade in." },
        message: null,
      };
    }
    throw error;
  }

  revalidatePath("/app/development");
  revalidatePath("/app");
  redirect("/app/development?started=1");
}

/** Rewords an active Development. The only edit, because it is the only field not counted against. */
export async function renameDevelopmentAction(
  _previous: DevelopmentFormState,
  formData: FormData,
): Promise<DevelopmentFormState> {
  const uid = await requireUid();
  const id = text(formData, "id");

  try {
    await renameDevelopment(uid, id, text(formData, "title"), revision(formData));
  } catch (error) {
    if (error instanceof DevelopmentConflictError) {
      return {
        errors: {},
        message: "This changed since you opened it. Reload before saving.",
        conflict: true,
      };
    }
    if (error instanceof DevelopmentMissingError) {
      revalidatePath("/app/development");
      redirect("/app/development");
    }
    if (error instanceof MalformedDevelopmentError) {
      return { errors: { title: "Say what you are working on, in under 120 characters." }, message: null };
    }
    throw error;
  }

  revalidatePath("/app/development");
  revalidatePath("/app");
  redirect("/app/development?reworded=1");
}

/** Ends a Development. Completed and retired are both ordinary; neither is a failure. */
export async function closeDevelopmentAction(
  _previous: DevelopmentFormState,
  formData: FormData,
): Promise<DevelopmentFormState> {
  const uid = await requireUid();
  const id = text(formData, "id");
  const ending = text(formData, "ending");

  if (ending !== "completed" && ending !== "retired") {
    return { errors: {}, message: "Choose how this ended." };
  }

  try {
    await closeDevelopment(uid, id, {
      state: ending,
      closingNote: text(formData, "closingNote"),
      expectedRevision: revision(formData),
    });
  } catch (error) {
    if (error instanceof DevelopmentConflictError) {
      return {
        errors: {},
        message: "This changed since you opened it. Reload before ending it.",
        conflict: true,
      };
    }
    if (error instanceof DevelopmentMissingError) {
      revalidatePath("/app/development");
      redirect("/app/development");
    }
    if (error instanceof MalformedDevelopmentError) {
      return { errors: {}, message: "Keep the note under 1000 characters." };
    }
    throw error;
  }

  revalidatePath("/app/development");
  revalidatePath("/app");
  redirect("/app/development?ended=1");
}
