import { CtaBand } from "@/components/marketing/CtaBand";
import { PageHero } from "@/components/marketing/PageHero";
import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = { title: "Contact" };

/**
 * Set this to the address Vertsai should publish and the page wires itself up.
 * Deliberately left empty rather than guessed — publishing the wrong address is
 * worse than publishing none.
 */
const CONTACT_EMAIL: string | null = null;

export default function ContactPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Contact"
          title="Talk to"
          accent="the people building it."
          lead="Vertsai is being built with a small number of real traders. If you want to be one of them, or you have found something that does not work, we want to hear it."
        />

        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            Get in touch
          </SectionLabel>

          {CONTACT_EMAIL ? (
            <a
              href={`mailto:${CONTACT_EMAIL}`}
              className="text-title hover:text-accent mt-8 inline-block transition-colors duration-150"
            >
              {CONTACT_EMAIL}
            </a>
          ) : (
            <p className="text-muted mt-8 max-w-xl">
              A contact address will be published here shortly. Until then, create an
              account and you will be among the first people we reach out to.
            </p>
          )}
        </section>

        <CtaBand />
      </div>
    </div>
  );
}
