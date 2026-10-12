import { PageIntro } from "@/components/site/Parts";

export const metadata = { title: "Privacy Policy" };

/**
 * Intentionally empty of legal text. A privacy policy is a binding document, and a plausible-sounding one would be the most
 * harmful invented content on the site. It is written by someone qualified and pasted
 * in, never drafted here to fill a footer link. Until then the page says only what is
 * true: the full policy will be published here.
 */
export default function PrivacyPage() {
  return <PageIntro title="Privacy Policy" lead="Our full privacy policy, covering how Vertsai collects, stores and protects your trading data, will be published on this page." />;
}
