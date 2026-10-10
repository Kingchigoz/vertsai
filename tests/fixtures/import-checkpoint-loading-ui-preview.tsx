import type { ReactNode } from "react";
import type { Theme } from "@/lib/theme";

/** Isolated controls around the actual indexed loading composition; no product JSX is copied. */
export default function LoadingSupplement({ scenario, theme, children }: { scenario: string; theme: Theme; children: ReactNode }) {
  return (
    <main data-environment="depth" data-theme={theme} className="bg-bg text-text min-h-screen">
      <nav aria-label="Isolated loading scenarios" className="border-line flex flex-wrap gap-x-4 gap-y-2 border-b px-5 py-3 text-sm">
        {["owned", "none", "unknown", "malformed", "foreign", "missing-session", "no-theme"].map((value) => (
          <a key={value} href={`/?case=${value}&theme=${theme}`} aria-current={scenario === value ? "page" : undefined}>{value}</a>
        ))}
        <a href={`/?case=${scenario}&theme=${theme === "dark" ? "light" : "dark"}`}>Switch theme</a>
      </nav>
      <div className="mx-auto max-w-[100rem] px-5 py-3 text-xs" role="note">Isolated loading fixture · {scenario} · {theme}</div>
      {children}
    </main>
  );
}
