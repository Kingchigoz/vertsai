"use client";

/*
 * Home before there is anything to show (4n, "the way in, running"; King approved 2026-10-13;
 * preview `app/app/zz-home-first`). Built like the public site's hero stage
 * (components/site/HeroStage.tsx), on the app's own tokens so light works: app windows on a dotted
 * desk, a cursor walking the way in in the product's real order (lib/trading/onboarding.ts): an
 * account is added, trades land in it, a setup writes itself, and the week adds up on Home. The
 * greeting and the real next action sit above the stage. Two cases: no account yet; an account
 * with no trades yet. Every figure is one labelled example and they add up: three trades on a
 * funded 50K account, +$1,240.00, -$187.50, +$420.00 = +$1,472.50, won 2 of 3.
 *
 * Light on the browser: the example plays through twice, pauses while off screen or the tab is
 * hidden, then holds its finished state (the same as reduced motion: every window done, no cursor).
 */

import { useEffect, useRef, useState } from "react";
import { Check, Plus, Upload } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { FirstRunMotion } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";

export type HomeFirstRunStage = "no-accounts" | "no-trades";

const STEPS = ["Add an account", "Bring in your trades", "Write a setup", "See your week"];
const TRADES = [
  { day: "Mon", symbol: "NQ", side: "Long", size: "2 contracts", result: "+$1,240.00", win: true },
  { day: "Tue", symbol: "ES", side: "Short", size: "1 contract", result: "−$187.50", win: false },
  { day: "Wed", symbol: "NQ", side: "Short", size: "1 contract", result: "+$420.00", win: true },
] as const;
const RULE = "Enter on a close above the first 15 minutes' range. Back inside it means I'm wrong.";

/* Seconds into the 16s loop: each window holds the stage for its quarter. */
const at = (s: number) => ({ "--at": `${s}s` }) as React.CSSProperties;

const STAGE_CSS = `
.hs-stage { --loop: 16s; --ease-out: cubic-bezier(0.23,1,0.32,1); --ease-io: cubic-bezier(0.77,0,0.175,1);
  position: relative; border-radius: 1.5rem; overflow: hidden;
  background-color: color-mix(in oklab, var(--color-surface) 55%, var(--color-bg));
  background-image: radial-gradient(color-mix(in oklab, var(--color-text) 9%, transparent) 1px, transparent 1px);
  background-size: 22px 22px; box-shadow: inset 0 0 0 1px var(--color-line); }
.hs-rail { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .75rem 2rem;
  padding: .9rem 1.25rem; border-bottom: 1px solid var(--color-line); }
@media (min-width: 1024px) { .hs-rail { padding-inline: 1.75rem; } }
.hs-step { display: inline-flex; align-items: center; gap: .5rem; padding-bottom: .3rem; font-size: .875rem;
  color: var(--color-faint); border-bottom: 2px solid transparent; animation: hs-step var(--loop) linear 2 both; }
.hs-step:nth-child(2) { animation-delay: -12s; } .hs-step:nth-child(3) { animation-delay: -8s; } .hs-step:nth-child(4) { animation-delay: -4s; }
@keyframes hs-step { 0%,23% { color: var(--color-text); border-color: var(--color-accent); } 27%,100% { color: var(--color-faint); border-color: transparent; } }
.hs-n { display: inline-grid; place-items: center; width: 1.25rem; height: 1.25rem; border-radius: 999px; font-size: .6875rem; box-shadow: inset 0 0 0 1px currentColor; }

.hs-canvas { position: relative; display: grid; gap: .875rem; padding: 1rem; }
@media (min-width: 1024px) {
  .hs-canvas { display: block; height: clamp(25rem, 27vw, 30rem); padding: 0; }
  .hs-canvas .hs-win { position: absolute; }
  .hs-w-acct { left: 4%; top: 9%; width: 36%; }
  .hs-w-trades { right: 4%; top: 4%; width: 50%; }
  .hs-w-setup { left: 8%; bottom: 2.5%; width: 40%; }
  .hs-w-week { right: 6%; bottom: 3%; width: 42%; }
}
/* Large monitors: the stage grows as a whole (windows, type, notes), rather than spreading thin across the desk. */
@media (min-width: 2200px) { .hs-stage { zoom: 1.35; } }
/* Short laptop screens: a tighter stage, no margin notes and no secondary lines, so nothing overlaps. */
@media (min-width: 1024px) and (max-height: 700px) {
  .hs-canvas { height: 20.5rem; } .hs-rail { padding-block: .55rem; }
  .hs-note, .hs-short-hide { display: none !important; }
  .hs-w-acct, .hs-w-trades { top: 4%; }
}

.hs-win { position: relative; overflow: hidden; border-radius: 14px; background: var(--color-surface);
  box-shadow: 0 0 0 1px var(--color-line-strong), 0 30px 60px -30px rgb(0 0 0 / .55); }
[data-theme="light"] .hs-win { box-shadow: 0 0 0 1px var(--color-line-strong), 0 18px 40px -26px rgb(0 0 0 / .22); }
.hs-bar { display: flex; align-items: center; gap: .6rem; padding: .55rem .85rem; font-size: .75rem; color: var(--color-muted);
  border-bottom: 1px solid var(--color-line); }
.hs-bar b { font-weight: 500; color: var(--color-text); }
.hs-dots { display: inline-flex; gap: 5px; } .hs-dots i { width: 7px; height: 7px; border-radius: 99px; background: var(--color-line-strong); }
.hs-win::after { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0;
  box-shadow: inset 0 0 0 1.5px color-mix(in oklab, var(--color-accent) 60%, transparent); animation: hs-focus var(--loop) linear 2 both; }
.hs-w-trades::after { animation-delay: -12s; } .hs-w-setup::after { animation-delay: -8s; } .hs-w-week::after { animation-delay: -4s; }
@keyframes hs-focus { 0%,23% { opacity: 1; } 27%,100% { opacity: 0; } }

.hs-arrive { animation: hs-arrive var(--loop) var(--ease-out) 2 both; animation-delay: var(--at, 0s); }
@keyframes hs-arrive { 0% { opacity: 0; transform: translateY(6px); } 3%,96% { opacity: 1; transform: none; } 100% { opacity: 0; } }
.hs-row { animation-name: hs-row; }
@keyframes hs-row { 0% { opacity: 0; transform: translateY(-8px); background-color: transparent; }
  4% { opacity: 1; transform: none; background-color: color-mix(in oklab, var(--color-accent) 13%, transparent); }
  22% { background-color: color-mix(in oklab, var(--color-accent) 4%, transparent); }
  96% { opacity: 1; transform: none; background-color: transparent; } 100% { opacity: 0; } }
.hs-words > span { display: inline-block; margin-right: .27em; animation: hs-word var(--loop) var(--ease-out) 2 both;
  animation-delay: calc(8.6s + var(--i) * .12s); }
@keyframes hs-word { 0% { opacity: 0; } 1.5%,96% { opacity: 1; } 100% { opacity: 0; } }
.hs-caret { display: inline-block; width: 2px; height: 1em; vertical-align: -.15em; background: var(--color-accent); animation: hs-blink 1s steps(1) 2; }
@keyframes hs-blink { 50% { opacity: 0; } }
.hs-bar-up { transform-origin: 50% 100%; } .hs-bar-down { transform-origin: 50% 0%; }
.hs-grow { animation: hs-grow var(--loop) var(--ease-out) 2 both; animation-delay: var(--at); }
@keyframes hs-grow { 0% { transform: scaleY(0); } 4%,96% { transform: none; } 100% { transform: scaleY(0); } }
.hs-fill { transform-origin: 0 50%; animation: hs-fill var(--loop) var(--ease-out) 2 both; animation-delay: var(--at); }
@keyframes hs-fill { 0% { transform: scaleX(0); } 6%,96% { transform: none; } 100% { transform: scaleX(0); } }

.hs-track { display: none; }
@media (min-width: 1024px) { .hs-track { display: block; position: absolute; inset: 0; z-index: 5; pointer-events: none;
  animation: hs-cursor var(--loop) var(--ease-io) 2; } }
.hs-cursor { position: absolute; left: 0; top: 0; }
.hs-cursor span { position: absolute; left: 14px; top: 16px; padding: 2px 7px; border-radius: 6px; font-size: .6875rem; font-weight: 500;
  white-space: nowrap; color: var(--color-on-accent); background: var(--color-accent); }
@keyframes hs-cursor {
  0%,2% { transform: translate(12%, 16%); } 7%,23% { transform: translate(24%, 30%); }
  31%,48% { transform: translate(66%, 30%); } 56%,73% { transform: translate(30%, 76%); }
  81%,97% { transform: translate(70%, 70%); } 100% { transform: translate(12%, 16%); } }

.hs-note { display: none; }
@media (min-width: 1280px) { .hs-note { display: block; position: absolute; z-index: 4; pointer-events: none; font-family: var(--font-hand), cursive;
  font-weight: 500; font-size: 1.375rem; line-height: 1.1; color: var(--color-accent-ink); } }

/* Off screen or in a hidden tab: hold still where it is. */
.hs-stage[data-paused] *, .hs-stage[data-paused] *::before, .hs-stage[data-paused] *::after { animation-play-state: paused !important; }
/* Played through: the finished state, as with reduced motion. */
.hs-stage[data-done] *, .hs-stage[data-done] *::before, .hs-stage[data-done] *::after { animation: none !important; }
.hs-stage[data-done] .hs-track, .hs-stage[data-done] .hs-caret { display: none !important; }
.hs-stage[data-done] .hs-step:last-child { color: var(--color-text); border-color: var(--color-accent); }
@media (prefers-reduced-motion: reduce) {
  .hs-stage *, .hs-stage *::before, .hs-stage *::after { animation: none !important; }
  .hs-track, .hs-caret { display: none !important; }
  .hs-step:first-child { color: var(--color-text); border-color: var(--color-accent); }
}
`;

const SHORT = "[@media(max-height:700px)]";

/**
 * `tag` is the signed-in trader's one-way tag (lib/presence-identity): the page passes it with the
 * name, the loading screen with no name, so the greeting it remembers is only ever its own.
 */
export function HomeFirstRun({ firstName, stage, tag }: { firstName: string | null; stage: HomeFirstRunStage; tag: string | null }) {
  return (
    <FirstRunMotion screen="home">
      <div>
        <section className={cn("relative pt-6 pb-12", `${SHORT}:pt-2 ${SHORT}:pb-6`)}>
          <style>{STAGE_CSS}</style>
          <p className="label text-muted">Home</p>

          {/* The greeting and the one thing to do next. */}
          <div className={cn("mt-5 grid items-end gap-x-16 gap-y-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,auto)]", `${SHORT}:mt-3`)}>
            <h1 className={cn("text-[clamp(2.25rem,4.2vw,3.75rem)] leading-[0.98] font-semibold tracking-[-0.045em]", `${SHORT}:text-[clamp(2rem,3.4vw,2.75rem)]`)}>
              <Greeting firstName={firstName} tag={tag} />
              <span className="text-muted block text-balance">{stage === "no-accounts" ? "First, an account." : "Now, your trades."}</span>
            </h1>
            <div className="min-w-0 max-w-xl xl:max-w-md">
              <p className="text-muted text-[0.9375rem] leading-relaxed">
                {stage === "no-accounts"
                  ? "Every trade belongs to an account, personal, evaluation or funded. It decides whose money was at risk, the currency and the trading day."
                  : "Add a trade by hand or import them from your broker. Then this page becomes where you start the day."}
              </p>
              <div className={cn("mt-5 flex flex-wrap items-center gap-3", `${SHORT}:mt-3`)}>
                {stage === "no-accounts" ? (
                  <ButtonLink href="/app/accounts/new" variant="primary" size="lg">
                    <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                    Add an account
                  </ButtonLink>
                ) : (
                  <>
                    <ButtonLink href="/app/trades/new" variant="primary" size="lg">
                      <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                      Add a trade
                    </ButtonLink>
                    <ButtonLink href="/app/trades/import" variant="secondary" size="lg">
                      <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
                      Import trades
                    </ButtonLink>
                  </>
                )}
                {stage === "no-trades" ? (
                  <span className="text-accent-ink inline-flex items-center gap-1.5 text-small">
                    <Check className="size-3.5" strokeWidth={3} aria-hidden="true" />
                    Account added
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          <HomeStage />
        </section>
      </div>
    </FirstRunMotion>
  );
}

function Win({ title, status, className, children }: { title: string; status?: string; className: string; children: React.ReactNode }) {
  return (
    <div className={cn("hs-win", className)}>
      <div className="hs-bar">
        <span className="hs-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <b className="truncate">{title}</b>
        {status ? <span className="text-accent-ink ml-auto shrink-0 text-[0.6875rem]">{status}</span> : null}
      </div>
      {children}
    </div>
  );
}

/*
 * The greeting's name. The loading screen reads no database, so on its own it could only say
 * "Welcome." and the name would appear when the page arrives. This tab remembers the name the page
 * last greeted the trader with, under their tag, so the loading screen greets them by name too:
 * as React draws it, or, for a page loaded from the server, by the line of script beside it before
 * the browser paints. Another trader's tag never matches, so they are greeted without one.
 */
const NAME_KEY = "vertsai.home.greeting";

const greeting = (name: string | null) => (name ? `Welcome, ${name}.` : "Welcome.");

function rememberedName(tag: string | null): string | null {
  if (!tag || typeof window === "undefined") return null;
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(NAME_KEY) ?? "null") as { tag?: unknown; name?: unknown } | null;
    return saved && saved.tag === tag && typeof saved.name === "string" ? saved.name : null;
  } catch {
    return null;
  }
}

function Greeting({ firstName, tag }: { firstName: string | null; tag: string | null }) {
  const [remembered] = useState(() => (firstName ? null : rememberedName(tag)));
  useEffect(() => {
    if (!firstName || !tag) return;
    try {
      window.sessionStorage.setItem(NAME_KEY, JSON.stringify({ tag, name: firstName }));
    } catch {
      /* Private browsing may deny session storage; the loading screen then greets without a name. */
    }
  }, [firstName, tag]);
  return (
    <>
      <span className="block [overflow-wrap:anywhere]">{greeting(firstName ?? remembered)}</span>
      {firstName || !tag ? null : (
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var g=JSON.parse(sessionStorage.getItem(${JSON.stringify(NAME_KEY)})||"null");if(g&&g.tag===${JSON.stringify(tag)}&&typeof g.name==="string")document.currentScript.previousElementSibling.textContent="Welcome, "+g.name+"."}catch(e){}`,
          }}
        />
      )}
    </>
  );
}

/* The way in, running: account, trades, setup, the week. */
function HomeStage() {
  const stage = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState(false);
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    let seen = true;
    const sync = () => setPaused(!seen || document.visibilityState === "hidden");
    const observer = new IntersectionObserver(([entry]) => {
      seen = Boolean(entry?.isIntersecting);
      sync();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", sync);
    /* The first step's highlight runs the whole loop at every width: its end is the example's. */
    const first = el.querySelector(".hs-step");
    const end = (event: Event) => {
      if (event.target === first) setDone(true);
    };
    el.addEventListener("animationend", end);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      el.removeEventListener("animationend", end);
    };
  }, []);
  return (
    <div ref={stage} data-paused={paused && !done ? "" : undefined} data-done={done ? "" : undefined} className={cn("hs-stage mt-7", `${SHORT}:mt-4`)}>
      <div className="hs-rail">
        <ol className="flex flex-wrap gap-x-6 gap-y-2" aria-label="What the example shows">
          {STEPS.map((step, i) => (
            <li key={step} className="hs-step">
              <span className="hs-n" aria-hidden="true">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
        <span className="text-faint text-[0.8125rem]">Example</span>
      </div>

      <div
        className="hs-canvas"
        role="img"
        aria-label="Example: a funded account is added, three trades land in it, a setup's rules are written, and the week adds up to +$1,472.50 on Home."
      >
        {/* 1. The account */}
        <Win title="Accounts" className="hs-w-acct">
          <div className="hs-arrive p-4" style={at(1.6)}>
            <div className="flex items-center justify-between gap-3">
              <span className="text-faint inline-flex items-center gap-1.5 text-[0.6875rem]">
                <span className="bg-accent size-1.5 rounded-full" />
                Funded
              </span>
              <span className="text-faint text-[0.6875rem]">USD</span>
            </div>
            <p className="text-text mt-1.5 text-[0.9375rem] font-semibold">Funded 50K</p>
            <p className="text-muted text-[0.8125rem] tabular-nums">$50,000.00</p>
          </div>
        </Win>

        {/* 2. The trades land */}
        <Win title="Trades" status="3 imported" className="hs-w-trades">
          <div className="hs-short-hide text-faint border-line grid grid-cols-[2.75rem_3rem_minmax(0,1fr)_auto] gap-3 border-b px-3.5 py-1.5 text-[0.6875rem]">
            <span>Day</span>
            <span>Symbol</span>
            <span>Side</span>
            <span className="text-right">Result</span>
          </div>
          {TRADES.map((t, i) => (
            <div
              key={t.day}
              className="hs-arrive hs-row border-line grid grid-cols-[2.75rem_3rem_minmax(0,1fr)_auto] items-center gap-3 border-b px-3.5 py-1.5 text-[0.75rem] tabular-nums last:border-b-0"
              style={at(4.6 + i * 0.45)}
            >
              <span className="text-muted">{t.day}</span>
              <span className="text-text font-medium">{t.symbol}</span>
              <span className="text-muted truncate">
                {t.side}, {t.size}
              </span>
              <span className={cn("text-right font-medium", t.win ? "text-accent-ink" : "text-error")}>{t.result}</span>
            </div>
          ))}
        </Win>

        {/* 3. A setup, in the trader's words */}
        <Win title="Playbook / Opening range breakout" className="hs-w-setup">
          <div className="p-4">
            <p className="text-faint text-[0.6875rem]">Entry and invalidation</p>
            <p className="hs-words text-text mt-1.5 text-[0.875rem] leading-[1.55]">
              {RULE.split(" ").map((word, i) => (
                <span key={i} style={{ "--i": i } as React.CSSProperties}>
                  {word}
                </span>
              ))}
              <span className="hs-caret" aria-hidden="true" />
            </p>
            <p className="hs-arrive hs-short-hide text-muted mt-3 text-[0.75rem]" style={at(10.6)}>
              Tagged to 3 trades
            </p>
          </div>
        </Win>

        {/* 4. The week, on Home */}
        <Win title="Home / This week" className="hs-w-week">
          <div className="p-3.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <p className="hs-arrive text-accent-ink text-[1.375rem] leading-none font-semibold tracking-[-0.02em] tabular-nums" style={at(13)}>
                +$1,472.50
              </p>
              <p className="hs-arrive text-muted text-[0.75rem]" style={at(13.2)}>
                3 trades, won 2 of 3
              </p>
            </div>
            <div className="mt-3 grid grid-cols-5 gap-1.5">
              {["Mon", "Tue", "Wed", "Thu", "Fri"].map((day, i) => {
                const t = TRADES[i];
                const h = t ? (t.win ? (i === 0 ? 46 : 22) : 12) : 0;
                return (
                  <div key={day} className="min-w-0">
                    <div className="bg-bg/50 relative h-9 overflow-hidden rounded-md shadow-[0_0_0_1px_var(--color-line)]">
                      <span className="bg-line absolute inset-x-0 top-1/2 h-px" />
                      {t ? (
                        <span
                          className={cn("hs-grow absolute inset-x-[28%] rounded-sm", t.win ? "hs-bar-up bg-accent bottom-1/2" : "hs-bar-down bg-error top-1/2")}
                          style={{ height: `${h}%`, ...at(12.2 + i * 0.25) }}
                        />
                      ) : null}
                    </div>
                    <p className="text-faint mt-1 text-center text-[0.625rem]">{day}</p>
                  </div>
                );
              })}
            </div>
            <div className="hs-short-hide mt-3 flex items-center justify-between gap-3 text-[0.6875rem]">
              <span className="text-muted">Insights</span>
              <span className="text-faint tabular-nums">3 of 20 closed trades</span>
            </div>
            <div className="hs-short-hide bg-text/10 mt-1 h-1 overflow-hidden rounded-full">
              <span className="hs-fill bg-accent block h-full w-[15%] rounded-full" style={at(13.6)} />
            </div>
          </div>
        </Win>

        <p className="hs-note" style={{ left: "5%", top: "1.5%" }} aria-hidden="true">
          every trade has a home
        </p>
        <p className="hs-note" style={{ left: "13%", top: "46%" }} aria-hidden="true">
          your rules, before the open
        </p>

        <div className="hs-track" aria-hidden="true">
          <div className="hs-cursor">
            <svg width="18" height="20" viewBox="0 0 18 20" fill="none">
              <path d="M1.5 1.5 16 10.2l-6.6 1.3-3.2 6.2L1.5 1.5Z" fill="var(--color-text)" stroke="var(--color-bg)" strokeWidth="1.5" strokeLinejoin="round" />
            </svg>
            <span>You</span>
          </div>
        </div>
      </div>
    </div>
  );
}
