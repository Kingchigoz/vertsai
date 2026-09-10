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
  children,
}: {
  eyebrow: string;
  /** First line(s), set in white. */
  title: React.ReactNode;
  /** Closing line, set in emerald. Optional. */
  accent?: React.ReactNode;
  lead?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <header className="pt-44 pb-20 lg:pb-28">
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
    </header>
  );
}

/** The wash sits behind the hero on every public page. */
export function PageAtmosphere() {
  return (
    <div
      aria-hidden="true"
      className="from-accent/10 pointer-events-none absolute inset-x-0 top-0 h-[600px] bg-radial-[at_15%_0%] to-transparent to-65%"
    />
  );
}
