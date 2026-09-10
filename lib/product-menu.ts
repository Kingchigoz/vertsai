import {
  PRODUCT_GROUPS,
  areaHref,
  areasInGroup,
  type ProductArea,
} from "@/lib/product-content";

export interface ProductMenuGroup {
  label: string;
  href: string;
  items: Array<ProductArea & { href: string }>;
}

/**
 * The Product dropdown, derived from the same content module the pages render from.
 * Menu and pages cannot drift, and adding an area is a one-place change.
 */
export const PRODUCT_MENU: ProductMenuGroup[] = PRODUCT_GROUPS.map((group) => ({
  label: group.label,
  href: group.href,
  items: areasInGroup(group.slug).map((area) => ({
    ...area,
    href: areaHref(area),
  })),
}));
