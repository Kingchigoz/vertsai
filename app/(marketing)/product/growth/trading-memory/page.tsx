import { permanentRedirect } from "next/navigation";

/**
 * Trading Memory is not part of the product yet, so it has no page. Links to its old
 * address land on the Growth overview instead of a 404.
 */
export default function TradingMemoryMoved(): never {
  permanentRedirect("/product/growth");
}
