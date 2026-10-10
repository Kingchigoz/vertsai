"use client";

import { useState } from "react";

import { seedInsightsQa, seedInsightsQaSecond, type SeedResult } from "./seed-action";

export function InsightsQaPanel() {
  const [output, setOutput] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto max-w-2xl space-y-4 p-8 text-sm">
      <h1 className="text-lg font-semibold">Insights QA (synthetic, dev only)</h1>
      {[
        { label: "Create synthetic Insights QA account and trades", run: seedInsightsQa },
        { label: "Create the second synthetic account (CAD), for All accounts", run: seedInsightsQaSecond },
      ].map(({ label, run }: { label: string; run: () => Promise<SeedResult> }) => (
        <button
          key={label}
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setOutput(JSON.stringify(await run(), null, 2));
            } catch (error) {
              setOutput(error instanceof Error ? error.message : String(error));
            } finally {
              setBusy(false);
            }
          }}
          className="mr-2 rounded border px-3 py-1.5"
        >
          {busy ? "Creating…" : label}
        </button>
      ))}
      <pre data-output className="whitespace-pre-wrap rounded border p-3 text-xs">{output}</pre>
    </main>
  );
}
