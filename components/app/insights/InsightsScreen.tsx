"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, CalendarDays, Check, ChevronDown, Compass, Crosshair, Layers, LoaderCircle, MessageCircle, Minus, Plus, Sparkles, TrendingUp, Upload, Wallet } from "lucide-react";

import { wordInsightsAction } from "@/app/app/insights/actions";
import { StartForm } from "@/components/app/coach/room/StartForm";
import { buttonClassName } from "@/components/ui/Button";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";
import { insightsAppCheckToken } from "@/lib/insights/app-check-client";
import { insightIdFromRef } from "@/lib/insights/handoff-ref";
import type { InsightSummary, InsightWording, InsightsReport } from "@/lib/insights/types";
import { NEEDS_RESULT, briefingParts, insightsView, type FigureView, type InsightView, type InsightsView } from "@/lib/insights/view";

import { CompareBars, InsightVisualFor, MONEY_TONES, toneClass } from "./InsightCharts";

/**
 * Insights, populated: an investigation workspace.
 *
 * ─── The composition ────────────────────────────────────────────────────────────────
 *
 * Two parts, side by side on a wide screen and stacked on a narrow one:
 *
 *   the stage        one finding at a time, presented as an investigation result: what Vertsai
 *                    noticed and why it matters on the left, the evidence (figures, the finding's
 *                    own chart, how strong it is, over which dates) on a tinted panel beside it,
 *                    and how Vertsai arrived at it beneath.
 *   the discoveries  every finding as a compact index, grouped as Lately, Working for you and
 *                    Worth a look. Choosing one brings it onto the stage.
 *
 * It sits in the same shell as Calendar and Finance (the page draws WorkspaceBackdrop and AppPage
 * around it), so the title, the selector and the edges never move between them. Width is used by
 * the composition, not by stretching: text keeps its measure, the evidence and chart take the room.
 *
 * ─── What every control does ────────────────────────────────────────────────────────
 *
 *   a discovery          puts that finding on the stage; the address keeps it (?insight=), so a
 *                        reload, or coming back from Calendar or Coach, lands on the same finding
 *   Ask Coach            starts (or reopens) a Coach conversation about this finding: Coach is handed
 *                        a reference and reads the stored evidence itself (lib/firestore/coach-handoff)
 *   Open <month>         Calendar at the month holding most of the finding's days, those days
 *                        outlined, with a way back to this finding
 *   a day                that day's month in Calendar, that day outlined
 *   How Vertsai arrived  opens the plain-language method and any evidence the figures don't show
 *   How Insights works   what Insights does, in a trader's words; and, separately, anything that
 *                        could not be checked yet and what it needs
 *
 * In All accounts every finding also says where it was found (lib/insights/trader): across the
 * trader's trading, one account by name, or the same pattern in several accounts. On the stage
 * always; in the list only where it is not the trader's trading as a whole, which is the default.
 *
 *   Work on this         a finding Development can follow (lib/development/eligibility, decided by the
 *                        page): opens Development's proposal for it, which the trader reads before
 *                        anything is recorded; "View development focus" once they are working on it.
 *                        Findings Development cannot follow get no such action at all
 *
 * Nothing else is clickable.
 *
 * ─── Wording, and the one model call ─────────────────────────────────────────────
 *
 * Everything on screen is Vertsai's own deterministic wording until the model's arrives. When the
 * server says this report has none yet (`wording`), the page asks for it once, with a fresh App
 * Check token, and the server decides whether a generation actually happens (app/app/insights/
 * actions). Changing the selected finding never asks again.
 *
 * The same answer may carry "What Vertsai sees" (lib/insights/interpret readSummary): a few
 * sentences connecting the published findings, drawn as one slim strip above the stage (Briefing).
 * When the server says one is being asked for (`wording.summary`), the strip stands in its place
 * at its final height, so the finding below does not move when it arrives; if none comes (refused,
 * failed, limit), the strip folds away. A stored one is simply there.
 */
export function InsightsScreen({
  report,
  accountNames,
  hadPrevious,
  initialWording,
  initialSummary,
  wording,
  chooser,
  initialSelected,
  scopeParam,
  development = {},
}: {
  report: InsightsReport;
  accountNames: Readonly<Record<string, string>>;
  hadPrevious: boolean;
  initialWording: Readonly<Record<string, InsightWording>>;
  /** "What Vertsai sees" already stored for this report, if any. */
  initialSummary: InsightSummary | null;
  /**
   * Present only when this report has findings, no wording yet, and the model is available here.
   * `summary`: the same request will also ask for "What Vertsai sees" (two or more findings).
   */
  wording: { account: string; datasetVersion: string; summary: boolean } | null;
  chooser: React.ReactNode;
  /** The finding named in the address, if it is one of this report's. */
  initialSelected: string | null;
  /** This scope as the address's `?account=` value. */
  scopeParam: string;
  /** Per finding id: Development can follow it ("work"), or the trader already is ("view"). */
  development?: Readonly<Record<string, { kind: "work" | "view"; href: string }>>;
}) {
  const [words, setWords] = useState(initialWording);
  const [summary, setSummary] = useState(initialSummary);
  /* "What Vertsai sees" is being asked for right now: its strip holds the place it will fill. */
  const [briefingPending, setBriefingPending] = useState(() => Boolean(wording?.summary) && !initialSummary);
  /* Whether it arrived while the page was open (its words fade in) or came with the page. */
  const [arrived, setArrived] = useState(false);
  /*
   * One request per report version, however often the effect runs: development runs every effect
   * twice, and the request must neither be sent twice nor have its answer dropped by the first
   * run's cleanup. The request is kept here; whichever run is still mounted applies its answer.
   */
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
        if (live) setBriefingPending(false);
      });
    return () => {
      live = false;
    };
  }, [wording]);

  const view = useMemo(() => insightsView(report, words, accountNames, hadPrevious), [report, words, accountNames, hadPrevious]);
  const several = Object.keys(accountNames).length > 1;
  const briefing = useMemo(() => briefingParts(summary, accountNames), [summary, accountNames]);
  /* Rendered while it is expected or present; folds away (not snaps) if the one expected never comes. */
  const [briefingKept, setBriefingKept] = useState(() => briefingPending || Boolean(briefing));

  /*
   * The finding the address names, read from the address itself: choosing a finding rewrites it in
   * place (below), so a page Next restores from its cache on Back may have been drawn for an
   * earlier one. The server's reading of it is the fallback.
   */
  const address = useSearchParams();
  const [selectedId, setSelectedId] = useState(() => {
    const named = [insightIdFromRef(address.get("insight") ?? ""), initialSelected].find((id) => id && view.all.some((i) => i.id === id));
    return named ?? view.lead?.id ?? null;
  });
  const selected = view.all.find((i) => i.id === selectedId) ?? view.lead;
  const stage = useRef<HTMLElement>(null);
  const select = useCallback(
    (insight: InsightView) => {
      setSelectedId(insight.id);
      /*
       * The address remembers the finding, so Back from Calendar or Coach lands on it again. With
       * the native History API, which Next's router adopts as its own address (so its next
       * navigation keeps it): router.replace would also refetch the whole page from the server,
       * report reads included, on every choice of finding.
       */
      if (insight.coach) {
        const query = new URLSearchParams({ account: scopeParam, insight: insight.coach.ref });
        window.history.replaceState(null, "", `/app/insights?${query.toString()}`);
      }
      /* A new finding starts at its top: if the old one was read part-way down, come back up. The list stays put beside it. */
      const box = stage.current?.getBoundingClientRect();
      if (box && box.top < 0) stage.current?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    },
    [scopeParam],
  );

  return (
    <div className={cn("flex flex-col gap-6", MONEY_TONES)}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-text text-[2rem] leading-tight font-semibold tracking-[-0.02em]">Insights</h1>
          <p className="text-muted mt-1 text-[0.9375rem] text-balance">{view.summary}</p>
        </div>
        {chooser}
      </header>

      {selected && briefingKept ? (
        <BriefingSlot open={Boolean(briefing) || briefingPending} onClosed={() => setBriefingKept(false)}>
          <Briefing parts={briefing} connects={summary?.uses.length ?? 0} pending={briefingPending && !briefing} arrived={arrived} />
        </BriefingSlot>
      ) : null}

      {selected ? (
        <>
          {/*
            * Every finding listed down the left, held in place while the chosen one is read beside it,
            * so moving between findings never needs a scroll. On narrower screens the list becomes a
            * row across the top.
            */}
          <div className={cn("grid items-start gap-5", view.all.length > 1 && "lg:grid-cols-[minmax(17rem,19rem)_minmax(0,1fr)] lg:gap-6 2xl:grid-cols-[minmax(19rem,22rem)_minmax(0,1fr)]")}>
            {/* A single finding needs no list beside it: it takes the width. */}
            {view.all.length > 1 ? <Discoveries all={view.all} selected={selected.id} onSelect={select} acrossAccounts={view.scope.kind === "all"} /> : null}
            <section ref={stage} aria-label="Selected finding" className="min-w-0 scroll-mt-6">
              <Stage key={selected.id} insight={selected} next={nextOf(view.all, selected.id)} onSelect={select} development={development[selected.id] ?? null} />
            </section>
          </div>
        </>
      ) : (
        <NothingYet trades={report.coverage.trades} method={view.method} addHref={scopeParam === "all" ? "/app/trades/new" : `/app/trades/new?account=${encodeURIComponent(scopeParam)}`} />
      )}

      <Explanations view={view} several={several} />
    </div>
  );
}

/* ─────────────────────────────────────────────────────────────────── stage ───── */

const SURFACE = `${glass.tile} overflow-hidden`;

/** The findings in the order the rail lists them: Lately, then Working for you, then Worth a look. */
function railOrder(all: InsightView[]): InsightView[] {
  return GROUPS.flatMap((group) => all.filter((i) => i.group === group.name));
}

/** The finding after this one in the rail's order, wrapping round: what "Next finding" brings on stage. */
function nextOf(all: InsightView[], id: string): InsightView | null {
  const order = railOrder(all);
  if (order.length < 2) return null;
  const at = order.findIndex((i) => i.id === id);
  return order[(at + 1) % order.length] ?? null;
}

function Stage({ insight, next, onSelect, development }: { insight: InsightView; next: InsightView | null; onSelect: (insight: InsightView) => void; development: { kind: "work" | "view"; href: string } | null }) {
  const strength = insight.polarity === "strength";
  return (
    /*
     * The spotlight: the finding's words and its numbers on the left, large; its picture framed on
     * the right. Arrives in place when a different finding is chosen; none with reduced motion.
     */
    <article className={cn(SURFACE, "@container flex flex-col transition-[opacity,translate] duration-300 ease-out motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0")}>
      <span aria-hidden="true" className={cn("pointer-events-none absolute -top-40 -left-24 size-[28rem] rounded-full blur-3xl", strength ? "bg-accent/[0.07]" : "bg-caution/[0.05]")} />

      <div className="relative grid gap-7 p-5 sm:p-7 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @3xl:gap-8 @6xl:gap-12">
        <div className="flex min-w-0 flex-col">
          <StatusLine insight={insight} />
          <h2 className="text-text mt-4 max-w-[22ch] text-[clamp(1.5rem,1.1rem+1.1vw,2.5rem)] leading-[1.08] font-semibold tracking-[-0.03em] text-balance [overflow-wrap:anywhere]">{insight.title}</h2>

          {/* The finding's own number, large, set against what it is compared with. */}
          {insight.compare ? (
            <dl className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-4">
              <Figure figure={insight.compare.subject} emphasis={insight.polarity} />
              <Figure figure={insight.compare.baseline} secondary />
            </dl>
          ) : insight.highlight ? (
            <dl className="mt-5">
              <Figure figure={insight.highlight} emphasis={insight.polarity} />
            </dl>
          ) : null}

          <p className="text-muted mt-5 max-w-[60ch] text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{insight.observation}</p>
          <Why text={insight.why} className="mt-4" />
          <Actions insight={insight} development={development} className="mt-6" />
        </div>

        {/* The evidence it rests on, framed on its own. */}
        <div className="flex min-w-0 flex-col self-start rounded-2xl bg-[color-mix(in_oklab,var(--color-bg)_45%,transparent)] p-5 shadow-[inset_0_0_0_1px_var(--color-line)] sm:p-6">
          <div className="flex items-baseline justify-between gap-4">
            <p className="text-muted text-small font-medium">{insight.compare?.metric ?? insight.highlight?.label ?? "Evidence"}</p>
            <Strength insight={insight} />
          </div>
          <div className="mt-5 flex-1">
            {insight.visual ? <InsightVisualFor insight={insight} currency={insight.currency} animate tall /> : <CompareBars insight={insight} />}
          </div>
          <p className="text-faint mt-4 text-[0.75rem]">{insight.visual?.kind === "days" ? `This run: ${insight.dates}` : insight.dates}</p>
        </div>
      </div>

      <HowVertsaiArrived insight={insight} />

      {next ? (
        <div className="border-line border-t px-5 py-3 sm:px-7">
          <button
            type="button"
            onClick={() => onSelect(next)}
            className="hover:bg-surface-raised/60 focus-visible:outline-accent-ink group/next -mx-3 flex w-[calc(100%+1.5rem)] cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-150 focus-visible:outline-2"
          >
            <span className="min-w-0 flex-1">
              <span className="text-faint block text-[0.75rem]">Next finding</span>
              <span className="text-text line-clamp-1 block text-small font-medium">{next.title}</span>
            </span>
            <ArrowRight className="text-muted size-4 shrink-0 transition-transform duration-150 group-hover/next:translate-x-0.5" aria-hidden="true" />
          </button>
        </div>
      ) : null}
    </article>
  );
}

function StatusLine({ insight }: { insight: InsightView }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <span
        className={cn(
          "inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[0.75rem] font-medium",
          insight.polarity === "strength" ? "bg-accent/10 text-accent-ink" : "bg-surface-raised text-text/85",
        )}
      >
        <PolarityMark polarity={insight.polarity} size="chip" />
        {insight.group}
      </span>
      {/* "Seen in 2 of 4" already says it was found across accounts; the list on the left keeps the label. */}
      {insight.origin && insight.highlight?.label !== "Seen in" ? <OriginLabel origin={insight.origin} /> : null}
      <span className="text-faint hidden text-[0.75rem] sm:inline">{insight.family}</span>
      {insight.isNew ? <span className="border-accent/40 text-accent-ink rounded-full border px-2 py-px text-[0.75rem] font-medium">New</span> : null}
    </div>
  );
}

/** Where an All accounts finding was found: the trader's trading, one account, or several. */
function OriginLabel({ origin, compact = false }: { origin: NonNullable<InsightView["origin"]>; compact?: boolean }) {
  const Icon = origin.kind === "account" ? Wallet : Layers;
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5 font-medium", compact ? "text-text/70 text-[0.75rem]" : "text-text/80 text-[0.75rem]")}>
      <Icon className={cn("shrink-0", compact ? "size-3" : "size-3.5")} strokeWidth={2} aria-hidden="true" />
      <span className="sr-only">{origin.kind === "account" ? "Found in " : "Found "}</span>
      <span className="truncate">{origin.kind === "account" ? origin.label : <><span aria-hidden="true">{origin.label}</span><span className="sr-only">{origin.label.toLowerCase()}</span></>}</span>
    </span>
  );
}

function Strength({ insight }: { insight: InsightView }) {
  return (
    <span className="text-faint inline-flex items-center gap-2 text-[0.75rem]">
      <ConfidenceMark confidence={insight.confidence} />
      {insight.confidence === "strong" ? "Strong evidence" : "Moderate evidence"}
    </span>
  );
}

function HowVertsaiArrived({ insight }: { insight: InsightView }) {
  return (
    <details className="group border-line relative border-t">
      <summary className="text-muted hover:text-text focus-visible:outline-accent-ink flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-small font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:px-7 [&::-webkit-details-marker]:hidden">
        <ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        How Vertsai arrived at this
        <span className="text-faint border-line ml-1 hidden border-l pl-3 text-[0.75rem] font-normal sm:inline">{insight.sample}</span>
      </summary>
      <div className="grid gap-6 px-5 pb-7 transition-opacity duration-300 motion-safe:starting:opacity-0 sm:px-7 @3xl:grid-cols-[minmax(0,40rem)_minmax(0,1fr)] @3xl:gap-12">
        <p className="text-text/85 max-w-[56ch] text-[0.9375rem] leading-relaxed">{insight.method}</p>
        <div className="min-w-0">
          {insight.facts.length ? (
            <dl className="grid max-w-[28rem] gap-y-2.5">
              {insight.facts.map((fact) => (
                <div key={fact.label} className="flex items-baseline justify-between gap-6">
                  <dt className="text-muted min-w-0 text-small">{fact.label}</dt>
                  <dd className={cn("shrink-0 text-small font-medium tabular-nums", toneClass(fact.tone) ?? "text-text")}>{fact.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {insight.days.length ? (
            <div className={cn(insight.facts.length > 0 && "mt-6")}>
              <p className="text-faint text-[0.75rem]">Days in this finding, in Calendar</p>
              <ul className="mt-2.5 flex flex-wrap gap-2">
                {insight.days.map((day) => (
                  <li key={`${day.href}-${day.label}`}>
                    <Link
                      href={day.href}
                      className="border-line text-muted hover:text-text hover:border-line-strong hover:bg-surface-raised focus-visible:outline-accent-ink inline-flex h-10 items-center gap-1.5 rounded-full border px-3 text-[0.75rem] sm:h-8 transition-colors duration-150 focus-visible:outline-2"
                    >
                      <CalendarDays className="size-3.5" strokeWidth={2} aria-hidden="true" />
                      {day.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </details>
  );
}

/* ──────────────────────────────────────────────────────────────── briefing ───── */

/**
 * Holds the strip's place in the page's column, gap included, so that if an expected summary never
 * comes the strip folds up smoothly and leaves no gap behind (the -mt-6 cancels the column's gap-6
 * that its own pt-6 restores while it is open). Folded, it takes no room even before it is removed,
 * so with reduced motion (no transition, so no transitionend) nothing is left behind either.
 */
function BriefingSlot({ open, onClosed, children }: { open: boolean; onClosed: () => void; children: React.ReactNode }) {
  return (
    <div
      onTransitionEnd={(event) => {
        if (!open && event.target === event.currentTarget) onClosed();
      }}
      className={cn("-mt-6 grid transition-[grid-template-rows,opacity] duration-300 ease-out motion-reduce:transition-none", open ? "grid-rows-[1fr]" : "grid-rows-[0fr] opacity-0")}
    >
      <div className="min-h-0 overflow-hidden">
        <div className="pt-6">{children}</div>
      </div>
    </div>
  );
}

/** The first `n` characters of the summary, still in its pieces (account names keep their ink). */
function sliceParts(parts: { text: string; account: boolean }[], n: number): { text: string; account: boolean }[] {
  const out: { text: string; account: boolean }[] = [];
  let left = n;
  for (const part of parts) {
    if (left <= 0) break;
    out.push({ ...part, text: part.text.slice(0, left) });
    left -= part.text.length;
  }
  const last = out.at(-1);
  if (last) last.text = last.text.trimEnd();
  return out;
}

/**
 * "What Vertsai sees": one slim strip between the page's title and the lead finding, so the bigger
 * picture is a glance, not a paragraph to get through. The name on the left with the Insights mark,
 * the summary on one line (two on a phone), and how many verified findings it connects on the right.
 * A longer summary opens in place from the strip itself; nothing else on the page moves for it until
 * the trader asks. Its height is the same while the summary is still being written, so the lead
 * finding never shifts when it lands.
 */
function Briefing({ parts, connects, pending, arrived }: { parts: { text: string; account: boolean }[] | null; connects: number; pending: boolean; arrived: boolean }) {
  const [open, setOpen] = useState(false);
  /* From md: how many characters of the summary fit on its one line, or null when all of it does. */
  const [fit, setFit] = useState<number | null>(null);
  /* On a phone: whether two lines hide the rest. */
  const [clamped, setClamped] = useState(false);
  const text = useRef<HTMLSpanElement>(null);
  const full = parts?.map((p) => p.text).join("") ?? "";

  /*
   * One line ends where the sentence allows, not wherever the box does: at the last clause that
   * fits (a comma, a full stop), else the last whole word, and never inside an account name, so a
   * shortened line never leaves "QA Insigh…" standing for an account. Only a summary that does
   * not fit offers to open; one that fits is simply read.
   */
  useEffect(() => {
    const el = text.current;
    const ctx = document.createElement("canvas").getContext("2d");
    if (!el || !ctx || open || pending || !parts) return;
    const names: [number, number][] = [];
    parts.reduce((at, part) => (part.account && names.push([at, at + part.text.length]), at + part.text.length), 0);
    const outside = (i: number) => !names.some(([from, to]) => i > from && i < to);
    const measure = () => {
      /* Not laid out yet (a background tab, a closed fold): the observer measures again once it is. */
      if (el.clientWidth === 0) return;
      if (!window.matchMedia("(min-width: 48rem)").matches) {
        setFit(null);
        setClamped(el.scrollHeight > el.clientHeight + 1);
        return;
      }
      setClamped(false);
      const style = getComputedStyle(el);
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const width = (t: string) => ctx.measureText(t).width;
      const room = el.clientWidth - 4;
      if (width(full) <= room) return setFit(null);
      const fits = (n: number) => width(full.slice(0, n).trimEnd()) <= room - width("…");
      const at = (pattern: RegExp) => [...full.matchAll(pattern)].map((m) => m.index).filter((i) => outside(i) && fits(i));
      const sentence = at(/[.?](?=\s)/gu).at(-1);
      const clause = at(/[,;](?=\s)/gu).at(-1);
      const word = at(/\s/gu).at(-1);
      /* No whole word fits (a very narrow strip): the browser's own ellipsis is the fallback. */
      if (word === undefined) return (setFit(null), setClamped(true));
      const wide = (n: number | undefined, share: number): n is number => n !== undefined && width(full.slice(0, n)) >= room * share;
      /* A whole sentence keeps its full stop and needs no ellipsis; a clause or a word gets one. */
      setFit(wide(sentence, 0.6) ? sentence + 1 : wide(clause, 0.75) ? clause : word);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [parts, full, open, pending]);

  const shortened = !open && fit !== null;
  const shown = shortened ? sliceParts(parts ?? [], fit) : parts;
  const ellipsis = shortened && !/[.?]$/u.test(full.slice(0, fit ?? 0));
  const expandable = !pending && (shortened || clamped || open);
  const body = (
    <>
      {/* Brand, not an "AI" badge: the same mark Insights wears in the navigation, and a short accent edge. */}
      <span aria-hidden="true" className="bg-accent in-[[data-theme=light]]:bg-accent-deep absolute inset-y-3 left-0 w-0.5 rounded-r-full" />
      <span className="col-start-1 row-start-1 flex h-6 items-center gap-2 whitespace-nowrap">
        <Sparkles className="text-accent-ink size-4 shrink-0" strokeWidth={1.75} aria-hidden="true" />
        <span className="text-text text-[0.8125rem] font-medium">What Vertsai sees</span>
      </span>
      {pending ? (
        <span aria-hidden="true" className="col-span-2 row-start-2 flex h-12 flex-col justify-center gap-3.5 md:h-6 md:gap-0 xl:col-span-1 xl:col-start-2 xl:row-start-1">
          <span className="bg-text/[0.07] block h-2.5 w-11/12 rounded-full motion-safe:animate-pulse md:w-3/5" />
          <span className="bg-text/[0.07] block h-2.5 w-2/3 rounded-full motion-safe:animate-pulse md:hidden" />
        </span>
      ) : (
        <span
          ref={text}
          className={cn(
            "text-text/80 col-span-2 row-start-2 max-w-[48rem] min-w-0 text-[0.9375rem] leading-6 text-pretty xl:col-span-1 xl:col-start-2 xl:row-start-1",
            !open && "line-clamp-2 md:line-clamp-1",
            arrived && "transition-opacity duration-500 ease-out motion-safe:starting:opacity-0",
          )}
        >
          {/* Read whole by assistive technology; the shortened line is only what the eye gets. */}
          <span className="sr-only">{full}</span>
          <span aria-hidden="true">
            {shown?.map((part, i) => (part.account ? <span key={i} className="text-text">{part.text}</span> : part.text))}
            {ellipsis ? "…" : null}
          </span>
        </span>
      )}
      <span className="text-faint col-start-2 row-start-1 flex h-6 items-center justify-end gap-1.5 text-[0.75rem] whitespace-nowrap xl:col-start-3">
        {pending ? "Connecting findings" : connects > 1 ? `${connects} findings connected` : null}
        {expandable ? <ChevronDown className={cn("size-3.5 transition-transform duration-200", open && "rotate-180")} strokeWidth={2} aria-hidden="true" /> : null}
      </span>
    </>
  );
  const strip = cn(
    "border-line bg-surface/70 relative grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-6 gap-y-1.5 overflow-hidden rounded-xl border py-3 pr-4 pl-5 text-left backdrop-blur-md md:pr-5 xl:min-h-12 xl:grid-cols-[auto_minmax(0,1fr)_auto] xl:items-center xl:gap-x-8 xl:py-2.5",
    open && "xl:items-start",
  );
  return (
    <section aria-label="What Vertsai sees" aria-busy={pending || undefined}>
      {expandable ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
          className={cn(strip, "hover:border-line-strong focus-visible:outline-accent-ink cursor-pointer transition-colors duration-150 focus-visible:outline-2 focus-visible:-outline-offset-2")}
        >
          {body}
        </button>
      ) : (
        <div className={strip}>{body}</div>
      )}
    </section>
  );
}

/* ───────────────────────────────────────────────────────────── discoveries ───── */

const GROUPS = [
  { name: "Lately", note: "What changed recently" },
  { name: "Working for you", note: "Edges the evidence supports" },
  { name: "Worth a look", note: "Where results could improve" },
] as const;

function Discoveries({ all, selected, onSelect, acrossAccounts }: { all: InsightView[]; selected: string; onSelect: (insight: InsightView) => void; acrossAccounts: boolean }) {
  const list = useRef<HTMLDivElement>(null);
  /* Arrow keys move between findings across the board; Enter or Space chooses. */
  const onKeyDown = (event: React.KeyboardEvent) => {
    const step = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    const buttons = [...(list.current?.querySelectorAll<HTMLButtonElement>("button[data-finding]") ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    event.preventDefault();
    buttons[(at + step + buttons.length) % buttons.length]?.focus();
  };
  const lanes = GROUPS.map((group) => ({ ...group, items: all.filter((i) => i.group === group.name) })).filter((lane) => lane.items.length > 0);
  /*
   * The list holds still beside the finding. A list taller than the window would hide its last
   * findings if pinned by its top, so it pins by whichever edge keeps all of it reachable: its top
   * when it fits, its foot when it doesn't (it scrolls with the page until its last finding shows).
   */
  const rail = useRef<HTMLElement>(null);
  useEffect(() => {
    const element = rail.current;
    if (!element) return;
    const place = () => {
      element.style.top = `${Math.min(24, window.innerHeight - element.offsetHeight - 24)}px`;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    window.addEventListener("resize", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, []);
  /* As a row (narrower screens), slide the chosen finding into view; the page itself never moves. */
  useEffect(() => {
    const row = list.current;
    const chosen = row?.querySelector<HTMLElement>("button[aria-current]");
    if (!row || !chosen || row.scrollWidth <= row.clientWidth) return;
    const left = chosen.getBoundingClientRect().left - row.getBoundingClientRect().left + row.scrollLeft;
    if (left < row.scrollLeft || left + chosen.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left - 4;
  }, [selected]);
  return (
    <section ref={rail} aria-label="Discoveries" className="min-w-0 lg:sticky lg:top-6">
      <div className="mb-3 flex items-baseline justify-between gap-4 lg:px-1">
        <h2 className="text-text text-[0.9375rem] font-semibold">
          All findings <span className="text-faint ml-1 font-normal tabular-nums">{all.length}</span>
        </h2>
        <p className="text-faint text-[0.75rem] max-lg:hidden" title={acrossAccounts ? "The strongest findings from each of your accounts, and patterns that repeat across them." : "Only patterns with enough evidence behind them appear here."}>
          {acrossAccounts ? "All accounts" : "This account"}
        </p>
      </div>
      <div
        ref={list}
        onKeyDown={onKeyDown}
        className="max-lg:flex max-lg:snap-x max-lg:snap-mandatory max-lg:gap-3 max-lg:overflow-x-auto max-lg:pb-2 lg:grid lg:grid-cols-[minmax(0,1fr)] lg:gap-5"
      >
        {lanes.map((lane) => (
          <section key={lane.name} aria-label={lane.name} className="max-lg:contents">
            <header className="flex items-baseline justify-between gap-3 px-1 pb-2 max-lg:hidden">
              <h3 className={cn("text-[0.8125rem] font-semibold", GROUP_TONE[lane.name] ?? "text-text")}>{lane.name}</h3>
              <span className="text-faint text-[0.75rem] tabular-nums">{lane.items.length}</span>
            </header>
            <ul className="max-lg:contents lg:grid lg:grid-cols-[minmax(0,1fr)] lg:gap-2">
              {lane.items.map((item) => (
                <li key={item.id} className="min-w-0 max-lg:w-[15.5rem] max-lg:shrink-0 max-lg:snap-start">
                  <DiscoveryItem insight={item} selected={item.id === selected} onSelect={onSelect} />
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

const GROUP_TONE: Record<string, string> = {
  Lately: "text-text/80",
  "Working for you": "text-accent-ink",
  "Worth a look": "text-caution",
};

function DiscoveryItem({ insight, selected, onSelect }: { insight: InsightView; selected: boolean; onSelect: (insight: InsightView) => void }) {
  return (
    <button
      type="button"
      data-finding=""
      aria-current={selected ? "true" : undefined}
      onClick={() => onSelect(insight)}
      className={cn(
        "group/item relative flex h-full w-full cursor-pointer flex-col rounded-xl p-3.5 text-left transition-[background-color,box-shadow,translate] duration-200",
        "focus-visible:outline-accent-ink focus-visible:outline-2 focus-visible:outline-offset-2",
        selected
          ? "bg-surface-raised shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_8%,transparent),0_0_0_1px_color-mix(in_oklab,var(--color-accent)_55%,transparent),0_18px_40px_-28px_rgb(0_0_0/0.8)]"
          : "bg-surface/60 hover:bg-surface-raised/70 shadow-[0_0_0_1px_var(--color-line)]",
      )}
    >
      <span className="flex min-w-0 items-center gap-2">
        <PolarityMark polarity={insight.polarity} size="chip" />
        <span className={cn("shrink-0 text-[0.75rem] font-medium lg:hidden", GROUP_TONE[insight.group] ?? "text-muted")}>{insight.group}</span>
        {insight.origin && insight.origin.kind !== "trader" ? (
          <span className="flex min-w-0">
            <OriginLabel origin={insight.origin} compact />
          </span>
        ) : null}
      </span>
      <span className={cn("mt-2 line-clamp-2 text-small leading-snug font-medium [overflow-wrap:anywhere]", selected ? "text-text" : "text-text/85 group-hover/item:text-text")}>{insight.title}</span>
      {insight.key ? (
        <span className="mt-auto flex items-baseline gap-1.5 pt-2.5">
          <span className={cn("text-[0.9375rem] font-semibold tabular-nums", toneClass(insight.key.tone) ?? (insight.polarity === "strength" ? "text-accent-ink" : "text-text"))}>{insight.key.value}</span>
          <span className="text-faint truncate text-[0.75rem]">{insight.key.label}</span>
        </span>
      ) : null}
      {/* The chosen one is marked along its edge, beside the reading it opens. */}
      <span aria-hidden="true" className={cn("bg-accent absolute top-4 bottom-4 left-0 w-0.5 rounded-full transition-opacity duration-200", selected ? "opacity-100" : "opacity-0")} />
    </button>
  );
}

/* ───────────────────────────────────────────────────────────── nothing yet ───── */

/**
 * Every check ran, or could not, and none found anything strong enough to show. Drawn with the
 * stage's own material so it reads as Vertsai's answer, not an empty box: what that answer means
 * on the left, what was checked (and why anything was not) on the evidence side.
 */
function NothingYet({ trades, method, addHref }: { trades: number; method: InsightsView["method"]; addHref: string }) {
  /*
   * Nothing could be measured, because some trades are still missing a result: say that, not
   * "nothing stands out", which would claim a review that did not happen.
   */
  const waiting = method.ran === 0 && method.missing > 0;
  const ran = method.checks.filter((c) => c.ran);
  const notRan = method.checks.filter((c) => !c.ran);
  return (
    <section className={cn(SURFACE, "grid lg:grid-cols-[minmax(0,34rem)_minmax(0,1fr)]")}>
      <span aria-hidden="true" className="bg-text/[0.035] pointer-events-none absolute -top-48 -left-40 size-[34rem] rounded-full blur-3xl" />
      <div className="relative px-6 pt-6 pb-7 sm:px-8 sm:pt-7">
        <span className="bg-surface-raised text-text/85 inline-flex items-center gap-2 rounded-full py-1 pr-3 pl-1.5 text-[0.75rem] font-medium">
          <span aria-hidden="true" className="bg-text/[0.07] text-muted grid size-5 place-items-center rounded-full">
            {waiting ? <Minus className="size-3" strokeWidth={2.5} /> : <Check className="size-3" strokeWidth={2.5} />}
          </span>
          {waiting ? "Not checked yet" : "Checked"}
        </span>
        <h2 className="text-text mt-5 text-[1.75rem] leading-[1.12] font-semibold tracking-[-0.025em] sm:text-[2.125rem]">
          {waiting ? <>Some results are still{"\u00a0"}missing</> : <>Nothing stands out{"\u00a0"}yet</>}
        </h2>
        {waiting ? (
          <p className="text-text/80 mt-4 max-w-[52ch] text-[0.9375rem] leading-relaxed">
            {method.missing} of your {trades} closed trades {method.missing === 1 ? "is" : "are"} still missing a result. Insights compares trades by their results, so
            it waits until every trade it looks at has one, rather than measuring the rest as if they were all of them.
          </p>
        ) : (
          <p className="text-text/80 mt-4 max-w-[52ch] text-[0.9375rem] leading-relaxed">
            Vertsai reviewed your {trades} closed trades and nothing is clear enough yet to call a pattern. That is a result too: no part of your trading is clearly
            pulling away from the rest. As you add more trades, this is where new findings will appear first.
            {method.missing > 0 ? ` Checks that measure results wait until all of them have one: ${method.missing} still ${method.missing === 1 ? "does" : "do"} not.` : null}
          </p>
        )}
        {/* The one thing that changes this answer: more history, or the results still missing. */}
        <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
          <Link href={waiting ? "/app/trades" : addHref} className={buttonClassName({ variant: "secondary", size: "md" })}>
            {waiting ? <ArrowRight className="size-4" strokeWidth={2} aria-hidden="true" /> : <Plus className="size-4" strokeWidth={2} aria-hidden="true" />}
            {waiting ? "Review your trades" : "Add a trade"}
          </Link>
          <Link href="/app/trades/import" className="text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 items-center gap-1.5 rounded-md text-small font-medium underline-offset-4 transition-colors duration-150 hover:underline focus-visible:outline-2">
            <Upload className="size-3.5" strokeWidth={2} aria-hidden="true" />
            Import trades
          </Link>
        </div>
      </div>
      {/*
       * The answer's evidence: what was checked, and, apart from it, what could not be yet and what
       * each needs. Two groups rather than one interleaved list, so "checked" and "not yet" are read
       * at a glance; side by side once the panel itself has room (a container query, not the window).
       */}
      <div className="border-line from-surface-raised/50 relative @container border-t bg-linear-to-b to-transparent px-6 py-6 sm:px-8 sm:py-7 lg:border-t-0 lg:border-l">
        <div className="grid items-start gap-x-16 gap-y-8 @4xl:grid-cols-[minmax(0,38rem)_minmax(0,30rem)]">
          {ran.length ? <CheckList title="What Vertsai checked" checks={ran} waiting={false} /> : null}
          {notRan.length ? <CheckList title={waiting ? "What Vertsai will check" : "Not checked yet"} checks={notRan} waiting={waiting} /> : null}
        </div>
      </div>
    </section>
  );
}

function CheckList({ title, checks, waiting }: { title: string; checks: InsightsView["method"]["checks"]; waiting: boolean }) {
  return (
    <div className="min-w-0">
      <p className="text-muted text-small font-medium">{title}</p>
      <ul className="mt-4 grid max-w-[44rem] items-start gap-x-8 gap-y-3 @md:grid-cols-2">
        {checks.map((check) => (
          <li key={check.label} className="flex items-start gap-2.5 text-small">
            <span aria-hidden="true" className={cn("mt-px grid size-5 shrink-0 place-items-center rounded-md", check.ran ? "bg-accent/12 text-accent in-[[data-theme=light]]:text-accent-deep" : "bg-surface-raised text-faint")}>
              {check.ran ? <Check className="size-3" strokeWidth={3} /> : <Minus className="size-3" strokeWidth={3} />}
            </span>
            <span className="min-w-0">
              <span className={cn("block", check.ran ? "text-text/85" : "text-muted")}>{check.label}</span>
              {/* What a check that could not run yet needs ("Needs more losing days."). */}
              {!check.ran && check.reason && !(waiting && check.reason === NEEDS_RESULT) ? <span className="text-faint block text-[0.75rem] leading-snug">{check.reason}</span> : null}
              {check.ran ? <span className="sr-only">, checked</span> : null}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ───────────────────────────────────────────────────────────────── pieces ───── */

function PolarityMark({ polarity, size }: { polarity: InsightView["polarity"]; size: "chip" | "item" }) {
  const Icon = polarity === "strength" ? TrendingUp : Crosshair;
  return (
    <span
      aria-hidden="true"
      className={cn(
        "grid shrink-0 place-items-center rounded-full",
        size === "chip" ? "size-5" : "mt-0.5 size-6",
        polarity === "strength" ? "bg-accent/15 text-accent in-[[data-theme=light]]:text-accent-deep" : "bg-text/[0.07] text-muted",
      )}
    >
      <Icon className="size-3" strokeWidth={2.25} />
    </span>
  );
}

function ConfidenceMark({ confidence }: { confidence: InsightView["confidence"] }) {
  return (
    <span className="inline-flex gap-0.5" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span key={i} className={cn("h-2.5 w-1 rounded-full", i < (confidence === "strong" ? 3 : 2) ? "bg-accent/80" : "bg-line-strong")} />
      ))}
    </span>
  );
}

function Why({ text, className }: { text: string; className?: string }) {
  return (
    <div className={cn("border-accent/60 max-w-[60ch] border-l pl-4", className)}>
      <p className="text-faint text-[0.75rem] font-medium">Why it matters</p>
      <p className="text-text/85 mt-1 text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">{text}</p>
    </div>
  );
}

function Figure({ figure, emphasis, hideLabel = false, secondary = false }: { figure: FigureView; emphasis?: InsightView["polarity"]; hideLabel?: boolean; secondary?: boolean }) {
  return (
    <div className="min-w-0">
      {hideLabel ? null : <dt className="text-muted truncate text-small">{figure.label}</dt>}
      <dd
        className={cn(
          "mt-1 leading-none font-semibold tracking-[-0.03em] tabular-nums",
          /* The finding's own number leads; what it is set against is stated, quieter. */
          secondary ? "text-[1.375rem] sm:text-[1.5rem]" : "text-[2rem] sm:text-[2.5rem]",
          /*
           * Money takes its sign's colour, as on Calendar and Finance. Anything else (a win rate, a
           * count): accent marks what is working, and an opportunity is stated plainly.
           */
          toneClass(figure.tone) ?? (secondary ? "text-muted" : emphasis === "strength" ? "text-accent in-[[data-theme=light]]:text-accent-deep" : "text-text"),
        )}
      >
        {figure.value}
      </dd>
      {figure.detail ? <dd className="text-faint mt-2 text-[0.75rem] text-pretty">{figure.detail}</dd> : null}
    </div>
  );
}

function Actions({ insight, development, className }: { insight: InsightView; development: { kind: "work" | "view"; href: string } | null; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start", className)}>
      {insight.coach ? (
        <StartForm subject={{ kind: "insight", scope: insight.coach.scope, ref: insight.coach.ref }}>
          {({ pending, error }) => (
            <>
              <button type="submit" disabled={pending} className={buttonClassName({ variant: "primary", size: "md", className: "w-full active:scale-[0.98] sm:w-auto" })}>
                {pending ? <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" /> : <MessageCircle className="size-4" strokeWidth={2} aria-hidden="true" />}
                {pending ? "Opening Coach" : "Ask Coach about this"}
              </button>
              {error ? <p className="text-error mt-2 text-small">{error}</p> : null}
            </>
          )}
        </StartForm>
      ) : null}
      {development ? (
        <Link href={development.href} className={buttonClassName({ variant: "secondary", size: "md", className: "w-full sm:w-auto" })}>
          <Compass className="size-4" strokeWidth={2} aria-hidden="true" />
          {development.kind === "view" ? "View development focus" : "Work on this"}
        </Link>
      ) : null}
      {insight.calendar ? (
        <Link href={insight.calendar.href} title={`In Calendar: ${insight.calendar.detail}`} className={buttonClassName({ variant: "secondary", size: "md", className: "w-full sm:w-auto" })}>
          <CalendarDays className="size-4" strokeWidth={2} aria-hidden="true" />
          Open {insight.calendar.label}
          <span className="sr-only">in Calendar, {insight.calendar.detail}</span>
        </Link>
      ) : null}
    </div>
  );
}

/** What Insights does, and anything it could not check yet: under the finding when side by side, at the end when stacked. */
function Explanations({ view, several, className }: { view: InsightsView; several: boolean; className?: string }) {
  return (
    <div className={cn("flex flex-col items-start gap-1", className)}>
      <HowInsightsWorks scope={view.scope} several={several} />
      {/* With nothing found, the checks (and what each still needs) are already the answer above. */}
      {view.all.length && view.method.skipped.length ? <NotChecked skipped={view.method.skipped} /> : null}
    </div>
  );
}

const DISCLOSURE =
  "text-muted hover:text-text focus-visible:outline-accent-ink inline-flex min-h-10 cursor-pointer list-none items-center gap-2 rounded-md text-small transition-colors duration-150 focus-visible:outline-2 [&::-webkit-details-marker]:hidden";

/** What Insights does, in a trader's words. How it decides stays in each finding's own "How Vertsai arrived at this". */
function HowInsightsWorks({ scope, several }: { scope: InsightsView["scope"]; several: boolean }) {
  return (
    <details className="group">
      <summary className={DISCLOSURE}>
        <ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        How Insights works
      </summary>
      <div className="text-muted mt-3 grid max-w-[40rem] gap-2 text-small leading-relaxed transition-opacity duration-300 motion-safe:starting:opacity-0">
        <p>Vertsai reviews your closed trades for meaningful changes, strengths and patterns.</p>
        <p>It looks at things such as your recent performance, trading times, weekdays, setups, symbols, trade direction, and what happens after losses.</p>
        <p>
          Only patterns supported by enough trading history appear as Insights. If the evidence is too weak or there isn&apos;t enough data yet, Vertsai leaves it out
          instead of guessing.
        </p>
        <p>
          {scope.kind === "all"
            ? "All accounts shows the most important things Vertsai has found about you as a trader. Each finding says where it came from: your trading as a whole, one account, or the same pattern in several accounts."
            : `This view shows what Vertsai found in ${scope.name} only.${several ? " Choose All accounts to see what Vertsai has found across your trading." : ""}`}
        </p>
        <p>As you add more trades, Vertsai can discover more about how you trade.</p>
      </div>
    </details>
  );
}

/** Anything Vertsai could not look at yet, and what it needs. Kept apart from the explanation above. */
function NotChecked({ skipped }: { skipped: InsightsView["method"]["skipped"] }) {
  return (
    <details className="group">
      <summary className={DISCLOSURE}>
        <ChevronDown className="size-4 transition-transform duration-200 group-open:rotate-180" aria-hidden="true" />
        Why wasn&apos;t something checked?
      </summary>
      <dl className="mt-3 grid max-w-[40rem] gap-3 text-small leading-relaxed transition-opacity duration-300 motion-safe:starting:opacity-0">
        {skipped.map((s) => (
          <div key={s.label}>
            <dt className="text-text/85 font-medium">{s.label}</dt>
            <dd className="text-muted">{s.reason}</dd>
          </div>
        ))}
      </dl>
    </details>
  );
}
