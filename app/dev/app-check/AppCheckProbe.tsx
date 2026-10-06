"use client";

import { useState } from "react";
import { getGenerativeModel } from "firebase/ai";
import { getLimitedUseToken, getToken } from "firebase/app-check";

import { COACH_MODEL as GEMINI_MODEL } from "@/lib/coach-model";
import { getVertsaiAI } from "@/lib/firebase-ai";
import { getFirebaseAppCheck } from "@/lib/firebase-app-check";

import { runCoachScenario, type ScenarioResult } from "./scenario-action";
import { serverGeminiProbe } from "./server-probe-action";

const TEST_PROMPT = "Reply with exactly: Vertsai Gemini connection successful.";

type Status =
  | { kind: "idle" }
  | { kind: "working" }
  | { kind: "ok"; message: string }
  | { kind: "failed"; message: string };

/**
 * Two checks, in the order the path depends on them: App Check alone, then one fixed
 * prompt through Firebase AI Logic. Never shows a token; the only thing sent to Gemini is
 * TEST_PROMPT.
 */
export function AppCheckProbe() {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  /* Each synthetic scenario is one paid generation: it runs once per page load, never again on its own. */
  const [scenarios, setScenarios] = useState<Record<number, ScenarioResult | "running">>({});

  async function scenario(n: 1 | 2 | 3) {
    if (scenarios[n]) return;
    setScenarios((s) => ({ ...s, [n]: "running" }));
    let token: string | undefined;
    try {
      token = (await getLimitedUseToken(getFirebaseAppCheck())).token;
    } catch {
      token = undefined;
    }
    const result = await runCoachScenario(n, token).catch(() => ({ ok: false, scenario: n, error: "The request did not complete (outcome unknown). Not retried." }) as ScenarioResult);
    setScenarios((s) => ({ ...s, [n]: result }));
  }

  async function run(check: () => Promise<string>) {
    setStatus({ kind: "working" });
    try {
      setStatus({ kind: "ok", message: await check() });
    } catch (error) {
      setStatus({
        kind: "failed",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  async function probeAppCheck() {
    await getToken(getFirebaseAppCheck(), true);
    return "App Check token issued. The debug token is registered.";
  }

  async function probeGemini() {
    const model = getGenerativeModel(getVertsaiAI(), { model: GEMINI_MODEL });
    const result = await model.generateContent(TEST_PROMPT);
    return `${GEMINI_MODEL} replied: ${result.response.text()}`;
  }

  /* The server-controlled path: a limited-use token minted here, spent there. */
  async function probeServerGemini() {
    const { token } = await getLimitedUseToken(getFirebaseAppCheck());
    const result = await serverGeminiProbe(token);
    if (!result.ok) throw new Error(result.error);
    const { reply, usage } = result;
    return [
      reply.ok ? `Server reply: ${reply.text}` : `Parsed as no reply: ${reply.reason}`,
      `Generation #${result.generation} on the server · ${result.modelVersion ?? GEMINI_MODEL} · finish ${result.finishReason ?? "?"} · ${result.ms} ms`,
      `Tokens: prompt ${usage.prompt ?? "?"}, output ${usage.output ?? "?"}, thinking ${usage.thoughts ?? "?"}, total ${usage.total ?? "?"}`,
    ].join("\n");
  }

  const working = status.kind === "working";

  return (
    <main className="mx-auto max-w-xl space-y-4 p-8 text-sm">
      <h1 className="text-lg font-semibold">App Check — local debug probe</h1>
      <p>
        The first run prints a debug token to the browser console. Register it for the
        vertsai-dev web app, then run this again.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => run(probeAppCheck)}
          disabled={working}
          className="rounded border px-3 py-1.5"
        >
          Request App Check token
        </button>
        <button
          type="button"
          onClick={() => run(probeGemini)}
          disabled={working}
          className="rounded border px-3 py-1.5"
        >
          Send Gemini test prompt
        </button>
        <button
          type="button"
          onClick={() => run(probeServerGemini)}
          disabled={working}
          className="rounded border px-3 py-1.5"
        >
          Send via server
        </button>
      </div>
      <section className="space-y-3 border-t pt-4">
        <h2 className="font-semibold">Synthetic Coach scenarios (one paid generation each)</h2>
        <div className="flex gap-2">
          {([1, 2, 3] as const).map((n) => (
            <button key={n} type="button" onClick={() => scenario(n)} disabled={Boolean(scenarios[n])} className="rounded border px-3 py-1.5">
              Scenario {n}
            </button>
          ))}
        </div>
        {([1, 2, 3] as const).map((n) =>
          scenarios[n] ? (
            <pre key={n} data-scenario={n} className="whitespace-pre-wrap rounded border p-3 text-xs">
              {scenarios[n] === "running" ? `Scenario ${n}: running…` : JSON.stringify(scenarios[n], null, 2)}
            </pre>
          ) : null,
        )}
      </section>
      <p role="status" className="whitespace-pre-line">
        {working && "Requesting…"}
        {status.kind === "ok" && status.message}
        {status.kind === "failed" && `Failed: ${status.message}`}
      </p>
    </main>
  );
}
