export type Principle = { title: string; short: string; slug: string };

/**
 * The Principles opening, staged like the homepage: the eight rules rise out of the dark
 * as one stacked deck and fan out into a hand. On a fine pointer a card lifts when
 * hovered; each card jumps to its rule. Below lg the hand becomes a plain two-column
 * list of the same links. Reduced motion shows the
 * hand already dealt and still.
 */
export function PrinciplesDeck({ principles }: { principles: Principle[] }) {
  const mid = (principles.length - 1) / 2;

  return (
    <section className="s-pr">
      <div className="s-hx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] text-center">
        <h1 className="s-hx__title">Eight rules we don&apos;t break.</h1>
        <p className="s-lead s-hx__lead mx-auto mt-4 max-w-[40rem] leading-[1.55]">
          Every product and AI decision in Vertsai answers to these. They are why it reads the
          trader behind the trade, and why it never tells you who you are.
        </p>
      </div>

      <nav aria-label="The eight principles" className="s-pr__stage">
        <div className="s-pr__scene">
          <ul className="s-pr__hand">
            {principles.map((p, i) => {
              const k = i - mid;
              return (
                <li
                  key={p.slug}
                  className="s-pr__card"
                  style={
                    {
                      "--i": i,
                      "--k": k,
                      "--k2": k * k,
                    } as React.CSSProperties
                  }
                >
                  <a href={`#${p.slug}`} className="s-pr__face">
                    <span className="s-pr__title">{p.title}</span>
                    <span className="s-pr__short">{p.short}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="s-hx__floor" aria-hidden="true" />
      </nav>
    </section>
  );
}
