import { Live } from "@/components/site/Live";
import { Window } from "@/components/site/Window";

/**
 * One trade, from the plan to the lesson, shown running.
 *
 * Four windows styled after the real app sit on a dotted desk and one 13s CSS loop walks
 * a cursor through them: the trade lands in Trades, the pre-trade plan writes itself in
 * the Journal, the day fills on the Calendar, and Nora answers in Coach from the trade's
 * own entry, exit and fees. Two margin notes in the brand's hand name the thesis without
 * a paragraph: what you planned, and what you did.
 *
 * Every figure is a single labelled example. Off screen it pauses (Live); under reduced
 * motion every window shows its finished state and the cursor is gone.
 */
const STEPS = ["Record the trade", "Write the plan", "See the day", "Ask your coach"];
const NOTE =
  "Watching for a failed bounce at 50 after the open. Plan: short the retest, cover into 49.30.";

const at = (seconds: number) => ({ "--at": `${seconds}s` }) as React.CSSProperties;

export function HeroStage() {
  return (
    <Live className="s-stage">
      <div className="s-stage__rail">
        <ol className="flex flex-wrap gap-x-6 gap-y-2" aria-label="What the example shows">
          {STEPS.map((step, i) => (
            <li key={step} className="s-step">
              <span className="s-step__n" aria-hidden="true">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
        <span className="s-faint text-[0.8125rem]">Illustrative example</span>
      </div>

      <div className="s-canvas" role="img" aria-label="Example: a short trade on SYNC recorded in Trades, the plan written before it in the Journal, the day on the Calendar, and the coach answering from the trade's entry, exit and fees.">
        <Window title="Trades" status="imported" tag={null} className="s-w-trades">
          <div className="s-row s-row--head">
            <span>Day</span>
            <span>Symbol</span>
            <span>
              Side<span className="hidden sm:inline">, entry → exit</span>
            </span>
            <span className="text-right">Result</span>
          </div>
          <div className="s-row s-row--new s-arrive s-num" style={at(0.6)}>
            <span className="s-muted">Mon 5 Oct</span>
            <span className="font-medium">SYNC</span>
            <span className="s-muted">
              <span className="s-pill s-down mr-2">Short</span>
              <span className="hidden sm:inline">50.00 → 49.28</span>
            </span>
            <span className="s-up text-right font-medium">+CA$71.81</span>
          </div>
          <div className="s-row s-num">
            <span className="s-muted">Fri 2 Oct</span>
            <span className="font-medium">SYNC</span>
            <span className="s-muted">
              <span className="s-pill s-up mr-2">Long</span>
              <span className="hidden sm:inline">50.00 → 51.09</span>
            </span>
            <span className="s-up text-right font-medium">+CA$108.51</span>
          </div>
          <div className="s-row s-num">
            <span className="s-muted">Fri 2 Oct</span>
            <span className="font-medium">SYNA</span>
            <span className="s-muted">
              <span className="s-pill s-up mr-2">Long</span>
              <span className="hidden sm:inline">50.00 → 49.40</span>
            </span>
            <span className="s-down text-right font-medium">−$60.00</span>
          </div>
        </Window>

        <Window title="Journal / SYNC short" tag={null} className="s-w-journal">
          <div className="p-4">
            <p className="text-[0.8125rem] font-medium">Before the trade</p>
            <p className="s-faint mt-0.5 text-[0.75rem]">What were you seeing?</p>
            <p className="s-words mt-3 text-[0.9375rem] leading-[1.55]">
              {NOTE.split(" ").map((word, i) => (
                <span key={i} style={{ "--i": i } as React.CSSProperties}>
                  {word}
                </span>
              ))}
              <span className="s-caret" aria-hidden="true" />
            </p>
          </div>
        </Window>

        <Window title="Calendar / October" tag={null} className="s-w-calendar">
          <div className="s-days s-num">
            <div className="s-day s-day--fill">
              Mon 5<b className="s-up s-arrive" style={at(8.9)}>+CA$71.81</b>
            </div>
            <div className="s-day">Tue 6</div>
            <div className="s-day">Wed 7</div>
            <div className="s-day">Thu 8</div>
            <div className="s-day">Fri 9</div>
          </div>
        </Window>

        <Window title="Vertsai Coach / Nora" tag={null} className="s-w-coach">
          <div className="s-chat">
            <div className="s-bubble s-bubble--me s-arrive" style={at(12.4)}>
              How did I do on this trade?
            </div>
            <div className="s-stack">
              <div className="s-typing" aria-hidden="true">
                <i />
                <i />
                <i />
              </div>
              <div className="s-bubble s-bubble--coach s-arrive" style={at(14)}>
                You shorted SYNC at 50.00 and covered at 49.28: +CA$71.81 after fees. Want to
                compare it with your other SYNC trades?
              </div>
            </div>
          </div>
        </Window>

        <p className="s-note s-hand" style={{ right: "21%", top: "1.5%" }} aria-hidden="true">
          the plan, written while calm
        </p>
        <p className="s-note s-hand" style={{ left: "5%", top: "48%" }} aria-hidden="true">
          what you actually did
        </p>

        <div className="s-cursor-track" aria-hidden="true">
          <div className="s-cursor">
            <svg width="18" height="20" viewBox="0 0 18 20" fill="none">
              <path
                d="M1.5 1.5 16 10.2l-6.6 1.3-3.2 6.2L1.5 1.5Z"
                fill="#f5f7fa"
                stroke="#0a0b0b"
                strokeWidth="1.5"
                strokeLinejoin="round"
              />
            </svg>
            <span>You</span>
          </div>
        </div>
      </div>
    </Live>
  );
}
