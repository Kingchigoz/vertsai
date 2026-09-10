import { HeroImage } from "@/components/marketing/HeroImage";
import { CtaBand } from "@/components/marketing/CtaBand";
import { LoopCycle } from "@/components/marketing/diagrams/LoopCycle";
import { TheLimit } from "@/components/marketing/diagrams/TheLimit";
import { Mirror } from "@/components/marketing/diagrams/Mirror";
import { TwoLayers } from "@/components/marketing/diagrams/TwoLayers";
import {
  EditorialSection,
  Statement,
} from "@/components/marketing/EditorialSection";
import { PageHero } from "@/components/marketing/PageHero";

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

export default function AboutPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="About"
          title={
            <>
              Trading is
            </>
          }
          accent="a mirror."
          lead="Trading produces more than financial results. It creates a record of how someone behaves under uncertainty — and almost no trading tool is built to read it."
          media={<HeroImage src="/brand/about-mirror.png" />}
        />

        {/* ------------------------------------------------------ what it records */}
        <EditorialSection index="01" label="What it records">
          <Statement>
            Every trade is also a record of the person who took it.
          </Statement>

          <p className="text-muted mt-8 max-w-3xl">
            Equities, futures, options, currencies — whatever is on the screen, the
            market puts the same questions to whoever is trading it. Your history
            answers them, whether or not anyone is reading.
          </p>

          <ul className="mt-12 grid gap-x-16 sm:grid-cols-2 lg:grid-cols-3">
            {UNDER_UNCERTAINTY.map((item) => (
              <li
                key={item}
                className="border-line text-muted border-t py-5 text-small"
              >
                {item}
              </li>
            ))}
          </ul>

          <div className="mt-14">
            <Mirror />
          </div>
        </EditorialSection>

        {/* -------------------------------------------------------- the question */}
        <EditorialSection index="02" label="The question">
          <p className="text-muted max-w-3xl">
            Most trading tools focus primarily on the trade. What was bought, what was
            sold, what it returned. Useful, and not nearly enough — because the trade
            is the output, and the trader is the thing that produced it.
          </p>

          <Statement className="mt-10 max-w-4xl">
            Vertsai is being built around a different question:{" "}
            <span className="text-accent">
              what can your trading history teach you about the trader making those
              decisions?
            </span>
          </Statement>

          <p className="text-muted mt-10 max-w-3xl">
            Trades, playbooks, reflections, execution data and AI, used together to
            help you understand recurring behaviour, improve your process, and
            deliberately develop the person behind the decisions.
          </p>

          <div className="mt-14">
            <TwoLayers />
          </div>
        </EditorialSection>

        {/* ------------------------------------------------------------ the limit */}
        <EditorialSection index="03" label="The limit" figure={<TheLimit />}>
          <blockquote className="border-accent border-l-2 pl-6 lg:pl-8">
            <Statement>
              Trading behaviour can reveal useful patterns. It should never be treated
              as a diagnosis of who someone is.
            </Statement>
          </blockquote>

          <p className="text-muted mt-8">
            Vertsai shows the evidence and asks whether it resonates. You decide
            whether the connection is meaningful. It helps you investigate — it does
            not tell you who you are.
          </p>
        </EditorialSection>

        {/* ------------------------------------------------------------ long term */}
        <EditorialSection index="04" label="The long term">
          <Statement>
            Use trading as a mirror to help develop the person behind the trades.
          </Statement>

          <p className="text-muted mt-8 max-w-3xl">
            A trader who has used Vertsai for years should end up with more than a
            trade archive. They should have a development history — where hesitation
            declined, where patience improved, which behaviours return under stress,
            which rules became automatic, and which lessons genuinely changed the
            process.
          </p>

          <div className="mt-14">
            <LoopCycle />
          </div>
        </EditorialSection>

        <CtaBand />
      </div>
    </div>
  );
}
