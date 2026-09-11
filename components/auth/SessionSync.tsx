"use client";

import { useEffect } from "react";
import { onIdTokenChanged } from "firebase/auth";

import { getFirebaseAuth } from "@/lib/firebase";

/**
 * Keeps the HttpOnly session cookie aligned with Firebase's client state.
 *
 * The cookie is a five-day snapshot; the client ID token refreshes roughly hourly.
 * Without this they drift — a user who verifies their email, or who signs out in
 * another tab, would carry stale server-side state until the cookie expired.
 *
 * Mounted once inside the app shell. It renders nothing.
 */
export function SessionSync() {
  useEffect(() => {
    const auth = getFirebaseAuth();

    return onIdTokenChanged(auth, async (user) => {
      try {
        if (!user) {
          // Signed out elsewhere: drop the server session too.
          await fetch("/api/auth/session", { method: "DELETE" });
          return;
        }

        const idToken = await user.getIdToken();
        await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        });
      } catch {
        // A failed refresh is not fatal: the existing cookie stands until it expires,
        // and the server check will reject it when it does.
      }
    });
  }, []);

  return null;
}
