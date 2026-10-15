"use client";

import { useActionState, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, LogOut } from "lucide-react";

import { signOutEverywhereOnThisDevice } from "@/lib/auth/client";
import { checkDisplayName, DISPLAY_NAME_MAX } from "@/lib/display-name";
import { cn } from "@/lib/cn";

export interface SaveNameState {
  saved: string | null;
  message: string | null;
}

/**
 * Who is signed in, their name (editable in place), and signing out: the Account row in
 * Settings, in the approved redesign (King, 2026-10-14).
 *
 * It is still the one sign-out in the app: the same session DELETE, Firebase sign-out and
 * return to /login. The name is saved through `saveName` (a server action that checks the
 * same rules again); Coach keeps its own "what should I call you" answer.
 */
export function SidebarUser({
  name,
  email,
  saveName,
}: {
  name: string | null;
  email: string | null;
  saveName: (state: SaveNameState, formData: FormData) => Promise<SaveNameState>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  const [state, formAction, saving] = useActionState(saveName, { saved: null, message: null });
  const shown = state.saved ?? name?.trim() ?? "";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(shown);
  const check = checkDisplayName(draft);
  const error = check.ok ? null : check.message;

  /* A saved name closes the editor; a refusal from the server keeps it open with the reason. */
  useEffect(() => {
    if (!state.saved) return;
    const t = setTimeout(() => setEditing(false), 0);
    return () => clearTimeout(t);
  }, [state]);

  const label = shown || email || "Signed in";
  const initials = (shown || email || "?")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  async function handleSignOut() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      await signOutEverywhereOnThisDevice();
      router.replace("/login");
      router.refresh();
    } catch {
      setPending(false);
      setFailed(true);
    }
  }

  const cancel = () => {
    setDraft(shown);
    setEditing(false);
  };

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-64 items-center gap-4">
          <span
            aria-hidden="true"
            className="bg-surface-raised text-text grid size-14 shrink-0 place-items-center rounded-full text-[1.0625rem] font-semibold tracking-[-0.01em]"
          >
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            {editing ? (
              <form action={formAction} className="flex flex-col gap-2">
                <label className="sr-only" htmlFor="settings-name">
                  Your name
                </label>
                <input
                  id="settings-name"
                  name="name"
                  autoFocus
                  value={draft}
                  maxLength={DISPLAY_NAME_MAX + 20}
                  autoComplete="name"
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") cancel();
                  }}
                  aria-invalid={!!(error ?? state.message)}
                  aria-describedby="settings-name-note"
                  className="bg-bg border-line-strong text-text focus-visible:outline-accent aria-invalid:border-error h-11 w-full rounded-xl border px-3.5 text-[0.9375rem] focus-visible:outline-2"
                />
                <span
                  id="settings-name-note"
                  className={error || state.message ? "text-error text-[0.75rem]" : "text-faint text-[0.75rem]"}
                >
                  {error ?? state.message ?? "As you want it shown in Vertsai. Your coach uses the name you gave in Coach."}
                </span>
                <span className="flex gap-2">
                  <button
                    type="submit"
                    disabled={!!error || saving}
                    className="bg-text text-bg h-9 rounded-full px-4 text-small font-semibold disabled:opacity-40"
                  >
                    {saving ? "Saving" : "Save name"}
                  </button>
                  <button
                    type="button"
                    onClick={cancel}
                    className="border-line-strong text-text hover:bg-text/5 h-9 rounded-full border px-4 text-small font-medium transition-colors duration-150"
                  >
                    Cancel
                  </button>
                </span>
              </form>
            ) : (
              <>
                <span className="flex min-w-0 items-baseline gap-3">
                  <span className="text-text min-w-0 truncate text-[1.0625rem] font-medium" title={label}>
                    {label}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDraft(shown);
                      setEditing(true);
                    }}
                    className="text-muted hover:text-text shrink-0 text-small underline-offset-4 transition-colors duration-150 hover:underline"
                  >
                    {shown ? "Edit name" : "Add your name"}
                  </button>
                </span>
                {email ? (
                  <span className="text-muted block truncate text-small" title={email}>
                    {email}
                  </span>
                ) : null}
              </>
            )}
          </span>
        </div>

        {editing ? null : (
          <button
            type="button"
            onClick={handleSignOut}
            disabled={pending}
            aria-busy={pending}
            className={cn(
              "border-line-strong text-text hover:bg-text/5 inline-flex h-11 shrink-0 cursor-pointer items-center gap-2 rounded-full border px-5 text-small font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed",
              pending && "opacity-50",
            )}
          >
            <LogOut className="size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
            {pending ? "Signing out" : "Sign out"}
          </button>
        )}
      </div>

      {state.saved && !editing ? (
        <p role="status" className="text-accent-ink mt-3 flex items-center gap-1.5 text-small">
          <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />
          Name saved
        </p>
      ) : null}
      {failed ? (
        <p role="alert" className="text-text mt-3 text-small">
          Could not sign out. Check your connection and try again.
        </p>
      ) : null}
      <p className="text-faint mt-4 text-[0.75rem]">Signed in on this device. Signing out ends the session here.</p>
    </div>
  );
}
