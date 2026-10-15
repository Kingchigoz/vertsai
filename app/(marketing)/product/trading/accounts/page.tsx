import { AccountSplit } from "@/components/site/accounts/AccountSplit";
import { AccountsHero } from "@/components/site/accounts/AccountsHero";
import { PlayOnce } from "@/components/site/PlayOnce";
import { AreaNav, AreaWillDo } from "@/components/site/AreaParts";
import { Closing } from "@/components/site/Parts";
import { Window } from "@/components/site/Window";
import { getArea } from "@/lib/product-content";

export const metadata = { title: "Accounts" };

/**
 * Accounts, staged like the homepage rather than the shared area template: three
 * accounts pull apart in the opening; a switch shows the one blended number against the
 * three it hides; an evaluation hands over to its funded account as a link, not a phase
 * change; then what the area does, from lib/product-content.ts. Every figure is
 * illustrative.
 */
export default function Page() {
  const area = getArea("accounts")!;

  return (
    <>
      <AreaNav area={area} />
      <AccountsHero />

      {/* ───────────────────────────────────────── the blended number */}
      <section className="s-light scroll-mt-20" id="together">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">One total is a number you cannot act on.</h2>
            <p className="s-body mt-6">{area.body[1]}</p>
            <p className="s-body mt-4">{area.body[0]}</p>
          </div>
          <div className="lg:col-span-7">
            <AccountSplit />
          </div>
        </div>
      </section>

      {/* ───────────────────────────────────────── evaluation to funded */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              Passing is a link, not a costume change.
            </h2>
            <p className="s-body mt-6">
              When you pass an evaluation, you mark it Passed and add the funded account it
              led to. The two are linked, and each keeps its own history. An evaluation never
              becomes a funded account by changing its phase, so the test and the job are
              never read as one.
            </p>
          </div>
          <div className="lg:col-span-7">
            <Window title="Accounts / MAX50">
              <PlayOnce className="s-link-ev p-5 sm:p-7">
                <div className="s-link-ev__node">
                  <span className="s-small">Evaluation</span>
                  <span className="mt-1 block text-[1.0625rem] font-medium">MAX50</span>
                  <span className="s-link-ev__badge mt-3">Passed</span>
                  <span className="s-small mt-3 block">Its history stays as the test it was.</span>
                </div>
                <div className="s-link-ev__wire" aria-hidden="true">
                  <span className="s-link-ev__line" />
                  <span className="s-link-ev__tag">Linked</span>
                </div>
                <div className="s-link-ev__node s-link-ev__node--funded">
                  <span className="s-small">Funded</span>
                  <span className="mt-1 block text-[1.0625rem] font-medium">Funded 50K</span>
                  <span className="s-link-ev__badge s-link-ev__badge--live mt-3">Active</span>
                  <span className="s-small mt-3 block">A new history, from its first trade.</span>
                </div>
              </PlayOnce>
            </Window>
          </div>
        </div>
      </section>

      <AreaWillDo area={area} />

      <Closing />
    </>
  );
}
