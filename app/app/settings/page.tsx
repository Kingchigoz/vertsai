import Link from "next/link";
import { ArrowUpRight, Settings2, Wallet } from "lucide-react";

import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = { title: "Settings" };

/**
 * Settings index.
 *
 * Phase 1 gives it one real destination. The rest of the sections named in the roadmap
 * — trading preferences, playbook defaults, how much Vertsai is allowed to ask — are
 * listed as unbuilt rather than hidden, so the page says what it will become instead of
 * pretending Accounts is all there is.
 */
const SETTINGS = [
  {
    href: "/app/settings/accounts",
    icon: Wallet,
    title: "Accounts",
    body: "Your cash and prop-firm accounts, the markets they trade, and which evaluation led to which funded account.",
    ready: true,
  },
  {
    href: null,
    icon: Settings2,
    title: "Trading preferences",
    body: "Timezone, default market and playbook defaults. Not built yet.",
    ready: false,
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
      </header>

      <ul className="border-line border-t">
        {SETTINGS.map((item) => {
          const Icon = item.icon;

          const inner = (
            <>
              <span className="bg-surface-raised text-faint flex size-9 shrink-0 items-center justify-center rounded-lg">
                <Icon className="size-4" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[1.0625rem]">{item.title}</span>
                <span className="text-muted mt-1.5 block text-small">{item.body}</span>
              </span>
            </>
          );

          return (
            <li key={item.title} className="border-line border-b">
              {item.ready && item.href ? (
                <Link href={item.href} className="group flex items-start gap-4 py-5">
                  {inner}
                  <ArrowUpRight
                    className="text-faint group-hover:text-accent mt-1 size-4 shrink-0 transition-all duration-200 group-hover:-translate-y-0.5"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                </Link>
              ) : (
                <div className="flex items-start gap-4 py-5 opacity-55">{inner}</div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
