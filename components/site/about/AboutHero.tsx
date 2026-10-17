import Image from "next/image";

export type Teammate = {
  name: string;
  role: string;
  line: string;
  src: string;
  alt: string;
};

/**
 * The About opening, staged the way the homepage stages the app: the founder's byline
 * sits on top under the headline, and the three AI teammates rise out of the dark as
 * portraits standing in depth, Theo a step forward between Nora and Sophia. Their name
 * tags lift off the glass a beat later. Reduced motion shows it settled and still.
 */
export function AboutHero({ founder, team }: { founder: Teammate; team: Teammate[] }) {

  return (
    <section className="s-ax">
      <div className="s-hx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] text-center">
        <h1 className="s-hx__title">Meet the team behind Vertsai.</h1>
        <p className="s-lead s-hx__lead mx-auto mt-4 max-w-[40rem] leading-[1.55]">
          Built by a trader, for every trader. Two AI coaches and an AI
          support specialist work beside you.
        </p>
        <div className="s-ax__byline s-hx__cta mt-7">
          <span className="size-12 shrink-0 overflow-hidden rounded-full shadow-[0_0_0_1px_var(--s-line-2)]">
            <Image
              src={founder.src}
              alt={founder.alt}
              width={1145}
              height={1374}
              priority
              className="size-full origin-[46%_22%] scale-[1.9] object-cover object-top"
            />
          </span>
          <span className="text-left">
            <span className="block text-[0.9375rem] font-medium text-[var(--s-text)]">{founder.name}</span>
            <span className="s-small block">{founder.role}</span>
          </span>
        </div>
      </div>

      <div className="s-ax__stage">
        <div className="s-ax__scene">
          <ul className="s-ax__row">
            {team.map((member, i) => (
              <li key={member.name} className="s-ax__card" style={{ "--i": i } as React.CSSProperties}>
                <Image
                  src={member.src}
                  alt={member.alt}
                  width={1145}
                  height={1374}
                  priority
                  className="s-ax__img"
                />
                <span className="s-ax__tag" aria-hidden="true">
                  <b>{member.name}</b>
                  <span className="sr-only">, </span>
                  {member.role}
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="s-hx__floor" aria-hidden="true" />
      </div>

      {/* The words for each portrait, in flow under its column, so they read as text. */}
      <ul className="s-ax__lines s-wrap">
        {team.map((member) => (
          <li key={member.name}>
            <h2 className="s-h3">{member.name}</h2>
            {/* The AI-coach label in flow too (compliance): the portrait tag is aria-hidden and hidden on
                small screens. Coaches only; the support specialist's entry stays as it is (King). */}
            {member.role.startsWith("AI coach") ? <p className="s-small mt-1">{member.role}</p> : null}
            <p className="s-body mt-2">{member.line}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}
