"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";

/**
 * Plays a CSS reveal once as its block comes into view, by setting `data-shown` from
 * "static" (server render, finished) to "waiting" (hidden, instantly) to "played". The
 * reveal itself lives in site.css under `[data-shown]`. Without JavaScript, or with
 * reduced motion, the finished state is what shows.
 */
export function PlayOnce({
  className,
  threshold = 0.4,
  children,
}: {
  className?: string;
  threshold?: number;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<"static" | "waiting" | "played">("static");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const hide = setTimeout(() => setShown((s) => (s === "static" ? "waiting" : s)), 0);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        // Let the hidden state paint first, so a block on screen at load still plays.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setShown("played"));
        });
      },
      { threshold },
    );
    observer.observe(node);
    return () => {
      clearTimeout(hide);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, [threshold]);

  return (
    <div ref={ref} className={cn("s-once", className)} data-shown={shown}>
      {children}
    </div>
  );
}
