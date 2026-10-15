import Image from "next/image";

import { AboutHero } from "@/components/site/about/AboutHero";
import { FounderBill } from "@/components/site/about/FounderBill";
import { TruthVisual } from "@/components/site/IntroVisuals";
import { Closing } from "@/components/site/Parts";
import { PRICE, PRICE_LABEL } from "@/lib/pricing";

export const metadata = {
  title: "About",
  description: `Meet the team behind Vertsai, and why a trader built a trading performance and development platform that costs ${PRICE_LABEL} for the full platform.`,
};

const FOUNDER = {
  name: "Emmanuel",
  role: "Founder and CEO",
  line: "A trader first. Started Vertsai to build the journal that was missing.",
  src: "/brand/team-king-logo.webp",
  alt: "Emmanuel, founder and CEO of Vertsai",
};

/* Theo stands between Nora and Sophia. */
const TEAM = [
  {
    name: "Nora",
    role: "AI coach",
    line: "Insightful, encouraging, focused. Spots what keeps repeating and asks whether it rings true.",
    src: "/brand/team-nora-logo.webp",
    alt: "Nora, a Vertsai AI coach",
  },
  {
    name: "Theo",
    role: "AI coach",
    line: "Supportive, strategic, motivating. Turns what your trades show into a plan for the next session.",
    src: "/brand/team-theo-logo.webp",
    alt: "Theo, a Vertsai AI coach",
  },
  /* Codex/King: Vertsai has no support assistant yet; until it does, Sophia's line must
     not promise a chat or say how to reach her. */
  {
    name: "Sophia",
    role: "AI support specialist",
    line: "Helps with questions about your account and how Vertsai works.",
    src: "/brand/team-sophia.webp",
    alt: "Sophia, Vertsai's AI support specialist",
  },
];

/**
 * About: the team first, staged like the homepage; then the founder's story in four
 * chapters that alternate night and daylight as the homepage does. The bill is the one
 * moment that plays; the coach exchange is the product saying chapter three's point.
 */
export default function AboutPage() {
  return (
    <>
      <AboutHero founder={FOUNDER} team={TEAM} />

      {/* ─────────────────────────────────────────── one: the effort */}
      <section className="s-rule">
        <div className="s-wrap s-section grid gap-10 lg:grid-cols-12 lg:gap-16">
          <p className="s-statement lg:col-span-8">
            I wasn&apos;t short on effort.{" "}
            <span className="s-muted">I was short on a clear picture of myself.</span>
          </p>
          <div className="lg:col-span-4 lg:pt-2">
            <p className="s-body">
              When I started trading I watched the charts, took the trades and wrote them down.
              The numbers told me I was losing. Nothing told me why: why the same mistakes kept
              coming back, which days I traded my plan and which days I traded my mood.
            </p>
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────── two: the bill */}
      <section className="s-light">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-6">
            <h2 className="s-h2">The help existed. It just cost more than I could justify.</h2>
            <p className="s-body mt-6">
              Tools for understanding my trading often came with subscriptions I struggled to
              justify while I was still learning and losing money. Even then, tracking my trades
              was only part of what I needed. I wanted to understand my patterns, learn from my
              decisions and know what to work on next.
            </p>
            <p className="s-body mt-4">
              That&apos;s why I started building Vertsai: to make that support more accessible and
              bring performance analysis, reflection and development into one place.
            </p>
          </div>
          <div className="lg:col-span-5 lg:col-start-8">
            <FounderBill />
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────── three: the build */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-14 lg:grid-cols-12 lg:gap-16">
          <div className="lg:col-span-5">
            <h2 className="s-h2">
              So I built the platform I was looking for.
              <span className="s-muted block">One that helps you understand how you trade.</span>
            </h2>
            <p className="s-body mt-6">
              Vertsai brings your plans, trades and reflections together so you can see where your
              execution matched your intentions and where it didn&apos;t. It looks beyond profit and
              loss to highlight recurring patterns, while AI-assisted coaching helps you reflect on
              what they mean and decide what to work on next.
            </p>
            <p className="s-body mt-4">You bring the context. Vertsai helps you see the connections.</p>
          </div>
          <div className="lg:col-span-7">
            <TruthVisual />
          </div>
        </div>
      </section>

      {/* ─────────────────────────────────────────── four: the price, signed */}
      <section className="s-rule">
        <div className="s-wrap s-section grid items-center gap-12 lg:grid-cols-12 lg:gap-16">
          <blockquote className="lg:col-span-7">
            <p className="s-display">
              The full Vertsai platform is {PRICE.symbol}
              {PRICE.amount} a {PRICE.period}.{" "}
              <span className="s-muted">
                Getting better shouldn&apos;t depend on already being profitable.
              </span>
            </p>
            <footer className="mt-10 flex items-baseline gap-4">
              <span className="s-hand text-[2.5rem] leading-none text-[var(--s-emerald-light)]">Emmanuel</span>
              <span className="s-small">Founder and CEO, Vertsai</span>
            </footer>
          </blockquote>
          <Image
            src={FOUNDER.src}
            alt={FOUNDER.alt}
            width={1145}
            height={1374}
            className="s-portrait w-full max-w-[18rem] object-cover sm:max-w-[26rem] object-top lg:col-span-4 lg:col-start-9 lg:justify-self-end"
          />
        </div>
      </section>

      <Closing />
    </>
  );
}
