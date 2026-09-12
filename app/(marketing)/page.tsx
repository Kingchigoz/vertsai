import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { HeroField } from "@/components/marketing/HeroField";
import { HomeQuadrant } from "@/components/marketing/HomeQuadrant";
import { LoopStrip } from "@/components/marketing/LoopStrip";
import { ProductBento } from "@/components/marketing/ProductBento";
import { QuestionMarquee } from "@/components/marketing/QuestionMarquee";
import { ButtonLink } from "@/components/ui/Button";
import { SectionLabel } from "@/components/ui/SectionLabel";
import { PRODUCT_GROUPS } from "@/lib/product-content";

/**
 * The Vertsai homepage.
 *
 * Two constraints shaped every decision here. Vertsai has no users yet, so the entire
 * proof playbook this category runs on — trades journaled, traders signed up, brokers
 * connected, signups in the last 24 hours — is closed to us, and inventing any of it
 * was never an option. And the product is built on doing one thing at a time, so a
 * homepage that out-listed the competition would contradict what it was selling.
 *
 * What is left is conviction and craft. The page leads with the thesis drawn and
 * moving, converts it into six questions a stranger cannot answer, states the one
 * distinction nobody else measures, shows the product once, and names the line the
 * product will not cross. Six sections, alternating grounds, nothing repeated.
 *
 * It is also deliberately short. Height is not depth: every section is sized to what
 * it has to say, and the whole argument lands in roughly half the scroll the previous
 * version took.
 *
 * There is not a single statistic on this page.
 */
export default function HomePage() {
  return (
    <>
      {/* ═══════════════════════════════════════════════════════════════ hero */}
      {/*
       * A fixed 780px floor ignored the screen it was on: it overflowed a short laptop
       * and filled only two thirds of a tall monitor. Tying the height to the viewport
       * and capping it means the whole composition — headline, actions and the rail of
       * product layers — lands in one screen on a laptop, and never stretches into a
       * billboard on a 27in display.
       */}
      <section className="bg-hero-ground relative isolate flex min-h-[92svh] flex-col overflow-hidden lg:min-h-[min(88svh,840px)]">
        <HeroField />

        {/* Emerald bloom, breathing, anchored under the headline. */}
        <div
          aria-hidden="true"
          className="from-accent/18 animate-bloom pointer-events-none absolute -top-1/4 -left-1/4 size-[900px] rounded-full bg-radial-[at_50%_50%] to-transparent to-70% blur-3xl"
        />
        {/* Scrim: the type wins over the drawing, always. */}
        <div
          aria-hidden="true"
          className="from-hero-ground via-hero-ground/75 pointer-events-none absolute inset-0 bg-linear-to-r to-transparent to-85%"
        />
        <div
          aria-hidden="true"
          className="to-hero-ground pointer-events-none absolute inset-x-0 bottom-0 h-64 bg-linear-to-b from-transparent"
        />

        <div className="relative mx-auto flex w-full max-w-[1600px] flex-1 flex-col px-6 pt-32 lg:px-14 lg:pt-40">
          <SectionLabel as="p" tone="accent" className="block">
            Discipline today. A better tomorrow.
          </SectionLabel>

          {/*
           * Sized by the fraction of the measure it fills rather than by a number that
           * looked right on one screen. "DEVELOP THE TRADER" runs about 10em, so 6.9vw
           * holds it at roughly three quarters of the column from tablet to 1600 —
           * 99px at 1440, 88px at 1280 — and the 6.5rem ceiling stops it growing into
           * a poster on a large display. The floor keeps both lines unbroken down to
           * ~350px, which is the whole point of the two-line lockup.
           */}
          <h1 className="mt-7 text-[clamp(1.875rem,6.9vw,6.5rem)] leading-[0.88] font-extrabold tracking-[-0.042em] uppercase">
            Develop the trader
            <br />
            <span className="from-accent-light via-accent to-accent-deep bg-linear-to-r bg-clip-text text-transparent">
              behind the trade.
            </span>
          </h1>

          <div className="mt-10 flex flex-wrap items-end justify-between gap-x-12 gap-y-8">
            <p className="text-text/85 max-w-md text-[1.0625rem] leading-[1.6]">
              Every trader writes a plan while calm and trades it under pressure.
              Vertsai measures the distance between the two — and whether it is
              closing.
            </p>

            <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
              <ButtonLink
                href="/signup"
                variant="primary"
                size="lg"
                className="h-13 px-7 text-body"
              >
                Get started
                <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
              </ButtonLink>
              <Link
                href="/product"
                className="text-muted hover:text-text group inline-flex items-center gap-2 text-body transition-colors duration-150"
              >
                See how it works
                <ArrowRight
                  className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>

          {/* The product's three layers, pinned to the foot of the hero. */}
          <nav
            aria-label="Product areas"
            className="border-line mt-auto grid grid-cols-1 gap-x-12 gap-y-5 border-t pt-6 pb-10 sm:grid-cols-3 lg:pb-12"
          >
            {PRODUCT_GROUPS.map((group) => (
              <Link key={group.slug} href={group.href} className="group block">
                <SectionLabel
                  tone="faint"
                  className="group-hover:text-accent block transition-colors duration-200"
                >
                  {group.label}
                </SectionLabel>
                <p className="text-muted group-hover:text-text mt-2.5 max-w-xs text-small transition-colors duration-200">
                  {group.title} {group.accent}
                </p>
              </Link>
            ))}
          </nav>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════ the questions */}
      <QuestionMarquee />

      {/* ═════════════════════════════════════════════════════ the distinction */}
      <section>
        <div className="mx-auto w-full max-w-[1600px] px-6 py-20 lg:px-14 lg:py-28">
          <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-5">
              <SectionLabel as="h2">The distinction</SectionLabel>
              <p className="mt-6 text-[clamp(1.5rem,2.7vw,2.25rem)] leading-[1.12] font-medium tracking-[-0.025em]">
                A profitable trade can be badly executed. A losing trade can be
                executed perfectly.{" "}
                <span className="text-accent">Vertsai measures both, separately.</span>
              </p>
              <p className="text-muted mt-7 max-w-sm">
                Judge yourself on your P&amp;L and you learn the market&apos;s lesson,
                not your own. Judge yourself on execution and the lesson is repeatable.
              </p>
            </div>

            <div className="lg:col-span-7">
              <HomeQuadrant />
            </div>
          </div>
        </div>
      </section>

      {/* ═════════════════════════════════════════════════════════ the product */}
      <section className="bg-hero-ground border-line border-y">
        <div className="mx-auto w-full max-w-[1600px] px-6 py-20 lg:px-14 lg:py-28">
          <div className="mb-12 flex flex-wrap items-end justify-between gap-x-12 gap-y-6 lg:mb-16">
            <div>
              <SectionLabel as="h2">The product</SectionLabel>
              <p className="mt-5 max-w-2xl text-[clamp(1.25rem,1.9vw,1.625rem)] leading-[1.2] font-medium tracking-[-0.02em]">
                Seven parts, in the order a trader meets them.
              </p>
            </div>

            <Link
              href="/product"
              className="text-muted hover:text-accent group inline-flex items-center gap-2 text-small transition-colors duration-150"
            >
              Explore the product
              <ArrowRight
                className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </Link>
          </div>

          <ProductBento />
        </div>
      </section>

      {/* ══════════════════════════════════════════════ how it works · the limit */}
      <section>
        <div className="mx-auto w-full max-w-[1600px] px-6 py-20 lg:px-14 lg:py-28">
          {/*
           * Heading above rather than beside, matching the product section. In a
           * three-column sidebar the five steps were left with ~150px each at 1280,
           * which broke one-line ideas into four ragged lines; the full measure gives
           * them nearly twice that.
           */}
          <div className="mb-12 lg:mb-16">
            <SectionLabel as="h2">How it works</SectionLabel>
            <p className="mt-5 max-w-2xl text-[clamp(1.25rem,1.9vw,1.625rem)] leading-[1.2] font-medium tracking-[-0.02em]">
              A loop built around the trader, not the trade.
            </p>
          </div>

          <LoopStrip />

          {/*
           * The restraint is the differentiator. Refusing to diagnose is a promise most
           * of this category would never make, so it is said plainly and given the
           * largest type on the page after the hero.
           */}
          <div className="border-line mt-20 grid gap-12 border-t pt-12 lg:mt-28 lg:grid-cols-12 lg:gap-16">
            <div className="lg:col-span-8">
              <SectionLabel as="h2">The limit</SectionLabel>
              <p className="mt-6 text-[clamp(1.5rem,2.7vw,2.25rem)] leading-[1.12] font-medium tracking-[-0.025em]">
                Trading behaviour can reveal a pattern.{" "}
                <span className="text-muted">It never proves who someone is.</span>
              </p>
            </div>

            <div className="lg:col-span-4 lg:pt-11">
              <p className="text-muted max-w-sm text-small">
                Vertsai shows the evidence and asks whether it resonates. You decide
                whether the connection is meaningful. It helps you investigate — it
                does not tell you who you are.
              </p>
              <Link
                href="/principles"
                className="text-muted hover:text-accent group mt-6 inline-flex items-center gap-2 text-small transition-colors duration-150"
              >
                All eight principles
                <ArrowRight
                  className="size-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* ══════════════════════════════════════════════════════════════ close */}
      <section className="bg-hero-ground border-line relative overflow-hidden border-t">
        <div
          aria-hidden="true"
          className="from-accent/16 animate-bloom pointer-events-none absolute -bottom-1/2 left-1/2 size-[800px] -translate-x-1/2 rounded-full bg-radial-[at_50%_50%] to-transparent to-70% blur-3xl"
        />

        <div className="relative mx-auto flex w-full max-w-[1600px] flex-wrap items-end justify-between gap-x-12 gap-y-10 px-6 py-20 lg:px-14 lg:py-28">
          <h2 className="text-[clamp(1.875rem,5.2vw,4.25rem)] leading-[0.9] font-extrabold tracking-[-0.04em] uppercase">
            Develop the trader
            <br />
            <span className="from-accent-light via-accent to-accent-deep bg-linear-to-r bg-clip-text text-transparent">
              behind the trade.
            </span>
          </h2>

          <ButtonLink
            href="/signup"
            variant="primary"
            size="lg"
            className="h-13 px-7 text-body"
          >
            Get started
            <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" />
          </ButtonLink>
        </div>
      </section>
    </>
  );
}
