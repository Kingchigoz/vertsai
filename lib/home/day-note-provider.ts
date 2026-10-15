import "server-only";

import { deleteApp, initializeServerApp } from "firebase/app";
import { getAI, getGenerativeModel, GoogleAIBackend } from "firebase/ai";

import type { DayNotePrompt } from "@/lib/home/day-note";
import { DAY_NOTE_MODEL, DAY_NOTE_REQUEST_TIMEOUT_MS, dayNoteGenerationConfig } from "@/lib/home/day-note-model";

/**
 * The day note's one generation: Gemini through Firebase AI Logic, called from the server with the
 * browser's limited-use App Check token, exactly as Insights' wording is (lib/insights/provider,
 * whose availability and App Check checks the action reuses). No API key.
 */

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

/** Resolves to the provider's response; throws its error untouched, unlogged. */
export async function dispatchDayNotePrompt(prompt: DayNotePrompt, appCheckToken: string): Promise<unknown> {
  const app = initializeServerApp(webConfig(), { appCheckToken });
  try {
    const model = getGenerativeModel(
      getAI(app, { backend: new GoogleAIBackend() }),
      { model: DAY_NOTE_MODEL, systemInstruction: prompt.system, generationConfig: dayNoteGenerationConfig() },
      { timeout: DAY_NOTE_REQUEST_TIMEOUT_MS },
    );
    const result = await model.generateContent({ contents: [{ role: "user", parts: [{ text: prompt.user }] }] });
    return result.response;
  } finally {
    await deleteApp(app).catch(() => {});
  }
}
