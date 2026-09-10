import { Figure } from "@/components/marketing/Figure";
import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * The loop, drawn as a loop.
 *
 * Five steps on a ring that closes back on itself — the mechanism by which years of
 * trading become a development history rather than a trade archive.
 *
 * Real <text> nodes, not paths, so the labels stay crisp and searchable. Below `sm`
 * the ring is replaced by a stacked list: a 700-unit diagram squeezed into a 390px
 * screen would be unreadable, and shrinking type is not a responsive strategy.
 */

const CX = 350;
const CY = 300;
const R = 180;
const LABEL_R = 226;

const STEPS = [
  { label: "Trade", body: "What you did, and what you were working from." },
  { label: "Reflect", body: "What the data cannot know." },
  { label: "Discover", body: "The behaviour that repeats." },
  { label: "Develop", body: "One deliberate focus." },
  { label: "Measure", body: "Whether it actually changed." },
];

/** Evenly spaced, starting at the top and travelling clockwise. */
function pointAt(index: number, radius: number) {
  const angle = (-90 + index * (360 / STEPS.length)) * (Math.PI / 180);
  return {
    x: CX + radius * Math.cos(angle),
    y: CY + radius * Math.sin(angle),
  };
}

export function LoopCycle() {
  return (
    <Figure
      label="The loop"
      caption="Nothing here is a stage you graduate from. The value compounds because it closes — each pass through returns you to the market with something specific to practise."
    >
      <svg
        viewBox="0 0 700 530"
        className="hidden h-auto w-full sm:block"
        role="img"
        aria-label="A cycle of five steps returning to its start: Trade, Reflect, Discover, Develop, Measure, and then trade again."
      >
        <circle
          cx={CX}
          cy={CY}
          r={R}
          fill="none"
          stroke="var(--color-line-strong)"
          strokeWidth={1}
        />

        {STEPS.map((step, i) => {
          const node = pointAt(i, R);
          const label = pointAt(i, LABEL_R);
          // Anchor outward from the centre so labels never sit over the ring.
          const anchor =
            Math.abs(label.x - CX) < 4
              ? "middle"
              : label.x > CX
                ? "start"
                : "end";

          return (
            <g key={step.label}>
              <circle
                cx={node.x}
                cy={node.y}
                r={5}
                fill="var(--color-accent)"
              />
              <text
                x={label.x}
                y={label.y}
                textAnchor={anchor}
                dominantBaseline="middle"
                fill="var(--color-text)"
                fontSize="19"
                fontWeight="500"
              >
                {step.label}
              </text>
              <text
                x={label.x}
                y={label.y + 24}
                textAnchor={anchor}
                dominantBaseline="middle"
                fill="var(--color-muted)"
                fontSize="14"
              >
                {step.body}
              </text>
            </g>
          );
        })}

        {/* The loop closing — the sixth step is returning to the first. */}
        <g transform={`translate(${CX} ${CY})`}>
          <path
            d="M -26 6 A 26 26 0 1 1 -14 24"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={1.5}
            strokeLinecap="round"
          />
          <path
            d="M -19 30 L -13 23 L -6 27"
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth={1.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <text
            x="0"
            y="62"
            textAnchor="middle"
            fill="var(--color-faint)"
            fontSize="12"
            letterSpacing="2.2"
          >
            TRADE AGAIN
          </text>
        </g>
      </svg>

      {/* Below sm the ring becomes a list rather than an unreadable ring. */}
      <ol className="sm:hidden">
        {STEPS.map((step, i) => (
          <li
            key={step.label}
            className="border-line flex gap-4 border-b py-4 last:border-b-0"
          >
            <span className="text-accent shrink-0 font-mono text-small">
              {String(i + 1).padStart(2, "0")}
            </span>
            <span>
              <span className="block">{step.label}</span>
              <span className="text-muted mt-1 block text-small">
                {step.body}
              </span>
            </span>
          </li>
        ))}
        <li className="border-line border-t pt-4">
          <SectionLabel tone="faint">Trade again</SectionLabel>
        </li>
      </ol>
    </Figure>
  );
}
