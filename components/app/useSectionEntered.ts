"use client";

import { createElement, useEffect, useState, type HTMLAttributes } from "react";

/** A fresh registry represents a full page load; nothing is persisted to storage. */
export function createSectionRegistry() {
  const entered = new Set<string>();
  return {
    hasEntered: (key: string) => entered.has(key),
    markEntered: (key: string) => { entered.add(key); },
  };
}

const sections = createSectionRegistry();

/** Snapshot once per mount: recording the visit must not cut its entrance short. */
export function useSectionEntered(key: string): boolean {
  const [entered] = useState(() => sections.hasEntered(key));
  useEffect(() => { sections.markEntered(key); }, [key]);
  return entered;
}

/** Keep server-rendered content on the server, replacing only its existing root. */
export function SectionEntered({ as = "div", sectionKey, ...props }: HTMLAttributes<HTMLElement> & { as?: "div" | "ul" | "section"; sectionKey: string }) {
  const entered = useSectionEntered(sectionKey);
  return createElement(as, { ...props, "data-entered": entered ? "" : undefined });
}
