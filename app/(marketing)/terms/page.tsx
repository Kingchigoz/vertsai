import { PageHero } from "@/components/marketing/PageHero";
import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = { title: "Terms & Conditions" };

/**
 * Intentionally empty of legal text — see the note in the privacy page. Terms are
 * binding, so they are written by someone qualified and pasted in, never drafted
 * here to fill a footer link.
 */
export default function TermsPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Terms &amp; Conditions"
          title="Not published"
          accent="yet."
          lead="This page will carry the terms you agree to when using Vertsai, in full, before there is a product to agree about."
        />

        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            Where things stand
          </SectionLabel>
          <p className="text-muted mt-8 max-w-xl">
            Vertsai is not yet available to use. Nothing on this site creates an
            account, takes a payment, or forms an agreement.
          </p>
        </section>
      </div>
    </div>
  );
}
