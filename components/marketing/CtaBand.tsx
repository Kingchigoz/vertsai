import { ButtonLink } from "@/components/ui/Button";

/** Every public page closes on the North Star. */
export function CtaBand() {
  return (
    <section className="border-line border-t py-24 lg:py-32">
      <h2 className="max-w-4xl text-[clamp(2rem,4.5vw,3.5rem)] leading-[1] font-extrabold tracking-[-0.025em] uppercase">
        Develop the trader
        <br />
        <span className="text-accent">behind the trade.</span>
      </h2>
      <div className="mt-12">
        <ButtonLink
          href="/signup"
          variant="primary"
          size="lg"
          className="h-14 px-8 text-body"
        >
          Get started
        </ButtonLink>
      </div>
    </section>
  );
}
