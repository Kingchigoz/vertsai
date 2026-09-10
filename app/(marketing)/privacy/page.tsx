import { PageHero } from "@/components/marketing/PageHero";
import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = { title: "Privacy Policy" };

/**
 * Intentionally empty of legal text.
 *
 * A privacy policy is a binding document. Writing a plausible-sounding one would be
 * the most harmful invented content on this site — worse than a fake price or a fake
 * statistic, because someone might rely on it. It gets drafted by a person qualified
 * to draft it and pasted in here.
 */
export default function PrivacyPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Privacy Policy"
          title="Not published"
          accent="yet."
          lead="This page will carry how Vertsai collects, stores and protects your trading data, in full, before there is any data to collect."
        />

        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            Where things stand
          </SectionLabel>
          <p className="text-muted mt-8 max-w-xl">
            Vertsai has no accounts and stores no trading data at this stage. There is
            nothing to create and nothing to collect until the product is live.
          </p>
        </section>
      </div>
    </div>
  );
}
