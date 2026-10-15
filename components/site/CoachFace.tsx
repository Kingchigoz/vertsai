import Image from "next/image";

import { COACHES, COACH_ART_SIZE, type CoachId } from "@/lib/coach";

/** A coach's face: the app's own portrait picture with the app's own crop (as CoachPortrait). */
export function CoachFace({ id, size = 44 }: { id: CoachId; size?: number }) {
  const coach = COACHES.find((c) => c.id === id)!;
  const { src, x, y, zoom } = coach.portrait;
  const width = zoom * 100;
  const height = width * (COACH_ART_SIZE.height / COACH_ART_SIZE.width);
  return (
    <span
      className="relative block shrink-0 overflow-hidden rounded-full bg-[var(--s-raised)]"
      style={{ width: size, height: size }}
    >
      <Image
        src={src}
        alt=""
        width={COACH_ART_SIZE.width}
        height={COACH_ART_SIZE.height}
        // Zoomed into the face, so the source has to be zoom × the frame (× 2 for retina).
        sizes={`${Math.round(size * zoom * 2)}px`}
        className="absolute max-w-none"
        style={{ width: `${width}%`, height: `${height}%`, left: `${50 - x * width}%`, top: `${50 - y * height}%` }}
      />
    </span>
  );
}
