"use client";

/*
 * The Playbook with setups: "your edge, ranked" (approved redesign, King 2026-10-14; preview
 * `app/app/zz-playbook`). The setups the trader has traded stand in one list, best to worst by
 * what they have made, each with its net result on a line centred at zero. Setups not traded
 * yet wait in a compact strip under it; inactive ones fold away at the end. Each row shows its
 * own small result curve beside its net figure (the zero-line bars were replaced at King's ask). List or Cards,
 * remembered on this browser.
 *
 * Every figure is the one the Playbook already computed (figuresFor, on the server); this
 * component only orders, filters and draws them. Search, filters and order apply instantly and
 * are kept in the address, so a reload or Back lands on the same view.
 *
 * Motion: each row's curve draws once from the left (280ms, 25ms stagger); the "…" menu opens
 * from its trigger (150ms); the star presses (160ms). Reduced motion: nothing moves.
 */

import Link from "next/link";
import { useSectionEntered } from "@/components/app/useSectionEntered";
import { useActionState, useEffect, useRef, useState } from "react";
import { ChevronDown, LayoutGrid, List, MoreHorizontal, Search, Star } from "lucide-react";

import { SetupThumb } from "@/components/app/PlaybookParts";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";

import { ALL_FRAMES, ALL_MARKETS, ALL_TYPES, SORTS, type PlaybookRow, type PlaybookView, type Sort } from "./playbook-view";

export type { PlaybookRow, PlaybookView };

const MOTION = `
.pb-draw { animation: pb-draw 280ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
@keyframes pb-draw { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
.pb-pop { transform-origin: top right; animation: pb-pop 150ms cubic-bezier(0.23,1,0.32,1) both; }
@keyframes pb-pop { from { opacity: 0; transform: scale(0.97); } }
.pb-press { transition: transform 160ms cubic-bezier(0.23,1,0.32,1); }
.pb-press:active { transform: scale(0.88); }
@media (hover: hover) and (pointer: fine) { .pb-row:hover { background-color: color-mix(in oklab, var(--color-text) 3%, transparent); } }
@media (prefers-reduced-motion: reduce) { .pb-draw, .pb-pop { animation: none; } .pb-press { transition: none; } }
`;

const ROW_GRID = "xl:grid-cols-[2rem_minmax(0,1.6fr)_minmax(4.5rem,0.4fr)_minmax(5rem,0.4fr)_minmax(11rem,1fr)_minmax(6.5rem,0.5fr)_4.5rem]";

type Actions = {
  favoriteAction: (formData: FormData) => Promise<void>;
  statusAction: (formData: FormData) => Promise<void>;
  deleteAction: (state: { message: string | null }, formData: FormData) => Promise<{ message: string | null }>;
};

export function PlaybookList({ rows, initial, deleted, ...actions }: { rows: PlaybookRow[]; initial: PlaybookView; deleted: boolean } & Actions) {
  const entered = useSectionEntered("playbook");
  const [q, setQ] = useState(initial.q);
  const markets = [ALL_MARKETS, ...new Set(rows.map((s) => s.market))];
  const types = [ALL_TYPES, ...new Set(rows.map((s) => s.type).filter((t): t is string => !!t))];
  const frames = [ALL_FRAMES, ...new Set(rows.flatMap((s) => s.timeframes))];
  const [market, setMarket] = useState(markets.includes(initial.market) ? initial.market : ALL_MARKETS);
  const [type, setType] = useState(types.find((t) => t.toLowerCase() === initial.type.toLowerCase()) ?? ALL_TYPES);
  const [frame, setFrame] = useState(frames.includes(initial.frame) ? initial.frame : ALL_FRAMES);
  const [sort, setSort] = useState<Sort>(initial.sort);
  const [starredOnly, setStarredOnly] = useState(initial.starred);
  const [showInactive, setShowInactive] = useState(false);
  const [asking, setAsking] = useState<PlaybookRow | null>(null);

  /* List or cards, remembered on this browser (a per-viewer convenience; it falls back to the list). */
  const [view, setViewState] = useState<"list" | "cards">("list");
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        if (localStorage.getItem("pb-view") === "cards") setViewState("cards");
      } catch {
        /* storage unavailable: the list it is */
      }
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const setView = (v: "list" | "cards") => {
    setViewState(v);
    try {
      localStorage.setItem("pb-view", v);
    } catch {
      /* not remembered, still switched */
    }
  };

  /* Keep the view in the address, so a reload or Back lands on it (no navigation, no refetch). */
  useEffect(() => {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (market !== ALL_MARKETS) query.set("market", market);
    if (type !== ALL_TYPES) query.set("type", type);
    if (frame !== ALL_FRAMES) query.set("timeframe", frame);
    if (sort !== "net") query.set("sort", sort);
    if (starredOnly) query.set("starred", "1");
    const search = query.toString();
    const next = search ? `/app/playbook?${search}` : "/app/playbook";
    if (`${location.pathname}${location.search}` !== next) history.replaceState(history.state, "", next);
  }, [q, market, type, frame, sort, starredOnly]);

  const [toast, setToast] = useState<string | null>(deleted ? "Setup deleted" : null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);

  const shown = rows.filter(
    (s) =>
      (market === ALL_MARKETS || s.market === market) &&
      (type === ALL_TYPES || s.type === type) &&
      (frame === ALL_FRAMES || s.timeframes.includes(frame)) &&
      (!starredOnly || s.starred) &&
      (!q || `${s.name} ${s.type ?? ""} ${s.market}`.toLowerCase().includes(q.toLowerCase())),
  );
  /* A setup without a single-currency figure ranks after those with one, by trades. */
  const byNet = (a: PlaybookRow, b: PlaybookRow) =>
    a.netMinor === null && b.netMinor === null ? (b.trades ?? 0) - (a.trades ?? 0) : a.netMinor === null ? 1 : b.netMinor === null ? -1 : b.netMinor - a.netMinor;
  const order = (a: PlaybookRow, b: PlaybookRow) =>
    sort === "net"
      ? byNet(a, b)
      : sort === "win"
        ? (b.winRate ?? -1) - (a.winRate ?? -1)
        : sort === "trades"
          ? (b.trades ?? 0) - (a.trades ?? 0)
          : sort === "recent"
            ? (b.lastDay ?? "").localeCompare(a.lastDay ?? "")
            : a.name.localeCompare(b.name);
  const isTraded = (s: PlaybookRow) => s.trades === null || s.trades > 0;
  const traded = shown.filter((s) => !s.inactive && isTraded(s)).sort((a, b) => order(a, b) || a.name.localeCompare(b.name));
  const untraded = shown.filter((s) => !s.inactive && !isTraded(s)).sort((a, b) => Number(b.starred) - Number(a.starred) || a.name.localeCompare(b.name));
  const inactive = shown.filter((s) => s.inactive);
  const filtered = Boolean(q) || market !== ALL_MARKETS || type !== ALL_TYPES || frame !== ALL_FRAMES || starredOnly;

  return (
    <section data-entered={entered ? "" : undefined} className="relative pb-16">
      <style>{MOTION}</style>

      {/* Search, filters and order, on one row where it fits. */}
      <div className="mt-7 flex flex-wrap items-center gap-2">
        <label className="border-line-strong focus-within:outline-accent-ink flex h-10 min-w-0 flex-1 basis-56 items-center gap-2 rounded-full border px-3.5 focus-within:outline-2 focus-within:outline-offset-2 sm:max-w-xs">
          <Search className="text-faint size-4 shrink-0" aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search setups" aria-label="Search setups" className="text-text placeholder:text-faint min-w-0 flex-1 bg-transparent text-small outline-none" />
        </label>
        {markets.length > 2 ? <Picker value={market} options={markets} onChange={setMarket} label="Market" /> : null}
        {types.length > 1 ? <Picker value={type} options={types} onChange={setType} label="Setup type" /> : null}
        {frames.length > 1 ? <Picker value={frame} options={frames} onChange={setFrame} label="Time frame" /> : null}
        <button type="button" aria-pressed={starredOnly} onClick={() => setStarredOnly((v) => !v)} className={cn("inline-flex h-10 items-center gap-1.5 rounded-full border px-3.5 text-small transition-colors duration-150", starredOnly ? "bg-text text-bg border-transparent font-medium" : "border-line-strong text-muted hover:text-text")}>
          <Star className={cn("size-3.5", starredOnly && "fill-current")} aria-hidden="true" />
          Starred
        </button>
        <span className="flex items-center gap-2 sm:ml-auto">
          <Picker value={SORTS.find(([k]) => k === sort)![1]} options={SORTS.map(([, l]) => l)} onChange={(l) => setSort(SORTS.find(([, x]) => x === l)![0])} label="Order" prefix="Order: " />
          {/* List to compare; cards to recognise each setup by its screenshot. */}
          <span role="radiogroup" aria-label="View" className="border-line-strong flex h-10 items-center rounded-full border p-0.5">
            {(
              [
                ["list", "List", List],
                ["cards", "Cards", LayoutGrid],
              ] as const
            ).map(([k, label, Icon]) => (
              <button key={k} type="button" role="radio" aria-checked={view === k} aria-label={label} title={label} onClick={() => setView(k)} className={cn("grid h-full w-9 place-items-center rounded-full transition-colors duration-150", view === k ? "bg-text text-bg" : "text-muted hover:text-text")}>
                <Icon className="size-4" aria-hidden="true" />
              </button>
            ))}
          </span>
        </span>
      </div>

      {/* The ranking: every setup traded, best to worst. As cards: the same order, led by each screenshot. */}
      {view === "cards" && traded.length ? (
        <ol aria-label="Ranked setups" className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3 min-[1700px]:grid-cols-4">
          {traded.map((s, i) => (
            <RankCard key={s.id} s={s} rank={i + 1} priority={i < 4} onDelete={() => setAsking(s)} {...actions} />
          ))}
        </ol>
      ) : (
        <section aria-label="Ranked setups" className={cn(glass.tile, "mt-5 [&_li:last-child]:rounded-b-[inherit]")}>
          {traded.length ? (
            <>
              <div className={cn("border-line text-faint hidden items-center gap-x-4 border-b px-5 py-2.5 text-[0.75rem] xl:grid", ROW_GRID)}>
                <span>#</span>
                <span>Setup</span>
                <span className="text-right">Trades</span>
                <span className="text-right">Win rate</span>
                <span className="text-right">Net P&amp;L</span>
                <span className="text-right">Last taken</span>
                <span />
              </div>
              <ol>
                {traded.map((s, i) => (
                  <RankRow key={s.id} s={s} rank={i + 1} delay={Math.min(i, 12) * 25} priority={i < 6} onDelete={() => setAsking(s)} {...actions} />
                ))}
              </ol>
            </>
          ) : (
            <div className="p-6 sm:p-8">
              <p className="text-text text-[1.0625rem] font-medium">{filtered ? "No traded setups match." : "Nothing traded yet."}</p>
              <p className="text-muted mt-1 text-small">{filtered ? "Clear the search or a filter to see them." : "Your setups rank here once trades are tagged with them. Tag a trade with a setup in Trades."}</p>
            </div>
          )}
        </section>
      )}

      {/* Not traded yet: a compact strip, starred first. */}
      {untraded.length ? (
        <section aria-labelledby="pb-untraded" className="mt-10">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="pb-untraded" className="text-text text-[1rem] font-semibold">
              Not traded yet <span className="text-faint ml-1 font-normal tabular-nums">{untraded.length}</span>
            </h2>
            <p className="text-faint text-[0.8125rem]">Tag a trade with one to see how it does.</p>
          </div>
          <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3 min-[1700px]:grid-cols-4">
            {untraded.map((s) => (
              <li key={s.id} className={cn(glass.tile, "pb-row relative flex min-w-0 items-start gap-3 p-4 transition-colors duration-150")}>
                <SetupThumb url={s.cover} name={s.name} compact className="size-10 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1">
                  <Link href={`/app/playbook/${s.id}`} className="text-text line-clamp-2 text-small leading-snug font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]" title={s.name}>
                    {s.name}
                  </Link>
                  <p className="text-faint mt-0.5 truncate text-[0.75rem]">{s.meta}</p>
                  <p className="text-muted mt-2 text-[0.75rem]">{s.rules ? `${s.rules} rule${s.rules === 1 ? "" : "s"}` : "No rules yet"}</p>
                </div>
                <RowActions s={s} onDelete={() => setAsking(s)} {...actions} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Inactive setups fold away; they keep everything and can be made active again. */}
      {inactive.length ? (
        <section className="mt-10">
          <button type="button" aria-expanded={showInactive} onClick={() => setShowInactive((v) => !v)} className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150">
            <ChevronDown className={cn("size-4 transition-transform duration-150", showInactive && "rotate-180")} aria-hidden="true" />
            {showInactive ? "Hide" : "Show"} {inactive.length} inactive setup{inactive.length === 1 ? "" : "s"}
          </button>
          {showInactive ? (
            <ul className={cn(glass.tile, "mt-3")}>
              {inactive.map((s) => (
                <li key={s.id} className="border-line flex items-center gap-3 border-b px-5 py-3 last:border-b-0">
                  <SetupThumb url={s.cover} name={s.name} compact className="size-10 shrink-0 rounded-lg" />
                  <span className="min-w-0 flex-1">
                    <Link href={`/app/playbook/${s.id}`} className="text-muted hover:text-text block truncate text-small font-medium" title={s.name}>
                      {s.name}
                    </Link>
                    <span className="text-faint block truncate text-[0.75rem]">
                      {isTraded(s) ? `${s.tradesText} trades, ${s.netText}${s.lastText ? `, last taken ${s.lastText.toLowerCase()}` : ""}` : "Never traded"}
                    </span>
                  </span>
                  <span className="border-line text-faint shrink-0 rounded-full border px-2 py-0.5 text-[0.6875rem]">Inactive</span>
                  <RowActions s={s} onDelete={() => setAsking(s)} {...actions} />
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {asking ? <DeleteDialog s={asking} onCancel={() => setAsking(null)} statusAction={actions.statusAction} deleteAction={actions.deleteAction} /> : null}
      {toast ? (
        <p role="status" className="bg-text text-bg fixed bottom-8 left-1/2 z-[80] -translate-x-1/2 rounded-full px-4 py-2 text-small font-medium shadow-xl">
          {toast}
        </p>
      ) : null}
    </section>
  );
}

function Picker({ value, options, onChange, label, prefix = "" }: { value: string; options: string[]; onChange: (v: string) => void; label: string; prefix?: string }) {
  return (
    <label className="border-line-strong text-text hover:border-text/40 relative inline-flex h-10 max-w-full items-center rounded-full border pr-9 pl-3.5 text-small transition-colors duration-150">
      <span className="sr-only">{label}</span>
      <span className="pointer-events-none truncate whitespace-nowrap">
        {prefix}
        {value}
      </span>
      <ChevronDown className="text-muted pointer-events-none absolute right-3 size-4" aria-hidden="true" />
      <select value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0">
        {options.map((o) => (
          <option key={o}>{o}</option>
        ))}
      </select>
    </label>
  );
}

const toneClass = (tone: PlaybookRow["netTone"]) => (tone === "gain" ? "text-accent-ink" : tone === "loss" ? "text-error" : "text-text");

/* A setup's running result, small, drawn once from left to right (280ms). */
function RowCurve({ points, tone, delay }: { points: number[]; tone: PlaybookRow["netTone"]; delay: number }) {
  const pts = [0, ...points];
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * 80;
  const y = (v: number) => 26 - ((v - lo) / (hi - lo || 1)) * 22;
  return (
    <svg viewBox="0 0 80 28" preserveAspectRatio="none" className="pb-draw hidden h-7 w-20 shrink-0 xl:block" style={{ ["--d" as string]: `${delay}ms` }} aria-hidden="true">
      <line x1="0" x2="80" y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <polyline points={pts.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={tone === "loss" ? "var(--color-error)" : "var(--color-accent)"} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function RankRow({ s, rank, delay, priority, onDelete, ...actions }: { s: PlaybookRow; rank: number; delay: number; priority: boolean; onDelete: () => void } & Actions) {
  return (
    <li className={cn("pb-row border-line grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-b px-5 py-3.5 transition-colors duration-150 last:border-b-0", ROW_GRID)}>
      <span className="text-faint hidden text-small tabular-nums xl:block">{rank}</span>
      <Link href={`/app/playbook/${s.id}`} className="flex min-w-0 items-center gap-3">
        <SetupThumb url={s.cover} name={s.name} compact priority={priority} className="size-10 shrink-0 rounded-lg" />
        <span className="min-w-0">
          <span className="text-text block truncate text-[0.9375rem] font-medium" title={s.name}>
            {s.name}
          </span>
          <span className="text-faint block truncate text-[0.75rem]">{s.meta}</span>
          {/* Phone and tablet: the figures in one quiet line under the name. */}
          <span className="text-muted mt-0.5 block truncate text-[0.75rem] tabular-nums xl:hidden">
            {[`${s.tradesText} trades`, s.winRate !== null ? `${s.winText} won` : null, s.lastText ? s.lastText.toLowerCase() : null].filter(Boolean).join(", ")}
          </span>
          {s.note ? <span className="text-faint mt-0.5 block truncate text-[0.6875rem]" title={s.note}>{s.note}</span> : null}
        </span>
      </Link>
      <span className="text-text hidden text-right text-small tabular-nums xl:block">{s.tradesText}</span>
      <span className="text-text hidden text-right text-small tabular-nums xl:block">{s.winText}</span>
      {/*
        * The net result, beside the setup's own running result (King, 2026-10-14: the zero-line
        * bars read badly when one setup's loss set the scale for all). Each curve is drawn to its
        * own range, so every row says how it got there whatever the others made.
        */}
      <span className="flex min-w-0 items-center justify-end gap-4">
        {s.curve ? <RowCurve points={s.curve} tone={s.netTone} delay={delay} /> : null}
        <span className={cn("min-w-0 truncate text-[0.9375rem] font-semibold tabular-nums", toneClass(s.netTone))}>{s.netText}</span>
      </span>
      <span className="text-muted hidden text-right text-small xl:block">{s.lastText}</span>
      <span className="col-start-2 row-start-1 flex justify-end xl:col-start-auto xl:row-start-auto">
        <RowActions s={s} onDelete={onDelete} {...actions} />
      </span>
    </li>
  );
}

/* The star and the "…" menu: open, edit, mark inactive or active, delete. */
function RowActions({ s, onDelete, favoriteAction, statusAction }: { s: PlaybookRow; onDelete: () => void } & Actions) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const item = "text-text hover:bg-text/[0.06] block w-full rounded-lg px-3 py-2 text-left text-small";
  return (
    <div ref={box} className="relative flex shrink-0 items-center gap-0.5">
      <form action={favoriteAction}>
        <input type="hidden" name="setupId" value={s.id} />
        <input type="hidden" name="favorite" value={s.starred ? "0" : "1"} />
        <button type="submit" aria-pressed={s.starred} aria-label={s.starred ? `Unstar ${s.name}` : `Star ${s.name}`} className="pb-press text-faint hover:text-text grid size-8 place-items-center rounded-full">
          <Star className={cn("size-4", s.starred && "fill-caution text-caution")} aria-hidden="true" />
        </button>
      </form>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open} aria-label={`Actions for ${s.name}`} className="text-muted hover:text-text hover:bg-text/5 grid size-8 place-items-center rounded-full transition-colors duration-150">
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>
      {open ? (
        <div role="menu" className="pb-pop bg-surface-raised border-line-strong absolute top-full right-0 z-30 mt-1 w-48 rounded-xl border p-1 shadow-xl">
          <Link href={`/app/playbook/${s.id}`} role="menuitem" className={item}>
            Open setup
          </Link>
          <Link href={`/app/playbook/${s.id}/edit`} role="menuitem" className={item}>
            Edit setup
          </Link>
          <form action={statusAction} onSubmit={() => setOpen(false)}>
            <input type="hidden" name="setupId" value={s.id} />
            <input type="hidden" name="status" value={s.inactive ? "active" : "archived"} />
            <button type="submit" role="menuitem" className={item}>
              {s.inactive ? "Mark active" : "Mark inactive"}
            </button>
          </form>
          <div className="border-line my-1 border-t" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDelete();
            }}
            className="text-error hover:bg-error/10 block w-full rounded-lg px-3 py-2 text-left text-small"
          >
            Delete setup
          </button>
        </div>
      ) : null}
    </div>
  );
}

/**
 * Delete asks first. It is refused while trades are filed under the setup, with the way out
 * offered (today's rule; the server checks it again). Without trades the setup's name is sent
 * as the confirmation the server expects, because the dialog itself is the decision.
 */
export function DeleteDialog({ s, onCancel, statusAction, deleteAction }: { s: Pick<PlaybookRow, "id" | "name" | "trades" | "inactive">; onCancel: () => void; statusAction: Actions["statusAction"]; deleteAction: Actions["deleteAction"] }) {
  const cancel = useRef<HTMLButtonElement>(null);
  const [state, formAction, pending] = useActionState(deleteAction, { message: null });
  useEffect(() => {
    cancel.current?.focus();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onCancel();
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [onCancel]);
  const trades = s.trades === null ? null : s.trades;
  const refused = trades === null || trades > 0;
  return (
    <div className="fixed inset-0 z-[70] grid place-items-center px-4">
      <div className="absolute inset-0 bg-black/55" onClick={onCancel} aria-hidden="true" />
      <div role="alertdialog" aria-modal="true" aria-labelledby="pb-delete-title" className="pb-pop bg-surface-raised border-line-strong relative w-full max-w-sm rounded-2xl border p-6 shadow-2xl">
        {refused ? (
          <>
            <p id="pb-delete-title" className="text-text text-[1.0625rem] font-semibold">This setup has trades filed under it</p>
            <p className="text-muted mt-2 text-small leading-relaxed [overflow-wrap:anywhere]">
              {trades === null ? "Trades are filed" : `${trades.toLocaleString("en-US")} trade${trades === 1 ? " is" : "s are"} filed`} under {s.name}, so it cannot be deleted. Mark it inactive instead: it leaves the ranking and keeps everything, and you can make it active again.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button ref={cancel} type="button" onClick={onCancel} className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium">
                Cancel
              </button>
              {s.inactive ? null : (
                <form action={statusAction} onSubmit={onCancel}>
                  <input type="hidden" name="setupId" value={s.id} />
                  <input type="hidden" name="status" value="archived" />
                  <button type="submit" className="bg-text text-bg h-10 rounded-full px-4 text-small font-semibold">
                    Mark inactive
                  </button>
                </form>
              )}
            </div>
          </>
        ) : (
          <form action={formAction}>
            <input type="hidden" name="setupId" value={s.id} />
            <input type="hidden" name="confirmName" value={s.name} />
            <p id="pb-delete-title" className="text-text text-[1.0625rem] font-semibold [overflow-wrap:anywhere]">Delete {s.name}?</p>
            <p className="text-muted mt-2 text-small leading-relaxed">Its rules, notes and screenshots are removed for good. This cannot be undone.</p>
            {state.message ? (
              <p role="alert" className="border-error/40 text-text mt-4 rounded-xl border px-3.5 py-2.5 text-small">
                {state.message}
              </p>
            ) : null}
            <div className="mt-6 flex justify-end gap-2">
              <button ref={cancel} type="button" onClick={onCancel} className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium">
                Cancel
              </button>
              <button type="submit" disabled={pending} className="bg-error h-10 rounded-full px-4 text-small font-semibold text-white disabled:opacity-60">
                {pending ? "Deleting" : "Delete setup"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/* A ranked setup as a card: its screenshot large, then its name and how it has done. */
function RankCard({ s, rank, priority, onDelete, ...actions }: { s: PlaybookRow; rank: number; priority: boolean; onDelete: () => void } & Actions) {
  return (
    <li className={cn(glass.tile, "flex min-w-0 flex-col overflow-hidden")}>
      <Link href={`/app/playbook/${s.id}`} aria-label={`Open ${s.name}`} className="relative block aspect-[16/9] w-full">
        {s.cover ? (
          <SetupThumb url={s.cover} name={s.name} priority={priority} className="absolute inset-0 size-full" />
        ) : (
          /* No screenshot yet: its own result curve, so the card still says something. */
          <div className="bg-surface-raised/40 absolute inset-0">
            {s.curve ? <Curve points={s.curve} tone={s.netTone} /> : null}
            <span className="text-faint absolute bottom-2.5 left-3 text-[0.6875rem]">No screenshot yet. Add one on its page.</span>
          </div>
        )}
        <span className="bg-bg/80 text-text absolute top-3 left-3 rounded-full px-2.5 py-0.5 text-[0.75rem] font-semibold tabular-nums">#{rank}</span>
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <div className="flex min-w-0 items-start gap-2">
          <span className="min-w-0 flex-1">
            <Link href={`/app/playbook/${s.id}`} className="text-text line-clamp-2 block text-[0.9375rem] leading-snug font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]" title={s.name}>
              {s.name}
            </Link>
            <span className="text-faint mt-0.5 block truncate text-[0.75rem]">{s.meta}</span>
          </span>
          <RowActions s={s} onDelete={onDelete} {...actions} />
        </div>
        <div className="mt-auto flex items-end justify-between gap-3 pt-4">
          <span className={cn("min-w-0 truncate text-[1.25rem] leading-none font-semibold tracking-[-0.02em] tabular-nums", toneClass(s.netTone))}>{s.netText}</span>
          <span className="text-muted shrink-0 text-[0.75rem] tabular-nums">
            {s.tradesText} trades{s.winRate !== null ? `, ${s.winText} won` : ""}
          </span>
        </div>
        {s.note ? <p className="text-faint mt-2 text-[0.6875rem]">{s.note}</p> : null}
      </div>
    </li>
  );
}

/* The setup's running result (cumulative, oldest to newest), scaled to its own range. */
export function Curve({ points, tone }: { points: number[]; tone: PlaybookRow["netTone"] }) {
  const pts = [0, ...points];
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const x = (i: number) => 6 + (i / Math.max(1, pts.length - 1)) * 148;
  const y = (v: number) => 74 - ((v - lo) / (hi - lo || 1)) * 60;
  return (
    <svg viewBox="0 0 160 90" preserveAspectRatio="none" className="absolute inset-0 size-full" aria-hidden="true">
      <line x1="0" x2="160" y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <polyline points={pts.map((v, i) => `${x(i)},${y(v)}`).join(" ")} fill="none" stroke={tone === "loss" ? "var(--color-error)" : "var(--color-accent)"} strokeWidth="1.75" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
