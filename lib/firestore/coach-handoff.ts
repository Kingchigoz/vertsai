import "server-only";

import { developmentHandoff } from "@/lib/development/coach-handoff";
import { insightHandoff } from "@/lib/insights/coach-handoff";
import type { FactSheet, Subject } from "@/lib/coach-room";

/**
 * Opening Coach from somewhere else in Vertsai, with context.
 *
 * A surface hands Coach a reference (a Subject kind of its own, holding ids only), never
 * content: nothing travels through the URL or the form but those ids. Coach resolves the
 * reference here, beneath the trader's uid, through that surface's own reader, and turns the
 * neutral description it returns into Coach's fact sheet. Coach never computes for the surface,
 * and the surface never learns Coach's internals.
 *
 * Adding a surface is one Subject kind (lib/coach-room) and one case in resolveHandoff below.
 */

export interface HandoffContext {
  title: string;
  headline: string;
  sections: { title: string; rows: { label: string; value: string; computed: boolean }[] }[];
  gaps: string[];
  /** The one account it is about, or null when it spans the trader's accounts. */
  accountId: string | null;
}

export type HandoffSubject = Extract<Subject, { kind: "insight" | "development" }>;

export async function resolveHandoff(uid: string, subject: HandoffSubject): Promise<HandoffContext | null> {
  switch (subject.kind) {
    case "insight":
      return insightHandoff(uid, subject.scope, subject.ref);
    case "development":
      return developmentHandoff(uid, subject.focusId);
  }
}

/** The description as Coach's own fact sheet: Vertsai's figures marked as computed, the rest as records. */
export function handoffSheet(context: HandoffContext): FactSheet {
  return {
    headline: context.headline,
    sections: context.sections.map((section) => ({
      title: section.title,
      rows: section.rows.map((row) => ({ label: row.label, value: row.value, source: row.computed ? ("computed" as const) : ("record" as const) })),
    })),
    gaps: context.gaps,
  };
}
