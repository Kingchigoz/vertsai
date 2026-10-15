/*
 * Trades in the app's glass language (as Account Details): lit from above, a hairline ring
 * instead of a border, one soft shadow. Drawn from the theme's tokens, so black and daylight
 * both hold; daylight swaps the black-tuned shadow for a light lift. Plain class strings rather
 * than a CSS module, so every Trades component stays loadable by the UX test harness.
 */

const BG = "bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-surface-raised)_70%,var(--color-surface)),var(--color-surface))]";
const RING_DARK = "shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_7%,transparent),0_0_0_1px_var(--color-line),0_28px_56px_-36px_rgb(0_0_0/0.75)]";
const RING_LIGHT = "in-data-[theme=light]:shadow-[0_0_0_1px_var(--color-line),0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-20px_rgb(16_24_40/0.18)]";

export const glass = {
  /** A glass card at every width. */
  tile: `relative min-w-0 rounded-[1.25rem] ${BG} ${RING_DARK} ${RING_LIGHT}`,
  /** Glass from tablet up only: on phones the list inside is already a stack of cards. */
  panel:
    "md:rounded-[1.25rem] md:bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-surface-raised)_55%,var(--color-surface)),var(--color-surface)_7rem)] md:shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_7%,transparent),0_0_0_1px_var(--color-line),0_28px_56px_-36px_rgb(0_0_0/0.75)] md:in-data-[theme=light]:shadow-[0_0_0_1px_var(--color-line),0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-20px_rgb(16_24_40/0.18)]",
  /** Phones only: each row of a list is its own glass card. */
  phoneTile:
    "max-md:rounded-[1.125rem] max-md:bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-surface-raised)_70%,var(--color-surface)),var(--color-surface))] max-md:shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_7%,transparent),0_0_0_1px_var(--color-line),0_20px_40px_-30px_rgb(0_0_0/0.7)] max-md:in-data-[theme=light]:shadow-[0_0_0_1px_var(--color-line),0_1px_2px_rgb(16_24_40/0.04),0_10px_24px_-18px_rgb(16_24_40/0.18)]",
  /** A small lit square for an icon. */
  mono: "bg-[linear-gradient(180deg,var(--color-surface-raised),var(--color-surface))] shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_8%,transparent),0_0_0_1px_var(--color-line)]",
} as const;
