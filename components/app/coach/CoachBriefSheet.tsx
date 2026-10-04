import Link from "next/link";

import { cn } from "@/lib/cn";
import { briefClauses, type BriefClause, type CoachProfile, type SetupStage } from "@/lib/coach";

/**
 * The coaching brief: what the trader has told their coach, as a few plain sentences.
 *
 * The sentences are the trader's own answers set into fixed wording, grouped the way they
 * were asked (the coach, about you, focus, rhythm), so each group can be changed in one
 * place. Nothing here is written by anything but the trader.
 *
 * Three uses, one composition:
 *   - live:    beside the setup questions, filling in as they are answered; unanswered
 *              sentences say faintly what will go there.
 *   - final:   the finish and the brief page, with an Edit link on every group.
 *   - compact: the workspace's reminder of the brief, without the coach line or the note.
 */
type Mode = "live" | "final" | "compact";

const GROUPS: { stage: SetupStage | "coach"; label: string; keys: BriefClause["key"][] }[] = [
  { stage: "coach", label: "Your coach", keys: ["coach"] },
  { stage: "you", label: "About you", keys: ["name", "experience", "goal"] },
  { stage: "focus", label: "Focus", keys: ["focus"] },
  { stage: "rhythm", label: "Rhythm", keys: ["style", "rhythm", "note"] },
];

export function editHref(stage: SetupStage | "coach"): string {
  return stage === "coach" ? "/app/ai-coach/coach" : `/app/ai-coach/setup?stage=${stage}`;
}

export function CoachBriefSheet({
  profile,
  mode,
  current,
  className,
}: {
  profile: CoachProfile;
  mode: Mode;
  /** The stage being answered, during live setup. */
  current?: SetupStage;
  className?: string;
}) {
  const clauses = briefClauses(profile);
  const byKey = new Map(clauses.map((clause) => [clause.key, clause]));
  const groups = mode === "compact" ? GROUPS.filter((group) => group.stage !== "coach") : GROUPS;

  return (
    <div className={cn("divide-line divide-y", className)}>
      {groups.map((group) => {
        const lines = group.keys
          .map((key) => byKey.get(key))
          .filter((clause): clause is BriefClause => clause !== undefined)
          .filter((clause) => !(mode === "compact" && clause.key === "note"));
        const answered = lines.some((clause) => clause.text !== null);
        const active = mode === "live" && group.stage === current;
        return (
          <section
            key={group.stage}
            aria-label={group.label}
            className={cn(
              "py-4 first:pt-0 last:pb-0",
              mode === "compact" && "py-3",
            )}
          >
            <div className="flex items-baseline justify-between gap-4">
              <h3 className={cn("label", active ? "text-text" : "text-faint")}>
                {group.label}
              </h3>
              {mode === "final" && answered ? (
                <Link
                  href={editHref(group.stage)}
                  className="text-muted hover:text-text focus-visible:ring-accent/70 -my-3 inline-flex min-h-11 items-center rounded-md px-2 text-small underline-offset-4 transition-colors hover:underline focus-visible:ring-2 focus-visible:outline-none"
                >
                  Edit<span className="sr-only"> {group.label.toLowerCase()}</span>
                </Link>
              ) : null}
            </div>
            {/* The trader's own words: a name or a note may be one unbroken run, which wraps rather than run off a phone. */}
            <p className={cn("mt-2 break-words", mode === "compact" ? "text-small leading-relaxed" : "text-[1.0625rem] leading-[1.6] tracking-[-0.005em]")}>
              {lines.map((clause, index) =>
                clause.text === null ? (
                  mode === "live" ? (
                    <span key={clause.key} className="text-faint">
                      {index > 0 ? " " : ""}
                      {clause.pending}.
                    </span>
                  ) : null
                ) : clause.key === "note" ? (
                  <span key={clause.key} className="text-muted mt-3 block whitespace-pre-line italic">
                    &ldquo;{clause.text}&rdquo;
                  </span>
                ) : (
                  /* In setup, a sentence that has just been answered fades in where its hint was. Elsewhere it is simply there. */
                  <span key={clause.key} className={cn(mode === "live" && "ease-out-soft transition-opacity duration-500 motion-safe:starting:opacity-0")}>
                    {index > 0 ? " " : ""}
                    {clause.text}
                  </span>
                ),
              )}
            </p>
          </section>
        );
      })}
    </div>
  );
}
