"use client";

import Link from "next/link";
import { Settings } from "lucide-react";

import { CoachPortrait } from "@/components/app/coach/CoachPortrait";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { coachById, type CoachId } from "@/lib/coach";
import { PRICE } from "@/lib/pricing";

import { SubscribeButton } from "./TrialNotices";

/**
 * The app, locked kindly (King, 2026-10-14: "the whole app locks after the sub is finished, but
 * locked in a nice way"). The trader's own page stays in view, faded and out of reach, so what
 * they would be leaving is right there; one calm card from their coach sits over it with the
 * way back in. No blur (light on the browser). The page behind is inert: nothing in it can be
 * clicked, focused or read out, and every paid action refuses on the server anyway.
 */
export function LockedPage({
  coachId,
  reason,
  kept,
  billingHref,
  preview,
  children,
}: {
  coachId: CoachId;
  reason: "trial_ended" | "subscription_ended";
  /** The trader's own counts, when known; the line is left out rather than guessed. */
  kept: { trades: number; accounts: number } | null;
  billingHref: string;
  preview?: boolean;
  children: React.ReactNode;
}) {
  const coach = coachById(coachId)!;
  const trial = reason === "trial_ended";
  return (
    <div className="relative">
      <div inert aria-hidden="true" className="pointer-events-none select-none opacity-[0.28] [mask-image:linear-gradient(to_bottom,#000_35%,transparent_95%)]">
        {children}
      </div>

      <div className="absolute inset-0 flex justify-center px-1">
        <section
          aria-labelledby="locked-title"
          className={cn(glass.tile, "lock-arrive sticky top-[max(1.5rem,12vh)] mt-[max(1.5rem,12vh)] h-fit w-full max-w-[26rem] p-6 sm:p-7")}
        >
          <style>{`.lock-arrive{animation:lock-arrive 360ms cubic-bezier(0.23,1,0.32,1) both}@keyframes lock-arrive{from{opacity:0;transform:translateY(8px)}}@media (prefers-reduced-motion:reduce){.lock-arrive{animation:none}}`}</style>
          <div className="flex items-center gap-3">
            <CoachPortrait coach={coach} size={44} />
            <div className="min-w-0">
              <p className="text-text text-[0.9375rem] font-semibold">{coach.displayName}</p>
              <p className="text-faint text-small">Your coach</p>
            </div>
          </div>
          <h1 id="locked-title" className="mt-5 text-[1.625rem] leading-tight font-semibold tracking-[-0.03em]">
            {trial ? "Your trial has ended." : "Your subscription has ended."}
          </h1>
          <p className="text-muted mt-2 text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">
            {kept && kept.trades > 0
              ? `Your ${kept.trades.toLocaleString("en-US")} ${kept.trades === 1 ? "trade" : "trades"}${kept.accounts > 0 ? ` across ${kept.accounts} ${kept.accounts === 1 ? "account" : "accounts"}` : ""} and everything else you added are right here.`
              : "Everything you added is right here, exactly as you left it."}{" "}
            Subscribe and {coach.displayName} picks up where you left off.
          </p>
          <SubscribeButton preview={preview} size="lg" className="mt-6">
            Keep going with {coach.displayName}
          </SubscribeButton>
          <p className="text-faint mt-3 text-center text-[0.75rem]">
            {PRICE.symbol}
            {PRICE.amount} a {PRICE.period}, cancel any time. {trial ? "Nothing was charged when your trial ended." : "Nothing more is charged unless you subscribe again."}
          </p>
          <Link href={billingHref} className="text-faint hover:text-text focus-visible:outline-accent-ink mx-auto mt-3 flex min-h-10 w-fit items-center gap-2 rounded-md text-small transition-colors duration-150 focus-visible:outline-2">
            <Settings className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
            Billing
          </Link>
        </section>
      </div>
    </div>
  );
}
