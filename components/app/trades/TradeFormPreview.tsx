"use client";

import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/cn";
import { glass } from "@/components/app/trades/glass";

/**
 * The Add / Edit trade area: the form on the left, its sections drawn as glass cards from out
 * here (the form's own markup is untouched), and the live preview in a rail beside it.
 * A borderless fieldset still seats its legend on the top edge, so the legend is floated into
 * the card's flow and the next block clears it.
 */
/** The form's sections as glass cards, styled from outside so the form's own markup is untouched. */
export const TRADE_FORM_FIELDSETS = [
  "[&_form>fieldset]:mt-5 [&_form>fieldset]:min-w-0 [&_form>fieldset]:rounded-[1.25rem] [&_form>fieldset]:px-5 [&_form>fieldset]:py-6 sm:[&_form>fieldset]:px-6",
  "[&_form>fieldset]:bg-[linear-gradient(180deg,color-mix(in_oklab,var(--color-surface-raised)_70%,var(--color-surface)),var(--color-surface))]",
  "[&_form>fieldset]:shadow-[inset_0_1px_0_color-mix(in_oklab,var(--color-text)_7%,transparent),0_0_0_1px_var(--color-line),0_28px_56px_-36px_rgb(0_0_0/0.75)]",
  "in-data-[theme=light]:[&_form>fieldset]:shadow-[0_0_0_1px_var(--color-line),0_1px_2px_rgb(16_24_40/0.04),0_12px_32px_-20px_rgb(16_24_40/0.18)]",
  "[&_form]:max-w-none [&_form>fieldset:first-of-type]:mt-0 [&_form>fieldset>legend]:float-left [&_form>fieldset>legend]:w-full [&_form>fieldset>legend+*]:clear-both",
].join(" ");

export const TRADE_FORM_AREA = [
  "grid grid-cols-[minmax(0,1fr)] items-start gap-10 xl:grid-cols-[minmax(0,52rem)_minmax(17rem,20rem)] xl:gap-8 2xl:gap-14",
  TRADE_FORM_FIELDSETS,
].join(" ");

/**
 * A live card of the trade being written, beside the Add / Edit trade form.
 *
 * It reads the form the page draws next to it, straight from its fields, on every input, so
 * the form itself is unchanged and nothing here is submitted. It only repeats what was typed:
 * the result, the trading day and every other derived figure are worked out by Vertsai when
 * the trade is saved, so the card says that instead of guessing a number.
 */
export interface Draft {
  symbol: string;
  account: string;
  market: string;
  setup: string;
  detailed: boolean;
  direction: string;
  entry: { date: string; time: string; price: string };
  exit: { date: string; time: string; price: string };
  size: string;
  unit: string;
  open: boolean;
  fees: string;
  fills: { buys: number; sells: number; first: string; complete: boolean };
}

export const EMPTY: Draft = {
  symbol: "", account: "", market: "", setup: "", detailed: false, direction: "long",
  entry: { date: "", time: "", price: "" }, exit: { date: "", time: "", price: "" },
  size: "", unit: "", open: false, fees: "", fills: { buys: 0, sells: 0, first: "", complete: false },
};

function optionText(form: HTMLFormElement, name: string): string {
  const select = form.elements.namedItem(name);
  if (!(select instanceof HTMLSelectElement)) return "";
  return select.selectedOptions[0]?.textContent?.trim() ?? "";
}

export function read(form: HTMLFormElement): Draft {
  const data = new FormData(form);
  const text = (key: string) => String(data.get(key) ?? "").trim();
  const sides = data.getAll("fill.side").map(String);
  /* The size's unit is the one its own label names, e.g. "Size (shares)". */
  const quantity = form.elements.namedItem("quantity");
  const label = quantity instanceof HTMLInputElement && quantity.id ? form.querySelector(`label[for="${CSS.escape(quantity.id)}"]`)?.textContent ?? "" : "";
  const unit = /\(([^)]+)\)/.exec(label)?.[1] ?? "";
  return {
    symbol: text("symbol").toUpperCase(),
    account: optionText(form, "accountId"),
    market: optionText(form, "market"),
    setup: text("setupId") ? optionText(form, "setupId") : "",
    detailed: text("mode") === "detailed" || text("mode") === "fills",
    direction: text("direction") || "long",
    entry: { date: text("entryDate"), time: text("entryTime"), price: text("entryPrice") },
    exit: { date: text("exitDate"), time: text("exitTime"), price: text("exitPrice") },
    size: text("quantity"),
    unit,
    open: data.get("stillOpen") !== null,
    fees: text("fees"),
    fills: { buys: sides.filter((side) => side === "buy").length, sells: sides.filter((side) => side === "sell").length, first: sides[0] ?? "",
      /* Every fill row has its size and price: the rows exist before they are filled in. */
      complete: sides.length > 0 && ["fill.quantity", "fill.price"].every((key) => data.getAll(key).every((value) => String(value).trim() !== "")) },
  };
}

export function when(date: string, time: string): string | null {
  if (!date && !time) return null;
  const [y, m, d] = date.split("-").map(Number);
  const day = y && m && d ? new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d))) : "";
  return [day, time].filter(Boolean).join(", ");
}

/** The draft, read live from the form inside the nearest `data-trade-form-area`. */
export function useTradeDraft() {
  const anchor = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);

  useEffect(() => {
    /*
     * Listen on the area, not the form: the form can be replaced after this mounts (a draft
     * being restored remounts it), so it is looked up fresh on every change.
     */
    const area = anchor.current?.closest("[data-trade-form-area]");
    if (!area) return;
    let frame = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const form = area.querySelector("form");
        if (form) setDraft(read(form));
      });
    };
    refresh();
    area.addEventListener("input", refresh);
    area.addEventListener("change", refresh);
    /* Simple and detailed entry swap whole groups of fields, and a restored draft swaps the form. */
    const observer = new MutationObserver(refresh);
    observer.observe(area, { childList: true, subtree: true });
    return () => {
      cancelAnimationFrame(frame);
      area.removeEventListener("input", refresh);
      area.removeEventListener("change", refresh);
      observer.disconnect();
    };
  }, []);
  return { anchor, draft };
}

export function TradeFormPreview({ editing = false }: { editing?: boolean }) {
  const { anchor, draft } = useTradeDraft();

  /* In detailed entry the direction is the first fill's: a sell first opens a short. */
  const long = draft.detailed ? draft.fills.first !== "sell" : draft.direction !== "short";
  const exitWhen = when(draft.exit.date || draft.entry.date, draft.exit.time);
  const fillCount = draft.fills.buys + draft.fills.sells;
  const status = draft.open ? "Open" : "Closed";

  return (
    <div ref={anchor}>
      <p className="text-muted text-small leading-none">Preview</p>
      <p className="text-faint mt-2 text-small leading-snug">
        {editing ? "This trade as you are changing it." : "How this trade will read in your Trades list."}
      </p>

      <div className={cn(glass.tile, "mt-4 px-6 py-6")}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className={cn("truncate text-[1.75rem] leading-none font-semibold tracking-[-0.03em]", !draft.symbol && "text-faint")}>
              {draft.symbol || "Symbol"}
            </p>
            <p className="text-muted mt-2 truncate text-small">{[draft.market, draft.account].filter(Boolean).join(" · ") || "Account"}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <span className={cn("inline-flex h-6 items-center rounded-md border px-2 text-[0.75rem] font-medium", long ? "border-accent/30 bg-accent/[0.08] text-accent-ink" : "border-error/30 bg-error/[0.08] text-error")}>
              {long ? "Long" : "Short"}
            </span>
            {draft.detailed ? null : <span className="border-line-strong text-muted inline-flex h-6 items-center rounded-md border px-2 text-[0.75rem]">{status}</span>}
          </div>
        </div>

        {draft.setup ? <p className="text-faint mt-3 truncate text-[0.75rem]">Setup · {draft.setup}</p> : null}

        {draft.detailed ? (
          <div className="border-line mt-6 border-t pt-5">
            <p className="text-faint text-[0.75rem] leading-none">Fills</p>
            <p className="mt-2 text-[1.25rem] leading-none font-semibold tabular-nums">{fillCount}</p>
            <p className="text-muted mt-2 text-small">
              {fillCount === 0 ? "Add each buy and sell." : `${draft.fills.buys} ${draft.fills.buys === 1 ? "buy" : "buys"}, ${draft.fills.sells} ${draft.fills.sells === 1 ? "sell" : "sells"}`}
            </p>
          </div>
        ) : (
          <ol className="border-line mt-6 space-y-4 border-t pt-5">
            <Step dot={long ? "bg-accent" : "bg-error"} label="In" price={draft.entry.price} when={when(draft.entry.date, draft.entry.time)} size={draft.size ? `${draft.size}${draft.unit ? ` ${draft.unit}` : ""}` : ""} />
            <Step dot={draft.open ? "border-line-strong border-2 bg-transparent" : "bg-text"} label="Out" price={draft.open ? "" : draft.exit.price} when={draft.open ? "Still open" : exitWhen} />
          </ol>
        )}

        <div className="border-line mt-6 border-t pt-4">
          <div className="flex items-baseline justify-between gap-4 text-small">
            <span className="text-faint">Result</span>
            <span className="text-muted text-right">Worked out when you save</span>
          </div>
          {draft.fees && Number(draft.fees) !== 0 ? (
            <div className="mt-2 flex items-baseline justify-between gap-4 text-small">
              <span className="text-faint">Other fees</span>
              <span className="tabular-nums">{draft.fees}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function Step({ dot, label, price, when, size }: { dot: string; label: string; price: string; when: string | null; size?: string }) {
  return (
    <li className="flex items-start gap-3">
      <span aria-hidden="true" className={cn("mt-1 size-2.5 shrink-0 rounded-full", dot)} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-faint text-[0.75rem]">{label}</span>
          <span className={cn("truncate text-[1.125rem] leading-none font-semibold tabular-nums", !price && "text-faint text-small font-normal")}>{price || "—"}</span>
        </div>
        <div className="text-muted mt-1 flex items-baseline justify-between gap-3 text-[0.75rem] tabular-nums">
          <span className="truncate">{when ?? "Date and time"}</span>
          {size ? <span className="shrink-0">{size}</span> : null}
        </div>
      </div>
    </li>
  );
}
