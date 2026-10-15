"use client";

import { ArrowUpRight } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import { glass } from "@/components/app/trades/glass";
import { buttonClassName } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { PRICE, TRIAL } from "@/lib/pricing";

import { SubscribeButton, TrialWeek, lastTrialDay } from "./TrialNotices";

/*
 * Billing, inside Settings (King, 2026-10-14). PREVIEW: presentation only. Like Lovable: Vertsai
 * shows the plan and where it stands; the card, invoices and cancelling are managed on Stripe's
 * own billing page (Manage billing, /api/billing/portal), and subscribing is Stripe Checkout.
 * Vertsai never handles card details. The state comes from getBillingState (vertsai-billing).
 */

export type BillingView =
  | { kind: "trial"; startMs: number; day: number }
  | { kind: "subscribed"; renewsOn: string | null; cancelAtPeriodEnd: boolean }
  | { kind: "payment_issue"; retryOn: string | null }
  | { kind: "expired"; reason: "trial_ended" | "subscription_ended" };

/** What Stripe sent the trader back with (the checkout and portal routes' return URLs). */
export type BillingResult = "success" | "canceled" | "error" | "portal-error" | "portal-returned" | null;

const RESULT: Record<Exclude<BillingResult, null | "portal-returned">, { tone: "accent" | "muted" | "caution"; text: string }> = {
  success: { tone: "accent", text: "Thanks for subscribing. It can take a moment for your plan to show here." },
  canceled: { tone: "muted", text: "Checkout was cancelled. Nothing was charged." },
  error: { tone: "caution", text: "Something went wrong on the way to Stripe. Nothing was charged; please try again." },
  "portal-error": { tone: "caution", text: "Stripe's billing page didn't open. Please try again." },
};

/* Leaves for Stripe's billing page and comes straight back (vertsai-billing /api/billing/portal). */
function PortalButton({ children, variant = "secondary", preview }: { children: React.ReactNode; variant?: "secondary" | "ghost"; preview?: boolean }) {
  return (
    <form method="post" action="/api/billing/portal" onSubmit={preview ? (event) => event.preventDefault() : undefined}>
      <button type="submit" className={buttonClassName({ variant, size: "sm" })}>
        {children}
        <ArrowUpRight className="size-3.5" strokeWidth={2} aria-hidden="true" />
      </button>
    </form>
  );
}

function Status({ tone, children }: { tone: "accent" | "caution" | "muted"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.75rem] font-medium",
        tone === "accent" && "bg-accent/12 text-accent-ink",
        tone === "caution" && "bg-caution/12 text-caution",
        tone === "muted" && "bg-surface-raised text-muted",
      )}
    >
      <span aria-hidden="true" className={cn("size-1.5 rounded-full", tone === "accent" ? "bg-accent" : tone === "caution" ? "bg-caution" : "bg-faint")} />
      {children}
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="border-line grid gap-1 border-t py-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-6">
      <dt className="text-faint text-small">{label}</dt>
      <dd className="text-text text-[0.9375rem]">{children}</dd>
    </div>
  );
}

/** The page the preview shows: Settings' heading, then the panel. */
export function BillingScreen({ view, preview }: { view: BillingView; preview?: boolean }) {
  return (
    <div className="flex flex-col gap-8 pt-6 pb-16">
      <header>
        <p className="label text-muted">Settings</p>
        <h1 className="mt-4 text-[clamp(2rem,3vw,2.75rem)] leading-tight font-semibold tracking-[-0.035em]">Billing</h1>
        <p className="text-muted mt-2 max-w-xl text-[0.9375rem]">Your plan and where it stands. Your card, invoices and cancelling are managed securely on Stripe.</p>
      </header>
      <div className="max-w-3xl">
        <BillingPanel view={view} preview={preview} />
      </div>
    </div>
  );
}

/*
 * Coming back from Stripe is a full page load, so the panel is drawn fresh; but Stripe's webhook,
 * which is what records the change, can land a moment after the trader does. So just after a
 * return the panel asks the server again a few times (router.refresh keeps the page in place):
 * after checkout until it shows a subscription, after the billing page a few times regardless,
 * since a cancel or a resume changes nothing the page can wait for.
 */
function useStripeCatchUp(result: BillingResult, view: BillingView) {
  const router = useRouter();
  const waiting = (result === "success" && view.kind !== "subscribed") || result === "portal-returned";
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = window.setInterval(() => {
      tries += 1;
      router.refresh();
      if (tries >= (result === "success" ? 6 : 3)) window.clearInterval(timer);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [waiting, result, router]);
}

/** The plan, where it stands, and the one thing to do: Settings' Billing section and the preview. */
export function BillingPanel({ view, result = null, preview }: { view: BillingView; result?: BillingResult; preview?: boolean }) {
  const back = result && result !== "portal-returned" ? RESULT[result] : null;
  useStripeCatchUp(result, view);
  return (
    <section aria-label="Your plan" className={cn(glass.tile, "p-6 sm:p-8")}>
      {back ? (
        <p role="status" className={cn("mb-6 rounded-xl px-4 py-3 text-small", back.tone === "accent" ? "bg-accent/10 text-accent-ink" : back.tone === "caution" ? "bg-caution/10 text-caution" : "bg-surface-raised text-muted")}>
          {back.text}
        </p>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-muted text-small">Your plan</p>
          <p className="mt-2 flex items-baseline gap-1.5">
            <span className="text-[2.25rem] leading-none font-semibold tracking-[-0.03em] tabular-nums">
              {PRICE.symbol}
              {PRICE.amount}
            </span>
            <span className="text-muted">/ {PRICE.period}</span>
          </p>
          <p className="text-faint mt-1.5 text-small">The full Vertsai platform. {PRICE.currency}, billed monthly.</p>
        </div>
        {view.kind === "trial" ? (
          <Status tone="muted">Trial, day {view.day} of {TRIAL.days}</Status>
        ) : view.kind === "payment_issue" ? (
          <Status tone="caution">Payment needs attention</Status>
        ) : view.kind === "expired" ? (
          <Status tone="muted">{view.reason === "trial_ended" ? "Trial ended" : "Ended"}</Status>
        ) : view.cancelAtPeriodEnd ? (
          <Status tone="muted">{view.renewsOn ? `Ends ${view.renewsOn}` : "Ending"}</Status>
        ) : (
          <Status tone="accent">Active</Status>
        )}
      </div>

      {view.kind === "trial" ? (
        <>
          <div className="mt-8 max-w-xl">
            <TrialWeek startMs={view.startMs} today={view.day - 1} size="lg" />
          </div>
          <p className="text-muted mt-5 max-w-xl text-[0.9375rem] leading-relaxed">
            Your trial runs until {lastTrialDay(view.startMs)}. Nothing is charged when it ends; subscribe only if you want to keep going.
          </p>
          <SubscribeButton preview={preview} size="md" className="mt-6 w-fit" />
        </>
      ) : view.kind === "expired" ? (
        <>
          <p className="text-muted mt-6 max-w-xl text-[0.9375rem] leading-relaxed">
            {view.reason === "trial_ended" ? "Your trial has ended and nothing was charged." : "Your subscription has ended and nothing more will be charged."} Everything you added is kept; subscribe to pick up where you left off.
          </p>
          <SubscribeButton preview={preview} size="md" className="mt-6 w-fit">
            {view.reason === "trial_ended" ? "Subscribe" : "Subscribe again"}
          </SubscribeButton>
        </>
      ) : (
        <dl className="mt-8">
          {view.kind === "payment_issue" ? (
            <Row label="Your card">{view.retryOn ? `Stripe tries it again on ${view.retryOn}` : "Stripe is trying it again"}</Row>
          ) : view.renewsOn ? (
            <Row label={view.cancelAtPeriodEnd ? "Access until" : "Renews on"}>{view.renewsOn}</Row>
          ) : null}
          <div className="border-line flex flex-wrap items-center gap-x-4 gap-y-2 border-t pt-5">
            <PortalButton preview={preview}>{view.kind === "payment_issue" ? "Update your card" : "Manage billing"}</PortalButton>
            <span className="text-faint text-small">Card, invoices and cancelling, on Stripe.</span>
          </div>
        </dl>
      )}
    </section>
  );
}

/** The panel's own box while Settings loads: the plan's shape, nothing about the trader. */
export function BillingPanelPlaceholder() {
  const bar = "bg-surface-raised block rounded-md";
  return (
    <div aria-hidden="true" className={cn(glass.tile, "p-6 motion-safe:animate-pulse sm:p-8")}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <span className={cn(bar, "h-3 w-16")} />
          <span className={cn(bar, "mt-3 h-9 w-36")} />
          <span className={cn(bar, "mt-2.5 h-3 w-56 max-w-full")} />
        </div>
        <span className={cn(bar, "h-6 w-20 rounded-full")} />
      </div>
      <span className="border-line mt-8 block border-t" />
      <span className={cn(bar, "mt-5 h-4 w-48")} />
      <span className="border-line mt-5 block border-t" />
      <span className={cn(bar, "mt-5 h-9 w-36 rounded-xl")} />
    </div>
  );
}
