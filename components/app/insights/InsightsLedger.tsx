"use client";

/**
 * Insights, redesign "the ledger" (2026-10-14; preview `app/app/zz-ins-redesign`).
 *
 * Insights reads like the two sides of a ledger: what is working for you beside what is worth a
 * look, each finding one plain sentence with its figure and how strong the evidence is. What changed
 * lately runs above them, and "What Vertsai sees" (the AI summary the wording request already
 * returns; handoff 4ac) leads the page as one line. Opening a finding expands it in place, in its own
 * column, and its evidence is drawn as the trades themselves where the finding carries them: every
 * trade a tick up (made) or down (lost) from a zero line, the finding's group lit, what it is set
 * against dimmed, each group's average marked across it.
 *
 * Same inputs and the same behaviour as the screen it replaces (InsightsScreen): the one wording
 * request (asked once, with a fresh App Check token; the server decides), Ask Coach through the same
 * handoff (StartForm), Development's "Work on this" where it can follow a finding, the days and the
 * month in Calendar, "How Vertsai arrived at this", and the open finding kept in the address
 * (?insight=) so Back from Calendar or Coach lands on it. A report with no findings keeps the existing
 * screen's answer (InsightsScreen draws it).
 *
 * Motion: a finding's ticks rise once when it opens (transform only, 260ms, capped stagger). No
 * loops, no blur, no glow. Reduced motion shows them at once.
 */

import Link from "next/link";
import { useSectionEntered } from "@/components/app/useSectionEntered";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown, Compass, LoaderCircle, MessageCircle } from "lucide-react";

import { wordInsightsAction } from "@/app/app/insights/actions";
import { StartForm } from "@/components/app/coach/room/StartForm";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { insightsAppCheckToken } from "@/lib/insights/app-check-client";
import { insightIdFromRef } from "@/lib/insights/handoff-ref";
import type { InsightSummary, InsightVisual } from "@/lib/insights/types";
import { briefingParts, insightsView, type InsightView, type InsightsView } from "@/lib/insights/view";

import { CompareBars, LossBars, MONEY_TONES, toneClass } from "./InsightCharts";
import { InsightsScreen } from "./InsightsScreen";

type Props = Parameters<typeof InsightsScreen>[0];
type Development = Readonly<Record<string, { kind: "work" | "view"; href: string }>>;

const MOTION = `
.il-tick { transform-origin: 50% 100%; transition: transform 260ms cubic-bezier(0.23,1,0.32,1); transition-delay: var(--d, 0ms); }
.il-tick[data-down] { transform-origin: 50% 0%; }
.il-hidden .il-tick { transform: scaleY(0); }
.il-open { animation: il-open 240ms cubic-bezier(0.23,1,0.32,1) both; }
@keyframes il-open { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.il-in { animation: il-in 500ms ease-out both; }
@keyframes il-in { from { opacity: 0; } to { opacity: 1; } }
.il-chev { transition: transform 200ms cubic-bezier(0.23,1,0.32,1); }
@media (hover: hover) and (pointer: fine) { .il-row:hover { background-color: color-mix(in oklab, var(--color-text) 3%, transparent); } }
@media (prefers-reduced-motion: reduce) { .il-tick { transition: none; } .il-hidden .il-tick { transform: none; } .il-open, .il-in { animation: none; } .il-chev { transition: none; } }
`;

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function InsightsLedger(props: Props) {
  const entered = useSectionEntered("insights");
  const { report, accountNames, hadPrevious, initialWording, initialSummary, wording, chooser, initialSelected, scopeParam, development = {} } = props;
  const [words, setWords] = useState(initialWording);
  const [summary, setSummary] = useState<InsightSummary | null>(initialSummary);
  const [summaryPending, setSummaryPending] = useState(() => Boolean(wording?.summary) && !initialSummary);
  const [arrived, setArrived] = useState(false);
  /* One request per report version, however often the effect runs (development runs effects twice). */
  const request = useRef<{ version: string; answer: Promise<Awaited<ReturnType<typeof wordInsightsAction>>> } | null>(null);

  useEffect(() => {
    if (!wording) return;
    if (request.current?.version !== wording.datasetVersion) {
      request.current = {
        version: wording.datasetVersion,
        answer: insightsAppCheckToken().then((token) => wordInsightsAction(wording.account, wording.datasetVersion, token)),
      };
    }
    let live = true;
    request.current.answer
      .then((result) => {
        if (live && result.ok) {
          setWords(result.items);
          setSummary(result.summary);
          setArrived(true);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (live) setSummaryPending(false);
      });
    return () => {
      live = false;
    };
  }, [wording]);

  const view = useMemo(() => insightsView(report, words, accountNames, hadPrevious), [report, words, accountNames, hadPrevious]);
  const briefing = useMemo(() => briefingParts(summary, accountNames), [summary, accountNames]);

  /* The open finding: the one the address names, else the lead. The address follows it, as before. */
  const address = useSearchParams();
  const [open, setOpen] = useState<string | null>(() => {
    const named = [insightIdFromRef(address.get("insight") ?? ""), initialSelected].find((id) => id && view.all.some((i) => i.id === id));
    return named ?? view.lead?.id ?? null;
  });
  const toggle = (insight: InsightView) => {
    const next = open === insight.id ? null : insight.id;
    setOpen(next);
    if (next && insight.coach) {
      const query = new URLSearchParams({ account: scopeParam, insight: insight.coach.ref });
      window.history.replaceState(null, "", `/app/insights?${query.toString()}`);
    }
  };

  /* Nothing found yet: the existing screen's answer (what was checked, and what is still needed). */
  if (!view.all.length) return <InsightsScreen {...props} />;

  const lately = view.all.filter((i) => i.group === "Lately");
  const working = view.all.filter((i) => i.group === "Working for you");
  const look = view.all.filter((i) => i.group === "Worth a look");
  const counts = [working.length ? `${plural(working.length, "thing")} working for you` : null, look.length ? `${look.length} worth a look` : null].filter(Boolean).join(", ");

  return (
    <div data-entered={entered ? "" : undefined} className={MONEY_TONES}>
      <style>{MOTION}</style>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[clamp(1.75rem,3vw,2.25rem)] leading-tight font-semibold tracking-[-0.03em]">Insights</h1>
          <p className="text-muted mt-1 text-small text-balance [overflow-wrap:anywhere]">
            {view.summary}.{counts ? ` ${counts}.` : ""}
          </p>
        </div>
        {chooser}
      </header>

      {/* What Vertsai sees: one line across the findings, when the AI summary passed Vertsai's checks. */}
      {briefing ? (
        <p className={cn("text-text mt-6 max-w-[64ch] text-[clamp(1.125rem,1.5vw,1.375rem)] leading-snug font-medium tracking-[-0.01em] text-balance", arrived && "il-in")}>
          {briefing.map((part, i) => (part.account ? <span key={i} className="text-accent-ink">{part.text}</span> : <span key={i}>{part.text}</span>))}
        </p>
      ) : summaryPending ? (
        <div aria-hidden="true" className="mt-6 grid max-w-[64ch] gap-2.5">
          <span className="bg-text/[0.07] block h-4 w-11/12 rounded-full motion-safe:animate-pulse" />
          <span className="bg-text/[0.07] block h-4 w-2/3 rounded-full motion-safe:animate-pulse" />
        </div>
      ) : null}

      {/* Lately: what changed recently, across the top. */}
      {lately.length ? (
        <section aria-labelledby="ins-lately" className={cn(glass.tile, "mt-6 overflow-hidden")}>
          <h2 id="ins-lately" className="text-muted border-line border-b px-5 py-3 text-small font-medium sm:px-6">
            Lately
          </h2>
          <div className={cn("grid", lately.length > 1 && "lg:grid-cols-2")}>
            {lately.map((f, i) => (
              <div key={f.id} className={cn("min-w-0", i > 0 && "border-line border-t lg:border-t-0 lg:border-l", i > 1 && "lg:border-t")}>
                <Row f={f} open={open === f.id} onToggle={() => toggle(f)} />
              </div>
            ))}
          </div>
          {lately.some((f) => f.id === open) ? <Body f={lately.find((f) => f.id === open)!} development={development} wide /> : null}
        </section>
      ) : null}

      {/*
       * The ledger: what is working, beside what is worth a look. From xl an opened finding keeps its
       * row, marked, in its column, and its details open in one panel across both columns (King,
       * 2026-10-14, "use the full-width one"), so neither side runs far past the other. Below xl it
       * opens in place.
       */}
      {(() => {
        const opened = [...working, ...look].find((f) => f.id === open) ?? null;
        const group = opened ? (working.includes(opened) ? { label: "Working for you", tone: "text-accent-ink" } : { label: "Worth a look", tone: "text-caution" }) : null;
        return (
          <>
            <div className="mt-4 grid items-start gap-4 xl:mt-5 xl:grid-cols-2 xl:gap-5">
              <Column title="Working for you" note="Keep doing these" tone="text-accent-ink" findings={working} open={open} onToggle={toggle} development={development} empty="Nothing stands out as working yet. As more trades close, this fills in." />
              <Column title="Worth a look" note="Where results could improve" tone="text-caution" findings={look} open={open} onToggle={toggle} development={development} empty="Nothing needs a look right now." />
            </div>
            {opened && group ? (
              <section aria-label={`${opened.title}, opened`} className={cn(glass.tile, "mt-4 hidden overflow-hidden xl:mt-5 xl:block")}>
                <div className="border-line flex items-start justify-between gap-6 border-b px-6 py-4">
                  <div className="min-w-0">
                    <p className={cn("text-[0.75rem] font-medium", group.tone)}>
                      {group.label}
                      {opened.origin ? <span className="text-faint font-normal">, {opened.origin.label}</span> : null}
                    </p>
                    <h3 className="text-text mt-0.5 text-[1.25rem] leading-snug font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">{opened.title}</h3>
                  </div>
                  <button type="button" onClick={() => toggle(opened)} className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2 text-small font-medium focus-visible:outline-2">
                    Close
                    <ChevronDown className="size-4 rotate-180" aria-hidden="true" />
                  </button>
                </div>
                <Body f={opened} development={development} wide />
              </section>
            ) : null}
            <Method view={view} several={Object.keys(accountNames).length > 1} />
          </>
        );
      })()}
    </div>
  );
}

function Column({ title, note, tone, findings, open, onToggle, development, empty }: { title: string; note: string; tone: string; findings: InsightView[]; open: string | null; onToggle: (f: InsightView) => void; development: Development; empty: string }) {
  return (
    <section aria-label={title} className={cn(glass.tile, "min-w-0 overflow-hidden")}>
      <div className="border-line flex items-baseline justify-between gap-4 border-b px-5 py-3 sm:px-6">
        <h2 className={cn("text-small font-medium", tone)}>
          {title} <span className="text-faint ml-1 font-normal tabular-nums">{findings.length}</span>
        </h2>
        <span className="text-faint text-[0.75rem]">{note}</span>
      </div>
      {findings.length ? (
        <ul>
          {findings.map((f, i) => (
            <li key={f.id} className={cn("relative", i > 0 && "border-line border-t")}>
              {/* From xl the opened row is marked here and its details open below both columns. */}
              {open === f.id ? <span aria-hidden="true" className="bg-accent absolute inset-y-3 left-0 hidden w-0.5 rounded-r-full xl:block" /> : null}
              <Row f={f} open={open === f.id} onToggle={() => onToggle(f)} />
              {open === f.id ? <Body f={f} development={development} className="xl:hidden" /> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-faint px-5 py-6 text-[0.875rem] sm:px-6">{empty}</p>
      )}
    </section>
  );
}

/* One finding, closed: its sentence, its figure, how strong. The whole row opens it. */
function Row({ f, open, onToggle }: { f: InsightView; open: boolean; onToggle: () => void }) {
  const figure = f.key ? { value: f.key.value, label: f.key.label, tone: f.key.tone } : f.highlight ? { value: f.highlight.value, label: f.highlight.label, tone: f.highlight.tone ?? null } : null;
  return (
    <button type="button" aria-expanded={open} onClick={onToggle} className="il-row group focus-visible:outline-accent-ink relative grid w-full grid-cols-1 items-start gap-x-6 gap-y-2 px-5 py-4 pr-12 text-left transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-6 sm:pr-6">
      <span className="min-w-0">
        {f.origin ? <span className="text-faint mb-1 block truncate text-[0.75rem]">{f.origin.label}</span> : null}
        <span className={cn("text-text block text-[1.0625rem] leading-snug font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]", open && "sm:text-[1.25rem]")}>
          {f.title}
          {f.isNew ? <span className="border-accent/40 text-accent-ink ml-2 inline-block translate-y-[-2px] rounded-full border px-2 py-px align-middle text-[0.6875rem] font-medium">New</span> : null}
        </span>
        <span className="text-faint mt-1.5 flex items-baseline gap-2 text-[0.75rem]">
          <Dots strong={f.confidence === "strong"} />
          <span className="min-w-0">
            {f.confidence === "strong" ? "Strong" : "Moderate"} evidence, {/^[A-Z][a-z]/u.test(f.sample) ? f.sample[0]!.toLowerCase() + f.sample.slice(1) : f.sample}
          </span>
        </span>
      </span>
      <span className="flex items-start gap-3">
        {figure ? (
          <span className="sm:text-right">
            <span className={cn("block text-[1.0625rem] font-semibold whitespace-nowrap tabular-nums", toneClass(figure.tone ?? undefined) ?? "text-text")}>{figure.value}</span>
            <span className="text-faint block text-[0.75rem] whitespace-nowrap tabular-nums">{figure.label}</span>
          </span>
        ) : null}
        <ChevronDown className={cn("il-chev text-faint group-hover:text-text mt-1 size-4 shrink-0 max-sm:absolute max-sm:top-4 max-sm:right-5", open && "rotate-180")} aria-hidden="true" />
      </span>
    </button>
  );
}

/* How strong the evidence is: three marks, filled to the strength. */
function Dots({ strong }: { strong: boolean }) {
  return (
    <span className="inline-flex shrink-0 items-end gap-[2px]" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn("w-[3px] rounded-[1px]", i < (strong ? 3 : 2) ? "bg-text/70" : "bg-text/15")} style={{ height: 5 + i * 3 }} />
      ))}
    </span>
  );
}

/* One finding, open: the trades behind it, why it matters, the days, what to do, how Vertsai got there. */
function Body({ f, development, wide, className }: { f: InsightView; development: Development; wide?: boolean; className?: string }) {
  const dev = development[f.id] ?? null;
  return (
    <div className={cn("il-open border-line bg-bg/30 border-t px-5 pt-5 pb-6 sm:px-6", wide && "lg:grid lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-10", className)}>
      <div className="min-w-0">
        <p className="text-muted text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{f.observation}</p>
        <div className="mt-5">
          <Evidence f={f} />
        </div>
        <p className="text-faint mt-3 text-[0.75rem]">{f.visual?.kind === "days" ? `This run: ${f.dates}` : f.dates}</p>
      </div>
      <div className={cn("min-w-0", wide ? "mt-6 lg:mt-0" : "mt-6")}>
        <p className="text-faint text-[0.75rem]">Why it matters</p>
        <p className="text-text mt-1.5 max-w-[60ch] text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{f.why}</p>

        {f.days.length || f.calendar ? (
          <>
            <p className="text-faint mt-5 text-[0.75rem]">The days behind it</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {f.days.map((day) => (
                <Link key={`${day.href}-${day.label}`} href={day.href} className="border-line text-muted hover:text-text hover:border-line-strong max-w-full rounded-full border px-2.5 py-1 text-[0.75rem] tabular-nums [overflow-wrap:anywhere] transition-colors duration-150">
                  {day.label}
                </Link>
              ))}
              {f.calendar ? (
                <Link href={f.calendar.href} title={`In Calendar: ${f.calendar.detail}`} className="text-muted hover:text-text inline-flex items-center gap-1 px-1.5 py-1 text-[0.75rem] transition-colors duration-150">
                  Open {f.calendar.label}
                  <ArrowUpRight className="size-3" aria-hidden="true" />
                  <span className="sr-only">in Calendar, {f.calendar.detail}</span>
                </Link>
              ) : null}
            </div>
          </>
        ) : null}

        <div className="mt-6 flex flex-wrap items-start gap-2.5">
          {dev ? (
            <Link href={dev.href} className="bg-text text-bg inline-flex h-9 items-center gap-2 rounded-full px-4 text-small font-semibold transition-transform duration-150 active:scale-[0.97]">
              <Compass className="size-4" strokeWidth={2} aria-hidden="true" />
              {dev.kind === "view" ? "View development focus" : "Work on this"}
            </Link>
          ) : null}
          {f.coach ? (
            <StartForm subject={{ kind: "insight", scope: f.coach.scope, ref: f.coach.ref }}>
              {({ pending, error }) => (
                <>
                  <button type="submit" disabled={pending} className="border-line-strong text-text hover:bg-text/5 inline-flex h-9 items-center gap-2 rounded-full border px-4 text-small transition-colors duration-150">
                    {pending ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <MessageCircle className="size-4" strokeWidth={2} aria-hidden="true" />}
                    {pending ? "Opening Coach" : "Ask Coach about this"}
                  </button>
                  {error ? <p className="text-error mt-2 text-small">{error}</p> : null}
                </>
              )}
            </StartForm>
          ) : null}
        </div>

        <details className="group mt-5">
          <summary className="text-muted hover:text-text focus-visible:outline-accent-ink flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-[0.8125rem] transition-colors duration-150 focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
            <ChevronDown className="il-chev size-3.5 group-open:rotate-180" aria-hidden="true" />
            How Vertsai arrived at this
          </summary>
          <div className="mt-3 grid gap-4">
            <p className="text-muted max-w-[60ch] text-[0.875rem] leading-relaxed">{f.method}</p>
            {f.facts.length ? (
              <dl className="grid max-w-[28rem] gap-y-2">
                {f.facts.map((fact) => (
                  <div key={fact.label} className="flex items-baseline justify-between gap-6">
                    <dt className="text-muted min-w-0 text-[0.8125rem]">{fact.label}</dt>
                    <dd className={cn("shrink-0 text-[0.8125rem] font-medium tabular-nums", toneClass(fact.tone) ?? "text-text")}>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        </details>
      </div>
    </div>
  );
}

/* ── the evidence, drawn ──────────────────────────────────────────────────────────── */

function Evidence({ f }: { f: InsightView }) {
  const v = f.visual;
  if (!v) return <CompareBars insight={f} />;
  if (v.kind === "spread") return <TradeTicks f={f} v={v} />;
  if (v.kind === "curve") return <CurveLine f={f} v={v} />;
  if (v.kind === "days") return <DayRun v={v} />;
  if (v.kind === "bars") return <LossBars visual={v} currency={f.currency} />;
  return <AccountPairs f={f} />;
}

/* Every trade in both groups as a tick from the zero line; the finding's group lit, each group's average marked. */
function TradeTicks({ f, v }: { f: InsightView; v: Extract<InsightVisual, { kind: "spread" }> }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(id);
  }, []);
  const money = v.unit === "money";
  /* Nearly every trade is on the scale; the few beyond it reach the edge rather than flattening the rest. */
  const sorted = [...v.subject, ...v.baseline].map(Math.abs).sort((a, b) => a - b);
  const max = (money ? sorted[Math.floor(sorted.length * 0.96)] : 1) || 1;
  const groups = [
    { label: f.compare?.subject.label ?? f.subjectLabel, xs: v.subject, total: f.counts?.subject ?? v.subject.length, avg: f.averages?.subject ?? null, figure: f.compare?.subject ?? null, lit: true },
    { label: f.compare?.baseline.label ?? f.comparedWith ?? "The rest", xs: v.baseline, total: f.counts?.baseline ?? v.baseline.length, avg: f.averages?.baseline ?? null, figure: f.compare?.baseline ?? null, lit: false },
  ];
  const cols = `${Math.max(1, v.subject.length)}fr ${Math.max(1, v.baseline.length)}fr`;
  /*
   * Side by side from sm, each group as wide as its share of the trades; stacked on a phone, each at
   * full width, so no tick is narrower than a pixel and the two figures never meet.
   */
  return (
    <figure className="m-0">
      <div className={cn("grid gap-5 sm:[grid-template-columns:var(--cols)] sm:gap-4", !shown && "il-hidden")} style={{ "--cols": cols } as React.CSSProperties}>
        {groups.map((g) => (
          <div key={g.label} className="min-w-0">
            <div className="relative h-[92px]" aria-hidden="true">
              <span className="bg-line absolute inset-x-0 top-1/2 h-px" />
              {money && g.avg ? (
                <span className={cn("absolute inset-x-0 z-10 h-0 border-t border-dashed", g.lit ? (g.avg.minor >= 0 ? "border-accent" : "border-error") : "border-text/40")} style={{ top: `${50 - (Math.max(-max, Math.min(max, g.avg.minor)) / max) * 50}%` }} />
              ) : null}
              <div className="absolute inset-0 flex items-stretch gap-px 2xl:gap-[2px]">
                {g.xs.map((x, i) => (
                  <span key={i} className="relative min-w-px flex-1">
                    <span
                      data-down={x < 0 ? "" : undefined}
                      className={cn("il-tick absolute inset-x-0 rounded-[1px]", x >= 0 ? "bottom-1/2" : "top-1/2", g.lit ? (x > 0 ? "bg-accent" : x < 0 ? "bg-error" : "bg-text/40") : "bg-text/25")}
                      style={{ height: `${Math.max(2, (Math.min(Math.abs(x), max) / max) * 50)}%`, "--d": `${Math.min(i, 40) * 8}ms` } as React.CSSProperties}
                    />
                  </span>
                ))}
              </div>
            </div>
            <p className="mt-3 min-w-0">
              <span className={cn("block truncate text-[0.8125rem]", g.lit ? "text-text" : "text-muted")} title={g.label}>
                {g.label}
              </span>
              <span className={cn("block text-[1.125rem] font-semibold tabular-nums", g.lit ? (toneClass(g.figure?.tone) ?? "text-text") : "text-muted")}>{g.figure?.value ?? g.avg?.text ?? ""}</span>
              <span className="text-faint block text-[0.6875rem]">{g.xs.length < g.total ? `${g.xs.length} of ${g.total} trades drawn` : plural(g.total, "trade")}</span>
            </p>
          </div>
        ))}
      </div>
      <figcaption className="text-faint mt-3 text-[0.75rem]">Each tick is one trade: up when it made money, down when it lost.{money ? " The dashed line is the group's average." : ""}</figcaption>
    </figure>
  );
}

/* A shift: the result trade by trade, the recent stretch lit. */
function CurveLine({ f, v }: { f: InsightView; v: Extract<InsightVisual, { kind: "curve" }> }) {
  const W = 600;
  const H = 110;
  const min = Math.min(...v.points);
  const max = Math.max(...v.points);
  const x = (i: number) => (i / Math.max(1, v.points.length - 1)) * W;
  const y = (p: number) => H - ((p - min) / (max - min || 1)) * (H - 8) - 4;
  const path = (pts: number[], from: number) => pts.map((p, i) => `${i ? "L" : "M"}${x(i + from).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  return (
    <figure className="m-0" role="img" aria-label={`${f.title}: the result trade by trade, the recent stretch highlighted`}>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-[110px] w-full" preserveAspectRatio="none" aria-hidden="true">
        <path d={path(v.points.slice(0, v.split + 1), 0)} fill="none" stroke="var(--color-text)" strokeOpacity="0.3" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        <path d={path(v.points.slice(v.split), v.split)} fill="none" stroke="var(--color-accent)" strokeWidth="2.5" vectorEffect="non-scaling-stroke" />
        <line x1={x(v.split)} x2={x(v.split)} y1="0" y2={H} stroke="var(--color-line-strong)" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />
      </svg>
      <figcaption className="text-faint mt-2 flex justify-between gap-4 text-[0.75rem]">
        <span>{f.counts ? `The ${f.counts.baseline} trades before` : "Before"}</span>
        <span className="text-text">{f.counts ? `Your last ${f.counts.subject}` : "Lately"}</span>
      </figcaption>
    </figure>
  );
}

/* A run: the latest trading days, green or not. */
function DayRun({ v }: { v: Extract<InsightVisual, { kind: "days" }> }) {
  return (
    <figure className="m-0">
      <div className="flex gap-1" role="img" aria-label={`${v.days.filter((d) => d.green).length} of the latest ${v.days.length} trading days finished green`}>
        {v.days.map((d) => (
          <span key={d.day} title={d.day} className={cn("h-8 flex-1 rounded-[4px]", d.green ? "bg-accent" : "bg-text/10")} />
        ))}
      </div>
      <figcaption className="text-faint mt-2 flex justify-between gap-4 text-[0.75rem]">
        <span>Your latest {plural(v.days.length, "trading day")}</span>
        <span>Green days filled</span>
      </figcaption>
    </figure>
  );
}

/* Seen in several accounts: each account's own pair, on its own scale and in its own currency, never added together. */
function AccountPairs({ f }: { f: InsightView }) {
  return (
    <div className="grid gap-4">
      {f.accounts.map((a) => {
        const scale = Math.max(Math.abs(a.subjectValue), Math.abs(a.baselineValue)) || 1;
        const money = a.unit === "money";
        return (
          <div key={a.name} className="min-w-0">
            <p className="text-text truncate text-[0.875rem] font-medium" title={a.name}>
              {a.name}
            </p>
            {[
              { label: f.subjectLabel, value: a.subjectValue, text: a.subject, tone: a.subjectTone, lit: true },
              { label: f.comparedWith ?? "The rest", value: a.baselineValue, text: a.baseline, tone: a.baselineTone, lit: false },
            ].map((g) => (
              <div key={g.label} className="mt-2 grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)_auto] items-center gap-3 max-sm:grid-cols-[minmax(0,1fr)_auto]">
                <span className={cn("truncate text-[0.8125rem]", g.lit ? "text-text" : "text-muted")}>{g.label}</span>
                <span className="relative h-2 max-sm:order-3 max-sm:col-span-2" aria-hidden="true">
                  {money ? <span className="bg-line absolute inset-y-0 left-1/2 w-px" /> : null}
                  <span
                    className={cn("absolute inset-y-0 rounded-full", money ? (g.value < 0 ? "right-1/2" : "left-1/2") : "left-0", g.lit ? (money ? (g.value < 0 ? "bg-error" : "bg-accent") : "bg-text/70") : "bg-text/30")}
                    style={{ width: `${(Math.abs(g.value) / scale) * (money ? 50 : 100)}%` }}
                  />
                </span>
                <span className={cn("text-right text-[0.8125rem] font-semibold whitespace-nowrap tabular-nums", g.lit ? (toneClass(g.tone) ?? "text-text") : "text-muted")}>{g.text}</span>
              </div>
            ))}
            <p className="text-faint mt-1 text-[0.6875rem]">{a.trades}</p>
          </div>
        );
      })}
      <p className="text-faint text-[0.75rem]">Each account on its own scale and in its own currency, never added together.</p>
    </div>
  );
}

/* ── how Vertsai got here ─────────────────────────────────────────────────────────── */

function Method({ view, several }: { view: InsightsView; several: boolean }) {
  return (
    <details className={cn(glass.tile, "group mt-4 overflow-hidden xl:mt-5")}>
      <summary className="il-row focus-visible:outline-accent-ink flex cursor-pointer list-none focus-visible:outline-2 focus-visible:-outline-offset-2 items-center justify-between gap-4 px-5 py-3.5 sm:px-6 [&::-webkit-details-marker]:hidden">
        <span className="text-muted text-small">
          What Vertsai looked at<span className="text-faint">: {plural(view.method.ran, "check")} ran. {view.summary}</span>
        </span>
        <ChevronDown className="il-chev text-faint size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <div className="border-line grid gap-6 border-t px-5 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="text-muted grid max-w-[60ch] gap-2 text-[0.875rem] leading-relaxed">
          <p>Vertsai reviews your closed trades for meaningful changes, strengths and patterns, such as your recent performance, trading times, weekdays, setups, symbols, trade direction, and what happens after losses.</p>
          <p>Only patterns supported by enough history appear. If the evidence is too weak or there isn&apos;t enough data yet, Vertsai leaves it out instead of guessing. Every finding names its trades and days so you can check it yourself.</p>
          <p>
            {view.scope.kind === "all"
              ? "All accounts shows the most important things found about you as a trader; each finding says where it came from."
              : `This view shows what was found in ${view.scope.name} only.${several ? " Choose All accounts to see what was found across your trading." : ""}`}
          </p>
        </div>
        <ul className="grid content-start grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
          {view.method.checks.map((c) => (
            <li key={c.label} className="flex items-start gap-2 text-[0.8125rem]">
              <span className={cn("mt-1.5 size-1.5 shrink-0 rounded-full", c.ran ? "bg-accent" : "bg-text/20")} aria-hidden="true" />
              <span className="min-w-0">
                <span className={c.ran ? "text-text" : "text-muted"}>{c.label}</span>
                {c.ran ? <span className="sr-only">, checked</span> : null}
                {!c.ran && c.reason ? <span className="text-faint block text-[0.75rem]">{c.reason}</span> : null}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </details>
  );
}
