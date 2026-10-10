import "server-only";

import { deleteApp, initializeServerApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";
import { getAppCheck } from "firebase-admin/app-check";

import { getAdminApp } from "@/lib/auth/admin";
import { DEVELOPMENT_PROJECT_ID } from "@/lib/firebase-app-check";
import type { InterpretationPrompt } from "@/lib/insights/interpret";
import { INSIGHTS_AI_ENABLED, INSIGHTS_MODEL, INSIGHTS_REQUEST_TIMEOUT_MS, insightsGenerationConfig } from "@/lib/insights/model";

/**
 * Insights' language model: Gemini through Firebase AI Logic, called from the server with the
 * browser's limited-use App Check token, exactly as Coach's is (there is no Gemini API key). Kept
 * in its own module so Insights' model, limits and availability never move with Coach's.
 */

/** Development builds against vertsai-dev only, until production App Check is configured on purpose. */
export function insightsModelConfigured(): boolean {
  return (
    INSIGHTS_AI_ENABLED &&
    process.env.NODE_ENV === "development" &&
    process.env.VERTSAI_ENV === "development" &&
    process.env.FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID &&
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID === DEVELOPMENT_PROJECT_ID
  );
}

/**
 * A token App Check signed for this project and Vertsai's own web app. Not consumed: Firebase AI
 * Logic's replay protection must still see it fresh. Never throws, never logs it.
 */
export async function verifyInsightsAppCheck(token: string): Promise<boolean> {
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

/** One generation. Resolves to the provider's response; throws its error untouched, unlogged. */
export async function dispatchInsightsPrompt(prompt: InterpretationPrompt, appCheckToken: string): Promise<unknown> {
  const app = initializeServerApp(webConfig(), { appCheckToken });
  try {
    const model = getGenerativeModel(
      getAI(app, { backend: new GoogleAIBackend() }),
      { model: INSIGHTS_MODEL, systemInstruction: prompt.system, generationConfig: insightsGenerationConfig() },
      { timeout: INSIGHTS_REQUEST_TIMEOUT_MS },
    );
    const result = await model.generateContent({ contents: [{ role: "user", parts: [{ text: prompt.user }] }] });
    return result.response;
  } finally {
    await deleteApp(app).catch(() => {});
  }
}
