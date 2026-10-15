import Image from "next/image";

import { cn } from "@/lib/cn";
import { COACH_ART_SIZE, type Coach } from "@/lib/coach";
import noraFace from "@/public/brand/team-nora-logo.webp";
import theoFace from "@/public/brand/team-theo-logo.webp";

/* The dev server does not fingerprint static imports, so it asks for the file by path. */
const ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

const FACE = { male: theoFace, female: noraFace } as const;

/**
 * A coach's face, in a small round frame.
 *
 * The newer picture of each coach (King, 2026-10-14: used everywhere a coach is shown
 * cropped), magnified and positioned so the face fills the circle, using the framing the
 * catalogue records. The file is never cropped or re-saved.
 *
 * Decorative by default. Wherever a portrait appears, the coach's name is in text beside it,
 * so announcing the picture as well would say the name twice.
 */
export function CoachPortrait({ coach, size, className }: { coach: Coach; size: number; className?: string }) {
  const { x, y, zoom } = coach.portrait;
  const width = zoom * 100;
  const height = width * (COACH_ART_SIZE.height / COACH_ART_SIZE.width);
  return (
    <span
      aria-hidden="true"
      className={cn("ring-line-strong relative inline-block shrink-0 overflow-hidden rounded-full bg-surface-raised ring-1", className)}
      style={{ width: size, height: size }}
    >
      <Image
        src={ARTWORK_IS_DIRECT ? coach.portrait.src : FACE[coach.id]}
        alt=""
        width={COACH_ART_SIZE.width}
        height={COACH_ART_SIZE.height}
        sizes={`${Math.ceil(size * zoom)}px`}
        unoptimized={ARTWORK_IS_DIRECT}
        className="absolute max-w-none"
        style={{ width: `${width}%`, height: `${height}%`, left: `${50 - x * width}%`, top: `${50 - y * height}%` }}
      />
    </span>
  );
}
