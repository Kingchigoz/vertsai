import { CtaBand } from "@/components/marketing/CtaBand";
import { EdgeOwnership } from "@/components/marketing/diagrams/EdgeOwnership";
import { EvidenceChain } from "@/components/marketing/diagrams/EvidenceChain";
import { FocusRatio } from "@/components/marketing/diagrams/FocusRatio";
import { OutcomeExecutionMatrix } from "@/components/marketing/diagrams/OutcomeExecutionMatrix";
import { HeroImage } from "@/components/marketing/HeroImage";
import { PageHero } from "@/components/marketing/PageHero";

export const metadata = {
  title: "Principles",
  description:
    "The rules that govern every product and AI decision in Vertsai: process over outcome, evidence before conclusions, ask rather than diagnose.",
};

/**
 * Two placements, kept in separate maps so they can never collide on one row.
 * FIGURES render full-width beneath the text; RAIL_FIGURES sit beside it on the right.
 */
const RAIL_FIGURES: Record<string, React.ReactNode> = {
  "Your edge belongs to you": <EdgeOwnership />,
};

/** Three of the eight carry a diagram; the rest would be noise. */
const FIGURES: Record<string, React.ReactNode> = {
  "Process over outcome": <OutcomeExecutionMatrix />,
  "Evidence before conclusions": <EvidenceChain />,
  "One improvement at a time": <FocusRatio />,
};

const PRINCIPLES = [
  {
    title: "Process over outcome",
    body: "A profitable trade isn't automatically a good trade, and a losing trade isn't automatically a bad one. Execution matters independently of P&L, so Vertsai measures it independently.",
  },
  {
    title: "Develop the trader, not just the strategy",
    body: "A strategy still has to be executed by a person — someone who has to wait, decide, manage uncertainty, manage risk, and keep commitments made while calm.",
  },
  {
    title: "Evidence before conclusions",
    body: "Vertsai should never simply label you impatient or undisciplined. It shows the behaviour and the trades behind it first, then helps you work out what it might mean.",
  },
  {
    title: "Ask, don't diagnose",
    body: "Trading can reveal behaviour that connects to broader personal development, but Vertsai never assumes that connection. It asks whether it resonates, and waits for your answer.",
  },
  {
    title: "Your edge belongs to you",
    body: "Vertsai does not tell you what to trade or which setup is correct. You define the playbook. Vertsai helps you see how consistently you actually execute it.",
  },
  {
    title: "P&L is information, not identity",
    body: "Financial results matter. They are not the whole measure of your progress, and they were never a measure of your worth.",
  },
  {
    title: "One improvement at a time",
    body: "Twenty weaknesses is not feedback, it's noise. Vertsai identifies the behaviour worth the most to you right now and makes the improvement measurable.",
  },
  {
    title: "Useful truth over empty motivation",
    body: "Calm, direct and evidence-driven. If you made money while breaking your own rules, Vertsai separates the outcome from the execution rather than congratulating you.",
  },
];

export default function PrinciplesPage() {
  return (
    <div className="relative overflow-hidden">
      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Principles"
          title={
            <>
              Built around how
              <br />
              traders actually
            </>
          }
          accent="develop."
          lead="These are the rules behind every product and AI decision in Vertsai. When a feature conflicts with one of them, the feature is what changes."
          media={<HeroImage src="/brand/principles-layers.png" objectPosition="object-[62%_center]" />}
        />

        {/*
         * Numbered rows rather than cards. A hairline between each is enough
         * separation, and it lets the eight read as one argument.
         */}
        <ol className="border-line border-t">
          {PRINCIPLES.map((principle, i) => (
            <li
              key={principle.title}
              className="border-line grid gap-4 border-b py-10 lg:grid-cols-12 lg:gap-x-16 lg:gap-y-10 lg:py-14"
            >
              <div className="lg:col-span-1">
                <span className="text-faint font-mono text-small">
                  {String(i + 1).padStart(2, "0")}
                </span>
              </div>
              {RAIL_FIGURES[principle.title] ? (
                <>
                  <div className="lg:col-span-5">
                    <h2 className="text-title">{principle.title}</h2>
                    <p className="text-muted mt-4">{principle.body}</p>
                  </div>
                  <div className="mt-4 lg:col-span-6 lg:mt-0">
                    {RAIL_FIGURES[principle.title]}
                  </div>
                </>
              ) : (
                <>
                  <h2 className="text-title lg:col-span-5">{principle.title}</h2>
                  <p className="text-muted lg:col-span-6">{principle.body}</p>

                  {FIGURES[principle.title] ? (
                    <div className="mt-4 lg:col-span-11 lg:col-start-2 lg:mt-0">
                      {FIGURES[principle.title]}
                    </div>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ol>

        <section className="py-20 lg:py-28">
          <p className="text-muted max-w-2xl">
            Every one of them answers to the same question, which is the only test a
            Vertsai feature has to pass.
          </p>
        </section>

        <CtaBand />
      </div>
    </div>
  );
}
