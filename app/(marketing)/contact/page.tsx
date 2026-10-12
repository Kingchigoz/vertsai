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
        title="Talk to the people building it."
        lead="Vertsai is built with the traders who use it. If you have an idea, a question, or you have found something that does not work, we want to hear it."
      >
        <div className="mt-12 border-t border-[var(--s-line)] pt-8">
          {CONTACT_EMAIL ? (
            <a href={`mailto:${CONTACT_EMAIL}`} className="s-h2 s-link">
              {CONTACT_EMAIL}
            </a>
          ) : (
            <p className="s-body">
              A contact address will be published here shortly.
            </p>
          )}
        </div>
      </PageIntro>
      <Closing />
    </>
  );
}
