import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The opening of every public page. Keeping it in one component is what stops the
 * site from feeling like five separate websites — same eyebrow, same headline
 * scale, same single atmospheric wash, same rhythm before the content starts.
 */
export function PageHero({
  eyebrow,
  title,
  accent,
  lead,
  media,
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
  children?: React.ReactNode;
}) {
  const text = (
    <>
      <SectionLabel as="p" className="block">
        {eyebrow}
      </SectionLabel>

      <h1 className="mt-9 max-w-5xl text-[clamp(2.5rem,6vw,5rem)] leading-[0.98] font-extrabold tracking-[-0.025em] uppercase">
        {title}
        {accent ? (
          <>
            <br />
            <span className="text-accent">{accent}</span>
          </>
        ) : null}
      </h1>

      {lead ? (
        <p className="text-text/85 mt-12 max-w-2xl text-[1.0625rem] leading-[1.75]">
          {lead}
        </p>
      ) : null}

      {children}
    </>
  );

  if (!media) {
    return <header className="pt-44 pb-20 lg:pb-28">{text}</header>;
  }

  return (
    <header className="grid items-center gap-10 pt-32 pb-14 lg:grid-cols-12 lg:gap-16 lg:pt-36 lg:pb-20">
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
