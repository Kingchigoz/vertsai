import "server-only";

import { deleteApp, initializeServerApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";
import { getAppCheck } from "firebase-admin/app-check";

import { getAdminApp } from "@/lib/auth/admin";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";
import { PRODUCTION_PROJECT_ID } from "@/lib/environment";

import { SOPHIA_MAX_OUTPUT_TOKENS, SOPHIA_MODEL, SOPHIA_REQUEST_TIMEOUT_MS, buildSophiaSelectionPrompt, readSophiaReply, readSophiaSelection, type SophiaPrompt, type SophiaTitle } from "./prompt.ts";

export type SophiaModelFunctions = ((prompt: SophiaPrompt) => Promise<string | null>) & {
  select: (question: string, titles: readonly SophiaTitle[]) => Promise<string | null>;
};

/**
 * Sophia's language model: Gemini through Firebase AI Logic, called from the server with the
 * browser's limited-use App Check token. The same backend the app already uses everywhere
 * (GoogleAIBackend: lib/firebase-ai.ts:25-26, and the server pattern of lib/insights/provider.ts),
 * nothing new configured. Its own module, so Sophia's model, limits and availability never move
 * with Coach's or Insights'. lib/firebase-ai's getVertsaiAI is browser-only (App Check refuses to
 * start on the server, lib/firebase-app-check.ts), which is why the server form is used here.
 *
 * Used to reword a keyword-matched approved article or select one approved title after a miss.
 * Selection never sends article bodies and a provider failure uses the fixed fallback.
 */

/**
 * The one model production is approved for: the same model Coach runs in production.
 * A change to SOPHIA_MODEL turns production off until this is
 * changed on purpose too; development is unaffected.
 */
export const SOPHIA_PRODUCTION_MODEL = "gemini-3.8-flash";

/**
 * Whether Sophia may reach the model here. Production passes the same checks Coach's gate does
 * (coachModelConfigured), written out here because support code never imports Coach's code
 * (tests/support-separation); tests/support-provider proves the two agree on every
 * configuration:
 *   - this is the production build and declares production, server and browser
 *   - both the server and the browser are configured for the production project
 *   - App Check is configured: the production reCAPTCHA Enterprise site key is set
 *   - Sophia's model is the one approved for production
 * Development: only local dev against vertsai-dev, as before. Anything else (preview, mixed
 * projects, vertsai-dev outside local dev) is off. Off never stops an answer: approved articles
 * are given in their own words and a person is always reachable (lib/support/service).
 * This gate never replaces the per-request App Check token check (verifySophiaAppCheck).
 */
export function sophiaModelConfigured(): boolean {
  if (process.env.NODE_ENV === "production") {
    return (
      process.env.VERTSAI_ENV === "production" &&
      (process.env.NEXT_PUBLIC_VERTSAI_ENV ?? "production") === "production" &&
      process.env.FIREBASE_PROJECT_ID === PRODUCTION_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === PRODUCTION_PROJECT_ID &&
      Boolean(process.env.NEXT_PUBLIC_FIREBASE_APPCHECK_SITE_KEY?.trim()) &&
      SOPHIA_MODEL === SOPHIA_PRODUCTION_MODEL
    );
  }

  return (
    process.env.NODE_ENV === "development" &&
    process.env.VERTSAI_ENV === "development" &&
    process.env.FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID
  );
}

export async function verifySophiaAppCheck(token: string): Promise<boolean> {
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

/** A rephraser for askSophia, or undefined when the model may not be used for this request. */
export async function sophiaRephraser(appCheckToken: unknown): Promise<SophiaModelFunctions | undefined> {
  if (!sophiaModelConfigured() || typeof appCheckToken !== "string" || !appCheckToken) return undefined;
  if (!(await verifySophiaAppCheck(appCheckToken))) return undefined;
  const generate = async (prompt: SophiaPrompt, maxOutputTokens: number, read: (response: unknown) => string | null) => {
    const app = initializeServerApp(webConfig(), { appCheckToken });
    try {
      const model = getGenerativeModel(
        getAI(app, { backend: new GoogleAIBackend() }),
        { model: SOPHIA_MODEL, systemInstruction: prompt.system, generationConfig: { maxOutputTokens } },
        { timeout: SOPHIA_REQUEST_TIMEOUT_MS },
      );
      const result = await model.generateContent({ contents: [{ role: "user", parts: [{ text: prompt.user }] }] });
      return read(result.response);
    } catch {
      return null;
    } finally {
      await deleteApp(app).catch(() => {});
    }
  };
  const rephrase = ((prompt: SophiaPrompt) => generate(prompt, SOPHIA_MAX_OUTPUT_TOKENS, readSophiaReply)) as SophiaModelFunctions;
  rephrase.select = (question, titles) => generate(buildSophiaSelectionPrompt(question, titles), 32, (response) => readSophiaSelection(response, titles));
  return rephrase;
}
