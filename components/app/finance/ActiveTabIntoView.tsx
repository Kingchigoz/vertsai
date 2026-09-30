"use client";

import { useEffect, useRef } from "react";

/**
 * On a phone the five tabs scroll sideways, and the current one can start out of sight.
 * This centres the active tab inside its own strip on arrival. It moves the strip only,
 * never the page, so it cannot pull the reader away from where they are.
 */
export function ActiveTabIntoView() {
  const marker = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const strip = marker.current?.parentElement?.querySelector("ul");
    const active = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !active || strip.scrollWidth <= strip.clientWidth) return;
    const offset = active.getBoundingClientRect().left - strip.getBoundingClientRect().left + strip.scrollLeft;
    const target = offset - (strip.clientWidth - active.offsetWidth) / 2;
    strip.scrollLeft = Math.max(0, Math.min(target, strip.scrollWidth - strip.clientWidth));
  }, []);
  return <span ref={marker} hidden />;
}
