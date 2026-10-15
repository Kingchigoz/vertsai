import { permanentRedirect } from "next/navigation";

/**
 * The Intelligence overview page was removed (King, 2026-10-14): every area is one click away
 * from every product page and from the Product menu, so the group pages only repeated
 * them. Old links to this address land on the Product overview instead of a 404.
 */
export default function IntelligenceMoved(): never {
  permanentRedirect("/product");
}
