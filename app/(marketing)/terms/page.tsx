import { PageIntro } from "@/components/site/Parts";

export const metadata = { title: "Terms & Conditions" };

/**
 * Intentionally empty of legal text. Terms are binding. It is written by someone qualified and
 * pasted in, never drafted here to fill a footer link.
 */
export default function TermsPage() {
  return (
    <PageIntro
      kicker="Terms & Conditions"
      title="Not published yet."
      lead="This page will carry the terms you agree to when using Vertsai, in full, before there is a product to agree about."
    >
      <div className="mt-12 max-w-xl border-t border-[var(--s-line)] pt-8">
        <h2 className="text-[1.0625rem] font-medium">Where things stand</h2>
        <p className="s-body mt-3">Vertsai is not yet available to use. Nothing on this site creates an account, takes a payment, or forms an agreement.</p>
      </div>
    </PageIntro>
  );
}
