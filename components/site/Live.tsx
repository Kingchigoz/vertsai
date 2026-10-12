"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";

/**
 * Runs the looping demos inside it only while they are on screen.
 *
 * The demos are CSS animations, which are cheap, but a page of them still keeps the
 * compositor busy on a phone for nothing a visitor can see. Off screen they pause
 * (site.css: `.s-live:not([data-live="true"])`), and resume where they left off.
 */
export function Live({
  children,
  className,
  as: Tag = "div",
}: {
  children: React.ReactNode;
  className?: string;
  as?: "div" | "section";
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Running until measured, so the first paint (and a visitor without JavaScript) sees
  // every demo correctly; the observer then pauses whatever is off screen.
  const [live, setLive] = useState(true);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const observer = new IntersectionObserver(
      ([entry]) => setLive(entry.isIntersecting),
      { rootMargin: "120px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag ref={ref} data-live={live} className={cn("s-live", className)}>
      {children}
    </Tag>
  );
}
