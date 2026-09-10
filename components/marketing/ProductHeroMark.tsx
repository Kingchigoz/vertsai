import { SectionLabel } from "@/components/ui/SectionLabel";
import { PRODUCT_GROUPS, areasInGroup } from "@/lib/product-content";

/**
 * The product hero, built rather than photographed.
 *
 * The three groups as stacked planes, each holding its areas — an echo of the
 * layered glass in the brand imagery, drawn in the interface's own materials. It
 * reads from `lib/product-content.ts`, so it can never list an area the product
 * does not have.
 *
 * Emerald deepens down the stack: the surface layer is where a trader starts, the
 * one beneath is where the development happens.
 */
const LAYER_TONE = [
  "border-line bg-surface",
  "border-accent/20 bg-surface",
  "border-accent/35 bg-accent/5",
] as const;

export function ProductHeroMark() {
  return (
    <div className="flex h-[280px] w-full items-center sm:h-[360px] lg:h-[440px]">
      <div className="w-full space-y-3">
        {PRODUCT_GROUPS.map((group, i) => (
          <div
            key={group.slug}
            className={`rounded-xl border p-5 ${LAYER_TONE[i]}`}
            // Each plane sits slightly further right, so the stack reads as depth.
            style={{ marginLeft: `${i * 8}%` }}
          >
            <SectionLabel tone={i === 2 ? "accent" : "faint"} className="block">
              {group.label}
            </SectionLabel>

            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
              {areasInGroup(group.slug).map((area) => (
                <span key={area.slug} className="text-small">
                  {area.label}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
