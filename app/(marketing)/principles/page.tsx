import { EdgeOwnership } from "@/components/marketing/diagrams/EdgeOwnership";
import { EvidenceChain } from "@/components/marketing/diagrams/EvidenceChain";
import { FocusRatio } from "@/components/marketing/diagrams/FocusRatio";
import { OutcomeExecutionMatrix } from "@/components/marketing/diagrams/OutcomeExecutionMatrix";
import { TruthVisual } from "@/components/site/IntroVisuals";
import { Closing, PageIntro } from "@/components/site/Parts";

export const metadata = {
  title: "Principles",
  description:
    "The rules that govern every product and AI decision in Vertsai: process over outcome, evidence before conclusions, ask rather than diagnose.",
};

/** Four of the eight carry a diagram; the rest are better said plainly. */
const FIGURES: Record<string, React.ReactNode> = {
  "Process over outcome": <OutcomeExecutionMatrix />,
  "Evidence before conclusions": <EvidenceChain />,
  "Your edge belongs to you": <EdgeOwnership />,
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

const slug = (title: string) =>
  title.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/**
 * Eight rules, read as one argument. A sticky index on the left lets a reader jump to
 * the one they came for; each principle gets the full measure, and four carry the
 * diagram that makes them concrete.
 */
export default function PrinciplesPage() {
  return (
    <>
      <PageIntro
        kicker="Principles"
        title="Built around how traders actually develop."
        lead="These are the rules behind every product and AI decision in Vertsai. When a feature conflicts with one of them, the feature is what changes."
        aside={<TruthVisual />}
      />

      <div className="s-wrap grid gap-12 pb-[clamp(4rem,8vw,7rem)] lg:grid-cols-12 lg:gap-16">
        <nav aria-label="Principles" className="s-index hidden lg:col-span-3 lg:block">
          <div className="sticky top-28 border-t border-[var(--s-line)] pt-5">
            {PRINCIPLES.map((p) => (
              <a key={p.title} href={`#${slug(p.title)}`}>
                {p.title}
              </a>
            ))}
          </div>
        </nav>

        <ol className="lg:col-span-9">
          {PRINCIPLES.map((p) => (
            <li
              key={p.title}
              id={slug(p.title)}
              className="scroll-mt-28 border-t border-[var(--s-line)] py-12 lg:py-16"
            >
              <div className="grid gap-5 lg:grid-cols-9 lg:gap-12">
                <h2 className="s-h2 lg:col-span-4">{p.title}</h2>
                <p className="s-body text-[1.0625rem] lg:col-span-5 lg:pt-2">{p.body}</p>
              </div>
              {FIGURES[p.title] ? <div className="s-figure mt-10">{FIGURES[p.title]}</div> : null}
            </li>
          ))}
        </ol>
      </div>

      <Closing />
    </>
  );
}
