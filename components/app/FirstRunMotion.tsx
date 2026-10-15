"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from "react";

import { FIRST_RUN_COOKIE, serializeFirstRunPlayed, type FirstRunScreen } from "@/lib/first-run";

/*
 * One clock per empty-screen example (lib/first-run.ts).
 *
 * A screen's example is drawn twice on the way in: by its loading boundary the moment a link is
 * clicked, then by the page that replaces it a few hundred milliseconds later. Each copy is new
 * DOM, so without a shared start every CSS animation and count-up in the page's copy begins
 * again and the example visibly restarts. Here every copy of a screen keeps the start of the
 * first: the loading copy, the page, a return in the middle of the example, and a page drawn by
 * the server that is already playing when the browser takes over.
 *
 * Once an example has ended it is recorded for the visit, and every later copy is drawn still on
 * its last frame (the `data-played` rule in components/app/TransitionStyles, and useFirstRunCount below).
 */

type Played = { played: ReadonlySet<FirstRunScreen>; markPlayed: (screen: FirstRunScreen) => void };

/** When each screen's example began (wall clock), kept across copies for the whole visit. */
const started = new Map<FirstRunScreen, number>();

/*
 * The contexts are made on first use, not when this file loads, so a module that imports it stays
 * loadable by the Trades UX test harness, whose stand-in React has no createContext (the same
 * reason TradesFirstRun keeps its motion in a style element).
 */
let playedContext: React.Context<Played> | null = null;
const PlayedContext = () => (playedContext ??= createContext<Played>({ played: new Set(), markPlayed: () => {} }));

/** In the app shell: which examples have already played this visit, from the cookie. */
export function FirstRunProvider({ played: initial, children }: { played: FirstRunScreen[]; children: React.ReactNode }) {
  const [played, setPlayed] = useState<ReadonlySet<FirstRunScreen>>(() => {
    /* Entering the app shell begins a visit (a sign-in arrives here too): no example is mid-play. */
    started.clear();
    return new Set(initial);
  });
  const current = useRef(played);
  const markPlayed = useCallback((screen: FirstRunScreen) => {
    if (current.current.has(screen)) return;
    const next = new Set(current.current).add(screen);
    current.current = next;
    document.cookie = `${FIRST_RUN_COOKIE}=${serializeFirstRunPlayed(next)}; path=/; SameSite=Lax`;
    setPlayed(next);
  }, []);
  const value = useMemo(() => ({ played, markPlayed }), [played, markPlayed]);
  const Played = PlayedContext();
  return <Played.Provider value={value}>{children}</Played.Provider>;
}

type Clock = {
  /** Drawn on its last frame: the example already played this visit. */
  played: boolean;
  /** Milliseconds since this screen's example began, shared by every copy of it. */
  elapsed: () => number;
  /** A JavaScript-driven part (a count-up) says when it ends, so the example's end includes it. */
  register: (end: number) => void;
};

let clockContext: React.Context<Clock> | null = null;
const ClockContext = () => (clockContext ??= createContext<Clock>({ played: false, elapsed: () => 0, register: () => {} }));

const playOnce = (animation: Animation): animation is CSSAnimation =>
  animation instanceof CSSAnimation && Number.isFinite(Number(animation.effect?.getComputedTiming().endTime));

const animationsIn = (root: Element) => root.getAnimations({ subtree: true }).filter(playOnce);

/*
 * A page loaded from the server draws its loading copy as plain HTML, and React never takes that
 * copy over: it waits for the page, which the server's stream then swaps in before React runs.
 * So the start is noted by the HTML itself, the moment the first copy is read, and every later
 * copy the stream swaps in is put on that clock in the same instant (a mutation observer, which
 * runs before the browser paints). React, arriving after, reads the same start (startOf).
 */
const BOOT = "__vertsaiFirstRun";
const bootScript = (screen: FirstRunScreen) =>
  `(function(s){var m=window.${BOOT}||(window.${BOOT}={});if(m[s])return;var at=m[s]=Date.now();` +
  `var o=new MutationObserver(function(){document.querySelectorAll('[data-first-run="'+s+'"]:not([data-played])').forEach(function(e){` +
  `if(e.__synced)return;e.__synced=1;var t=Date.now()-at;e.getAnimations({subtree:true}).forEach(function(a){a.currentTime=t})})});` +
  `o.observe(document.documentElement,{childList:true,subtree:true});setTimeout(function(){o.disconnect()},8000)})(${JSON.stringify(screen)})`;

function startOf(screen: FirstRunScreen, root: Element | null) {
  let at = started.get(screen);
  if (at === undefined) {
    const boot = (window as unknown as Record<string, Partial<Record<FirstRunScreen, number>> | undefined>)[BOOT];
    if (boot?.[screen] !== undefined) {
      /* Noted by the server's HTML; taken once, so a later visit in this page starts afresh. */
      at = boot[screen];
      delete boot[screen];
    } else {
      /* Otherwise a copy already playing begins from where it is. */
      const ran = root ? Math.max(0, ...animationsIn(root).map((animation) => Number(animation.currentTime ?? 0))) : 0;
      at = Date.now() - ran;
    }
    started.set(screen, at);
  }
  return at;
}

/** Wraps a whole empty screen. Lays nothing out itself (display: contents). */
export function FirstRunMotion({ screen, children }: { screen: FirstRunScreen; children: React.ReactNode }) {
  const { played, markPlayed } = useContext(PlayedContext());
  /* Decided when the screen appears, so an example never jumps to its end while it is watched. */
  const [still] = useState(() => played.has(screen));
  const ref = useRef<HTMLDivElement>(null);
  const ends = useRef<number[]>([]);

  const clock = useMemo<Clock>(
    () => ({
      played: still,
      /* Children run their layout effects before this element's ref is attached; find it in the document. */
      elapsed: () => Date.now() - startOf(screen, ref.current ?? document.querySelector(`[data-first-run="${screen}"]`)),
      register: (end) => {
        ends.current.push(end);
      },
    }),
    [screen, still],
  );

  useLayoutEffect(() => {
    if (still) return;
    const root = ref.current;
    if (!root) return;
    const elapsed = Date.now() - startOf(screen, root);
    const animations = animationsIn(root);
    for (const animation of animations) animation.currentTime = elapsed;
    const end = Math.max(0, ...ends.current, ...animations.map((animation) => Number(animation.effect?.getComputedTiming().endTime ?? 0)));
    const timer = window.setTimeout(() => markPlayed(screen), Math.max(0, end - elapsed));
    return () => window.clearTimeout(timer);
  }, [screen, still, markPlayed]);

  const Clock = ClockContext();
  return (
    <Clock.Provider value={clock}>
      <div ref={ref} data-first-run={screen} data-played={still ? "" : undefined} className="contents">
        {/* Runs only as server HTML; a copy drawn in the browser leaves it inert. */}
        {still ? null : <script dangerouslySetInnerHTML={{ __html: bootScript(screen) }} />}
        {children}
      </div>
    </Clock.Provider>
  );
}

/**
 * A number counting up to `to`, `delay` ms into the example, over `ms`. On the screen's shared
 * clock, so a copy that arrives mid-count carries on from the same value; already played, it is
 * simply `to`.
 */
export function useFirstRunCount(to: number, delay: number, ms: number) {
  const clock = useContext(ClockContext());
  const [n, setN] = useState(clock.played ? to : 0);
  useLayoutEffect(() => {
    clock.register(delay + ms);
    if (clock.played) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    /* Run once now, so a copy arriving mid-count is drawn at the right value from its first frame. */
    const tick = () => {
      const p = still ? 1 : Math.min(1, Math.max(0, (clock.elapsed() - delay) / ms));
      setN(Math.round(to * (1 - Math.pow(1 - p, 3)) * 100) / 100);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [clock, to, delay, ms]);
  return n;
}
