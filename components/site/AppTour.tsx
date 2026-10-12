"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";

import { AREA_DEMOS } from "@/components/site/AreaDemo";
import { PRODUCT_GROUPS, areaHref, areasInGroup } from "@/lib/product-content";

/**
 * The homepage opening picture: the Vertsai app, touring itself.
 *
 * A frame drawn after the real app — its rail of every area, with the official mark at
 * the top — and a main pane that shows each area working, one at a time, about five
 * seconds each. A line under the active rail item shows how long it has left. Choosing
 * an area jumps there and stops the tour for that visitor; it also waits while off
 * screen and never advances under reduced motion. Everything shown is illustrative.
 */
const TOUR = PRODUCT_GROUPS.flatMap((group) => areasInGroup(group.slug));
const STEP_MS = 5200;
/* The coach's conversation needs longer to play out than a screen does to read. */
const stepFor = (slug: string) => (slug === "coach" ? 8200 : STEP_MS);

export function AppTour() {
  const [index, setIndex] = useState(0);
  const [touring, setTouring] = useState(true);
  const [visible, setVisible] = useState(true);
  const [reduced, setReduced] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.25,
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const running = touring && visible && !reduced;

  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % TOUR.length), stepFor(TOUR[index].slug));
    return () => clearTimeout(timer);
  }, [running, index]);

  const area = TOUR[index];
  const Demo = AREA_DEMOS[area.slug];

  function choose(i: number) {
    setTouring(false);
    setIndex(i);
  }

  return (
    <div ref={ref} className="s-app s-live" data-live={visible}>
      <div className="s-window__bar">
        <span className="s-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <b>Vertsai</b>
        <span className="s-tag">Illustrative</span>
      </div>

      <div className="s-app__body">
        <div className="s-app__rail" role="group" aria-label="Areas in the example app">
          <Image
            src="/brand/vertsai-symbol.svg"
            alt=""
            width={165}
            height={150}
            className="mb-5 hidden h-5 w-auto lg:block"
          />
          {TOUR.map((a, i) => {
            const Icon = a.icon;
            const on = i === index;
            return (
              <button
                key={a.slug}
                type="button"
                className="s-app__item"
                aria-current={on ? "true" : undefined}
                onClick={() => choose(i)}
              >
                <Icon className="size-4 shrink-0" strokeWidth={1.6} aria-hidden="true" />
                <span>{a.label}</span>
                {on && running ? (
                  <i key={index} className="s-app__progress" style={{ animationDuration: `${stepFor(a.slug)}ms` }} />
                ) : null}
              </button>
            );
          })}
        </div>

        <div className="s-app__main" aria-live={touring ? "off" : "polite"}>
          <div key={area.slug} className="s-swap">
            <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
              <h2 className="text-[1.25rem] font-medium tracking-[-0.02em]">{area.label}</h2>
              <Link href={areaHref(area)} className="s-link text-[0.875rem]">
                More on {area.label}
              </Link>
            </div>
            <p className="s-small mt-1">{area.summary}</p>
            <div className="s-app__demo mt-5">{Demo ? <Demo bare /> : null}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
