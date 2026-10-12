import { LoopCycle } from "@/components/marketing/diagrams/LoopCycle";
import { Mirror } from "@/components/marketing/diagrams/Mirror";
import { TheLimit } from "@/components/marketing/diagrams/TheLimit";
import { TwoLayers } from "@/components/marketing/diagrams/TwoLayers";
import { MirrorVisual } from "@/components/site/IntroVisuals";
import { Closing, PageIntro } from "@/components/site/Parts";

export const metadata = {
  title: "About",
  description:
    "Why Vertsai exists: most trading tools focus on the trade. Vertsai is built around what your trading history can teach you about the trader making the decisions.",
};

const UNDER_UNCERTAINTY = [
  "How you wait.",
  "How you decide.",
  "How you handle risk.",
  "How you respond to mistakes.",
  "How you keep commitments.",
  "How you adapt when the information changes.",
];

/**
 * About, set as an essay: four short chapters, each a statement, its reasoning, and the
 * diagram that makes it concrete. Read in one column at a reading measure, because it is
 * read rather than scanned.
 */
function Chapter({
  title,
  children,
  figure,
}: {
  title: string;
  children: React.ReactNode;
  figure?: React.ReactNode;
}) {
  return (
    <section className="s-rule">
      <div className="s-wrap s-section grid gap-10 lg:grid-cols-12 lg:gap-16">
        <h2 className="s-faint text-[0.9375rem] lg:col-span-3 lg:pt-3">{title}</h2>
        <div className="lg:col-span-8">
          {children}
          {figure ? <div className="s-figure mt-12">{figure}</div> : null}
        </div>
      </div>
    </section>
  );
}

export default function AboutPage() {
  return (
    <>
      <PageIntro
        kicker="About"
        title="Trading is a mirror."
        lead="Trading produces more than financial results. It creates a record of how someone behaves under uncertainty — and almost no trading tool is built to read it."
        aside={<MirrorVisual />}
      />

      <Chapter title="What it records" figure={<Mirror />}>
        <p className="s-statement">Every trade is also a record of the person who took it.</p>
        <p className="s-body mt-7">
          Equities, futures, options, currencies — whatever is on the screen, the market puts
          the same questions to whoever is trading it. Your history answers them, whether or
          not anyone is reading.
        </p>
        <ul className="mt-10 grid gap-x-10 sm:grid-cols-2">
          {UNDER_UNCERTAINTY.map((item) => (
            <li key={item} className="border-t border-[var(--s-line)] py-4 text-[1.0625rem]">
              {item}
            </li>
          ))}
        </ul>
      </Chapter>

      <Chapter title="The question" figure={<TwoLayers />}>
        <p className="s-body">
          Most trading tools focus primarily on the trade. What was bought, what was sold,
          what it returned. Useful, and not nearly enough — because the trade is the output,
          and the trader is the thing that produced it.
        </p>
        <p className="s-statement mt-8">
          Vertsai is being built around a different question: what can your trading history
          teach you about the trader making those decisions?
        </p>
        <p className="s-body mt-8">
          Trades, playbooks, reflections, execution data and AI, used together to help you
          understand recurring behaviour, improve your process, and deliberately develop the
          person behind the decisions.
        </p>
      </Chapter>

      <Chapter title="The limit" figure={<TheLimit />}>
        <blockquote className="border-l-2 border-[var(--s-emerald)] pl-6 lg:pl-8">
          <p className="s-statement">
            Trading behaviour can reveal useful patterns. It should never be treated as a
            diagnosis of who someone is.
          </p>
        </blockquote>
        <p className="s-body mt-8">
          Vertsai shows the evidence and asks whether it resonates. You decide whether the
          connection is meaningful. It helps you investigate — it does not tell you who you
          are.
        </p>
      </Chapter>

      <Chapter title="The long term" figure={<LoopCycle />}>
        <p className="s-statement">
          Use trading as a mirror to help develop the person behind the trades.
        </p>
        <p className="s-body mt-8">
          A trader who has used Vertsai for years should end up with more than a trade
          archive. They should have a development history — where hesitation declined, where
          patience improved, which behaviours return under stress, which rules became
          automatic, and which lessons genuinely changed the process.
        </p>
      </Chapter>

      <Closing />
    </>
  );
}
