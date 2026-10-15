"use client";

import { useEffect, useRef, useState } from "react";

import { CoachFace } from "@/components/site/CoachFace";
import { Window } from "@/components/site/Window";

/**
 * Principles: one honest reply, played once as it comes into view. The trader's message
 * lands, Nora types for a moment, her reply flows in word by word, and two answers the
 * trader could give appear. Then it stays: no loop, so it is never blank.
 *
 * Reused on the product pages with its own lines (props); `before` is an earlier coach
 * message shown with the trader's, for an exchange that picks up mid-conversation.
 *
 * The finished exchange is the server render ("static"), so without JavaScript, or
 * before it runs, the whole conversation is there. Reduced motion shows it finished.
 */
const TRADER = "Up $400 today. Good day, right?";
const REPLY =
  "You made money. Two of today's three trades moved the stop after entry, which your playbook rules out. The result and the execution tell different stories. Want to look at those two?";
const ANSWERS = ["Show me the two", "Not now"];

export function CoachExchange({
  title = "Vertsai Coach / Nora",
  before,
  trader = TRADER,
  reply = REPLY,
  answers = ANSWERS,
}: {
  title?: string;
  before?: string;
  trader?: string;
  reply?: string;
  answers?: string[];
} = {}) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"static" | "waiting" | "played">("static");

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const hide = setTimeout(() => setState((s) => (s === "static" ? "waiting" : s)), 0);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        // Let the hidden state paint first, or a block already on screen at load would
        // skip straight to finished with nothing to play.
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(() => setState("played"));
        });
      },
      { threshold: 0.5 },
    );
    observer.observe(node);
    return () => {
      clearTimeout(hide);
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  const words = reply.split(" ");

  return (
    <div ref={ref} className="s-cx" data-shown={state}>
      <Window title={title}>
        <div className="s-chat min-h-[17rem] content-end gap-3 p-4 text-[0.875rem] sm:p-5">
          {before ? (
            <div className="s-cx__me flex items-start gap-2.5">
              <CoachFace id="female" size={28} />
              <p className="s-bubble s-bubble--coach">{before}</p>
            </div>
          ) : null}
          <span className="s-bubble s-bubble--me s-cx__me">{trader}</span>

          <div className="s-cx__coach flex items-start gap-2.5">
            <CoachFace id="female" size={28} />
            <div className="s-stack min-w-0 flex-1">
              <span className="s-cx__typing" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <p className="s-bubble s-bubble--coach s-cx__reply">
                {words.map((word, i) => (
                  <span key={i} className="s-cx__word" style={{ "--w": i } as React.CSSProperties}>
                    {word}{" "}
                  </span>
                ))}
              </p>
            </div>
          </div>

          <div className="s-cx__answers flex flex-wrap justify-end gap-2" aria-hidden="true">
            {answers.map((answer) => (
              <span key={answer} className="s-cx__answer">
                {answer}
              </span>
            ))}
          </div>
        </div>
      </Window>
    </div>
  );
}
