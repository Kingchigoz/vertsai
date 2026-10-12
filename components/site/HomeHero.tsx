import Link from "next/link";

import { AppTour } from "@/components/site/AppTour";
import { TraderProof } from "@/components/site/TraderProof";

/**
 * The homepage opening: headline and product side by side, so a small laptop's first
 * screen holds both, with the rating and trader count under the buttons.
 */
export function HomeHero() {
  return (
    <section className="s-wrap s-glow pt-24 pb-[clamp(4rem,8vw,6.5rem)] lg:pt-[clamp(6rem,15svh,8rem)]">
      <div className="grid items-center gap-9 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <h1 className="s-hero-title">See the trader behind your trades.</h1>
          <p className="s-lead mt-4 leading-[1.55] lg:mt-5 lg:leading-[1.65]">
            Vertsai brings your trades, your plan, what your trading costs and earns, and your
            progress into one place, and shows you the patterns in how you trade, one
            improvement at a time.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-3 lg:mt-7">
            <Link href="/signup" className="s-btn s-btn--primary">
              Get started
            </Link>
            <Link href="#see-it-work" className="s-btn s-btn--ghost">
              See it work
            </Link>
          </div>
          {/* Desktop: proof under the buttons. Phones: after the product, so the product
              shows in the first screen. */}
          <div className="mt-8 hidden lg:block">
            <TraderProof />
          </div>
        </div>
        <div className="lg:col-span-7">
          <AppTour />
          <div className="mt-6 lg:hidden">
            <TraderProof />
          </div>
        </div>
      </div>
    </section>
  );
}
