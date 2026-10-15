import { EdgeOwnership } from "@/components/marketing/diagrams/EdgeOwnership";
import { EvidenceChain } from "@/components/marketing/diagrams/EvidenceChain";
import { FocusRatio } from "@/components/marketing/diagrams/FocusRatio";
import { OutcomeExecutionMatrix } from "@/components/marketing/diagrams/OutcomeExecutionMatrix";
import { Closing } from "@/components/site/Parts";
import { CoachExchange } from "@/components/site/principles/CoachExchange";
import { PrinciplesDeck } from "@/components/site/principles/PrinciplesDeck";

export const metadata = {
  title: "Principles",
  description:
    "The eight rules behind every product and AI decision in Vertsai: process over outcome, evidence before conclusions, ask rather than diagnose.",
};

type Rule = { title: string; short: string; body: string };

const RULES: Record<string, Rule> = {
  process: {
    title: "Process over outcome",
    short: "Judge the execution, not only the P&L.",
    body: "A profitable trade is not automatically a good trade, and a losing trade is not automatically a bad one. Execution matters independently of P&L, so Vertsai measures it independently.",
  },
  trader: {
    title: "Develop the trader, not just the strategy",
    short: "A strategy is only as good as the person running it.",
    body: "A strategy still has to be executed by a person, someone who has to wait, decide, manage uncertainty, manage risk, and keep commitments made while calm.",
  },
  evidence: {
    title: "Evidence before conclusions",
    short: "The trades first. Then the meaning.",
    body: "Vertsai should never simply label you impatient or undisciplined. It shows the behaviour and the trades behind it first, then helps you work out what it might mean.",
  },
  ask: {
    title: "Ask, don't diagnose",
    short: "It asks whether it resonates. You answer.",
    body: "Trading can reveal behaviour that connects to broader personal development, but Vertsai never assumes that connection. It asks whether it resonates, and waits for your answer.",
  },
  edge: {
    title: "Your edge belongs to you",
    short: "You write the playbook. Vertsai checks how you run it.",
    body: "Vertsai does not tell you what to trade or which setup is correct. You define the playbook. Vertsai helps you see how consistently you actually execute it.",
  },
  identity: {
    title: "P&L is information, not identity",
    short: "Results matter. They are not your worth.",
    body: "Financial results matter. They are not the whole measure of your progress, and they were never a measure of your worth.",
  },
  focus: {
    title: "One improvement at a time",
    short: "One behaviour, made measurable.",
    body: "Twenty weaknesses is not feedback. It is noise. Vertsai identifies the behaviour worth the most to you right now and makes the improvement measurable.",
  },
  truth: {
    title: "Useful truth over empty motivation",
    short: "Calm, direct and based on evidence.",
    body: "Calm, direct and based on evidence. If you made money while breaking your own rules, Vertsai separates the outcome from the execution rather than congratulating you.",
  },
};

/* The order the rules have always been published in, which the hand deals in. */
const ORDER = ["process", "trader", "evidence", "ask", "edge", "identity", "focus", "truth"];

/* The rules, paired by what they govern, each pair beside the picture that proves it. */
const PAIRS: { heading: string; rules: [string, string]; figure: React.ReactNode }[] = [
  { heading: "How a trade is judged.", rules: ["process", "identity"], figure: <OutcomeExecutionMatrix /> },
  { heading: "How a pattern earns its meaning.", rules: ["evidence", "ask"], figure: <EvidenceChain /> },
  { heading: "Whose edge it is.", rules: ["edge", "trader"], figure: <EdgeOwnership /> },
  { heading: "How Vertsai talks to you.", rules: ["focus", "truth"], figure: <FocusRatio /> },
];

const slug = (title: string) =>
  title.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

function RuleText({ id }: { id: string }) {
  const rule = RULES[id];
  return (
    <div id={slug(rule.title)} className="scroll-mt-28 border-t border-[var(--s-line)] pt-6">
      <h3 className="s-h3">{rule.title}</h3>
      <p className="s-body mt-3">{rule.body}</p>
    </div>
  );
}

/**
 * Principles, staged like the homepage: the eight rules dealt as a hand, then read in
 * four pairs by what they govern, alternating sides, each beside the diagram or product
 * moment that makes it concrete. One daylight statement sits between the pairs.
 */
export default function PrinciplesPage() {
  const deck = ORDER.map((id) => ({ title: RULES[id].title, short: RULES[id].short, slug: slug(RULES[id].title) }));

  const pair = (p: (typeof PAIRS)[number], flip: boolean) => (
    <section key={p.heading} className="s-rule">
      <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
        <div className={flip ? "lg:order-2 lg:col-span-5 lg:col-start-8" : "lg:col-span-5"}>
          <h2 className="s-h2">{p.heading}</h2>
          <div className="mt-10 grid gap-8">
            <RuleText id={p.rules[0]} />
            <RuleText id={p.rules[1]} />
          </div>
        </div>
        <div className={flip ? "lg:order-1 lg:col-span-7 lg:row-start-1" : "lg:col-span-7"}>
          <div className="s-figure">{p.figure}</div>
        </div>
      </div>
    </section>
  );

  return (
    <>
      <PrinciplesDeck principles={deck} />

      {pair(PAIRS[0], false)}
      {pair(PAIRS[1], true)}

      <section className="s-light">
        <div className="s-wrap s-section grid gap-10 lg:grid-cols-12 lg:gap-16">
          <p className="s-display lg:col-span-9">
            When a feature conflicts with one of these,{" "}
            <span className="s-muted">the feature is what changes.</span>
          </p>
        </div>
      </section>

      {pair(PAIRS[2], false)}
      {pair(PAIRS[3], true)}

      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              What that sounds like.
              <span className="s-muted block">A good day, read honestly.</span>
            </h2>
            <p className="s-body mt-6">
              Most of these rules show up in a single reply. The money is acknowledged, the
              execution is separated from it, the evidence comes first, and the question is
              yours to answer.
            </p>
          </div>
          <div className="lg:col-span-7">
            <CoachExchange />
          </div>
        </div>
      </section>

      <Closing />
    </>
  );
}
