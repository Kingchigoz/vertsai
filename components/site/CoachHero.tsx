import { CoachFace } from "@/components/site/CoachFace";
import { Live } from "@/components/site/Live";
import { COACHES, STYLES, type CoachId } from "@/lib/coach";

/**
 * The Coach page's opening conversation: one question, four voices.
 *
 * The trader asks how the coach will coach them; the coach answers, then answers again in the
 * next style — Supportive, Direct, Analytical, Challenging — with Nora and Theo taking
 * turns. The style row above tracks which voice is speaking. Every answer is the app's
 * own example line for that style (lib/coach.ts), so the page shows exactly the range a
 * trader can choose from. An 18s CSS loop, 4.5 seconds a voice; reduced motion shows the
 * first voice only.
 */
const VOICES: Array<{ coach: CoachId; style: (typeof STYLES)[number] }> = STYLES.map((style, i) => ({
  coach: i % 2 === 0 ? "female" : "male",
  style,
}));

export function CoachHero() {
  return (
    <Live className="s-window s-voices">
      <div className="s-window__bar">
        <span className="s-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
        <b>Vertsai Coach</b>
        <span className="s-tag">Example lines from the app</span>
      </div>

      <div className="flex flex-wrap gap-x-5 gap-y-2 border-b border-[var(--s-line)] px-5 py-3 text-[0.8125rem]">
        <span className="s-faint">Style</span>
        {VOICES.map((v, n) => (
          <span key={v.style.id} className="s-voice-tab" style={{ "--n": n } as React.CSSProperties}>
            {v.style.label}
          </span>
        ))}
      </div>

      <div className="grid gap-4 p-5 lg:p-6">
        <div className="s-bubble s-bubble--me text-[0.9375rem]">How will you coach me?</div>

        <div className="s-voices__stack">
          {VOICES.map((v, n) => {
            const coach = COACHES.find((c) => c.id === v.coach)!;
            return (
              <div
                key={v.style.id}
                className="s-voice"
                style={{ "--n": n } as React.CSSProperties}
                aria-hidden={n > 0 ? true : undefined}
              >
                <div className="flex items-start gap-3">
                  <CoachFace id={v.coach} size={40} />
                  <div className="min-w-0">
                    <p className="s-faint text-[0.75rem]">
                      {coach.displayName}, {v.style.label.toLowerCase()}
                    </p>
                    <div className="s-stack mt-1.5">
                      <div className="s-typing s-voice__typing" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </div>
                      <p className="s-bubble s-bubble--coach s-voice__line text-[1rem] leading-relaxed">
                        {v.style.example}
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </Live>
  );
}
