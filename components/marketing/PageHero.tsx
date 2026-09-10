import { SectionLabel } from "@/components/ui/SectionLabel";
import { cn } from "@/lib/cn";

/**
 * The opening of every public page except the homepage, which has its own.
 *
 * Keeping it in one component is what stops the site from feeling like five separate
 * websites — same eyebrow, same headline scale, same rhythm before the content starts.
 *
 * The headline caps at 56px rather than the homepage's 92px. These pages are arrived
 * at by clicking, so the reader already knows where they are; the headline does not
 * have to stop anyone, and at landing-page scale it pushed the content below the fold.
 */
export function PageHero({
  eyebrow,
  title,
  accent,
  lead,
  media,
  flush = false,
  children,
}: {
  eyebrow: string;
  /** First line(s), set in white. */
  title: React.ReactNode;
  /** Closing line, set in emerald. Optional. */
  accent?: React.ReactNode;
  lead?: React.ReactNode;
  /** An image beside the headline. Pages without one are unaffected. */
  media?: React.ReactNode;
  /**
   * Set when something above already cleared the floating header — a breadcrumb,
   * say. Without it the two top paddings stack and the hero starts 288px down.
   */
  flush?: boolean;
  children?: React.ReactNode;
}) {
  const text = (
    <>
      <SectionLabel as="p" className="block">
        {eyebrow}
      </SectionLabel>

      <h1 className="mt-6 max-w-4xl text-[clamp(1.875rem,4.2vw,3.5rem)] leading-[1.02] font-extrabold tracking-[-0.025em] uppercase">
        {title}
        {accent ? (
          <>
            <br />
            <span className="text-accent">{accent}</span>
          </>
        ) : null}
      </h1>

      {lead ? (
        <p className="text-text/85 mt-6 max-w-2xl text-[1.0625rem] leading-[1.7]">
          {lead}
        </p>
      ) : null}

      {children}
    </>
  );

  if (!media) {
    return (
      <header
        className={cn(
          "pb-14 lg:pb-16",
          flush ? "pt-8" : "pt-32 lg:pt-36",
        )}
      >
        {text}
      </header>
    );
  }

  return (
    <header
      className={cn(
        "grid items-center gap-10 pb-14 lg:grid-cols-12 lg:gap-16 lg:pb-16",
        flush ? "pt-8" : "pt-32 lg:pt-36",
      )}
    >
      <div className="lg:col-span-6">{text}</div>
      <div className="lg:col-span-6">{media}</div>
    </header>
  );
}

/*
 * There is deliberately no atmospheric wash here any more.
 *
 * An emerald radial over #0A0B0B lifted the background to #0b1f1a — nearly triple
 * the green channel — on every public page, which is why the site read as dark green
 * rather than near-black. The brand ground is neutral; the only wash left on the site
 * is on the homepage hero, where it sits over a photograph.
 */
