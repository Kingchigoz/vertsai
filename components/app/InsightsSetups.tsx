import Link from "next/link";
import { ArrowUpRight } from "lucide-react";

import { TallyBand, TallyKey } from "@/components/app/InsightsMarks";
import { cn } from "@/lib/cn";
import type { SetupRow, SetupView } from "@/lib/trading/insight-presentation";

/**
 * How faithfully each setup has been run, and one of them opened.
 *
 * ─── What is deliberately absent ───────────────────────────────────────────────────
 *
 * No money, no win rate, no ranking. A trade is reviewed against the setup revision in force
 * when the trader answered, so what the engine can defend is the link between a setup and how
 * faithfully it was run — never between a setup and what it earned. A trader reading "best
 * setup" here would be reading a claim that was never made, from evidence that cannot carry
 * it.
 *
 * ─── Length is the sample ──────────────────────────────────────────────────────────
 *
 * Every band runs to how much trading its setup carries, against the busiest one. A setup run
 * three times draws a stub beside one run forty times, so a perfect record on a handful
 * cannot look like a perfect record on a season — which is exactly what a fixed-width
 * proportion would let it do. Below the engine's own floor the band is not drawn at all and
 * the counts carry the reading alone.
 *
 * ─── Opening one, and what it can offer ────────────────────────────────────────────
 *
 * A row opens at an address, so a trader can send a coach the setup they are worried about.
 * What opens is the full tally and a way into the playbook — deliberately not a way into
 * those trades, because the journal filters on an account and a day range and nothing else.
 * A link that quietly dropped the setup from the scope would send somebody to a list that is
 * not the one they asked for.
 */
export function InsightsSetups({
  view,
  href,
  closeHref,
}: {
  view: SetupView;
  /** Opens a setup, keeping whatever scope the page is already under. */
  href: (setupId: string) => string;
  closeHref: string;
}) {
  return (
    <div className="grid gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <ul className="border-line border-t">
          {view.rows.map((row) => {
            const open = view.selected?.setupId === row.setupId;

            return (
              <li key={row.setupId} className="border-line border-b">
                <Link
                  href={open ? closeHref : href(row.setupId)}
                  aria-current={open ? "true" : undefined}
                  className={cn(
                    "group -mx-3 block rounded-lg px-3 py-4 transition-colors duration-150",
                    open ? "bg-surface" : "hover:bg-surface/50",
                  )}
                >
                  {/*
                   * Three columns, and the share is one of them. Across a real playbook this
                   * figure runs from fourteen per cent to eighty-one, and it is the most
                   * valuable thing on the screen for a trader with years of record. It still
                   * sits in a volume-ordered list, so the eye does the comparing and Vertsai
                   * ranks nothing.
                   */}
                  <span className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6">
                    <span
                      className={cn(
                        "min-w-0 truncate text-body transition-colors duration-150",
                        open ? "text-accent" : "group-hover:text-accent",
                      )}
                    >
                      {row.name}
                    </span>
                    <span className="shrink-0 text-right tabular-nums">
                      <span className="sr-only">{row.sentence}</span>
                      {row.percent ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "block text-[1.0625rem] leading-none font-light tracking-[-0.02em]",
                            open ? "text-accent" : "text-text",
                          )}
                        >
                          {row.percent}
                        </span>
                      ) : (
                        <span
                          aria-hidden="true"
                          className="text-faint block text-small leading-none"
                        >
                          too few to draw
                        </span>
                      )}
                    </span>

                    <span aria-hidden="true" className="text-faint mt-2 text-small tabular-nums">
                      {row.compact}
                    </span>
                  </span>

                  <TallyBand
                    segments={row.segments}
                    drawn={row.drawable}
                    extent={row.extent.value}
                    height="h-1.5"
                    className="mt-3.5"
                  />
                </Link>
              </li>
            );
          })}
        </ul>

        <p className="text-faint mt-5 max-w-[62ch] text-small">
          {view.remainder ? `${view.remainder} ` : ""}
          {view.attributed.sentence}
        </p>
      </div>

      {view.selected ? (
        <Opened row={view.selected} closeHref={closeHref} />
      ) : (
        <div className="border-line rounded-2xl border border-dashed p-6">
          <p className="text-muted max-w-[34ch] text-small">
            Open a setup to see every answer you gave under it. Vertsai attaches no money to a
            setup, so nothing here will tell you which one earns more.
          </p>
        </div>
      )}
    </div>
  );
}

function Opened({ row, closeHref }: { row: SetupRow; closeHref: string }) {
  return (
    <aside
      aria-label={`${row.name}, opened`}
      className="bg-surface border-line h-fit rounded-2xl border p-6"
    >
      <div className="flex items-start justify-between gap-4">
        <h3 className="min-w-0 text-body">{row.name}</h3>
        <Link
          href={closeHref}
          className="text-faint hover:text-text shrink-0 text-small transition-colors duration-150"
        >
          Close
        </Link>
      </div>

      <p className="text-muted mt-4 text-small">{row.sentence}</p>

      <TallyBand segments={row.segments} drawn={row.drawable} className="mt-6" />
      <TallyKey segments={row.segments} shares={row.drawable} className="mt-4" />

      {!row.drawable ? (
        <p className="text-faint mt-5 text-small">
          Too few reviews under this setup to draw a proportion from. The counts are the whole
          reading.
        </p>
      ) : null}

      {row.inPlaybook ? (
        <Link
          href={`/app/playbook/${row.setupId}`}
          className="group text-muted hover:text-accent border-line mt-6 flex items-center justify-between gap-4 border-t pt-5 text-small transition-colors duration-150"
        >
          Open in your playbook
          <ArrowUpRight
            className="size-3.5 shrink-0 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </Link>
      ) : (
        <p className="text-faint border-line mt-6 border-t pt-5 text-small">
          This historical setup is no longer in your playbook.
        </p>
      )}
    </aside>
  );
}
