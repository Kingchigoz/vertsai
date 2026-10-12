import { Closing, PageIntro } from "@/components/site/Parts";

export const metadata = { title: "Contact" };

/**
 * Set this to the address Vertsai should publish and the page wires itself up.
 * Deliberately left empty rather than guessed — publishing the wrong address is
 * worse than publishing none.
 */
const CONTACT_EMAIL: string | null = null;

export default function ContactPage() {
  return (
    <>
      <PageIntro
        kicker="Contact"
        title="Talk to the people building it."
        lead="Vertsai is being built with a small number of real traders. If you want to be one of them, or you have found something that does not work, we want to hear it."
      >
        <div className="mt-12 border-t border-[var(--s-line)] pt-8">
          {CONTACT_EMAIL ? (
            <a href={`mailto:${CONTACT_EMAIL}`} className="s-h2 s-link">
              {CONTACT_EMAIL}
            </a>
          ) : (
            <p className="s-body">
              A contact address will be published here shortly. Until then, create an account
              and you will be among the first people we reach out to.
            </p>
          )}
        </div>
      </PageIntro>
      <Closing />
    </>
  );
}
