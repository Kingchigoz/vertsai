import { ProductAreaPage } from "@/components/marketing/ProductAreaPage";

export const metadata = { title: "Development" };

/**
 * Doubles as the Development group page. The group is named after its principal
 * area, so a separate overview announcing "Development and Trading Memory" would be
 * filler — the "Also in Development" section at the foot of this page does that job.
 */
export default function Page() {
  return <ProductAreaPage slug="development" />;
}
