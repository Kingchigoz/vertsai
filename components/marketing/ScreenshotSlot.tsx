import { SectionLabel } from "@/components/ui/SectionLabel";

/**
 * A reserved space for a real Vertsai interface screenshot, held open until the
 * feature exists. Deliberately not a fake UI and not stock imagery — it says what
 * will occupy it. Drop in a real capture and this becomes an <Image>.
 */
export function ScreenshotSlot({
  caption,
  status = "Interface in progress",
  ratio = "16/10",
}: {
  /** Which part of the interface will live here. */
  caption: string;
  /**
   * Why the slot is empty. The default is the usual reason — the interface is still
   * being built. An area that is already built and simply has no capture yet says the
   * true thing instead of inheriting the wrong one.
   */
  status?: string;
  ratio?: "16/10" | "16/9" | "4/3";
}) {
  return (
    <figure>
      <div
        className="bg-surface border-line relative flex w-full items-end overflow-hidden rounded-2xl border"
        style={{ aspectRatio: ratio.replace("/", " / ") }}
      >
        <figcaption className="relative flex w-full items-center justify-between gap-4 p-5 sm:p-6">
          <SectionLabel tone="faint">{caption}</SectionLabel>
          <SectionLabel tone="faint">{status}</SectionLabel>
        </figcaption>
      </div>
    </figure>
  );
}
