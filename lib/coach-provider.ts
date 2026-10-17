import "server-only";

import { deleteApp, initializeServerApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";
import { getAppCheck } from "firebase-admin/app-check";

import { getAdminApp } from "@/lib/auth/admin";
import { coachRequest, type CoachPrompt } from "@/lib/coach-ai";
import { COACH_MODEL, COACH_REPLIES_ENABLED, COACH_REQUEST_TIMEOUT_MS } from "@/lib/coach-model";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";
import { PRODUCTION_PROJECT_ID } from "@/lib/environment";

/**
 * The coach's language model: Gemini, through Firebase AI Logic, called from the server.
 *
 * There is no Gemini API key. Firebase AI Logic calls the Gemini Developer API for the
 * project, and enforces App Check: the browser mints a limited-use App Check token, the
 * server verifies it (verifyCoachAppCheck), and the request is made from a per-request
 * FirebaseServerApp that carries it. The model and its settings come from lib/coach-model.
 *
 * There is no fallback text. When the model is not available, or fails, the trader is told
 * plainly and nothing is written in the coach's name.
 */
export const DAILY_REPLY_LIMIT = 30; /* King, COACH-CAP-001: everyone, paid included */

/**
 * Whether Coach may reach the model here: enabled in lib/coach-model, with matching
 * development or production configuration. Production also needs its App Check site key.
 * This gate never replaces per-request session and App Check token verification.
 */
export function coachModelConfigured(): boolean {
  if (!COACH_REPLIES_ENABLED) return false;

  if (process.env.NODE_ENV === "production") {
    return (
      process.env.VERTSAI_ENV === "production" &&
      (process.env.NEXT_PUBLIC_VERTSAI_ENV ?? "production") === "production" &&
      process.env.FIREBASE_PROJECT_ID === PRODUCTION_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === PRODUCTION_PROJECT_ID &&
      Boolean(process.env.NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY?.trim())
    );
  }

  return (
    process.env.NODE_ENV === "development" &&
    process.env.VERTSAI_ENV === "development" &&
    process.env.FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID
  );
}

/**
 * A token App Check signed, for this project and this web app.
 *
 * The Admin SDK checks the signature, expiry and issuer, and that the audience is the project
 * its credentials belong to. This also requires, explicitly, that the audience names the
 * configured project and that the token was issued to Vertsai's own web app, so a token minted
 * for any other app or project is refused. Not consumed: Firebase AI Logic's own replay
 * protection must still see it fresh when the request is made. Never throws, never logs it.
 */
export async function verifyCoachAppCheck(token: string): Promise<boolean> {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const appId = process.env.NEXT_PUBLIC_FIREBASE_APP_ID;
  if (!projectId || !appId) return false;
  try {
    const verified = await getAppCheck(getAdminApp()).verifyToken(token);
    return verified.appId === appId && verified.token.app_id === appId && Array.isArray(verified.token.aud) && verified.token.aud.includes(`projects/${projectId}`);
  } catch {
    return false;
  }
}

function webConfig() {
  return {
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  };
}

/**
 * One generation. Resolves to the provider's response and throws the provider's error
 * untouched: lib/coach-errors decides what it means, and nothing here logs it.
 */
export async function dispatchCoachPrompt(prompt: CoachPrompt, appCheckToken: string): Promise<unknown> {
  const app = initializeServerApp(webConfig(), { appCheckToken });
  try {
    const { systemInstruction, generationConfig, contents } = coachRequest(prompt);
    const model = getGenerativeModel(getAI(app, { backend: new GoogleAIBackend() }), { model: COACH_MODEL, systemInstruction, generationConfig }, { timeout: COACH_REQUEST_TIMEOUT_MS });
    const result = await model.generateContent({ contents });
    return result.response;
  } finally {
    await deleteApp(app).catch(() => {});
  }
}
