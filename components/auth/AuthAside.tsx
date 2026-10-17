"use client";

import Image from "next/image";
import { usePathname } from "next/navigation";

import { Logo } from "@/components/brand/Logo";
import { COACH_CAP_COPY } from "@/lib/coach-cap-copy";
import { PLAN_TERMS, PRICE, TRIAL } from "@/lib/pricing";

/**
 * The panel beside the sign-up and log-in forms (from lg). Sign-up states the offer in
 * the same words as Pricing (figures from lib/pricing.ts); log-in welcomes you back.
 * Both show the people behind Vertsai. Static: nothing moves.
 */
const TEAM = [
  { src: "/brand/team-king-logo.webp", alt: "Emmanuel, founder" },
  { src: "/brand/team-nora-logo.webp", alt: "Nora, AI coach" },
  { src: "/brand/team-theo-logo.webp", alt: "Theo, AI coach" },
];

function Team({ line }: { line: string }) {
  return (
    <div className="flex items-center gap-4">
      <div className="flex -space-x-3">
        {TEAM.map((t) => (
          <span key={t.src} className="ring-bg size-11 overflow-hidden rounded-full ring-2">
            <Image src={t.src} alt={t.alt} width={1145} height={1374} className="size-full origin-[46%_22%] scale-[1.9] object-cover object-top" />
          </span>
        ))}
      </div>
      <p className="text-muted text-small">{line}</p>
    </div>
  );
}

export function AuthAside() {
  const pathname = usePathname() ?? "";
  const signup = pathname.startsWith("/signup");
  const reset = pathname.startsWith("/forgot-password");

  return (
    <aside className="bg-surface border-line relative hidden overflow-hidden border-l lg:flex lg:flex-col lg:justify-center lg:px-14 xl:px-20">
      <Logo variant="horizontal" className="absolute top-8 left-14 h-7 w-auto xl:left-20" />
      <div className="max-w-md">
        {reset ? (
          <>
            <h2 className="text-text text-[2rem] leading-[1.15] font-medium tracking-[-0.03em]">
              It happens.
              <span className="text-muted block">Your trades are safe.</span>
            </h2>
            <p className="text-muted mt-5 text-[1rem] leading-relaxed">
              We will email you a link to choose a new password. Nothing in your account changes
              until you do.
            </p>
            <p className="text-faint text-small mt-6">
              Signed up with Google? You do not have a Vertsai password; use Continue with Google
              on the log in page instead.
            </p>
          </>
        ) : signup ? (
          <>
            <h2 className="text-text text-[2rem] leading-[1.15] font-medium tracking-[-0.03em]">
              {TRIAL.days} days free.
              <span className="text-muted block">No card needed.</span>
            </h2>
            <p className="text-muted mt-3 text-small">{COACH_CAP_COPY.pricingLine}</p>
            <ul className="mt-8 grid gap-3.5">
              {[PLAN_TERMS[1], PLAN_TERMS[3]].map((line) => (
                <li key={line} className="text-text flex gap-3 text-[0.9375rem]">
                  <span className="bg-accent mt-[0.55em] size-1.5 shrink-0 rounded-full" aria-hidden="true" />
                  {line}
                </li>
              ))}
            </ul>
            <p className="text-faint text-small mt-6">
              Nothing is charged when the trial ends. After it, Vertsai is {PRICE.symbol}
              {PRICE.amount} a {PRICE.period} if you choose to subscribe.
            </p>
            <div className="border-line mt-10 border-t pt-8">
              <Team line="Built by a trader, with Nora and Theo as your coaches." />
            </div>
          </>
        ) : (
          <>
            <h2 className="text-text text-[2rem] leading-[1.15] font-medium tracking-[-0.03em]">
              Pick up where
              <span className="block">you left off.</span>
            </h2>
            <p className="text-muted mt-5 text-[1rem] leading-relaxed">
              Your trades, playbook, reflections and coach conversations are as you left them.
            </p>
            <div className="border-line mt-10 border-t pt-8">
              <Team line="Nora and Theo are ready when you are." />
            </div>
          </>
        )}
      </div>
    </aside>
  );
}
