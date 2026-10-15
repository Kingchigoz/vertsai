import { Plus, Upload } from "lucide-react";

import { ButtonLink } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";
import { FirstRunMotion } from "@/components/app/FirstRunMotion";

/**
 * Trades, before there are any.
 *
 * The product, shown running, as on the public site: a small replica of the trade log plays
 * once beside a short line and the real actions, then holds. A cursor presses Add trade, and three
 * example trades arrive one by one: the side rail draws in, then the result settles. Every
 * figure is an example and is labelled as one. With reduced motion the finished ledger is
 * shown still. Every action goes to the product's existing routes.
 *
 * The motion is plain CSS in a style element rather than a stylesheet module, so the Trades
 * list that renders this stays loadable by the UX test harness.
 */
export function TradesFirstRun(
  props:
    | { variant: "no-account"; createAccountHref: string }
    | { variant: "no-trades"; addTradeHref: string; importHref: string },
) {
  if (props.variant === "no-account") return <TradesWelcome createAccountHref={props.createAccountHref} />;
  return (
    <WelcomeLayout
      title="Nothing logged yet."
      subtitle="Your first trade goes here."
      copy="Add a trade by hand or bring in your broker's export. Vertsai builds each one from its fills and works out the result."
      actions={
        <>
          <ButtonLink href={props.addTradeHref} variant="primary" size="lg">
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Add your first trade
          </ButtonLink>
          <ButtonLink href={props.importHref} variant="secondary" size="lg">
            <Upload className="size-4" strokeWidth={2} aria-hidden="true" />
            Import trades
          </ButtonLink>
        </>
      }
    />
  );
}

const ROWS = [
  { symbol: "NQ", detail: "Futures · 2 contracts", side: "Long", result: "+$1,240.00", win: true },
  { symbol: "AAPL", detail: "Stocks · 50 shares", side: "Short", result: "-$185.50", win: false },
  { symbol: "EURUSD", detail: "Forex · 1 lot", side: "Long", result: "+$420.00", win: true },
] as const;

/** The trade log, small, playing: Add trade pressed, three example trades arriving. */
function Replica() {
  return (
    <figure className="fr-deck group m-0 w-full min-w-0 xl:max-w-[48rem] xl:justify-self-end">
      {/* The deck: the log in front, a trade's detail and the win rate fanned out behind it. */}
      <div className="relative md:h-[25rem] md:pt-12">
      <DetailCard />
      <DialCard />
      <div aria-hidden="true" className={cn(glass.tile, "fr-stage relative z-10 overflow-hidden md:w-[66%] md:transition-transform md:duration-300 md:group-hover:-translate-y-1")}>
        {/* the replica's own toolbar */}
        <div className="border-line flex items-center gap-3 border-b px-5 py-3.5">
          <span className="text-small font-semibold">Trade Log</span>
          <span className="text-faint text-[0.75rem]">Today</span>
          <span className="fr-button bg-accent text-bg ml-auto inline-flex h-7 items-center gap-1.5 rounded-full px-3 text-[0.75rem] font-semibold">
            <Plus className="size-3" strokeWidth={3} />
            Add trade
          </span>
        </div>
        <div className="px-5 pt-4 pb-2">
          <p className="flex items-baseline gap-2.5">
            <span className="text-small font-semibold">Today</span>
            <span className="text-faint text-[0.75rem]">3 trades</span>
          </p>
        </div>
        <div className="pb-3">
          {ROWS.map((row, index) => (
            <div key={row.symbol} className={cn("fr-row relative flex items-center gap-4 px-5 py-3.5", `fr-row-${index}`)}>
              <span className={cn("fr-rail absolute inset-y-3 left-0 w-[3px] rounded-r-full", row.win ? "bg-accent" : "bg-error")} />
              <span className="min-w-0 flex-1">
                <span className="block text-small font-semibold">{row.symbol}</span>
                <span className="text-faint block truncate text-[0.75rem]">{row.detail}</span>
              </span>
              <span
                className={cn(
                  "inline-flex h-6 shrink-0 items-center rounded-md border px-2 text-[0.75rem] font-medium",
                  row.side === "Long" ? "border-accent/30 bg-accent/[0.08] text-accent-ink" : "border-error/30 bg-error/[0.08] text-error",
                )}
              >
                {row.side}
              </span>
              <span className={cn("fr-result w-28 shrink-0 text-right text-[1rem] font-semibold tabular-nums", row.win ? "text-accent-ink" : "text-error")}>
                {row.result}
              </span>
            </div>
          ))}
        </div>
        {/* the cursor */}
        <svg className="fr-cursor absolute top-0 left-0 size-5 drop-shadow-[0_2px_4px_rgb(0_0_0/0.45)]" viewBox="0 0 20 20">
          <path d="M3 2 L3 16 L7 12.5 L9.8 18 L12.2 17 L9.5 11.6 L15 11.4 Z" fill="var(--color-text)" stroke="var(--color-bg)" strokeWidth="1.2" strokeLinejoin="round" />
        </svg>
      </div>
      </div>
      <figcaption className="text-faint mt-3 text-small">Examples. Your own trades replace them.</figcaption>
    </figure>
  );
}

/** Behind the log, upper right: one example trade opened up, its path and its result. */
function DetailCard() {
  return (
    <div
      aria-hidden="true"
      className={cn(
        glass.tile,
        "fr-back fr-back-0 hidden px-5 py-5 md:absolute md:top-0 md:right-4 md:block md:w-[33%] md:rotate-[5deg] md:transition-transform md:duration-300 md:group-hover:translate-x-2 md:group-hover:rotate-[7deg]",
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[1.125rem] font-semibold tracking-[-0.02em]">NQ</span>
        <span className="border-accent/30 bg-accent/[0.08] text-accent-ink inline-flex h-6 items-center rounded-md border px-2 text-[0.75rem] font-medium">Long</span>
      </div>
      <ol className="mt-4 space-y-3 text-[0.75rem]">
        <li className="flex items-center gap-2.5">
          <span className="bg-accent size-2.5 rounded-full shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-accent)_18%,transparent)]" />
          <span className="text-muted flex-1">Opened 9:42</span>
          <span className="font-semibold tabular-nums">18,240.25</span>
        </li>
        <li className="border-line-strong ml-[0.3125rem] border-l border-dashed pl-4 text-faint">Held 34m</li>
        <li className="flex items-center gap-2.5">
          <span className="bg-text size-2.5 rounded-full" />
          <span className="text-muted flex-1">Closed 10:16</span>
          <span className="font-semibold tabular-nums">18,271.25</span>
        </li>
      </ol>
      <div className="border-line mt-4 flex items-baseline justify-between border-t pt-3">
        <span className="text-faint text-[0.75rem]">Result</span>
        <span className="text-accent-ink text-[1.125rem] font-semibold tabular-nums">+$1,240.00</span>
      </div>
    </div>
  );
}

/** Behind the log, lower right: the win rate as the account page's dial, needle sweeping in. */
function DialCard() {
  const R = 70;
  const arc = `M${100 - R},100 A${R},${R} 0 0 1 ${100 + R},100`;
  return (
    <div
      aria-hidden="true"
      className={cn(
        glass.tile,
        "fr-back fr-back-1 hidden px-5 pt-4 pb-4 md:absolute md:right-[4%] md:bottom-0 md:z-20 md:block md:w-[27%] md:-rotate-[4deg] md:transition-transform md:duration-300 md:group-hover:translate-y-1 md:group-hover:-rotate-[6deg]",
      )}
    >
      <p className="text-faint text-[0.6875rem]">Win rate</p>
      <svg viewBox="20 20 160 90" className="mt-1 block w-full overflow-visible">
        <defs>
          <linearGradient id="fr-arc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--color-error)" />
            <stop offset="50%" stopColor="var(--color-caution)" />
            <stop offset="100%" stopColor="var(--color-accent)" />
          </linearGradient>
        </defs>
        <path d={arc} fill="none" className="stroke-line-strong" strokeWidth="10" strokeLinecap="round" />
        <path d={arc} fill="none" stroke="url(#fr-arc)" strokeWidth="10" strokeLinecap="round" pathLength="100" strokeDasharray="67 100" />
        <g className="fr-needle" style={{ transformOrigin: "100px 100px" }}>
          <line x1="100" y1="100" x2="100" y2="44" stroke="var(--color-text)" strokeWidth="3" strokeLinecap="round" />
        </g>
        <circle cx="100" cy="100" r="6" fill="var(--color-surface-raised)" stroke="var(--color-accent)" strokeWidth="2" />
      </svg>
      <p className="-mt-1 text-center text-[1.125rem] font-semibold tabular-nums">67%</p>
    </div>
  );
}

/*
 * Plays once over 9 seconds, then holds: the cursor travels to Add trade (0 to 14%), presses it
 * (16%), the three rows arrive 0.6s apart (20% to 40%), the cards and needle follow, and the
 * finished ledger stays. Only transform and opacity move. Reduced motion shows it finished, still.
 */
const MOTION = `
.fr-deck, .fr-stage { --fr: 9s; }
.fr-cursor { animation: fr-cursor var(--fr) cubic-bezier(0.23,1,0.32,1) both; }
.fr-button { animation: fr-press var(--fr) ease-out both; transform-origin: center; }
.fr-row { animation: fr-row var(--fr) cubic-bezier(0.23,1,0.32,1) both; }
.fr-row-1 { animation-name: fr-row-1; }
.fr-row-2 { animation-name: fr-row-2; }
.fr-rail { animation: fr-rail var(--fr) cubic-bezier(0.23,1,0.32,1) both; transform-origin: top; }
.fr-row-1 .fr-rail { animation-name: fr-rail-1; }
.fr-row-2 .fr-rail { animation-name: fr-rail-2; }
.fr-result { animation: fr-result var(--fr) ease-out both; }
.fr-row-1 .fr-result { animation-name: fr-result-1; }
.fr-row-2 .fr-result { animation-name: fr-result-2; }
@keyframes fr-cursor {
  0% { transform: translate(18rem, 15rem); opacity: 0; }
  4% { opacity: 1; }
  14%, 18% { transform: translate(calc(100cqw - 4.5rem), 0.95rem); opacity: 1; }
  30% { transform: translate(calc(100cqw - 2rem), 8rem); opacity: 0; }
  100% { transform: translate(calc(100cqw - 2rem), 8rem); opacity: 0; }
}
@keyframes fr-press { 0%, 14% { transform: scale(1); } 16% { transform: scale(0.92); } 18%, 100% { transform: scale(1); } }
@keyframes fr-row { 0%, 19% { opacity: 0; transform: translateY(10px); } 24%, 100% { opacity: 1; transform: none; } }
@keyframes fr-row-1 { 0%, 26% { opacity: 0; transform: translateY(10px); } 31%, 100% { opacity: 1; transform: none; } }
@keyframes fr-row-2 { 0%, 33% { opacity: 0; transform: translateY(10px); } 38%, 100% { opacity: 1; transform: none; } }
@keyframes fr-rail { 0%, 21% { transform: scaleY(0); } 26%, 100% { transform: scaleY(1); } }
@keyframes fr-rail-1 { 0%, 28% { transform: scaleY(0); } 33%, 100% { transform: scaleY(1); } }
@keyframes fr-rail-2 { 0%, 35% { transform: scaleY(0); } 40%, 100% { transform: scaleY(1); } }
@keyframes fr-result { 0%, 23% { opacity: 0; transform: translateY(4px); } 28%, 100% { opacity: 1; transform: none; } }
@keyframes fr-result-1 { 0%, 30% { opacity: 0; transform: translateY(4px); } 35%, 100% { opacity: 1; transform: none; } }
@keyframes fr-result-2 { 0%, 37% { opacity: 0; transform: translateY(4px); } 42%, 100% { opacity: 1; transform: none; } }
.fr-stage { container-type: inline-size; }
.fr-back { animation: fr-back var(--fr) cubic-bezier(0.23,1,0.32,1) both; }
.fr-back-1 { animation-name: fr-back-1; }
.fr-needle { animation: fr-needle var(--fr) cubic-bezier(0.23,1,0.32,1) both; }
@keyframes fr-back { 0%, 24% { opacity: 0; translate: 0 14px; } 32%, 100% { opacity: 1; translate: 0 0; } }
@keyframes fr-back-1 { 0%, 38% { opacity: 0; translate: 0 14px; } 46%, 100% { opacity: 1; translate: 0 0; } }
@keyframes fr-needle { 0%, 44% { transform: rotate(-90deg); } 56%, 100% { transform: rotate(30deg); } }
@media (prefers-reduced-motion: reduce) {
  .fr-cursor { display: none; }
  .fr-button, .fr-row, .fr-rail, .fr-result, .fr-back, .fr-needle { animation: none; }
  .fr-needle { transform: rotate(30deg); }
}
`;

/**
 * The whole first Trades screen, for a trader with no account yet: the page's own heading
 * replaced by one composition. A large statement and the one action on the left, the deck of
 * example trade cards playing on the right, and beneath them what Vertsai does with every
 * trade, kept together in one strip. Every figure in the deck is an example and is labelled.
 */
export function TradesWelcome({ createAccountHref }: { createAccountHref: string }) {
  return (
    <WelcomeLayout
      first
      title="Every trade,"
      subtitle="from fill to result."
      copy="Your trades live here, each built from its own fills and kept with the account it was taken in. Start with that account: create it and you come straight back here."
      actions={
        <>
          {/* Add Trade is not offered: a trade needs an account. ?next=trade is an intent the server maps. */}
          <ButtonLink href={createAccountHref} variant="primary" size="lg">
            <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
            Create your first account
          </ButtonLink>
          <span className="text-faint text-small">Evaluation, funded or your own money</span>
        </>
      }
    />
  );
}

/**
 * The shared composition: a statement and its actions beside the playing deck, then the life
 * of a trade in three steps. On the first screen it is the whole page (its own h1 and label);
 * inside the Trades list, under the page's heading and tabs, it is a section with an h2.
 */
function WelcomeLayout({ first = false, title, subtitle, copy, actions }: { first?: boolean; title: string; subtitle: string; copy: string; actions: React.ReactNode }) {
  const Heading = first ? "h1" : "h2";
  return (
    <FirstRunMotion screen="trades">
      <section className={cn("relative pb-24", first ? "pt-12 lg:pt-14" : "pt-4")}>
        <style>{MOTION}</style>
        {first ? <p className="label text-muted">Trades</p> : null}
        <div className={cn("grid items-center gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)] 2xl:gap-x-24", first && "mt-6")}>
          <div className="max-w-xl">
            <Heading className={cn("leading-[0.98] font-semibold tracking-[-0.045em]", first ? "text-[clamp(2.5rem,5vw,4.25rem)]" : "text-[clamp(2.125rem,4vw,3.25rem)]")}>
              {title}
              <br />
              <span className="text-muted">{subtitle}</span>
            </Heading>
            <p className="text-muted mt-7 text-[1.0625rem] leading-relaxed">{copy}</p>
            <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-3">{actions}</div>
          </div>
          <Replica />
        </div>

        {/* The life of a trade, in three steps, each with its own small picture. */}
        <ol className="mt-16 grid gap-4 md:grid-cols-3 lg:gap-5 xl:mt-20">
          {[
            { title: "You record the fills", text: "Each buy and sell in order, typed in or brought from your broker's export.", art: <StoryTicket /> },
            { title: "Vertsai works out the result", text: "Direction, fees, the trading day and the result come from those fills. Never typed.", art: <StoryResult compact /> },
            { title: "You look back on it", text: "A journal on every trade: what you saw, what happened, what you will remember.", art: <StoryJournal /> },
          ].map((step, index) => (
            <li key={step.title} className={cn(glass.tile, "flex flex-col px-6 py-6")}>
              <div aria-hidden="true" className="flex h-[11rem] items-center">{step.art}</div>
              <span className="text-accent-ink mt-6 text-[0.8125rem] font-semibold tabular-nums">0{index + 1}</span>
              <p className="mt-1.5 text-[1.0625rem] font-semibold tracking-[-0.01em]">{step.title}</p>
              <p className="text-muted mt-1.5 text-[0.9375rem] leading-relaxed">{step.text}</p>
            </li>
          ))}
        </ol>
        <p className="text-faint mt-4 text-small">All figures on this page are examples.</p>
      </section>
    </FirstRunMotion>
  );
}


function StoryTicket() {
  return (
    <div className="bg-bg/40 w-full max-w-sm rounded-xl px-6 py-5 font-mono shadow-[0_0_0_1px_var(--color-line)]">
      <div className="border-line-strong flex items-baseline gap-3 border-b border-dashed pb-3">
        <span className="text-[1.125rem] font-semibold">NQ</span>
        <span className="text-accent-ink text-[0.75rem]">Long</span>
        <span className="text-faint ml-auto text-[0.75rem]">Oct 8</span>
      </div>
      <ul className="mt-4 space-y-2 text-[0.8125rem] tabular-nums">
        {[["Buy 2 @ 18,240.25", "9:42:08"], ["Sell 1 @ 18,262.00", "10:03:51"], ["Sell 1 @ 18,280.50", "10:16:30"]].map(([l, r]) => (
          <li key={l} className="flex justify-between gap-4"><span>{l}</span><span className="text-faint">{r}</span></li>
        ))}
      </ul>
    </div>
  );
}

function StoryResult({ compact = false }: { compact?: boolean }) {
  const R = 70;
  const arc = `M${100 - R},100 A${R},${R} 0 0 1 ${100 + R},100`;
  return (
    <div className={cn("flex w-full max-w-md items-center", compact ? "gap-4" : "gap-8")}>
      <div className="min-w-0">
        <p className="text-faint text-small">Result</p>
        <p className={cn("text-accent-ink mt-1 leading-none font-semibold tracking-[-0.04em] tabular-nums", compact ? "text-[clamp(1.5rem,2.2vw,2rem)]" : "text-[clamp(2.25rem,4vw,3.25rem)]")}>+$1,240.00</p>
        <p className="text-muted mt-3 text-small tabular-nums">{compact ? "Long · held 34m" : "Long · 2 contracts · held 34m · fees $4.20"}</p>
      </div>
      <svg viewBox="20 20 160 90" className={cn("hidden shrink-0 overflow-visible sm:block", compact ? "w-24" : "w-36")}>
        <defs>
          <linearGradient id="story-arc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="var(--color-error)" />
            <stop offset="50%" stopColor="var(--color-caution)" />
            <stop offset="100%" stopColor="var(--color-accent)" />
          </linearGradient>
        </defs>
        <path d={arc} fill="none" className="stroke-line-strong" strokeWidth="10" strokeLinecap="round" />
        <path d={arc} fill="none" stroke="url(#story-arc)" strokeWidth="10" strokeLinecap="round" pathLength="100" strokeDasharray="67 100" />
        <line x1="100" y1="100" x2="100" y2="44" stroke="var(--color-text)" strokeWidth="3" strokeLinecap="round" style={{ transform: "rotate(30deg)", transformOrigin: "100px 100px" }} />
        <circle cx="100" cy="100" r="6" fill="var(--color-surface-raised)" stroke="var(--color-accent)" strokeWidth="2" />
        <text x="100" y="128" textAnchor="middle" className="fill-current text-muted" fontSize="13">67% win rate</text>
      </svg>
    </div>
  );
}

function StoryJournal() {
  return (
    <div className="bg-bg/40 w-full max-w-sm space-y-4 rounded-xl px-6 py-5 shadow-[0_0_0_1px_var(--color-line)]">
      {[
        { step: "Before", text: "Opening range held, waiting for the retest." },
        { step: "During", text: "Took half off at the first target." },
        { step: "Remember", text: "The retest entry was worth the patience." },
      ].map((note) => (
        <div key={note.step}>
          <p className="text-faint text-[0.6875rem] font-medium tracking-[0.04em]">{note.step}</p>
          <p className="mt-1 text-small leading-relaxed">{note.text}</p>
        </div>
      ))}
    </div>
  );
}
