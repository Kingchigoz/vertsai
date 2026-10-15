import { Closing } from "@/components/site/Parts";

/**
 * The shape both legal pages share: a compact opening with the date it took effect and
 * a plain-English summary beside it, then the full text with a sticky contents list on
 * wide screens. Static: nothing on these pages moves (light on the browser, and a legal
 * page is read, not watched).
 */
export type LegalSection = { id: string; title: string; body: React.ReactNode };

export function LegalPage({
  title,
  lead,
  updated,
  summaryTitle,
  summary,
  sections,
}: {
  title: string;
  lead: string;
  updated: string;
  summaryTitle: string;
  summary: string[];
  sections: LegalSection[];
}) {
  return (
    <>
      <section className="s-acx s-pbx s-pbx--top">
        <div className="s-acx__spot s-pbx__spot" aria-hidden="true" />
        <div className="s-wrap relative z-[2] grid items-start gap-12 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-6">
            <h1 className="s-h1 max-w-[16ch]">{title}</h1>
            <p className="s-lead mt-6">{lead}</p>
            <p className="s-small mt-6">Last updated {updated}</p>
          </div>
          <aside className="lg:col-span-5 lg:col-start-8">
            <div className="s-pbx__card s-legal__summary">
              <p className="font-medium">{summaryTitle}</p>
              <ul className="mt-3 grid gap-2.5">
                {summary.map((line) => (
                  <li key={line} className="flex gap-3 text-[0.9375rem] leading-snug">
                    <span className="mt-[0.5em] size-1.5 shrink-0 rounded-full bg-[var(--s-emerald)]" aria-hidden="true" />
                    {line}
                  </li>
                ))}
              </ul>
              <p className="s-faint mt-4 text-[0.8125rem]">The full text below is what applies.</p>
            </div>
          </aside>
        </div>
      </section>

      <section className="s-rule">
        <div className="s-wrap grid gap-12 py-[clamp(4rem,9vw,7rem)] lg:grid-cols-12 lg:gap-16">
          <nav aria-label="Contents" className="s-index hidden lg:col-span-3 lg:block">
            <div className="sticky top-28 border-t border-[var(--s-line)] pt-5">
              {sections.map((s, i) => (
                <a key={s.id} href={`#${s.id}`}>
                  {i + 1}. {s.title}
                </a>
              ))}
            </div>
          </nav>
          <div className="s-legal lg:col-span-8 lg:col-start-5">
            {sections.map((s, i) => (
              <section key={s.id} id={s.id} className="scroll-mt-28 border-t border-[var(--s-line)] py-9 first:border-t-0 first:pt-0">
                <h2 className="s-h3">
                  {/* A real space after the number, so it reads "5. Imports", not "5.Imports"; the margin keeps the look. */}
                  <span className="s-faint s-num mr-1.5">{i + 1}.</span> {s.title}
                </h2>
                <div className="s-legal__body mt-4">{s.body}</div>
              </section>
            ))}
          </div>
        </div>
      </section>

      <Closing />
    </>
  );
}
