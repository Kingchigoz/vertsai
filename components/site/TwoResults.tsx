"use client";

import { useState } from "react";

/**
 * Outcome and execution, set by the visitor.
 *
 * The idea the whole product rests on — a trade has two results, and the one that
 * repeats is the execution — is easier to feel than to read. Two switches pick a trade;
 * the verdict is Vertsai's, and the map beside it lights the cell. Emerald follows the
 * execution row, never the money column. The verdicts are the homepage's existing copy.
 */
type Execution = "followed" | "broke";
type Outcome = "made" | "lost";

const VERDICT: Record<Execution, Record<Outcome, { line: string; detail: string }>> = {
  followed: {
    made: {
      line: "Won, and earned it.",
      detail: "The plan worked and you followed it. This is the trade worth repeating.",
    },
    lost: {
      line: "A trade you would take again.",
      detail: "You followed your plan and the market went the other way. The process was right.",
    },
  },
  broke: {
    made: {
      line: "Won despite yourself.",
      detail: "The result was good. The process was not, and the process is what repeats.",
    },
    lost: {
      line: "Both the process and the result failed.",
      detail: "Worth looking at closely — not because of the loss, but because of the rule.",
    },
  },
};

function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <p className="s-faint text-[0.8125rem]">{label}</p>
      <div className="s-seg mt-2" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function TwoResults() {
  const [execution, setExecution] = useState<Execution>("broke");
  const [outcome, setOutcome] = useState<Outcome>("made");
  const verdict = VERDICT[execution][outcome];

  const cells: Array<{ e: Execution; o: Outcome; label: string }> = [
    { e: "followed", o: "lost", label: "Followed the plan · lost money" },
    { e: "followed", o: "made", label: "Followed the plan · made money" },
    { e: "broke", o: "lost", label: "Broke a rule · lost money" },
    { e: "broke", o: "made", label: "Broke a rule · made money" },
  ];

  return (
    <div className="grid gap-12 lg:grid-cols-12 lg:gap-16">
      <div className="lg:col-span-6">
        <div className="flex flex-wrap gap-6">
          <Segmented
            label="How you traded it"
            value={execution}
            onChange={setExecution}
            options={[
              { value: "followed", label: "Followed the plan" },
              { value: "broke", label: "Broke a rule" },
            ]}
          />
          <Segmented
            label="What the market did"
            value={outcome}
            onChange={setOutcome}
            options={[
              { value: "made", label: "Made money" },
              { value: "lost", label: "Lost money" },
            ]}
          />
        </div>

        <div aria-live="polite" className="mt-10 min-h-[9rem]">
          <p key={`${execution}-${outcome}`} className="s-verdict">
            <span className={`s-statement block ${execution === "followed" ? "text-[var(--s-emerald-light)]" : ""}`}>
              {verdict.line}
            </span>
            <span className="s-body mt-4 block">{verdict.detail}</span>
          </p>
        </div>
      </div>

      <figure className="lg:col-span-5 lg:col-start-8">
        <div className="grid grid-cols-2 gap-2" aria-hidden="true">
          {cells.map((cell) => (
            <div
              key={cell.label}
              className="s-cell"
              data-on={cell.e === execution && cell.o === outcome}
              data-good={cell.e === "followed"}
            >
              {cell.label}
            </div>
          ))}
        </div>
        <figcaption className="s-faint mt-4 text-[0.8125rem] leading-relaxed">
          Emerald marks the row where you followed your own plan — not the column where you
          made money.
        </figcaption>
      </figure>
    </div>
  );
}
