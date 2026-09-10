import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The public homepage.
 *
 * All copy is drawn from the Vertsai product documents — no marketing claims are
 * invented here. The hero carries the one atmospheric gradient on the site; when a
 * licensed hero photograph exists, it drops in behind this section.
 */

const LOOP = [
  { step: "Trade", body: "Capture what you did, and what you were working from." },
  { step: "Reflect", body: "Record what the data cannot know — intent, doubt, pressure." },
  { step: "Discover", body: "Find the behaviour that repeats across enough history to matter." },
  { step: "Develop", body: "Turn one recurring pattern into a deliberate focus." },
  { step: "Measure", body: "Track whether the behaviour changed, separately from P&L." },
  { step: "Trade again", body: "Return to the market with something specific to practise." },
];

const PRINCIPLES = [
  {
    title: "Process over outcome.",
    body: "A profitable trade can be poorly executed, and a losing trade can be executed correctly.",
  },
  {
    title: "Evidence before conclusions.",
    body: "Every observation points back to the trades, reflections or rules that support it.",
  },
  {
    title: "Ask, don't diagnose.",
    body: "Trading behaviour can suggest a reflection. It does not prove a personality trait.",
  },
  {
    title: "The trader defines the edge.",
    body: "Vertsai learns your playbook instead of forcing a generic trading style.",
  },
  {
    title: "One focus at a time.",
    body: "Development should be deliberate, not a long list of weaknesses.",
  },
  {
    title: "P&L is information, not identity.",
    body: "Results matter, but they do not determine whether you executed well.",
  },
];

export default function HomePage() {
  return (
    <>
      {/* ---------------------------------------------------------------- hero */}
      <section className="bg-hero-ground relative flex min-h-[680px] items-center overflow-hidden lg:min-h-[860px]">
        {/* Supplied brand asset. next/image optimises and serves modern formats. */}
        <div className="absolute inset-0">
          <Image
            src="/brand/hero.png"
            alt=""
            fill
            priority
            sizes="100vw"
            className="object-cover object-[72%_center]"
          />

          {/* Darken from the left so the headline always has ground to sit on. */}
          <div
            aria-hidden="true"
            className="from-hero-ground via-hero-ground/85 absolute inset-0 bg-linear-to-r to-transparent to-80%"
          />
          {/* Narrow screens put type over the image itself, so they need more. */}
          <div aria-hidden="true" className="bg-hero-ground/55 absolute inset-0 lg:hidden" />
          {/* Settle the image into the page rather than cutting it off. */}
          <div
            aria-hidden="true"
            className="from-bg absolute inset-x-0 bottom-0 h-40 bg-linear-to-t to-transparent"
          />
        </div>

        <div className="relative mx-auto w-full max-w-[1600px] px-6 pt-32 pb-20 lg:px-14 lg:pt-40 lg:pb-28">
          <SectionLabel as="p" className="block">
            Discipline today. A better tomorrow.
          </SectionLabel>

          <h1 className="mt-9 text-[clamp(2.5rem,7vw,5.75rem)] leading-[0.94] font-extrabold tracking-[-0.025em] uppercase">
            Develop
            <br />
            the trader
            <br />
            <span className="text-accent">behind the trade.</span>
          </h1>

          <p className="text-text/85 mt-10 max-w-lg text-[1.0625rem] leading-[1.75]">
            Turn your trading data into real development. Understand your behaviour.
            Refine your execution. Build a more consistent you.
          </p>

          <div className="mt-12 flex flex-wrap gap-4">
            <ButtonLink
              href="/signup"
              variant="primary"
              size="lg"
              className="h-14 px-8 text-body"
            >
              Get started
              <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
            </ButtonLink>
            <ButtonLink
              href="/product"
              variant="secondary"
              size="lg"
              className="h-14 px-8 text-body"
            >
              See how it works
            </ButtonLink>
          </div>
        </div>

        {/* Brand line, set as real type against the image — never baked into it. */}
        <p
          className="label text-muted absolute top-1/2 right-14 hidden -translate-y-1/2 text-right leading-[2.6] xl:block"
          aria-hidden="true"
        >
          Same
          <br />
          process.
          <br />A better
          <br />
          you.
          <span className="bg-accent mt-7 ml-auto block h-px w-12" />
        </p>
      </section>

      {/* ------------------------------------------------------- the problem */}
      <section className="border-line border-t">
        <div className="mx-auto w-full max-w-7xl px-6 py-24 lg:px-10 lg:py-32">
          <SectionLabel as="h2" className="block">
            The problem
          </SectionLabel>
          <p className="text-title mt-8 max-w-3xl">
            Trading journals explain the outcome. They rarely explain why a trader
            keeps repeating a behaviour they already know is hurting them.
          </p>
          <p className="text-muted mt-6 max-w-2xl">
            You can understand your setup and still hesitate when it appears. You can
            build a plan while calm and abandon it once the trade moves against you.
            Vertsai makes those patterns visible, connects them to your own evidence,
            and turns them into something you can deliberately work on.
          </p>
        </div>
      </section>

      {/* ----------------------------------------------------- how it works */}
      <section id="how-it-works" className="border-line border-t scroll-mt-20">
        <div className="mx-auto w-full max-w-7xl px-6 py-24 lg:px-10 lg:py-32">
          <SectionLabel as="h2" className="block">
            How it works
          </SectionLabel>
          <p className="text-title mt-8 max-w-2xl">
            A continuous loop built around the trader, not the trade.
          </p>
          <Link
            href="/product"
            className="text-muted hover:text-accent text-small mt-6 inline-flex items-center gap-2 transition-colors duration-150"
          >
            See the product
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>

          <ol className="mt-16 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {LOOP.map((item, index) => (
              <li key={item.step}>
                <span className="text-faint font-mono text-small">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <h3 className="label mt-4">{item.step}</h3>
                <p className="text-muted text-small mt-4">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ------------------------------------------------ what's different */}
      <section id="different" className="border-line border-t scroll-mt-20">
        <div className="mx-auto w-full max-w-7xl px-6 py-24 lg:px-10 lg:py-32">
          <SectionLabel as="h2" className="block">
            What&rsquo;s different
          </SectionLabel>

          <div className="mt-14 grid gap-4 lg:grid-cols-2">
            <div className="border-line rounded-2xl border p-8">
              <SectionLabel tone="faint" className="block">
                A traditional journal says
              </SectionLabel>
              <p className="text-muted text-title mt-6">
                &ldquo;You hesitated on four trades.&rdquo;
              </p>
            </div>

            <div className="bg-surface border-line rounded-2xl border p-8">
              <SectionLabel tone="accent" className="block">
                Vertsai says
              </SectionLabel>
              <p className="text-title mt-6">
                &ldquo;You hesitated on 4 of your last 10 qualified setups. In each
                case your criteria had already been met, but you continued looking
                for additional confirmation. Decisiveness under uncertainty may be
                worth examining.&rdquo;
              </p>
              <p className="text-muted mt-6">Does that resonate outside trading?</p>
              <p className="text-faint text-small mt-4">
                Yes · Not really · I&rsquo;m not sure
              </p>
            </div>
          </div>

          <p className="text-muted mt-10 max-w-2xl">
            Only when you confirm that a broader connection is meaningful does Vertsai
            carry it into your development. The system is reflective, not diagnostic.
          </p>
        </div>
      </section>

      {/* ---------------------------------------------------------- principles */}
      <section id="principles" className="border-line border-t scroll-mt-20">
        <div className="mx-auto w-full max-w-7xl px-6 py-24 lg:px-10 lg:py-32">
          <SectionLabel as="h2" className="block">
            Principles
          </SectionLabel>
          <Link
            href="/principles"
            className="text-muted hover:text-accent text-small mt-6 inline-flex items-center gap-2 transition-colors duration-150"
          >
            Read all eight principles
            <ArrowRight className="size-3.5" aria-hidden="true" />
          </Link>

          <dl className="mt-16 grid gap-x-10 gap-y-12 sm:grid-cols-2 lg:grid-cols-3">
            {PRINCIPLES.map((principle) => (
              <div key={principle.title}>
                <dt className="text-body">{principle.title}</dt>
                <dd className="text-muted text-small mt-3">{principle.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* --------------------------------------------------------- closing CTA */}
      <section className="border-line border-t">
        <div className="mx-auto w-full max-w-7xl px-6 py-28 text-center lg:px-10 lg:py-36">
          <h2 className="mx-auto max-w-4xl text-[clamp(2.25rem,5.5vw,4.5rem)] leading-[0.96] font-extrabold tracking-[-0.025em] uppercase">
            Develop the trader
            <br />
            <span className="text-accent">behind the trade.</span>
          </h2>
          <div className="mt-12 flex justify-center">
            <ButtonLink href="/signup" variant="primary" size="lg">
              Get started
            </ButtonLink>
          </div>
        </div>
      </section>
    </>
  );
}
