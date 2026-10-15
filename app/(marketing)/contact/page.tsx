import { ContactPicker, CopyEmail } from "@/components/site/contact/ContactPicker";
import { Closing } from "@/components/site/Parts";

export const metadata = { title: "Contact" };

/**
 * Contact, in the same compact layout as the product pages and kept light on the
 * browser. The address (support@vertsai.com, King 2026-10-14) with a copy button; a
 * picker that shows what helps us answer each kind of message and opens an email with
 * the subject and prompts filled in; then two things to know before writing.
 */
export default function ContactPage() {
  return (
    <>
      <section className="s-acx s-pbx s-pbx--top">
        <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
        <div className="s-wrap relative z-[2] grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-6">
            <h1 className="s-h1 s-hx__lead max-w-[16ch]">Talk to the people building it.</h1>
            <p className="s-lead s-hx__lead mt-6">
              Vertsai is built with the traders who use it. If something is not working, you
              have a question about your account, or you have an idea, write to us.
            </p>
            <div className="s-hx__cta mt-8">
              <p className="s-small mb-2">Email us at</p>
              <CopyEmail />
            </div>
          </div>
          <div className="lg:col-span-5 lg:col-start-8">
            <ContactPicker />
          </div>
        </div>
      </section>

      <section className="s-rule">
        <div className="s-wrap s-section grid gap-12 lg:grid-cols-12 lg:gap-16">
          <h2 className="s-h2 lg:col-span-4">Before you write.</h2>
          <dl className="lg:col-span-8">
            <div className="grid gap-2 border-t border-[var(--s-line)] py-7 sm:grid-cols-2 sm:gap-10">
              <dt className="s-h3">Write from the email you sign in with.</dt>
              <dd className="s-body">It is how we find your account, so you do not have to describe it.</dd>
            </div>
            <div className="grid gap-2 border-t border-[var(--s-line)] py-7 sm:grid-cols-2 sm:gap-10">
              <dt className="s-h3">We never ask for your password or card details.</dt>
              <dd className="s-body">
                Not by email, not in a message, not ever. If anyone asks in Vertsai&apos;s name,
                do not send them.
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <Closing />
    </>
  );
}
