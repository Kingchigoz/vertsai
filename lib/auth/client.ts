import {
  GoogleAuthProvider,
  getRedirectResult,
  createUserWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  updateProfile,
  type UserCredential,
} from "firebase/auth";

import { getFirebaseAuth } from "@/lib/firebase";

/**
 * Client-side authentication.
 *
 * Every path ends the same way: hand the fresh ID token to the server, which verifies
 * it and sets an HttpOnly session cookie. The browser never stores anything we rely on
 * for access control.
 */

/** Exchange the current ID token for a server session cookie. */
async function establishSession(credential: UserCredential): Promise<void> {
  const idToken = await credential.user.getIdToken(true);

  const response = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });

  if (!response.ok) {
    // Leave no half-signed-in state: the browser thinks it is authenticated but the
    // server has no session, and every /app request would bounce to /login.
    await signOut(getFirebaseAuth());
    throw new Error("SESSION_FAILED");
  }
}

export async function signUpWithEmail(
  name: string,
  email: string,
  password: string,
): Promise<void> {
  const auth = getFirebaseAuth();
  const credential = await createUserWithEmailAndPassword(auth, email, password);

  await updateProfile(credential.user, { displayName: name.trim() });

  // Verification is sent but never enforced — access is not gated on it in this
  // milestone. The state is preserved in the session claims for later.
  void sendEmailVerification(credential.user).catch(() => {
    // A failed verification email must not fail the signup.
  });

  await establishSession(credential);
}

export async function signInWithEmail(
  email: string,
  password: string,
): Promise<void> {
  const credential = await signInWithEmailAndPassword(
    getFirebaseAuth(),
    email,
    password,
  );
  await establishSession(credential);
}

/**
 * Google. Identical for new and returning users — Firebase creates the account on
 * first sign-in. Popup is the better experience; blocked popups fall back to a
 * full-page redirect.
 */
export async function signInWithGoogle(onCredential: () => void): Promise<void> {
  const auth = getFirebaseAuth();
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });

  try {
    const credential = await signInWithPopup(auth, provider);
    onCredential();
    await establishSession(credential);
  } catch (error) {
    const code = (error as { code?: string }).code ?? "";
    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      await signInWithRedirect(auth, provider);
      return;
    }
    throw error;
  }
}

// Share the entire return exchange across Strict Mode effect replays/remounts.
// Once consumed, later auth-page visits in this document must not replay a login.
// A new full-page Google redirect starts a new document (and a fresh check).
let redirectCompletion: Promise<boolean> | undefined;

export function completeGoogleRedirect(): Promise<boolean> {
  redirectCompletion ??= (async () => {
    const credential = await getRedirectResult(getFirebaseAuth());
    if (!credential) return false;
    await establishSession(credential);
    return true;
  })().finally(() => {
    redirectCompletion = Promise.resolve(false);
  });
  return redirectCompletion;
}

/** Normal sign-out: this device only. Other devices stay signed in. */
export async function signOutEverywhereOnThisDevice(): Promise<void> {
  await fetch("/api/auth/session", { method: "DELETE" });
  await signOut(getFirebaseAuth());
}

/**
 * Firebase error codes are for us, not for traders. Sign-in failures collapse into a
 * single message on purpose: distinguishing "no such user" from "wrong password" turns
 * the form into a way of discovering who has an account here.
 */
/**
 * Ask Firebase to email a password reset link. Firebase sends the email from its own
 * template (Authentication > Templates in the Firebase console) and hosts the page where
 * the new password is chosen.
 *
 * An unknown address resolves the same as a known one, so this cannot be used to find
 * out who has an account; only a malformed address, rate limiting or a network failure
 * reaches the caller.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  try {
    await sendPasswordResetEmail(getFirebaseAuth(), email);
  } catch (error) {
    if ((error as { code?: string })?.code === "auth/user-not-found") return;
    throw error;
  }
}

/** Messages for the password reset request, which has its own few failures. */
export function toResetMessage(error: unknown): string {
  switch ((error as { code?: string })?.code ?? "") {
    case "auth/invalid-email":
    case "auth/missing-email":
      return "Enter the email address you sign in with.";
    case "auth/too-many-requests":
      return "Too many requests. Wait a few minutes and try again.";
    case "auth/network-request-failed":
      return "Network problem. Check your connection and try again.";
    default:
      return "We could not send a reset link just now. Please try again.";
  }
}

export function toAuthMessage(error: unknown): string {
  const code = (error as { code?: string })?.code ?? "";
  const message = (error as { message?: string })?.message ?? "";

  if (message === "SESSION_FAILED") {
    return "We signed you in but could not start a secure session. Please try again.";
  }

  switch (code) {
    case "auth/invalid-credential":
    case "auth/invalid-email":
    case "auth/user-not-found":
    case "auth/wrong-password":
      return "That email and password do not match an account.";
    case "auth/email-already-in-use":
      return "An account already exists with that email. Try logging in instead.";
    case "auth/weak-password":
      return "Choose a password of at least 8 characters.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a moment and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Google sign-in was cancelled.";
    case "auth/account-exists-with-different-credential":
      return "An account with that email already exists using a different sign-in method.";
    case "auth/network-request-failed":
      return "Network problem. Check your connection and try again.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/unauthorized-domain":
      return "Sign-in is not permitted from this domain.";
    default:
      return "Something went wrong signing you in. Please try again.";
  }
}
