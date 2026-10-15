"use client";

/*
 * Playbook before the first setup (4k, second redesign, King approved 2026-10-13; preview
 * `app/app/zz-play-first`), in the same family as the Calendar and Finance first runs: a short line
 * and the real action beside a small replica that fills itself in once. An example setup writes its
 * rules one by one, under the product's own six rule sections in the order the form asks them
 * (RULE_SECTION_SPECS in lib/trading/playbook.ts); then the trades tagged to it add up and the
 * verdict appears, which is what a playbook is for. Then it stays. One case only: the playbook is
 * the trader's, not an account's. Reduced motion shows it finished. Replaces "rules on the chart".
 */

import { BookOpen, Check, Plus } from "lucide-react";

import { glass } from "@/components/app/trades/glass";
import { AppPage } from "@/components/layout/AppPage";
import { ButtonLink } from "@/components/ui/Button";
import { ART, FirstRunCursor, FirstRunSteps, PRESS_AFTER } from "@/components/app/FirstRunSteps";
import { FirstRunMotion, useFirstRunCount } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";

const RULES = [
  {
    section: "Conditions",
    rule: "Price breaks out of the first 15 minutes' range",
  },
  { section: "Entry", rule: "Enter on a close above the range high" },
  { section: "Invalidation", rule: "Back inside the range means I'm wrong" },
  { section: "Risk / Position Size", rule: "Risk 1% of the account" },
  { section: "Management", rule: "Move the stop to break-even at 1R" },
  { section: "Exit / Take Profit", rule: "Take half at 2R, trail the rest" },
] as const;

/* What the trades tagged to it came to (example). */
const TAGGED = 12;
const WON = 7;
const NET = 1240;

/* The cursor ticks the first rule as it is written in; the rest follow. */
const CURSOR_AT = 460;
const START = CURSOR_AT + PRESS_AFTER - 160;
const STEP = 280;
const RESULTS_AT = START + RULES.length * STEP + 200;

const MOTION = `
.pf-in { animation: pf-rise 520ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
.pf-rule { animation: pf-row 380ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
.pf-tick { animation: pf-tick 300ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
@keyframes pf-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes pf-row { from { opacity: 0; transform: translateX(-6px); } to { opacity: 1; transform: none; } }
@keyframes pf-tick { from { opacity: 0; transform: scale(0.6); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .pf-in, .pf-rule, .pf-tick { animation: none; } }
`;

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;
const SHORT = "[@media(max-height:700px)]";

export function PlaybookFirstRun({
  createHref,
}: {
  /* Kept for the callers: the screen is drawn from theme tokens and reads the same in both. */
  theme: Theme;
  /** The product's existing create route, the same one the filled library links to. */
  createHref: string;
}) {
  return (
    <FirstRunMotion screen="playbook">
      <AppPage className="py-6">
        <section
          className={cn("relative pt-6 pb-16", `${SHORT}:pt-2 ${SHORT}:pb-6`)}
        >
          <style>{MOTION}</style>
          <p className="label text-muted">Playbook</p>
          <div className="mt-6 grid items-center gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] 2xl:gap-x-24 xl:min-[2200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="max-w-xl">
              <h1
                className={cn(
                  "text-[clamp(2.5rem,5vw,4.25rem)] leading-[0.98] font-semibold tracking-[-0.045em]",
                  `${SHORT}:text-[clamp(2.25rem,4vw,3.25rem)]`,
                )}
              >
                Your rules.
                <span className="text-muted block text-balance">
                  Do they pay?
                </span>
              </h1>
              <p
                className={cn(
                  "text-muted mt-7 text-[1.0625rem] leading-relaxed",
                  `${SHORT}:mt-4`,
                )}
              >
                Write down how you trade a setup: when it&apos;s on, how you get
                in, where you&apos;re wrong, what you risk, how you manage it and
                how you get out. Tag your trades to it, and Vertsai shows you
                whether it pays.
              </p>
              <div
                className={cn(
                  "mt-9 flex flex-wrap items-center gap-x-6 gap-y-3",
                  `${SHORT}:mt-5`,
                )}
              >
                <ButtonLink href={createHref} variant="primary" size="lg">
                  <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                  Write your first setup
                </ButtonLink>
              </div>
              <p
                className={cn(
                  "text-faint mt-6 inline-flex items-center gap-2 text-small",
                  `${SHORT}:mt-4`,
                )}
              >
                <BookOpen
                  className="size-3.5"
                  strokeWidth={2}
                  aria-hidden="true"
                />
                One playbook, for every account.
              </p>
            </div>
            <SetupReplica />
          </div>
          <FirstRunSteps
            steps={[
              { title: "Write the setup's rules", text: "In your own words: when you take it, how you enter, where you're wrong, how you manage it and get out.", art: <StepRules /> },
              { title: "Tag trades with it", text: "Pick the setup when you log a trade, then say whether you followed it.", art: <StepTagged /> },
              { title: "See whether it pays", text: "Each setup's trades, wins and net result, from the trades tagged to it.", art: <StepPays /> },
            ]}
          />
        </section>
      </AppPage>
    </FirstRunMotion>
  );
}


/* A setup, small: its rules write themselves in, section by section; then its tagged trades add up. */
function SetupReplica() {
  const tagged = Math.round(useFirstRunCount(TAGGED, RESULTS_AT, 800));
  const won = Math.round(useFirstRunCount(WON, RESULTS_AT, 800));
  const net = useFirstRunCount(NET, RESULTS_AT, 900);
  return (
    <figure
      className="pf-in m-0 w-full min-w-0 xl:max-w-[46rem] xl:justify-self-end 2xl:max-w-[52rem] 2xl:min-[2200px]:max-w-[62rem]"
      style={d(120)}
    >
      <div aria-hidden="true" className={cn(glass.tile, "relative overflow-hidden [container-type:inline-size]")}>
        <FirstRunCursor x="1.35rem" y="6.55rem" at={CURSOR_AT} />
        <div
          className={cn(
            "border-line flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b px-5 py-4",
            `${SHORT}:py-3`,
          )}
        >
          <div className="min-w-0">
            <p className="text-text text-[1.0625rem] font-semibold sm:truncate">
              Opening range breakout
            </p>
            <p className="text-faint text-[0.75rem]">Example setup</p>
          </div>
          <span
            className="pf-tick bg-accent/12 text-accent-ink ring-accent/30 inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[0.75rem] font-medium ring-1"
            style={d(RESULTS_AT + 500)}
          >
            <span className="bg-accent size-1.5 rounded-full" />
            Making money
          </span>
        </div>

        <ol className={cn("grid gap-0.5 px-3 py-3", `${SHORT}:py-2`)}>
          {RULES.map((r, i) => (
            <li
              key={r.section}
              className={cn(
                "pf-rule grid grid-cols-[1.25rem_minmax(0,9.5rem)_minmax(0,1fr)] items-baseline gap-x-3 rounded-lg px-2 py-2 max-sm:grid-cols-[1.25rem_minmax(0,1fr)]",
                `${SHORT}:py-1.5`,
              )}
              style={d(START + i * STEP)}
            >
              <span
                className="pf-tick ring-accent/60 inline-flex size-4 translate-y-[3px] items-center justify-center rounded-[5px] ring-1"
                style={d(START + i * STEP + 160)}
              >
                <Check
                  className="text-accent size-3"
                  strokeWidth={3}
                  aria-hidden="true"
                />
              </span>
              <span className="text-faint text-[0.75rem] max-sm:hidden">
                {r.section}
              </span>
              <span className="text-text min-w-0 text-[0.875rem] leading-snug">
                <span className="text-faint block text-[0.6875rem] sm:hidden">
                  {r.section}
                </span>
                {r.rule}
              </span>
            </li>
          ))}
        </ol>

        <div
          className={cn("border-line grid grid-cols-3 border-t", "pf-in")}
          style={d(RESULTS_AT)}
        >
          {[
            ["Trades tagged", String(tagged)],
            ["Won", `${won} of ${TAGGED}`],
            [
              "Net result",
              `+$${net.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
            ],
          ].map(([label, value], i) => (
            <div
              key={label}
              className={cn(
                "min-w-0 px-4 py-4 sm:px-5",
                i > 0 && "border-line border-l",
                `${SHORT}:py-3`,
              )}
            >
              <p className="text-faint text-[0.6875rem]">{label}</p>
              <p
                className={cn(
                  "mt-0.5 text-[0.9375rem] font-semibold tabular-nums sm:text-[1.0625rem]",
                  i === 2 ? "text-accent-ink" : "text-text",
                )}
              >
                {value}
              </p>
            </div>
          ))}
        </div>
      </div>
      <figcaption className={cn("text-faint mt-3 text-small", `${SHORT}:mt-2`)}>
        Example setup. Your own rules, in your words, go here.
      </figcaption>
    </figure>
  );
}

/* The strip's pictures: the same example setup, so its figures agree. */
function StepRules() {
  return (
    <div className={ART}>
      <p className="text-small font-semibold">Opening range breakout</p>
      <ul className="mt-3 space-y-2">
        {RULES.slice(0, 3).map((r) => (
          <li key={r.section} className="flex items-start gap-2.5">
            <span className="ring-accent/60 mt-[3px] inline-flex size-3.5 shrink-0 items-center justify-center rounded-[4px] ring-1">
              <Check className="text-accent size-2.5" strokeWidth={3} />
            </span>
            <span className="min-w-0">
              <span className="text-faint block text-[0.625rem]">{r.section}</span>
              <span className="text-text block text-[0.75rem] leading-snug">{r.rule}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StepTagged() {
  return (
    <div className={ART}>
      <div className="flex items-center gap-3">
        <span className="bg-accent h-8 w-[3px] shrink-0 rounded-full" />
        <span className="min-w-0 flex-1">
          <span className="block text-small font-semibold">NQ</span>
          <span className="text-faint block text-[0.6875rem]">Futures, 2 contracts</span>
        </span>
        <span className="text-accent-ink text-small font-semibold tabular-nums">+$412.50</span>
      </div>
      <div className="border-line mt-3 space-y-2 border-t pt-3 text-[0.75rem]">
        <p className="flex items-center justify-between gap-3">
          <span className="text-muted">Setup</span>
          <span className="bg-accent/10 text-accent-ink truncate rounded-full px-2.5 py-0.5 font-medium">Opening range breakout</span>
        </p>
        <p className="flex items-center justify-between gap-3">
          <span className="text-muted">Followed it?</span>
          <span className="text-text">Yes</span>
        </p>
      </div>
    </div>
  );
}

function StepPays() {
  const setups = [
    { name: "Opening range breakout", trades: TAGGED, won: WON, net: NET },
    { name: "Midday fade", trades: 9, won: 3, net: -318.4 },
  ];
  return (
    <div className={ART}>
      {setups.map((x, i) => (
        <div key={x.name} className={cn("flex items-center gap-3", i > 0 && "border-line mt-3 border-t pt-3")}>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[0.8125rem] font-semibold">{x.name}</span>
            <span className="text-faint block text-[0.6875rem] tabular-nums">
              {x.trades} trades, won {x.won}
            </span>
          </span>
          <span className={cn("text-small font-semibold tabular-nums", x.net >= 0 ? "text-accent-ink" : "text-error")}>
            {x.net >= 0 ? "+" : "−"}${Math.abs(x.net).toLocaleString("en-US", { minimumFractionDigits: 2 })}
          </span>
        </div>
      ))}
    </div>
  );
}
