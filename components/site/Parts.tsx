import Link from "next/link";

import { OFFER_LABEL, TRIAL } from "@/lib/pricing";
import { cn } from "@/lib/cn";

/**
 * The opening of every page except the homepage. One scale for all of them, so the site
 * reads as one place: a short kicker naming where you are, a headline, a lead.
 */
export function PageIntro({
  kicker,
  title,
  lead,
  aside,
  children,
}: {
  kicker?: React.ReactNode;
  title: React.ReactNode;
  lead?: React.ReactNode;
  /** Something that sits beside the text from lg up, e.g. a product window. */
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const text = (
    <div>
      {kicker ? <p className="s-kicker">{kicker}</p> : null}
      <h1 className={cn("s-h1 max-w-[18ch]", kicker ? "mt-5" : undefined)}>{title}</h1>
      {lead ? <p className="s-lead mt-6">{lead}</p> : null}
      {children}
    </div>
  );

  return (
    <header className="s-wrap pt-36 pb-16 lg:pt-44 lg:pb-24">
      {aside ? (
        <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-6">{text}</div>
          <div className="lg:col-span-6">{aside}</div>
        </div>
      ) : (
        text
      )}
    </header>
  );
}

/**
 * Every page closes on the brand's line and the one way in — in daylight, so each page
 * moves from the night ground to a brighter close.
 */
export function Closing() {
  return (
    <section className="s-light s-dawn">
      <div className="s-dawn__art" aria-hidden="true" />
      <div className="s-wrap py-[clamp(6rem,13vw,11rem)]">
        <div className="max-w-2xl">
          <h2 className="s-display">Develop the trader behind the trade.</h2>
          <p className="s-lead mt-6">{OFFER_LABEL}. Every part of the product, from day one.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/signup" className="s-btn s-btn--primary">
              {TRIAL.cta}
            </Link>
            <Link href="/pricing" className="s-btn s-btn--ghost">
              See pricing
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/** A section opening: heading and an optional short line, left-aligned. */
export function SectionHead({
  title,
  lead,
  className,
  id,
}: {
  title: React.ReactNode;
  lead?: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div className={cn("max-w-3xl", className)}>
      <h2 id={id} className="s-h2">
        {title}
      </h2>
      {lead ? <p className="s-lead mt-5">{lead}</p> : null}
    </div>
  );
}
