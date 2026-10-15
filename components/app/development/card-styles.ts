/*
 * The Start a focus card surfaces, shared by the server page and the client StartPanel. Kept out of
 * the "use client" module on purpose: a constant exported from one reaches a server component as a
 * client reference, not as its text.
 */

const BASE = "bg-surface relative rounded-2xl border transition-[border-color,box-shadow] duration-150";

export const CARD = `${BASE} border-line shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_6%,transparent)]`;
/* A whole class set rather than an add-on: two border colours on one element resolve by CSS order, not by class order. */
export const CARD_SELECTED = `${BASE} border-accent/60 shadow-[0_0_0_1px_color-mix(in_oklab,var(--color-accent)_40%,transparent),0_20px_40px_-30px_color-mix(in_oklab,var(--color-accent)_50%,transparent)]`;
