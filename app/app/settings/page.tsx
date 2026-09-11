import { Bell, Globe2, SlidersHorizontal } from "lucide-react";

import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = { title: "Settings" };

/**
 * Settings index.
 *
 * Accounts used to live here and no longer does. An account is not a preference — it is
 * the thing every trade belongs to, and burying it behind a settings menu asked a trader
 * to know where to look before they could record anything. It is a first-class section
 * in the rail now, at /app/accounts, and there is deliberately no copy of it here.
 *
 * What is left is what Settings should actually hold. None of it is built yet, and each
 * row says so rather than being hidden, so the page describes what it will become.
 */
const SETTINGS = [
  {
    icon: Globe2,
    title: "Timezone and trading day",
    body: "Which day a trade belongs to, and when your session starts and ends. Not built yet.",
  },
  {
    icon: SlidersHorizontal,
    title: "Trading preferences",
    body: "Default market, default account, and playbook defaults for new setups. Not built yet.",
  },
  {
    icon: Bell,
    title: "How much Vertsai asks",
    body: "How often reflections are prompted, and how insistent the coach is. Not built yet.",
  },
];

export default function SettingsPage() {
  return (
    <div className="mx-auto w-full max-w-3xl">
      <header className="pt-12 pb-10 lg:pt-14">
        <SectionLabel as="p">Settings</SectionLabel>
        <h1 className="mt-5 text-[clamp(1.75rem,3.2vw,2.5rem)] leading-[1.05] font-semibold tracking-[-0.03em]">
          Settings
        </h1>
        <p className="text-muted mt-4 max-w-xl text-small">
          Preferences only. Your trading accounts live in{" "}
          <span className="text-text">Accounts</span>, in the sidebar.
        </p>
      </header>

      <ul className="border-line border-t">
        {SETTINGS.map((item) => {
          const Icon = item.icon;

          return (
            <li key={item.title} className="border-line border-b">
              <div className="flex items-start gap-4 py-5 opacity-55">
                <span className="bg-surface-raised text-faint flex size-9 shrink-0 items-center justify-center rounded-lg">
                  <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[1.0625rem]">{item.title}</span>
                  <span className="text-muted mt-1.5 block text-small">{item.body}</span>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
