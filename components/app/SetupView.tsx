"use client";

/*
 * One setup's page (approved redesign, King 2026-10-14; preview `app/app/zz-playbook`). It
 * answers "is this setup working?" first: the result and its curve, with the rules beside them
 * as the checklist it is traded by. What is missing is never a row of "Not set": the screenshot,
 * the notes and the details each show when they exist, or as one small prompt when they do not.
 * Then the latest trades filed under it, and, last, retiring or deleting it.
 *
 * Every figure is prepared on the server from the trades filed under the setup (figuresFor and
 * the setup's own read); this only draws them and handles the notes, the star and the actions.
 *
 * Motion: the curve draws once on arrival (clip from left, 520ms); reduced motion: it is simply there.
 */

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { ArrowLeft, Check, ImagePlus, Pencil, Star } from "lucide-react";

import { DeleteDialog } from "@/components/app/PlaybookList";
import { SetupScreenshotPreview, type PreviewShot } from "@/components/app/SetupScreenshotPreview";
import { glass } from "@/components/app/trades/glass";
import { cn } from "@/lib/cn";

export interface SetupViewData {
  id: string;
  name: string;
  revision: number;
  starred: boolean;
  inactive: boolean;
  status: { label: string; tone: "gain" | "loss" | "plain" | "faint" };
  meta: string;
  description: string | null;
  /** null when not traded yet; otherwise the figures, already formatted. */
  performance: {
    trades: number | null;
    tradesText: string;
    lastText: string;
    netText: string;
    netTone: "gain" | "loss" | "plain";
    curve: number[] | null;
    winText: string;
    winNote: string | null;
    avgText: string;
    avgTone: "gain" | "loss" | "plain";
    pfText: string;
    pfNote: string | null;
    best: string | null;
    worst: string | null;
    note: string | null;
    /** Trades in more than one currency: each currency's own figures, never added together. */
    currencies: { currency: string; trades: number; net: string; netTone: "gain" | "loss" | "plain"; avg: string; avgTone: "gain" | "loss" | "plain"; pf: string }[];
  } | null;
  rules: { label: string; items: { id: string; text: string }[] }[];
  /** The setup's screenshots, cover first, with signed previews; opened larger in the viewer. */
  shots: PreviewShot[];
  notes: string;
  details: [string, string][];
  missing: string[];
  recent: { id: string; day: string; symbol: string; outcome: string; pnl: string; tone: "gain" | "loss" | "plain" }[];
}

type Actions = {
  favoriteAction: (formData: FormData) => Promise<void>;
  statusAction: (formData: FormData) => Promise<void>;
  deleteAction: (state: { message: string | null }, formData: FormData) => Promise<{ message: string | null }>;
  notesAction: (state: { message: string | null; saved: boolean }, formData: FormData) => Promise<{ message: string | null; saved: boolean }>;
  signOriginal: (setupId: string, exampleId: string) => Promise<string | null>;
};

const MOTION = `
.sp-draw { animation: sp-draw 520ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: 80ms; }
@keyframes sp-draw { from { clip-path: inset(0 100% 0 0); } to { clip-path: inset(0 0 0 0); } }
@media (prefers-reduced-motion: reduce) { .sp-draw { animation: none; } }
`;

const toneText = (tone: string) => (tone === "gain" ? "text-accent-ink" : tone === "loss" ? "text-error" : "text-text");

export function SetupView({ s, saved, ...actions }: { s: SetupViewData; saved: "created" | "saved" | null } & Actions) {
  const [deleting, setDeleting] = useState(false);
  const [toast, setToast] = useState<string | null>(saved === "created" ? "Setup created" : saved === "saved" ? "Changes saved" : null);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2400);
    return () => clearTimeout(t);
  }, [toast]);
  const p = s.performance;
  const edit = `/app/playbook/${s.id}/edit`;
  const statusTone =
    s.status.tone === "gain" ? "text-accent-ink border-accent/40" : s.status.tone === "loss" ? "text-error border-error/40" : s.status.tone === "faint" ? "text-faint border-line" : "text-muted border-line";

  return (
    <article className="pt-6 pb-16">
      <style>{MOTION}</style>
      <Link href="/app/playbook" className="text-muted hover:text-text inline-flex items-center gap-1.5 text-small transition-colors duration-150">
        <ArrowLeft className="size-4" aria-hidden="true" />
        Playbook
      </Link>

      {/* Name, where it stands, and its actions. */}
      <header className="mt-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="max-w-4xl min-w-0">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-[clamp(1.75rem,2.8vw,2.375rem)] leading-[1.1] font-semibold tracking-[-0.03em] [overflow-wrap:anywhere]">{s.name}</h1>
            <span className={cn("rounded-full border px-2.5 py-0.5 text-[0.75rem] font-medium", statusTone)}>{s.status.label}</span>
          </div>
          <p className="text-muted mt-2 text-[0.9375rem] [overflow-wrap:anywhere]">{s.meta}</p>
          {s.description ? <p className="text-text/85 mt-3 max-w-[64ch] text-[0.9375rem] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">{s.description}</p> : null}
        </div>
        <div className="flex items-center gap-2">
          <form action={actions.favoriteAction}>
            <input type="hidden" name="setupId" value={s.id} />
            <input type="hidden" name="favorite" value={s.starred ? "0" : "1"} />
            <button type="submit" aria-pressed={s.starred} aria-label={s.starred ? "Unstar" : "Star"} title={s.starred ? "Starred" : "Star"} className="border-line-strong text-muted hover:text-text grid size-11 place-items-center rounded-full border transition-colors duration-150">
              <Star className={cn("size-4", s.starred && "fill-caution text-caution")} aria-hidden="true" />
            </button>
          </form>
          <Link href={edit} className="bg-text text-bg inline-flex h-11 items-center gap-2 rounded-full px-5 text-small font-semibold">
            <Pencil className="size-4" aria-hidden="true" />
            Edit setup
          </Link>
        </div>
      </header>

      {/* Is it working: the result and its curve, beside the rules it is traded by. */}
      <div className="mt-8 grid gap-4 xl:grid-cols-12 xl:gap-5">
        <section className={cn(glass.tile, "p-5 sm:p-7 xl:col-span-7")}>
          {p ? (
            <>
              <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
                <div className="min-w-0">
                  <p className="text-faint text-[0.8125rem]">Net P&amp;L, all trades</p>
                  <p className={cn("mt-1 text-[clamp(2.25rem,4vw,3.25rem)] leading-none font-semibold tracking-[-0.04em] tabular-nums [overflow-wrap:anywhere]", toneText(p.netTone))}>{p.netText}</p>
                </div>
                <p className="text-muted text-small tabular-nums">
                  {p.tradesText} trade{p.trades === 1 ? "" : "s"}
                  {p.lastText ? `, last taken ${p.lastText.toLowerCase()}` : ""}
                </p>
              </div>
              {p.curve ? (
                <div className="relative mt-6 h-44">
                  <BigCurve points={p.curve} tone={p.netTone} />
                </div>
              ) : null}
              {p.currencies.length > 1 ? (
                <div className="mt-5 overflow-x-auto">
                  <p className="text-muted text-[0.8125rem]">These trades are in {p.currencies.length} currencies. Money is shown per currency and never added across them.</p>
                  <table className="mt-3 w-full min-w-[28rem] text-small tabular-nums">
                    <thead className="text-faint text-left text-[0.75rem]">
                      <tr>
                        <th scope="col" className="pb-2 font-normal">Currency</th>
                        <th scope="col" className="pb-2 font-normal">Trades</th>
                        <th scope="col" className="pb-2 font-normal">Net P&amp;L</th>
                        <th scope="col" className="pb-2 font-normal">Average trade</th>
                        <th scope="col" className="pb-2 font-normal">Profit factor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {p.currencies.map((c) => (
                        <tr key={c.currency} className="border-line border-t">
                          <td className="py-2">{c.currency}</td>
                          <td className="py-2">{c.trades}</td>
                          <td className={cn("py-2", toneText(c.netTone))}>{c.net}</td>
                          <td className={cn("py-2", toneText(c.avgTone))}>{c.avg}</td>
                          <td className="py-2">{c.pf}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : p.note ? (
                <p className="text-faint mt-4 text-[0.8125rem]">{p.note}</p>
              ) : null}
              <dl className="border-line mt-6 grid grid-cols-2 gap-x-6 gap-y-5 border-t pt-5 sm:grid-cols-4">
                <Stat label="Win rate" value={p.winText} note={p.winNote} />
                <Stat label="Average trade" value={p.avgText} tone={p.avgTone} />
                <Stat label="Profit factor" value={p.pfText} note={p.pfNote} />
                <Stat label="Best and worst" value={p.best ?? "—"} tone={p.best ? "gain" : "plain"} note={p.worst ? `worst ${p.worst}` : null} />
              </dl>
            </>
          ) : (
            <div className="flex h-full flex-col justify-center py-6">
              <p className="text-text text-[1.25rem] font-semibold tracking-[-0.01em]">Not traded yet</p>
              <p className="text-muted mt-2 max-w-[52ch] text-[0.9375rem] leading-relaxed [overflow-wrap:anywhere]">Tag a trade with {s.name} in Trades, and its results, win rate and curve appear here.</p>
            </div>
          )}
        </section>

        <section className={cn(glass.tile, "p-5 sm:p-7 xl:col-span-5")}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-text text-[1rem] font-semibold">Rules</h2>
            <Link href={`${edit}#rules`} className="text-muted hover:text-text text-[0.8125rem] transition-colors duration-150">
              {s.rules.length ? "Edit rules" : "Add rules"}
            </Link>
          </div>
          {s.rules.length ? (
            <ol className="mt-4 flex flex-col gap-4">
              {s.rules.map((part) => (
                <li key={part.label}>
                  <p className="text-faint text-[0.75rem]">{part.label}</p>
                  <ul className="mt-1.5 flex flex-col gap-1.5">
                    {part.items.map((rule) => (
                      <li key={rule.id} className="flex items-start gap-2.5 text-small">
                        <Check className="text-accent mt-0.5 size-4 shrink-0" strokeWidth={2.25} aria-hidden="true" />
                        <span className="text-text [overflow-wrap:anywhere]">{rule.text}</span>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-muted mt-3 text-small leading-relaxed">No rules yet. Write down when you take it, how you enter, and when you are wrong, so every trade can be checked against them.</p>
          )}
        </section>
      </div>

      {/* What it looks like, what you have noticed, and its details: each only as much as it holds. */}
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-12 xl:gap-5">
        <section className={cn(glass.tile, "flex min-w-0 flex-col overflow-hidden", s.shots.length ? "xl:col-span-5" : "xl:col-span-4")}>
          {s.shots.length ? (
            <>
              {/* The cover, opened larger (and the original loaded) through the existing viewer. */}
              <div className="flex flex-1 flex-col p-3 pb-0">
                <SetupScreenshotPreview setupId={s.id} setupName={s.name} shots={s.shots} signOriginal={actions.signOriginal} />
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <p className="text-text text-small font-medium">What it looks like</p>
                <Link href={`${edit}#screenshot`} className="text-muted hover:text-text text-[0.8125rem] transition-colors duration-150">
                  Replace
                </Link>
              </div>
            </>
          ) : (
            <Link href={`${edit}#screenshot`} className="hover:bg-text/[0.03] flex h-full items-start gap-4 p-5 transition-colors duration-150 sm:p-6">
              <span className="bg-surface-raised text-muted grid size-10 shrink-0 place-items-center rounded-xl">
                <ImagePlus className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </span>
              <span>
                <span className="text-text block text-small font-medium">Add a screenshot</span>
                <span className="text-muted mt-1 block text-[0.8125rem] leading-relaxed">A clear example, so you recognise it when it forms.</span>
              </span>
            </Link>
          )}
        </section>
        <Notes s={s} action={actions.notesAction} onSaved={(text) => setToast(text)} />
        <section className={cn(glass.tile, "flex min-w-0 flex-col p-5 sm:p-6", s.shots.length ? "md:col-span-2 xl:col-span-3" : "md:col-span-2 xl:col-span-4")}>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-text text-small font-medium">Details</h2>
            <Link href={`${edit}#details`} className="text-muted hover:text-text text-[0.8125rem] transition-colors duration-150">
              Edit
            </Link>
          </div>
          {s.details.length ? (
            <dl className="mt-3 flex flex-col gap-2.5">
              {s.details.map(([label, value]) => (
                <div key={label}>
                  <dt className="text-faint text-[0.75rem]">{label}</dt>
                  <dd className="text-text text-small [overflow-wrap:anywhere]">{value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
          {s.missing.length ? (
            <Link href={`${edit}#details`} className="text-muted hover:text-text mt-3 text-[0.8125rem] leading-relaxed transition-colors duration-150">
              Add {s.missing.length === 1 ? s.missing[0] : `${s.missing.slice(0, -1).join(", ")} and ${s.missing.at(-1)}`}.
            </Link>
          ) : null}
        </section>
      </div>

      {s.recent.length ? (
        <section className={cn(glass.tile, "mt-4 overflow-hidden")}>
          <div className="flex items-baseline justify-between gap-3 px-5 pt-5 sm:px-6">
            <h2 className="text-text text-[1rem] font-semibold">Latest trades</h2>
            {/* Codex: Trades has no setup filter yet; once it does, make this a link to it. */}
            <span className="text-muted text-[0.8125rem]">{p?.trades ? `All ${p.tradesText} in Trades` : "All in Trades"}</span>
          </div>
          <ul className="mt-3">
            {s.recent.map((t) => (
              <li key={t.id}>
                <Link href={`/app/trades/${t.id}`} className="border-line hover:bg-text/[0.03] grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-4 border-t px-5 py-3 text-small transition-colors duration-150 sm:px-6">
                  <span className="text-faint tabular-nums">{t.day}</span>
                  <span className="text-text min-w-0 truncate">
                    {t.symbol} <span className="text-faint">{t.outcome}</span>
                  </span>
                  <span className={cn("font-semibold tabular-nums", toneText(t.tone))}>{t.pnl}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Last: retire or remove. */}
      <section className="border-line mt-10 border-t pt-8">
        <h2 className="text-text text-[1rem] font-semibold">Retire or remove this setup</h2>
        <p className="text-muted mt-1.5 max-w-[64ch] text-small leading-relaxed">
          Marking it inactive keeps the setup and everything in it, takes it out of the ranking, and can be undone. Deleting removes its rules, notes and screenshots for good, and is refused while any trade is filed under it.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <form action={actions.statusAction}>
            <input type="hidden" name="setupId" value={s.id} />
            <input type="hidden" name="status" value={s.inactive ? "active" : "archived"} />
            <button type="submit" className="border-line-strong text-text hover:bg-text/5 h-10 rounded-full border px-4 text-small font-medium transition-colors duration-150">
              {s.inactive ? "Mark active" : "Mark inactive"}
            </button>
          </form>
          <button type="button" onClick={() => setDeleting(true)} className="border-line text-error hover:bg-error/10 h-10 rounded-full border px-4 text-small font-medium transition-colors duration-150">
            Delete setup
          </button>
        </div>
      </section>

      {deleting ? (
        <DeleteDialog
          s={{ id: s.id, name: s.name, trades: p ? p.trades : 0, inactive: s.inactive }}
          onCancel={() => setDeleting(false)}
          statusAction={actions.statusAction}
          deleteAction={actions.deleteAction}
        />
      ) : null}
      {toast ? (
        <p role="status" className="bg-text text-bg fixed bottom-8 left-1/2 z-[80] -translate-x-1/2 rounded-full px-4 py-2 text-small font-medium shadow-xl">
          {toast}
        </p>
      ) : null}
    </article>
  );
}

function Stat({ label, value, note, tone = "plain" }: { label: string; value: string; note?: string | null; tone?: "gain" | "loss" | "plain" }) {
  return (
    <div className="min-w-0">
      <dt className="text-faint text-[0.75rem]">{label}</dt>
      <dd className={cn("mt-1 truncate text-[1.125rem] leading-tight font-semibold tabular-nums", toneText(tone))} title={value}>
        {value}
      </dd>
      {note ? <dd className="text-faint text-[0.75rem] tabular-nums">{note}</dd> : null}
    </div>
  );
}

/* The running result, trade by trade (cumulative, oldest first), scaled to its own range. */
function BigCurve({ points, tone }: { points: number[]; tone: "gain" | "loss" | "plain" }) {
  const pts = [0, ...points];
  const lo = Math.min(...pts);
  const hi = Math.max(...pts);
  const x = (i: number) => (i / Math.max(1, pts.length - 1)) * 100;
  const y = (v: number) => 94 - ((v - lo) / (hi - lo || 1)) * 88;
  const up = tone !== "loss";
  const line = pts.map((v, i) => `${x(i)},${y(v)}`).join(" ");
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="sp-draw absolute inset-0 size-full" role="img" aria-label="Running result, trade by trade">
      <line x1="0" x2="100" y1={y(0)} y2={y(0)} stroke="var(--color-line-strong)" strokeDasharray="2 3" vectorEffect="non-scaling-stroke" />
      <polygon points={`0,${y(0)} ${line} 100,${y(0)}`} fill={up ? "color-mix(in oklab, var(--color-accent) 12%, transparent)" : "color-mix(in oklab, var(--color-error) 12%, transparent)"} />
      <polyline points={line} fill="none" stroke={up ? "var(--color-accent)" : "var(--color-error)"} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* Notes: shown when there are any, edited in place and saved straight to the setup. */
function Notes({ s, action, onSaved }: { s: SetupViewData; action: Actions["notesAction"]; onSaved: (text: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(s.notes);
  const [state, formAction, pending] = useActionState(async (prev: { message: string | null; saved: boolean }, data: FormData) => {
    const next = await action(prev, data);
    if (next.saved) {
      setEditing(false);
      onSaved(String(data.get("notes") ?? "").trim() ? "Notes saved" : "Notes cleared");
    }
    return next;
  }, { message: null, saved: false });
  const over = draft.length > 2000;
  return (
    <section className={cn(glass.tile, "flex min-w-0 flex-col p-5 sm:p-6 xl:col-span-4")}>
      {editing ? (
        <form action={formAction} className="flex flex-1 flex-col">
          <input type="hidden" name="setupId" value={s.id} />
          <input type="hidden" name="revision" value={s.revision} />
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor="sp-notes" className="text-text text-small font-medium">
              Notes
            </label>
            <span className={cn("text-[0.75rem] tabular-nums", over ? "text-error" : "text-faint")}>{draft.length} of 2000</span>
          </div>
          <textarea
            id="sp-notes"
            name="notes"
            autoFocus
            rows={5}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setDraft(s.notes);
                setEditing(false);
              }
            }}
            placeholder="What you have noticed about this setup: when it works, when it does not, what you keep getting wrong."
            className="bg-bg border-line-strong text-text placeholder:text-faint focus-visible:outline-accent mt-2 w-full flex-1 rounded-xl border p-3 text-small leading-relaxed focus-visible:outline-2"
          />
          {state.message ? (
            <p role="alert" className="text-error mt-2 text-[0.8125rem]">
              {state.message}
            </p>
          ) : null}
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setDraft(s.notes);
                setEditing(false);
              }}
              className="border-line-strong text-text hover:bg-text/5 h-9 rounded-full border px-4 text-small font-medium"
            >
              Cancel
            </button>
            <button type="submit" disabled={pending || over} className="bg-text text-bg h-9 rounded-full px-4 text-small font-semibold disabled:opacity-50">
              {pending ? "Saving" : "Save notes"}
            </button>
          </div>
        </form>
      ) : s.notes ? (
        <>
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="text-text text-small font-medium">Notes</h2>
            <button
              type="button"
              onClick={() => {
                setDraft(s.notes);
                setEditing(true);
              }}
              className="text-muted hover:text-text text-[0.8125rem] transition-colors duration-150"
            >
              Edit
            </button>
          </div>
          <p className="text-text/85 mt-2 text-small leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{s.notes}</p>
        </>
      ) : (
        <button type="button" onClick={() => setEditing(true)} className="hover:bg-text/[0.03] -m-5 flex items-start gap-4 rounded-2xl p-5 text-left transition-colors duration-150 sm:-m-6 sm:p-6">
          <span className="bg-surface-raised text-muted grid size-10 shrink-0 place-items-center rounded-xl">
            <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span>
            <span className="text-text block text-small font-medium">Add a note</span>
            <span className="text-muted mt-1 block text-[0.8125rem] leading-relaxed">What you have noticed, so it is in front of you next time it forms.</span>
          </span>
        </button>
      )}
    </section>
  );
}
