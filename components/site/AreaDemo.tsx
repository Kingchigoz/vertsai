import { CoachFace } from "@/components/site/CoachFace";
import { Window } from "@/components/site/Window";

/**
 * A small, looping render of each product area's own interface.
 *
 * These are illustrations of screens that exist in the app — the shapes, labels and
 * vocabulary are the app's, the figures are examples. Each one shows the single idea its
 * area is for, in motion, and stands still in its finished state under reduced motion.
 */

const v = (vars: Record<string, string | number>) => vars as React.CSSProperties;

const TRADE_ROWS = [
  ["Mon 5 Oct", "SYNC", "Short", "+CA$71.81", true],
  ["Mon 5 Oct", "SYNB", "Long", "−$50.00", false],
  ["Fri 2 Oct", "SYNC", "Long", "+CA$108.51", true],
  ["Fri 2 Oct", "SYNA", "Long", "−$60.00", false],
  ["Thu 1 Oct", "AAPL", "Long", "+$5.00", true],
  ["Wed 30 Sep", "SYNA", "Short", "+$69.15", true],
] as const;

function TradesDemo({ bare = false }: { bare?: boolean }) {
  const rows = [...TRADE_ROWS, ...TRADE_ROWS];
  return (
    <Window bare={bare} title="Trades" status="synced">
      <div className="s-row s-row--head">
        <span>Day</span>
        <span>Symbol</span>
        <span>Side</span>
        <span className="text-right">Result</span>
      </div>
      <div className="s-ticker-mask">
        <div className="s-ticker">
          {rows.map(([day, symbol, side, result, up], n) => (
            <div key={n} className="s-row s-num" aria-hidden={n >= TRADE_ROWS.length}>
              <span className="s-muted">{day}</span>
              <span className="font-medium">{symbol}</span>
              <span>
                <span className={`s-pill ${side === "Short" ? "s-down" : "s-up"}`}>{side}</span>
              </span>
              <span className={`text-right font-medium ${up ? "s-up" : "s-down"}`}>{result}</span>
            </div>
          ))}
        </div>
      </div>
    </Window>
  );
}

function AccountsDemo({ bare = false }: { bare?: boolean }) {
  const accounts = [
    ["Personal", "Cash", "Of plan followed", "84%"],
    ["MAX50", "Evaluation", "Profit target", "62%"],
    ["Funded 50K", "Funded", "Daily loss used", "28%"],
  ];
  return (
    <Window bare={bare} title="Accounts">
      <div className="s-mini gap-5">
        {accounts.map(([name, kind, what, w], i) => (
          <div key={name}>
            <div className="flex items-baseline justify-between gap-4 text-[0.8125rem]">
              <span>
                <span className="font-medium">{name}</span>
                <span className="s-faint ml-2">{kind}</span>
              </span>
              <span className="s-faint text-[0.75rem]">{what}</span>
            </div>
            <div className="s-meter mt-2">
              <i style={v({ "--i": i, "--w": w })} />
            </div>
          </div>
        ))}
        <p className="s-faint text-[0.75rem]">Each account keeps its own history. Nothing is blended.</p>
      </div>
    </Window>
  );
}

function PlaybookDemo({ bare = false }: { bare?: boolean }) {
  const rules = [
    "Wait for the retest to fail",
    "Stop above the high of the bounce",
    "Size within the plan",
    "No new trade after two losses",
  ];
  return (
    <Window bare={bare} title="Playbook / Failed bounce">
      <div className="s-mini gap-3">
        <p className="s-faint text-[0.75rem]">How well this trade matched the setup you wrote</p>
        <ul className="grid gap-3">
          {rules.map((rule, i) => (
            <li key={rule} className="flex items-center gap-3 text-[0.875rem]">
              <span className="s-check" style={v({ "--i": i })}>
                <svg viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path
                    d="M2.5 6.2 5 8.5l4.5-5"
                    pathLength={1}
                    style={{ stroke: "var(--s-on-emerald)" }}
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              {rule}
            </li>
          ))}
        </ul>
      </div>
    </Window>
  );
}

/*
 * October 2026 by trading week, Monday to Friday (the first week starts on Mon 28 Sep).
 * null is a day without trades, which stays empty — as it does in the app.
 */
const DATES = [
  [28, 29, 30, 1, 2],
  [5, 6, 7, 8, 9],
  [12, 13, 14, 15, 16],
  [19, 20, 21, 22, 23],
  [26, 27, 28, 29, 30],
];
const MONTH: Array<Array<[string, boolean] | null>> = [
  [null, ["+$95", true], null, ["−$60", false], ["+$69", true]],
  [["+$72", true], null, ["+$118", true], null, null],
  [null, ["−$50", false], ["+$72", true], null, ["+$41", true]],
  [null, null, ["+$12", true], null, null],
  [["−$22", false], null, null, null, null],
];
const WEEKS = [["+$104", true], ["+$190", true], ["+$63", true], ["+$12", true], ["−$22", false]] as const;

function CalendarDemo({ bare = false }: { bare?: boolean }) {
  return (
    <Window bare={bare} title="Calendar / October">
      <div className="s-mini">
        <div className="s-month s-num">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Week"].map((d) => (
            <div key={d} className="is-head">
              {d}
            </div>
          ))}
          {MONTH.map((week, w) => (
            <Week key={w} week={week} total={WEEKS[w]} dates={DATES[w]} index={w} />
          ))}
        </div>
      </div>
    </Window>
  );
}

function Week({
  week,
  total,
  dates,
  index,
}: {
  week: Array<[string, boolean] | null>;
  total: readonly [string, boolean];
  dates: number[];
  index: number;
}) {
  return (
    <>
      {week.map((day, d) => (
        <div key={d}>
          <span>{dates[d]}</span>
          {day ? (
            <b className={`s-pop ${day[1] ? "s-up" : "s-down"}`} style={v({ "--i": index * 0.35 })}>
              {day[0]}
            </b>
          ) : null}
        </div>
      ))}
      <div className="is-week">
        <span>Week {index + 1}</span>
        <b className={`s-pop ${total[1] ? "s-up" : "s-down"}`} style={v({ "--i": index * 0.35 + 0.2 })}>
          {total[0]}
        </b>
      </div>
    </>
  );
}

function FinanceDemo({ bare = false }: { bare?: boolean }) {
  /* Your own account first: Vertsai is for every trader, prop firm or not. The labels are
     the app's own categories; a deposit is your money moved in, so it is never shown as
     income. */
  const ledger = [
    ["Oct 1", "Market data", "Platform / Data", "−$45.00", "out"],
    ["Oct 3", "Charting software", "Software / Tools", "−$30.00", "out"],
    ["Oct 6", "Deposit", "Your capital", "$2,000.00", "transfer"],
    ["Oct 20", "Withdrawal", "Your capital", "$500.00", "transfer"],
  ] as const;
  const plan = [
    ["Savings", "50%"],
    ["Back into trading", "20%"],
    ["Yourself", "30%"],
  ];
  return (
    <Window bare={bare} title="Finance / Personal">
      <div className="s-mini gap-5">
        <div className="flex flex-wrap gap-2 text-[0.75rem]" aria-hidden="true">
          {["Personal", "Evaluation", "Funded"].map((k, i) => (
            <span
              key={k}
              className={`rounded-full px-2.5 py-0.5 ${i === 0 ? "bg-[var(--s-raised)] text-[var(--s-text)]" : "text-[var(--s-faint)] shadow-[inset_0_0_0_1px_var(--s-line-2)]"}`}
            >
              {k}
            </span>
          ))}
        </div>
        <ul className="grid text-[0.8125rem]">
          {ledger.map(([day, what, kind, amount, dir], i) => (
            <li
              key={what}
              className="s-pop flex items-baseline justify-between gap-4 border-b border-[var(--s-line)] py-2"
              style={v({ "--i": i * 0.4 })}
            >
              <span className="min-w-0">
                <span className="s-faint s-num mr-3">{day}</span>
                {what}
                <span className="s-faint ml-2 hidden text-[0.75rem] sm:inline">{kind}</span>
              </span>
              <span className={`s-num font-medium ${dir === "out" ? "s-down" : "text-[var(--s-text)]"}`}>
                {amount}
              </span>
            </li>
          ))}
        </ul>
        <div className="s-later" style={v({ "--at": "0.4s" })}>
          <p className="s-faint text-[0.75rem]">How you plan to split the withdrawal</p>
          <div className="mt-2 grid gap-2">
            {plan.map(([name, w], i) => (
              <div key={name} className="grid grid-cols-[8rem_1fr_2.5rem] items-center gap-3 text-[0.75rem]">
                <span className="s-muted">{name}</span>
                <div className="s-meter">
                  <i style={v({ "--i": i + 3, "--w": w })} />
                </div>
                <span className="s-num text-right">{w}</span>
              </div>
            ))}
          </div>
          <p className="s-faint mt-3 text-[0.75rem]">
            Vertsai only records this. It never holds or moves your money.
          </p>
        </div>
      </div>
    </Window>
  );
}

function InsightsDemo({ bare = false }: { bare?: boolean }) {
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri"];
  const bars = [44, 58, 40, 52, 92];
  return (
    <Window bare={bare} title="Insights">
      <div className="s-mini gap-3">
        <p className="s-faint text-[0.75rem]">Trades where you followed your own plan, by weekday</p>
        <div className="s-bars">
          {bars.map((h, i) => (
            <i key={i} className={i === 4 ? "is-key" : undefined} style={v({ "--i": i, "--h": `${h}%` })} />
          ))}
        </div>
        <div className="s-faint flex justify-between text-[0.6875rem]">
          {days.map((d) => (
            <span key={d} className="flex-1 text-center">
              {d}
            </span>
          ))}
        </div>
        <div className="s-later flex flex-wrap items-center gap-2 text-[0.75rem]">
          <span className="s-up">Seen across these trades:</span>
          {["SYNC, Fri 2 Oct", "SYNA, Fri 25 Sep", "SYNC, Fri 18 Sep"].map((t) => (
            <span key={t} className="rounded-md bg-[var(--s-raised)] px-2 py-0.5 s-muted">
              {t}
            </span>
          ))}
        </div>
      </div>
    </Window>
  );
}

function CoachDemo({ bare = false }: { bare?: boolean }) {
  const at = (seconds: number) => ({ "--at": `${seconds}s` }) as React.CSSProperties;
  return (
    <Window bare={bare} title="Vertsai Coach / Nora">
      <div className="grid gap-3.5 p-1 text-[0.875rem] sm:p-0">
        <div className="flex items-center gap-3">
          <CoachFace id="female" size={34} />
          <div className="leading-tight">
            <p className="font-medium">Nora</p>
            <p className="s-faint text-[0.75rem]">Direct style</p>
          </div>
        </div>

        <span className="s-bubble s-bubble--me s-cd" style={at(0.2)}>
          Why do I keep exiting early?
        </span>

        <div className="s-stack">
          <div className="s-typing s-cd-typing" aria-hidden="true">
            <i />
            <i />
            <i />
          </div>
          <div className="s-bubble s-bubble--coach s-cd" style={at(1.7)}>
            Your last three early exits each came after a losing morning. In each one you
            covered before the target you had written down.
          </div>
        </div>

        <div className="s-cd flex flex-wrap items-center gap-2 text-[0.75rem]" style={at(2.9)}>
          <span className="s-faint">From your trades</span>
          {["SYNA, Fri 2 Oct", "SYNC, Wed 30 Sep", "SYNA, Fri 25 Sep"].map((t) => (
            <span key={t} className="rounded-md bg-[var(--s-raised)] px-2 py-0.5 text-[var(--s-muted)]">
              {t}
            </span>
          ))}
        </div>

        <div className="s-cd flex flex-wrap gap-2" style={at(3.8)}>
          <span className="s-btn s-btn--primary s-btn--sm pointer-events-none">Show me those trades</span>
          <span className="s-btn s-btn--ghost s-btn--sm pointer-events-none">Not now</span>
        </div>
      </div>
    </Window>
  );
}

function DevelopmentDemo({ bare = false }: { bare?: boolean }) {
  return (
    <Window bare={bare} title="Development">
      <div className="s-mini gap-5">
        <div className="flex items-center gap-5">
          <svg width="68" height="68" viewBox="0 0 64 64" aria-hidden="true" className="-rotate-90 shrink-0">
            <circle cx="32" cy="32" r="26" fill="none" style={{ stroke: "var(--s-line-2)" }} strokeWidth="6" />
            <circle
              className="s-ring"
              cx="32"
              cy="32"
              r="26"
              fill="none"
              style={{ stroke: "var(--s-emerald)" }}
              strokeWidth="6"
              strokeLinecap="round"
              pathLength={1}
            />
          </svg>
          <div>
            <p className="font-medium">Patience</p>
            <p className="s-faint text-[0.75rem]">Your one focus for this period</p>
          </div>
        </div>
        <div className="s-later" style={v({ "--at": "0.2s" })}>
          <p className="text-[0.8125rem]">Does this connect to anything beyond trading?</p>
          <div className="mt-2.5 flex flex-wrap gap-2 text-[0.75rem]">
            {["Yes", "Not really", "I'm not sure"].map((a) => (
              <span key={a} className="rounded-full px-3 py-1 shadow-[inset_0_0_0_1px_var(--s-line-2)]">
                {a}
              </span>
            ))}
          </div>
        </div>
      </div>
    </Window>
  );
}

export const AREA_DEMOS: Record<string, (props: { bare?: boolean }) => React.ReactNode> = {
  accounts: AccountsDemo,
  trades: TradesDemo,
  playbook: PlaybookDemo,
  calendar: CalendarDemo,
  finance: FinanceDemo,
  insights: InsightsDemo,
  coach: CoachDemo,
  development: DevelopmentDemo,
};

export function AreaDemo({ slug }: { slug: string }) {
  const Demo = AREA_DEMOS[slug];
  return Demo ? <Demo /> : null;
}
