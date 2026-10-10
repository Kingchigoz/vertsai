"use client";

import { useState } from "react";

import { seedCoachQa, setQaBrief } from "./seed-action";

const BRIEFS = [
  ["female", "analytical"],
  ["female", "supportive"],
  ["female", "direct"],
  ["female", "challenging"],
  ["male", "analytical"],
  ["male", "supportive"],
  ["male", "direct"],
  ["male", "challenging"],
] as const;

export function CoachQaPanel() {
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(task: () => Promise<unknown>) {
    setBusy(true);
    try {
      setOutput(JSON.stringify(await task(), null, 2));
    } catch (error) {
      setOutput(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8 text-sm">
      <h1 className="text-lg font-semibold">Coach QA (synthetic, dev only)</h1>
      <button type="button" disabled={busy} onClick={() => run(seedCoachQa)} className="rounded border px-3 py-1.5">
        Create synthetic QA account and trades
      </button>
      <div className="flex flex-wrap gap-2">
        {BRIEFS.map(([coach, style]) => (
          <button key={`${coach}-${style}`} type="button" disabled={busy} onClick={() => run(() => setQaBrief(coach, style))} className="rounded border px-3 py-1.5">
            {coach === "male" ? "Theo" : "Nora"} · {style}
          </button>
        ))}
      </div>
      <pre data-output className="whitespace-pre-wrap rounded border p-3 text-xs">{output}</pre>
    </main>
  );
}
