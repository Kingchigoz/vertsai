import Link from "next/link";
import { ArrowRight, ArrowUpRight, Briefcase, GraduationCap, Plus, User, type LucideIcon } from "lucide-react";

import { AppPage } from "@/components/layout/AppPage";
import { ButtonLink } from "@/components/ui/Button";
import { FirstRunMotion } from "@/components/app/FirstRunMotion";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import styles from "./AccountPro.module.css";

/**
 * Accounts, before there are any.
 *
 * ─── Composition ───────────────────────────────────────────────────────────────────
 *
 * Aligned to the workspace's own left edge, where every other page's heading begins, not
 * floated in a centred box. Two columns that use the width: the story on the left (what an
 * account is, the three steps that follow, the one action) and, on the right, the page this
 * becomes, drawn as a fanned stack of example account cards. The three kinds of account sit
 * in one strip beneath, kept with the rest rather than spread apart. On a phone it is one
 * column in the same order.
 *
 * Every figure on the cards is an example and is labelled as one. Every action goes to the
 * product's existing create route, unchanged.
 */
export function AccountsFirstRun(props: {
  /* Kept for the callers that pass it; this screen draws from tokens in both themes. */
  theme: Theme;
  /** Where every action goes: the existing create route. */
  createHref: string;
}) {
  const { createHref } = props;

  return (
    <FirstRunMotion screen="accounts">
      <AppPage className="pt-10 pb-24 lg:pt-14">
        <div className="max-w-[150rem]">
          <div className="grid items-center gap-x-16 gap-y-14 xl:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] 2xl:grid-cols-[minmax(0,40rem)_minmax(0,1fr)] 2xl:gap-x-24">
            {/* ── the story ─────────────────────────────────────────────── */}
            <section className={cn(styles.rise, "max-w-xl")}>
              <h1 className="text-[clamp(2.25rem,4.4vw,3.5rem)] leading-[1.02] font-semibold tracking-[-0.04em]">
                Every account,
                <br />
                <span className="text-muted">its own story.</span>
              </h1>
              <p className="text-muted mt-6 text-[1.0625rem] leading-relaxed">
                Add the accounts you trade, and Vertsai keeps each one&apos;s balance, rules and
                history apart, so every result you read has the right context.
              </p>

              <ol className="mt-10 grid gap-6">
                {[
                  { title: "Add an account", text: "An evaluation, a funded account or your own money at a broker." },
                  { title: "Record or import its trades", text: "Each trade belongs to one account, so nothing gets mixed up." },
                  { title: "Watch it come alive", text: "Balance, progress to target, limits and patterns, all in one place." },
                ].map((step, index) => (
                  <li key={step.title} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-4">
                    <span className="border-line-strong text-muted flex size-9 items-center justify-center rounded-full border text-small font-medium tabular-nums">
                      {index + 1}
                    </span>
                    <span>
                      <span className="block text-[1rem] leading-snug font-semibold">{step.title}</span>
                      <span className="text-muted mt-1 block text-[0.9375rem] leading-relaxed">{step.text}</span>
                    </span>
                  </li>
                ))}
              </ol>

              <ButtonLink href={createHref} variant="primary" size="lg" className="mt-10">
                <Plus className="size-4" strokeWidth={2.5} aria-hidden="true" />
                Add your first account
              </ButtonLink>
            </section>

            {/* ── the page this becomes ─────────────────────────────────── */}
            <section aria-label="Example accounts" className="relative">
              <p className="text-faint mb-4 text-small md:hidden">Examples of how your accounts will look</p>
              <style>{MOTION}</style>
              <div className="ac-deck group grid gap-4 md:relative md:block md:h-[29rem] md:max-w-[38rem] xl:h-[28.5rem] 2xl:ml-auto 2xl:h-[30rem] 2xl:max-w-[44rem]">
                <DeckCard
                  className="md:absolute md:top-16 md:left-0 md:-rotate-6 md:group-hover:-translate-x-3 md:group-hover:-rotate-8"
                  order={0}
                  icon={User}
                  tone="personal"
                  title="Personal"
                  name="Main brokerage"
                  firm="Interactive Brokers"
                >
                  <ExampleReturn />
                </DeckCard>
                <DeckCard
                  className="md:absolute md:top-6 md:left-[22%] md:-rotate-1 md:group-hover:-translate-y-2"
                  order={1}
                  icon={Briefcase}
                  tone="funded"
                  title="Funded"
                  name="100K Funded"
                  firm="Prop firm"
                >
                  <ExampleRules />
                </DeckCard>
                <DeckCard
                  className="md:absolute md:top-24 md:left-[44%] md:rotate-5 md:group-hover:translate-x-3 md:group-hover:rotate-7"
                  order={2}
                  icon={GraduationCap}
                  tone="evaluation"
                  title="Evaluation"
                  name="50K Evaluation"
                  firm="Prop firm"
                  front
                >
                  <ExampleDial />
                </DeckCard>
                <span className="text-faint absolute -bottom-2 left-0 hidden text-small md:block">Examples of how your accounts will look</span>
              </div>
            </section>
          </div>

          {/* ── the three kinds, kept together beneath ──────────────────── */}
          <section aria-label="Kinds of account" className="border-line mt-16 grid gap-px overflow-hidden rounded-[1.25rem] border bg-[var(--color-line)] md:grid-cols-3 lg:mt-20">
            {(
              [
                { icon: GraduationCap, tone: "evaluation", title: "Evaluation", text: "A prop firm challenge. Track progress to the profit target against the firm's limits." },
                { icon: Briefcase, tone: "funded", title: "Funded", text: "A funded prop account. Keep its daily and maximum loss limits in view." },
                { icon: User, tone: "personal", title: "Personal", text: "Your own money at a broker. See your balance and return since you started." },
              ] as const
            ).map((kind) => (
              <Link key={kind.title} href={createHref} className="group bg-surface hover:bg-surface-raised flex items-start gap-4 p-6 transition-colors duration-150">
                <span className={cn("flex size-10 shrink-0 items-center justify-center rounded-xl border", TONES[kind.tone].avatar)}>
                  <kind.icon className="size-5" strokeWidth={2} aria-hidden="true" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-1.5 text-[1rem] font-semibold">
                    {kind.title}
                    <ArrowRight className="text-faint group-hover:text-accent size-3.5 transition-[color,translate] duration-200 group-hover:translate-x-0.5" strokeWidth={2} aria-hidden="true" />
                  </span>
                  <span className="text-muted mt-1.5 block text-[0.9375rem] leading-relaxed">{kind.text}</span>
                </span>
              </Link>
            ))}
          </section>
        </div>
      </AppPage>
    </FirstRunMotion>
  );
}


/*
 * The example cards come together once, the way the Trades first run brings in its deck: each
 * drifts in from apart and settles into the fan, solid as soon as it moves, then the personal
 * balance line draws and the evaluation dial sweeps to its share, and everything stays. Transform
 * and opacity only; reduced motion shows the finished fan, still.
 */
const MOTION = `
.ac-deck { --ac: 3.5s; }
.ac-card { animation: ac-gather-0 var(--ac) cubic-bezier(0.23,1,0.32,1) both; }
.ac-card-1 { animation-name: ac-gather-1; }
.ac-card-2 { animation-name: ac-gather-2; }
.ac-line { stroke-dasharray: 1; animation: ac-line var(--ac) cubic-bezier(0.23,1,0.32,1) both; }
.ac-dial { stroke-dasharray: var(--len); animation: ac-dial var(--ac) cubic-bezier(0.23,1,0.32,1) both; }
.ac-needle { transform-box: view-box; transform-origin: 200px 200px; animation: ac-needle var(--ac) cubic-bezier(0.23,1,0.32,1) both; }
@keyframes ac-gather-0 { 0% { opacity: 0; transform: translate(-3.5rem, 1.75rem) rotate(-8deg); } 8% { opacity: 1; } 40%, 100% { opacity: 1; transform: none; } }
@keyframes ac-gather-1 { 0%, 10% { opacity: 0; transform: translateY(-2.75rem); } 18% { opacity: 1; } 50%, 100% { opacity: 1; transform: none; } }
@keyframes ac-gather-2 { 0%, 20% { opacity: 0; transform: translate(1.25rem, 2.75rem) rotate(6deg); } 28% { opacity: 1; } 60%, 100% { opacity: 1; transform: none; } }
@keyframes ac-line { 0%, 40% { stroke-dashoffset: 1; } 80%, 100% { stroke-dashoffset: 0; } }
@keyframes ac-dial { 0%, 55% { stroke-dashoffset: var(--len); } 100% { stroke-dashoffset: var(--off); } }
@keyframes ac-needle { 0%, 55% { transform: rotate(-90deg); } 100% { transform: rotate(var(--angle)); } }
/* Stacked on a phone, so the cards rise into place rather than gathering from the sides. */
@media (max-width: 47.99rem) {
  .ac-card { animation-name: ac-rise-0; }
  .ac-card-1 { animation-name: ac-rise-1; }
  .ac-card-2 { animation-name: ac-rise-2; }
}
@keyframes ac-rise-0 { 0% { opacity: 0; transform: translateY(1.5rem); } 30%, 100% { opacity: 1; transform: none; } }
@keyframes ac-rise-1 { 0%, 10% { opacity: 0; transform: translateY(1.5rem); } 40%, 100% { opacity: 1; transform: none; } }
@keyframes ac-rise-2 { 0%, 20% { opacity: 0; transform: translateY(1.5rem); } 50%, 100% { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .ac-card, .ac-line, .ac-dial, .ac-needle { animation: none; }
  .ac-line { stroke-dashoffset: 0; }
  .ac-dial { stroke-dashoffset: var(--off); }
  .ac-needle { transform: rotate(var(--angle)); }
}
`;

const TONES = {
  evaluation: {
    avatar: "text-text border-line-strong bg-surface-raised",
    badge: "border-line-strong text-muted bg-surface-raised",
    glow: "bg-[radial-gradient(120%_70%_at_0%_0%,color-mix(in_oklab,var(--color-text)_9%,transparent),transparent_60%)]",
    edge: "via-[color-mix(in_oklab,var(--color-text)_45%,transparent)]",
  },
  funded: {
    avatar: "text-accent border-accent/50 bg-accent/10",
    badge: "border-accent/40 text-accent bg-accent/10",
    glow: "bg-[radial-gradient(120%_70%_at_0%_0%,color-mix(in_oklab,var(--color-accent)_16%,transparent),transparent_60%)]",
    edge: "via-accent/70",
  },
  personal: {
    avatar: "text-caution border-caution/50 bg-caution/10",
    badge: "border-caution/40 text-caution bg-caution/10",
    glow: "bg-[radial-gradient(120%_70%_at_0%_0%,color-mix(in_oklab,var(--color-caution)_15%,transparent),transparent_60%)]",
    edge: "via-caution/70",
  },
} as const;

/** One example account card in the fanned stack: the card Your accounts draws, at rest. */
function DeckCard({
  className,
  order,
  icon: Icon,
  tone,
  title,
  name,
  firm,
  front = false,
  children,
}: {
  className?: string;
  /** Its place in the gathering: 0 arrives first, from the left. */
  order: 0 | 1 | 2;
  icon: LucideIcon;
  tone: keyof typeof TONES;
  title: string;
  name: string;
  firm: string;
  front?: boolean;
  children: React.ReactNode;
}) {
  return (
    /*
     * The holder places and turns the card; the card inside carries the glass. Kept apart
     * because the glass sets its own position, which would otherwise undo the placement.
     */
    <div
      aria-hidden={front ? undefined : "true"}
      className={cn("ac-card w-full transition-[translate,rotate] duration-500 ease-out md:w-[58%] md:min-w-[19rem]", order === 1 && "ac-card-1", order === 2 && "ac-card-2", front && "md:z-10", className)}
    >
    <div className={cn(styles.card, "isolate overflow-hidden p-6")}>
      {/* The kind of account, as light: a soft glow from the corner and a lit top edge in its colour. */}
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-0 -z-10", TONES[tone].glow)} />
      <span aria-hidden="true" className={cn("pointer-events-none absolute inset-x-6 top-0 h-px bg-linear-to-r from-transparent to-transparent", TONES[tone].edge)} />
      <div className="flex items-start justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className={cn("flex size-11 shrink-0 items-center justify-center rounded-xl border shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_10%,transparent)]", TONES[tone].avatar)}>
            <Icon className="size-5" strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="block truncate text-[1rem] font-semibold tracking-[-0.01em]">{name}</span>
            <span className="text-muted block truncate text-small">{firm}</span>
          </span>
        </span>
        <span className={cn("label inline-flex shrink-0 items-center rounded-full border px-2.5 py-1", TONES[tone].badge)}>{title}</span>
      </div>
      {children}
    </div>
    </div>
  );
}

function Balance({ value }: { value: string }) {
  return (
    <>
      <span className="text-muted mt-6 block text-small leading-none">Balance</span>
      <span className="mt-2.5 block text-[2rem] leading-none font-semibold tracking-[-0.035em] tabular-nums">{value}</span>
    </>
  );
}

/** An evaluation partway to its target: the same dial Your accounts draws. */
function ExampleDial() {
  const R = 170;
  const length = Math.PI * R;
  const share = 0.53;
  const arc = `M${200 - R},200 A${R},${R} 0 0 1 ${200 + R},200`;
  return (
    <>
      <Balance value="$51,600" />
      <span className="text-accent bg-accent/10 mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-small leading-none font-medium tabular-nums">
        <ArrowUpRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
        +$1,600 <span className="opacity-80">· +3.20%</span>
      </span>
      <span className="mt-6 flex items-end gap-4">
        <svg viewBox="-20 -10 440 220" className="block h-[4.25rem] w-auto shrink-0 overflow-visible" aria-hidden="true">
          <defs>
            <linearGradient id="first-run-dial" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--color-error)" />
              <stop offset="45%" stopColor="var(--color-caution)" stopOpacity="0.8" />
              <stop offset="100%" stopColor="var(--color-accent)" />
            </linearGradient>
          </defs>
          <path d={arc} fill="none" className="stroke-line-strong" strokeWidth="26" strokeLinecap="round" />
          <path
            d={arc}
            fill="none"
            stroke="url(#first-run-dial)"
            strokeWidth="26"
            strokeLinecap="round"
            className="ac-dial"
            style={{ "--len": `${length}`, "--off": `${length * (1 - share)}` } as React.CSSProperties}
          />
          <g className="ac-needle" style={{ "--angle": `${-90 + share * 180}deg` } as React.CSSProperties}>
            <line x1="200" y1="200" x2="200" y2={200 - R + 40} stroke="var(--color-text)" strokeWidth="10" strokeLinecap="round" />
          </g>
          <circle cx="200" cy="200" r="20" fill="var(--color-surface-raised)" stroke="var(--color-accent)" strokeWidth="7" />
        </svg>
        <span className="pb-0.5">
          <span className="block text-[1.375rem] leading-none font-semibold tabular-nums">53%</span>
          <span className="text-muted mt-1.5 block text-small leading-none">$1,400 to target</span>
        </span>
      </span>
    </>
  );
}

/** A funded account's limits, the way its card shows them: each one a meter, none used yet. */
function ExampleRules() {
  return (
    <>
      <Balance value="$100,000" />
      <span className="text-faint mt-3 block text-small leading-none">No trades yet</span>
      <span className="border-line mt-5 grid gap-3 border-t pt-4">
        {[
          ["Daily loss", "$0 of $2,000", 0],
          ["Max loss", "$0 of $3,000", 0],
          ["Trading days", "0 of 10", 0],
        ].map(([term, value, used]) => (
          <span key={term as string} className="block">
            <span className="flex items-baseline justify-between gap-3 text-[0.75rem] leading-none">
              <span className="text-faint">{term}</span>
              <span className="text-muted tabular-nums">{value}</span>
            </span>
            <span aria-hidden="true" className="bg-surface-raised mt-1.5 block h-1 overflow-hidden rounded-full">
              <span className="bg-accent block h-full rounded-full" style={{ width: `${used}%` }} />
            </span>
          </span>
        ))}
      </span>
    </>
  );
}

/** A personal account's change since it opened. */
function ExampleReturn() {
  return (
    <>
      <Balance value="$26,250" />
      <span className="text-accent bg-accent/10 mt-3 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-small leading-none font-medium tabular-nums">
        <ArrowUpRight className="size-3.5" strokeWidth={2.5} aria-hidden="true" />
        +$1,250 <span className="opacity-80">· +5.00%</span>
      </span>
      <svg viewBox="0 0 200 44" preserveAspectRatio="none" className="text-accent mt-5 block h-11 w-full" aria-hidden="true">
        <path d="M0 38 L18 35 L34 37 L52 29 L70 31 L88 23 L106 25 L124 17 L142 19 L160 11 L178 13 L200 5 L200 44 L0 44 Z" fill="currentColor" fillOpacity="0.12" />
        {/* No non-scaling stroke here: it measures the dash in screen pixels and breaks the draw-in. */}
        <path className="ac-line" pathLength={1} d="M0 38 L18 35 L34 37 L52 29 L70 31 L88 23 L106 25 L124 17 L142 19 L160 11 L178 13 L200 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      </svg>
      <span className="border-line mt-4 grid grid-cols-2 gap-3 border-t pt-4">
        <span>
          <span className="text-faint block text-[0.75rem] leading-none">Trades</span>
          <span className="mt-2 block text-[0.9375rem] leading-none font-medium tabular-nums">48</span>
        </span>
        <span>
          <span className="text-faint block text-[0.75rem] leading-none">Started with</span>
          <span className="mt-2 block text-[0.9375rem] leading-none font-medium tabular-nums">$25,000</span>
        </span>
      </span>
    </>
  );
}
