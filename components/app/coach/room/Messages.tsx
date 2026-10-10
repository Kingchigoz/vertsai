import { cn } from "@/lib/cn";

/**
 * How a conversation is drawn.
 *
 * The coach's words are set like a letter, on the page itself, beside their face: they are
 * the substance of the room, not a bubble in it. The trader's words sit in a quiet surface
 * on the right, the way your own voice reads in any conversation. In the light theme the raised
 * surface is all but the page's own white, so their words sit on the strong hairline tone
 * instead: about 1.3:1 against the page, close to the 1.25:1 step the dark theme's raised
 * surface takes over its ground, and still neutral (an accent wash would read as a winning
 * day, as it does on Calendar).
 */

export function CoachSays({
  name,
  portrait,
  text,
  first,
  className,
}: {
  name: string;
  portrait: React.ReactNode;
  text: string;
  /** The first of a run of coach messages carries the face and the name. */
  first: boolean;
  className?: string;
}) {
  return (
    <div className={cn("coach-message grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3.5", className)}>
      <div className="pt-0.5">{first ? portrait : null}</div>
      <div className="min-w-0">
        {first ? <p className="text-small font-semibold leading-none">{name}</p> : null}
        <Paragraphs text={text} className={cn("text-[1rem] leading-[1.7]", first && "mt-2")} />
      </div>
    </div>
  );
}

/** `provisional`: sent and on its way. Drawn exactly as stored, so nothing shifts when the server confirms it. */
export function TraderBubble({ text, className }: { text: string; provisional?: boolean; className?: string }) {
  return (
    <div className={cn("trader-message flex justify-end", className)}>
      <Paragraphs
        text={text}
        className="bg-surface-raised border-line-strong max-w-[min(85%,34rem)] rounded-[1.25rem] rounded-br-md border px-4 py-3 text-body leading-relaxed in-[[data-theme=light]]:bg-line-strong"
      />
    </div>
  );
}

/**
 * Words as they were written, set as paragraphs: a blank line starts a new one, spaced by part
 * of a line rather than a whole empty one, and a single line break stays where it was put.
 */
function Paragraphs({ text, className }: { text: string; className?: string }) {
  const paragraphs = text.split(/\n\s*\n/u).filter((p) => p.trim());
  return (
    <div className={cn("grid gap-[0.75em]", className)}>
      {paragraphs.map((p, i) => (
        <p key={i} className="whitespace-pre-wrap">
          {p.replace(/^\n+|\n+$/gu, "")}
        </p>
      ))}
    </div>
  );
}

/** The coach reading and writing back: their face, and three quiet beats. */
export function CoachThinking({ name, portrait }: { name: string; portrait: React.ReactNode }) {
  return (
    <div className="coach-message grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3.5" role="status">
      <div className="pt-0.5">{portrait}</div>
      <div className="flex min-h-9 items-center gap-2">
        <span className="text-muted text-small">{name} is thinking</span>
        <span aria-hidden="true" className="coach-beats flex gap-1">
          <span />
          <span />
          <span />
        </span>
      </div>
    </div>
  );
}

/** Where a reply would be, when there isn't one: said plainly, with the way on if there is one. */
export function ReplyNotice({
  portrait,
  title,
  detail,
  action,
}: {
  portrait: React.ReactNode;
  title: string;
  detail?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3.5" role="status">
      <div className="pt-0.5 opacity-60 grayscale">{portrait}</div>
      <div className="border-line min-w-0 rounded-2xl border border-dashed px-4 py-3.5">
        <p className="text-small font-medium">{title}</p>
        {detail ? <p className="text-muted mt-1 text-small leading-relaxed">{detail}</p> : null}
        {action ? <div className="mt-3">{action}</div> : null}
      </div>
    </div>
  );
}
