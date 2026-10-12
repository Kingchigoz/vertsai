import Image from "next/image";

import { COACHES, type CoachId } from "@/lib/coach";

/** A coach's face, framed from the app's own artwork with the app's own crop. */
export function CoachFace({ id, size = 44 }: { id: CoachId; size?: number }) {
  const coach = COACHES.find((c) => c.id === id)!;
  const { x, y, zoom } = coach.portrait;
  return (
    <span
      className="relative block shrink-0 overflow-hidden rounded-full bg-[var(--s-raised)]"
      style={{ width: size, height: size }}
    >
      <Image
        src={coach.art}
        alt=""
        fill
        // Zoomed into the face, so the source has to be zoom × the frame (× 2 for retina).
        sizes={`${Math.round(size * zoom * 2)}px`}
        className="object-cover"
        style={{
          objectPosition: `${x * 100}% ${y * 100}%`,
          transform: `scale(${zoom})`,
          transformOrigin: `${x * 100}% ${y * 100}%`,
        }}
      />
    </span>
  );
}
