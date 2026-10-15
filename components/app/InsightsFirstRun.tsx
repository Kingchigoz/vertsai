/*
 * Insights before there are any (4m, King approved 2026-10-13; preview `app/app/zz-ins-first`), in
 * the first-run family of Calendar, Finance and Playbook: a short line, the progress toward the
 * closed trades Insights waits for, and the real actions, beside a small replica that plays once: a
 * belief a trader holds is written, struck through as the record arrives, and the finding takes its
 * place with the evidence behind it (the same lanes and evidence words as the filled Insights
 * screen). Two more findings settle underneath. Then it stays. Three cases: no account yet; an
 * account with no closed trades; an account part of the way there. The count and the threshold
 * are the page's real ones. Every figure in the replica is an example and is labelled as one.
 * Reduced motion shows it finished.
 */

import { Plus, Upload } from "lucide-react";

import { CalendarAccountSelect } from "@/components/app/CalendarAccountSelect";

import { glass } from "@/components/app/trades/glass";
import { AppPage } from "@/components/layout/AppPage";
import { ButtonLink } from "@/components/ui/Button";
import { ART, FirstRunCursor, FirstRunSteps, PRESS_AFTER } from "@/components/app/FirstRunSteps";
import { FirstRunMotion } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import type { TradingAccount } from "@/lib/trading/accounts";

const MOTION = `
.if-in { animation: if-rise 520ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d, 0ms); }
.if-strike { background: linear-gradient(currentColor, currentColor) no-repeat 0 55% / 0% 1.5px; animation: if-strike 520ms cubic-bezier(0.65,0,0.35,1) both; animation-delay: var(--d); }
.if-fade { animation: if-fade 520ms ease-out both; animation-delay: var(--d); }
.if-bar { transform-origin: 0 50%; animation: if-bar 800ms cubic-bezier(0.23,1,0.32,1) both; animation-delay: var(--d); }
@keyframes if-pick { from { background: transparent; } to { background: color-mix(in oklab, var(--color-accent) 7%, transparent); } }
.if-pick { animation: if-pick 260ms ease-out both; animation-delay: var(--d); }
@keyframes if-rise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes if-strike { to { background-size: 100% 1.5px; } }
@keyframes if-fade { from { opacity: 1; } to { opacity: 0.45; } }
@keyframes if-bar { from { transform: scaleX(0); } to { transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .if-in, .if-bar { animation: none; }
  .if-pick { animation-duration: 1ms; animation-delay: 0ms; }
  .if-strike { animation: none; background-size: 100% 1.5px; }
  .if-fade { animation: none; opacity: 0.45; }
}
`;

const d = (ms: number) => ({ "--d": `${ms}ms` }) as React.CSSProperties;
const SHORT = "[@media(max-height:700px)]";

export function InsightsFirstRun({
  accounts,
  account,
  accountHref,
  chooser,
  progress,
  action = { href: "/app/accounts/new", label: "Add an account" },
}: {
  /* Kept for the callers: the screen is drawn from theme tokens and reads the same in both. */
  theme: Theme;
  accounts: readonly TradingAccount[];
  /** Absent only for a trader with no accounts at all, who gets no chooser. */
  account: TradingAccount | undefined;
  accountHref: (next: { account: string }) => string;
  /**
   * What stands in the header's chooser place: the Insights scope chooser (All accounts or one)
   * when the page has a trader with history still building, or, while Insights loads, the
   * chooser's own box with nothing in it.
   */
  chooser?: React.ReactNode;
  /** Closed trades so far against the number Insights waits for; absent with no account. */
  progress?: { trades: number; needed: number };
  action?: { href: string; label: string };
}) {
  const needed = progress?.needed ?? 20;
  const trades = Math.min(progress?.trades ?? 0, needed);
  return (
    <FirstRunMotion screen="insights">
      <AppPage className="py-6">
        <section
          className={cn("relative pt-6 pb-16", `${SHORT}:pt-2 ${SHORT}:pb-6`)}
        >
          <style>{MOTION}</style>
          {/* The scope chooser stands where every page has it, top right, only once there is an account. */}
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <p className="label text-muted">Insights</p>
            {chooser ?? (account ? (
              <CalendarAccountSelect accounts={accounts} account={account} href={accountHref} />
            ) : null)}
          </div>

          <div className="mt-6 grid items-center gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] 2xl:gap-x-24 xl:min-[2200px]:grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)]">
            <div className="max-w-xl">
              <h1
                className={cn(
                  "text-[clamp(2.5rem,5vw,4.25rem)] leading-[0.98] font-semibold tracking-[-0.045em]",
                  `${SHORT}:text-[clamp(2.25rem,4vw,3.25rem)]`,
                )}
              >
                Your gut.
                <span className="text-muted block text-balance">
                  Your record.
                </span>
              </h1>
              <p
                className={cn(
                  "text-muted mt-7 text-[1.0625rem] leading-relaxed",
                  `${SHORT}:mt-4`,
                )}
              >
                Every trader has beliefs about their own trading. Once an account
                has {needed} closed trades, Insights checks them against what
                actually happened, and shows you which ones hold, with the trades
                behind each one.
              </p>

              {progress ? (
                <div className={cn("mt-7 max-w-md", `${SHORT}:mt-4`)}>
                  <div className="flex items-baseline justify-between gap-4 text-small">
                    <span className="text-text font-medium tabular-nums">
                      {trades} of {needed} closed trades
                    </span>
                    <span className="text-muted tabular-nums">
                      {needed - trades} to go
                    </span>
                  </div>
                  <div
                    className="mt-2.5 flex gap-[3px]"
                    role="img"
                    aria-label={`${trades} of ${needed} closed trades`}
                  >
                    {Array.from({ length: needed }, (_, i) => (
                      <span
                        key={i}
                        className={cn(
                          "h-2 flex-1 rounded-full",
                          i < trades ? "bg-accent" : "bg-text/12",
                        )}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              <div
                className={cn(
                  "mt-8 flex flex-wrap items-center gap-x-6 gap-y-3",
                  `${SHORT}:mt-5`,
                )}
              >
                <ButtonLink href={action.href} variant="primary" size="lg">
                  <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                  {action.label}
                </ButtonLink>
                {progress ? (
                  <ButtonLink
                    href="/app/trades/import"
                    variant="secondary"
                    size="lg"
                  >
                    <Upload
                      className="size-4"
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                    Import trades
                  </ButtonLink>
                ) : null}
              </div>
            </div>
            <FindingReplica />
          </div>
          <FirstRunSteps
            steps={[
              { title: "Your closed trades go in", text: "From 20 closed trades on an account, Insights starts checking your record.", art: <StepTrades /> },
              { title: "It checks what you'd assume", text: "Times of day, weekdays, setups and the trade after a loss, each against the rest of your trades.", art: <StepCheck /> },
              { title: "Every finding shows its trades", text: "Open one to see the trades and days behind it, ask Coach about it, or work on it in Development.", art: <StepEvidence /> },
            ]}
          />
        </section>
      </AppPage>
    </FirstRunMotion>
  );
}

/* Insights, small: a belief is written, struck through as the record comes in, and the finding takes its place. */
function FindingReplica() {
  const BELIEF = 700;
  const STRIKE = 1500;
  const FINDING = 2100;
  const OTHERS = 3300;
  const CURSOR_AT = OTHERS + 450;
  return (
    <figure
      className="if-in m-0 w-full min-w-0 xl:max-w-[46rem] xl:justify-self-end 2xl:max-w-[52rem] 2xl:min-[2200px]:max-w-[62rem]"
      style={d(120)}
    >
      <div aria-hidden="true" className={cn(glass.tile, "relative overflow-hidden [container-type:inline-size]")}>
        <div
          className={cn(
            "px-5 pt-5 pb-4 sm:px-6",
            `${SHORT}:pt-4 ${SHORT}:pb-3`,
          )}
        >
          <p className="text-faint text-[0.75rem]">You believed</p>
          <p
            className="if-in mt-1 text-[1.0625rem] [overflow-wrap:anywhere]"
            style={d(BELIEF)}
          >
            {/* Two animations on one element would cancel each other: the fade on the outer span, the strike on the inner. */}
            <span className="if-fade text-text" style={d(STRIKE)}>
              <span className="if-strike" style={d(STRIKE)}>
                &ldquo;I trade best in the afternoon.&rdquo;
              </span>
            </span>
          </p>
        </div>

        <div
          className={cn(
            "if-in border-line border-t px-5 py-5 sm:px-6",
            `${SHORT}:py-4`,
          )}
          style={d(FINDING)}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-accent-ink text-[0.75rem] font-medium">
              Working for you
            </span>
            <span className="text-faint text-[0.75rem]">
              Strong evidence, from 64 closed trades
            </span>
          </div>
          <p className="mt-1.5 text-[1.375rem] leading-tight [overflow-wrap:anywhere] font-semibold tracking-[-0.02em]">
            Your mornings carry you.
          </p>
          <div className="mt-4 grid gap-2.5">
            {(
              [
                ["Before 11:00", 78, "+$78"],
                ["After 13:30", 49, "−$49"],
              ] as const
            ).map(([label, size, value], i) => (
              <div
                key={label}
                className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3 max-sm:grid-cols-[minmax(0,1fr)_auto]"
              >
                <span className="text-muted text-[0.8125rem]">{label}</span>
                <span className="bg-bg/45 relative h-2 overflow-hidden rounded-full shadow-[0_0_0_1px_var(--color-line)] max-sm:order-3 max-sm:col-span-2">
                  <span
                    className={cn(
                      "if-bar absolute inset-y-0 left-0 rounded-full",
                      i === 0 ? "bg-accent" : "bg-error",
                    )}
                    style={{
                      width: `${(size / 78) * 100}%`,
                      ...d(FINDING + 300 + i * 150),
                    }}
                  />
                </span>
                <span
                  className={cn(
                    "text-[0.8125rem] font-semibold tabular-nums",
                    i === 0 ? "text-accent-ink" : "text-error",
                  )}
                >
                  {value}
                </span>
              </div>
            ))}
            <p className="text-faint text-[0.6875rem]">
              Average result per trade
            </p>
          </div>
        </div>

        <ul className="border-line divide-line divide-y border-t">
          {[
            {
              lane: "Worth a look",
              tone: "text-caution",
              text: "The trade right after a loss slips.",
            },
            {
              lane: "Working for you",
              tone: "text-accent-ink",
              text: "One setup does the heavy lifting.",
            },
          ].map((f, i) => (
            <li
              key={f.text}
              className={cn(
                "if-in relative grid gap-0.5 px-5 py-3 sm:flex sm:flex-wrap sm:items-baseline sm:gap-x-3 sm:px-6",
                `${SHORT}:py-2`,
              )}
              style={d(OTHERS + i * 220)}
            >
              {/* The cursor opens the first of them once both have settled. */}
              {i === 0 ? (
                <>
                  <span className="if-pick absolute inset-0" style={d(CURSOR_AT + PRESS_AFTER)} />
                  <FirstRunCursor x="9rem" y="1rem" at={CURSOR_AT} />
                </>
              ) : null}
              <span className={cn("text-[0.75rem] font-medium", f.tone)}>
                {f.lane}
              </span>
              <span className="text-text min-w-0 text-[0.9375rem] [overflow-wrap:anywhere]">
                {f.text}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <figcaption className={cn("text-faint mt-3 text-small", `${SHORT}:mt-2`)}>
        Example findings. Yours come from your own closed trades.
      </figcaption>
    </figure>
  );
}

/* The strip's pictures. */
function StepTrades() {
  return (
    <div className={ART}>
      <div className="grid grid-cols-10 gap-1.5">
        {Array.from({ length: 20 }, (_, i) => (
          <span key={i} className="bg-accent aspect-square rounded-full" />
        ))}
      </div>
      <p className="text-muted mt-4 text-small tabular-nums">
        <span className="text-text font-semibold">20 of 20</span> closed trades
      </p>
      <p className="text-faint mt-0.5 text-[0.6875rem]">Insights is ready on this account.</p>
    </div>
  );
}

function StepCheck() {
  const rows = [
    { label: "After a loss", value: "−$28.89", size: 100, bad: true },
    { label: "Other trades", value: "+$13.06", size: 45, bad: false },
  ];
  return (
    <div className={ART}>
      <p className="text-caution text-[0.6875rem] font-medium">Worth a look</p>
      <p className="mt-0.5 text-small font-semibold">The trade right after a loss slips.</p>
      <div className="mt-3 grid gap-2">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[5.5rem_minmax(0,1fr)_auto] items-center gap-2.5">
            <span className="text-muted text-[0.75rem]">{r.label}</span>
            <span className="bg-bg/45 relative h-1.5 overflow-hidden rounded-full shadow-[0_0_0_1px_var(--color-line)]">
              <span className={cn("absolute inset-y-0 left-0 rounded-full", r.bad ? "bg-error" : "bg-accent")} style={{ width: `${r.size}%` }} />
            </span>
            <span className={cn("text-[0.75rem] font-semibold tabular-nums", r.bad ? "text-error" : "text-accent-ink")}>{r.value}</span>
          </div>
        ))}
        <p className="text-faint text-[0.625rem]">Average result per trade</p>
      </div>
    </div>
  );
}

function StepEvidence() {
  const ticks = [6, -4, 3, -7, -5, 8, 2, -6, -3, 5, -8, 4, -2, -6, 7, -4];
  return (
    <div className={ART}>
      <div className="flex h-16 items-center gap-[3px]">
        {ticks.map((t, i) => (
          <span key={i} className="flex h-full flex-1 flex-col">
            <span className="flex flex-1 items-end">{t > 0 ? <span className="bg-accent/45 w-full rounded-t-[1px]" style={{ height: `${t * 12}%` }} /> : null}</span>
            <span className="bg-line h-px" />
            <span className="flex flex-1 items-start">{t < 0 ? <span className="bg-error w-full rounded-b-[1px]" style={{ height: `${-t * 12}%` }} /> : null}</span>
          </span>
        ))}
      </div>
      <p className="text-faint mt-1 text-[0.625rem]">The trades right after a loss, lit</p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {["Ask Coach", "Work on this"].map((b) => (
          <span key={b} className="border-line-strong text-text/85 rounded-full border px-2.5 py-1 text-[0.6875rem]">
            {b}
          </span>
        ))}
      </div>
    </div>
  );
}
