import { CtaBand } from "@/components/marketing/CtaBand";
import {
  EditorialSection,
  Statement,
} from "@/components/marketing/EditorialSection";
import { PageAtmosphere, PageHero } from "@/components/marketing/PageHero";
import { ScreenshotSlot } from "@/components/marketing/ScreenshotSlot";
import { SectionLabel } from "@/components/ui/SectionLabel";

export const metadata = {
  title: "Product",
  description:
    "Vertsai is a trader-development system: trades become evidence, evidence becomes patterns, patterns become one deliberate improvement at a time.",
};

const LOOP = [
  { step: "Trade", body: "Capture what you did, and what you were working from." },
  { step: "Reflect", body: "Record what the data cannot know — intent, doubt, pressure." },
  { step: "Discover", body: "Find the behaviour that repeats across enough history to matter." },
  { step: "Develop", body: "Turn one recurring pattern into a deliberate focus." },
  { step: "Measure", body: "Track whether the behaviour changed, separately from P&L." },
  { step: "Trade again", body: "Return to the market with something specific to practise." },
];

/** Each part of the product, in the order a trader meets it. */
const PARTS = [
  {
    index: "01",
    label: "Your trades",
    statement: "Trading data becomes the evidence Vertsai learns from.",
    body: [
      "Import or record trades along with screenshots, setups, notes and execution details. Entries can be typed by hand or brought in from a CSV, and Vertsai remembers the formats you use so later imports get easier.",
      "None of it exists to produce a nicer statement. It exists so that every observation the system makes later can point at something real you did.",
    ],
    slot: "Trades",
  },
  {
    index: "02",
    label: "Your playbook",
    statement: "Vertsai evaluates your execution against your process — not against its opinion.",
    body: [
      "You define your own setups: what they look like, what confirms them, what invalidates them, how risk is handled, when you are willing to trade them, and what proper execution actually means. Add A+ examples and the tricky ones that did not work.",
      "That lets the product ask a far more useful question than whether a trade won. It can ask whether you traded the way you said you wanted to trade.",
    ],
    slot: "Playbook",
  },
  {
    index: "03",
    label: "Insights",
    statement: "Patterns, with the trades that prove them attached.",
    body: [
      "Vertsai reads across your history to surface behaviour that repeats — hesitation on setups that already qualified, entries taken minutes early, rules broken under pressure, or execution quietly improving.",
      "Every observation carries its evidence. A claim you cannot trace back to your own trades is not an insight, it is a guess.",
    ],
    slot: "Insights",
  },
  {
    index: "04",
    label: "Development",
    statement: "The point is not to catalogue mistakes. It is to improve on purpose.",
    body: [
      "A recurring pattern becomes a focus area — patience, decisiveness, consistency, acceptance, emotional regulation. One at a time, chosen because the evidence supports it.",
      "Vertsai may suggest that a trading behaviour connects to something broader, but it asks whether that resonates before carrying it any further. You decide what it means.",
    ],
    slot: "Development",
  },
  {
    index: "05",
    label: "Vertsai Coach",
    statement: "Ask questions about your own trading history.",
    body: [
      "Answers are grounded in your trades, your reflections, your playbook and the lessons you have already saved — not in generic trading advice that knows nothing about how you operate.",
      "When it gets something wrong, you say so and explain why, and that correction becomes part of the context it works from.",
    ],
    slot: "Coach",
  },
  {
    index: "06",
    label: "Trading memory",
    statement: "A living record of what you have already learned.",
    body: [
      "Lessons, corrections, recurring weaknesses, strengths and breakthroughs accumulate instead of scrolling away. Vertsai brings one back when the situation that produced it appears again.",
      "Over enough time this becomes the most valuable thing in the account — not the trade archive, but the record of what changed.",
    ],
    slot: "Trading memory",
  },
];

export default function ProductPage() {
  return (
    <div className="relative overflow-hidden">
      <PageAtmosphere />

      <div className="relative mx-auto w-full max-w-[1600px] px-6 lg:px-14">
        <PageHero
          eyebrow="Product"
          title={
            <>
              A system for
              <br />
              developing
            </>
          }
          accent="the trader."
          lead="Vertsai is not a nicer trading journal. It is a loop: your trades become evidence, the evidence reveals how you behave, and that behaviour becomes something you can deliberately work on — then measure."
        />

        {/* ------------------------------------------------------------- the loop */}
        <section className="border-line border-t py-16 lg:py-24">
          <SectionLabel as="h2" className="block">
            The loop
          </SectionLabel>

          <ol className="mt-12 grid gap-x-10 gap-y-10 sm:grid-cols-2 lg:grid-cols-3">
            {LOOP.map((item, i) => (
              <li key={item.step} className="border-line border-t pt-6">
                <span className="text-faint font-mono text-small">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <h3 className="label mt-4">{item.step}</h3>
                <p className="text-muted text-small mt-3">{item.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ------------------------------------------------------- the parts */}
        {PARTS.map((part) => (
          <EditorialSection
            key={part.index}
            index={part.index}
            label={part.label}
          >
            <Statement>{part.statement}</Statement>
            <div className="mt-8 grid max-w-4xl gap-6 sm:grid-cols-2">
              {part.body.map((paragraph) => (
                <p key={paragraph} className="text-muted">
                  {paragraph}
                </p>
              ))}
            </div>
            <div className="mt-12">
              <ScreenshotSlot caption={part.slot} />
            </div>
          </EditorialSection>
        ))}

        {/* --------------------------------------------- execution over P&L */}
        <EditorialSection index="07" label="Execution over P&amp;L">
          <Statement>
            A profitable trade can be badly executed. A losing trade can be executed
            perfectly.
          </Statement>
          <p className="text-muted mt-8 max-w-3xl">
            Vertsai records the financial outcome and the quality of the execution as
            two separate facts, because collapsing them into one verdict is how
            traders end up reinforcing the habits that will eventually cost them.
          </p>

          <div className="mt-12 grid gap-4 lg:grid-cols-2">
            <div className="border-line rounded-2xl border p-8">
              <SectionLabel tone="faint" className="block">
                Made money
              </SectionLabel>
              <p className="text-title mt-6">
                Entered before the setup confirmed, then sized up mid-trade.
              </p>
              <p className="text-muted text-small mt-5">
                The result was good. The process was not, and the process is what
                repeats.
              </p>
            </div>

            <div className="bg-surface border-line rounded-2xl border p-8">
              <SectionLabel tone="accent" className="block">
                Lost money
              </SectionLabel>
              <p className="text-title mt-6">
                Waited for confirmation, sized correctly, stopped exactly at
                invalidation.
              </p>
              <p className="text-muted text-small mt-5">
                A trade you would take again. Vertsai is built to say so.
              </p>
            </div>
          </div>
        </EditorialSection>

        <CtaBand />
      </div>
    </div>
  );
}
