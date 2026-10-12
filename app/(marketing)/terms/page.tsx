import { PageIntro } from "@/components/site/Parts";

export const metadata = { title: "Terms & Conditions" };

/**
 * Intentionally empty of legal text. Terms are binding. It is written by someone qualified and pasted
 * in, never drafted here to fill a footer link. Until then the page says only what is
 * true: the full terms will be published here.
 */
export default function TermsPage() {
  return <PageIntro title="Terms & Conditions" lead="The full terms you agree to when using Vertsai will be published on this page." />;
}
