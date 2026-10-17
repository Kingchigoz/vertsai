"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { AppTour } from "@/components/site/AppTour";
import { CoachFace } from "@/components/site/CoachFace";

/**
 * The homepage opening: the product, staged like a product reveal.
 *
 * The real app, large. On load it rises out of the dark
 * tilted back, swings up toward the viewer while a band of light crosses its glass, and
 * three pieces lift off its surface into the space in front of it. Afterwards the app
 * keeps touring its own areas, the scene leans a few degrees toward the pointer, and it
 * settles flat as the page scrolls. Reduced motion shows it settled and still.
 * Every figure is illustrative.
 */
export function HomeHero() {
  const scene = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = scene.current;
    if (!node) return;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!fine.matches || still.matches) return;
    let frame = 0;
    const move = (event: PointerEvent) => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const x = event.clientX / window.innerWidth - 0.5;
        const y = event.clientY / window.innerHeight - 0.5;
        node.style.setProperty("--mx", (x * 6).toFixed(2));
        node.style.setProperty("--my", (y * -4).toFixed(2));
      });
    };
    window.addEventListener("pointermove", move, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
    };
  }, []);

  return (
    <section className="s-hx">
      <div className="s-hx__spot" aria-hidden="true" />
      <div className="s-wrap relative z-[2] text-center">
        <h1 className="s-hx__title">Your trading, finally understood.</h1>
        <p className="s-lead s-hx__lead mx-auto mt-4 max-w-[46rem] leading-[1.55]">
          Vertsai connects your trades, plans, trading costs, strategies and habits and shows the
          patterns behind your results, and an AI Coach helps you review your own trades. All in
          one place.
        </p>
        <div className="s-hx__cta mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
          <Link href="/signup" className="s-btn s-btn--primary">
            Start improving
          </Link>
          <Link href="/product" className="s-link text-[0.9375rem]">
            See how it works
          </Link>
        </div>
      </div>

      <div className="s-hx__stage">
        <div ref={scene} className="s-hx__scene">
          <div className="s-hx__rise">
            <div className="s-hx__app">
              <AppTour />
              <span className="s-hx__sheen" aria-hidden="true" />
            </div>

            <div className="s-hx__float s-hx__float--coach" aria-hidden="true">
              <CoachFace id="female" size={30} />
              <p>
                <b>Nora</b>
                Your plan-followed days average twice the R. Protect your mornings.
              </p>
            </div>
            <div className="s-hx__float s-hx__float--score" aria-hidden="true">
              <span className="s-hx__ring">
                <svg viewBox="0 0 44 44">
                  <circle cx="22" cy="22" r="18" />
                  <circle cx="22" cy="22" r="18" className="s-hx__ring-fill" />
                </svg>
                <b>9</b>
              </span>
              <p>
                <span>Execution</span>
                ES long, on plan
                <em>+$310</em>
              </p>
            </div>
            <div className="s-hx__float s-hx__float--week" aria-hidden="true">
              <p>This week</p>
              <div>
                {[1, 2, 1, 1, 1].map((d, i) => (
                  <i key={i} data-k={d} />
                ))}
              </div>
            </div>
          </div>
        </div>
        <div className="s-hx__floor" aria-hidden="true" />
      </div>
    </section>
  );
}
