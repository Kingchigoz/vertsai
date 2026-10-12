import { PageIntro } from "@/components/site/Parts";

export const metadata = { title: "Privacy Policy" };

/**
 * Intentionally empty of legal text. A privacy policy is a binding document, and a plausible-sounding one would be the most harmful invented content on the site. It is written by someone qualified and
 * pasted in, never drafted here to fill a footer link.
 */
export default function PrivacyPage() {
  return (
    <PageIntro
      kicker="Privacy Policy"
      title="Not published yet."
      lead="This page will carry how Vertsai collects, stores and protects your trading data, in full, before there is any data to collect."
    >
      <div className="mt-12 max-w-xl border-t border-[var(--s-line)] pt-8">
        <h2 className="text-[1.0625rem] font-medium">Where things stand</h2>
        <p className="s-body mt-3">Vertsai has no accounts and stores no trading data at this stage. There is nothing to create and nothing to collect until the product is live.</p>
      </div>
    </PageIntro>
  );
}
