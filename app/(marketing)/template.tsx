/**
 * Re-mounts on every public navigation, so each arriving page gets the short opacity
 * fade in site.css (`.s-page`). Nothing moves; reduced motion removes it.
 */
export default function MarketingTemplate({ children }: { children: React.ReactNode }) {
  return <div className="s-page">{children}</div>;
}
