import Image from "next/image";
import {
  ChartNoAxesCombined,
  ChartPie,
  Layers,
  Lock,
  Plus,
  ReceiptText,
} from "lucide-react";

import { ButtonLink, buttonClassName } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { Theme } from "@/lib/theme";
import financeDesk from "@/public/brand/finance-desk.png";
import financeDeskLight from "@/public/brand/finance-desk-light.png";

/*
 * Development asks for the file by path and skips the optimiser, for the same reason
 * AccountsFirstRun gives: the dev server does not fingerprint, and a stale optimised copy is
 * the usual cause of "the artwork did not change".
 */
const FINANCE_ARTWORK_IS_DIRECT = process.env.NODE_ENV === "development";

/** The same desk twice: by lamplight against a night window, and in daylight. */
const FINANCE_DESK = {
  dark: { asset: financeDesk, path: "/brand/finance-desk.png" },
  light: { asset: financeDeskLight, path: "/brand/finance-desk-light.png" },
} as const;

/**
 * The ground the hero stands on.
 *
 * Night: the product's own ground, which the lamplit plate's wall already matches. Daylight:
 * not the page's near-white but a wall, the same move Insights and Development make. #dce0e4
 * is a cool neutral in their family (Development stands on #d4d8de) rather than this plate's
 * warm plaster, which read as a beige cast behind the heading; a step lighter than theirs
 * because this plate's darkest region, its shaded plant, sits behind the type, and this is
 * the level at which --color-muted still clears 4.5:1 there once the veil is counted. It is
 * keyed off the shell's own data-theme, so it follows the shell wherever the hero is drawn.
 */
export const FINANCE_GROUND =
  "[--finance-wall:var(--color-bg)] [[data-theme=light]_&]:[--finance-wall:#dce0e4] bg-(--finance-wall)";

const CTA = "mt-9 h-[3.25rem] gap-3 rounded-lg! px-8 text-[1.0625rem] font-bold!";
const CTA_CONTENT = (
  <>
    <Plus className="size-4 shrink-0" strokeWidth={3} aria-hidden="true" />
    Add your first transaction
  </>
);

function deskFor(theme: Theme) {
  const desk = FINANCE_DESK[theme];
  return FINANCE_ARTWORK_IS_DIRECT ? desk.path : desk.asset;
}

const BENEFITS = [
  {
    icon: ReceiptText,
    title: "Track Everything",
    body: "Log evaluations, payouts and trading expenses.",
  },
  {
    icon: ChartNoAxesCombined,
    title: "See Your Progress",
    body: "View your net result, ROI and key metrics over time.",
  },
  {
    icon: ChartPie,
    title: "Plan Your Payouts",
    body: "Set allocation rules and manage your funds wisely.",
  },
  {
    icon: Layers,
    title: "All in One Place",
    body: "Your trading finances, simple and organized.",
  },
] as const;

/**
 * Finance, before anything has been recorded.
 *
 * ─── The desk, and why it is framed rather than laid across the page ───────────────
 *
 * Both plates are 1672 pixels wide. Stretched across the whole section the way Accounts'
 * desk is, a 2560 window would enlarge them by half again and they would go soft. So the
 * desk stands in its own frame on the right, as wide as the room beside the copy allows and
 * never wider than 1840 pixels (1.1 times the source).
 *
 * The frame's width is worked out from the section's own width (a container, so cqw is the
 * section rather than the window): what is left once the copy column is set aside, scaled
 * so the stack of books lands 37.5rem in, a short step past the copy's right edge. Its height
 * follows from the plate's own proportions, so the picture is never cropped or stretched,
 * only placed.
 *
 * ─── One room, not a panel beside a photograph ─────────────────────────────────────
 *
 * Insights and Development let their photograph run under the copy and lay the wall back
 * over it, so the room is still faintly there behind the words. This plate is framed, so
 * it cannot run under the copy itself; what does is the same plate, blurred to light and
 * colour only (no detail to go soft) and fetched small, behind the whole hero row. The
 * framed desk's left edge dissolves into it rather than ending.
 *
 * Over both lies the veil, in the wall's own colour. It is not a share of the frame (a
 * share of a frame that changes width lands on the books at some widths) but is measured
 * from the copy: nearly opaque behind the text, enough to hold every line's contrast over
 * the darkest part of the plate, then a smoothstep fall to nothing over 8rem that is gone
 * just before the books. So the books, the plant, the desk and the laptop are never under
 * it, in either theme, and the room shows through everywhere else.
 *
 * ─── Below xl ───────────────────────────────────────────────────────────────────────
 *
 * There is no room for a column and a desk side by side, so the page reads down: the
 * copy, the whole desk at the width of the screen, then the four things Finance will do.
 * The desk comes after the copy in the source at every width, so the reading order is
 * the visual order.
 */
export function FinanceFirstRun({
  theme,
  createHref,
  accountSelect,
}: {
  theme: Theme;
  /**
   * Where the one action goes. Null while Finance's loading screen stands in for this hero
   * before the account it belongs to is known: the button is drawn in its place, exactly as
   * it will be, but goes nowhere until the hero itself arrives.
   */
  createHref: string | null;
  /**
   * The account this first run is for. Finance is always one account, so a trader whose
   * selected account has nothing recorded can still switch to one that does.
   */
  accountSelect?: React.ReactNode;
}) {
  const light = theme === "light";
  const desk = deskFor(theme);

  return (
    <section
      className={cn(
        "@container relative isolate -mx-5 -mb-24 flex flex-col overflow-hidden pb-16 sm:-mx-10 xl:min-h-dvh",
        FINANCE_GROUND,
        /*
         * How much of the veil stays behind the copy. Night can let more of the room through:
         * light type on the lamplit plate's near-black wall has contrast to spare. Daylight
         * holds 92% at the copy's edge, the point at which muted text still clears 4.5:1 over
         * the plate's shaded plant, its darkest region behind the type.
         */
        "[--finance-veil-edge:88%] [--finance-veil-copy:76%] [[data-theme=light]_&]:[--finance-veil-edge:97%] [[data-theme=light]_&]:[--finance-veil-copy:92%]",
      )}
      style={
        {
          "--finance-desk-w": "min(1840px, calc((100cqw - 37.5rem) * 1.346))",
        } as React.CSSProperties
      }
    >
      {accountSelect ? (
        <div className="relative z-10 flex justify-end px-5 pt-5 sm:absolute sm:top-6 sm:right-10 sm:px-0 sm:pt-0 [&_button]:text-left">
          {accountSelect}
        </div>
      ) : null}

      {/*
       * The copy. On xl it is at least as tall as almost all of the desk, so the benefits
       * below start on its short faded front edge rather than across the desk itself.
       */}
      <div className="relative flex items-center px-5 pt-12 sm:px-10 sm:pt-16 xl:min-h-[calc(var(--finance-desk-w)*0.5628*0.94)] xl:pt-10 xl:pb-10">
        <div className="max-w-[32rem]">
          <span aria-hidden="true" className="bg-accent mb-7 block h-px w-10" />

          {/*
           * In daylight the accent is 2.2:1 on the page, too faint for text this small, so the
           * rule above carries the colour and the word itself is set in ink.
           */}
          <p className={light ? "label text-text" : "label text-accent"}>
            Finance
          </p>

          <h1 className="text-text mt-7 text-[clamp(2.25rem,3.3vw,3.5rem)] leading-[1.08] font-bold tracking-[-0.03em] @min-[120rem]:text-[4rem]">
            Track your
            <br />
            trading finances
            <br />
            {/*
             * In daylight, accent-deep moved a fifth of the way toward ink. On the wall, over
             * the veiled plate, plain accent-deep measures 2.1 to 2.5:1; this is the smallest
             * step within the brand's own two colours that clears 3:1 for large text.
             */}
            <span
              className={
                light
                  ? "text-[color-mix(in_oklab,var(--color-accent-deep)_80%,var(--color-text))]"
                  : "text-accent"
              }
            >
              with clarity.
            </span>
          </h1>

          <p className="text-muted mt-6 max-w-[26rem] text-[1.0625rem] leading-[1.6] text-pretty @min-[120rem]:max-w-[30rem] @min-[120rem]:text-[1.1875rem]">
            Log expenses, evaluations and payouts. Know what your trading costs,
            and what it returns.
          </p>

          {createHref ? (
            <ButtonLink href={createHref} variant="primary" size="lg" className={CTA}>
              {CTA_CONTENT}
            </ButtonLink>
          ) : (
            <span aria-hidden="true" className={buttonClassName({ variant: "primary", size: "lg", className: `${CTA} pointer-events-none` })}>
              {CTA_CONTENT}
            </span>
          )}

          <p className="text-muted mt-5 flex items-center gap-2 text-small">
            <Lock
              className="size-4 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            Your data is private and secure.
          </p>
        </div>
      </div>

      {/*
       * ─── The desk ───────────────────────────────────────────────────────────────────
       *
       * One picture, placed two ways. Below xl it follows the copy at the width of the
       * screen, fading briefly into the ground above and below. From xl it stands in the
       * frame on the right, behind the copy's row: its left edge dissolves into the blurred
       * room behind it, and only its last fifth fades into the wall at the bottom. Two
       * elements would have had phones fetch a second, hidden size of the same plate.
       *
       * The bottom washes reach a pixel past the frame: its width is fractional, and at 1920
       * the plate's own edge showed as a seam.
       */}
      <div
        aria-hidden="true"
        className={cn(
          "relative mt-12 aspect-[1672/941] w-full xl:absolute xl:top-0 xl:right-0 xl:-z-10 xl:mt-0 xl:w-(--finance-desk-w)",
          light
            ? "xl:[mask-composite:intersect] xl:[mask-image:linear-gradient(to_right,transparent,#000_16%),linear-gradient(to_bottom,#000_78%,rgb(0_0_0/0.8)_86%,rgb(0_0_0/0.45)_93%,rgb(0_0_0/0.15)_98%,transparent)]"
            : "xl:[mask-image:linear-gradient(to_right,transparent,#000_16%)]",
        )}
      >
        <Image
          src={desk}
          alt=""
          fill
          priority
          sizes="(min-width: 1280px) min(1840px, 80vw), 100vw"
          className="object-cover"
          unoptimized={FINANCE_ARTWORK_IS_DIRECT}
        />
        <div className="absolute inset-x-0 -top-px h-[12%] bg-linear-to-b from-(--finance-wall) to-transparent xl:hidden" />
        <div className="absolute inset-x-0 -bottom-px h-[16%] bg-linear-to-t from-(--finance-wall) to-transparent xl:hidden" />
        {/* Night: below, where the four benefits stand, the desk's last edge only, eased. */}
        {light ? null : (
          <div className="absolute -inset-px hidden bg-linear-to-t from-(--finance-wall) from-3% via-[color-mix(in_oklab,var(--finance-wall)_55%,transparent)] via-9% to-transparent to-20% xl:block" />
        )}
      </div>

      {light ? (
        <>
          {/*
           * ─── Daylight: the desk goes out of focus instead of ending (xl and up) ───────
           *
           * Directly behind the sharp desk, the same plate blurred and in exactly the same
           * place, so where the desk's lower edge dissolves it softens into itself, the way
           * a lens loses the foreground. Below it, the desk's front edge carried on, mirrored:
           * a mirror meets the original exactly at its edge, so the wood and light run on
           * under the four benefits with no line where the photograph stops. Its fade starts
           * before the desk's edge and runs long: strong where the desk is, a residue of light
           * by the time it is behind text, gone at the page's foot. Blurred this far there is no detail to lose, so the
           * optimiser may send a small copy.
           *
           * The full-width blurred room that night uses is left out here: under a light veil
           * the plate's warm plant and wood read as a muddy beige cast behind the heading.
           */}
          <div
            aria-hidden="true"
            className="absolute top-0 right-0 -z-20 hidden h-[calc(var(--finance-desk-w)*0.5628*2)] w-(--finance-desk-w) overflow-hidden [mask-composite:intersect] [mask-image:linear-gradient(to_right,transparent,#000_16%),linear-gradient(to_bottom,#000_38%,rgb(0_0_0/0.7)_46%,rgb(0_0_0/0.42)_50%,rgb(0_0_0/0.28)_53%,rgb(0_0_0/0.18)_60%,rgb(0_0_0/0.1)_72%,rgb(0_0_0/0.04)_86%,transparent_97%)] xl:block"
          >
            <div className="absolute inset-x-0 top-0 h-1/2">
              <Image
                src={desk}
                alt=""
                fill
                sizes="480px"
                className="object-cover blur-[28px]"
                unoptimized={FINANCE_ARTWORK_IS_DIRECT}
              />
            </div>
            {/*
             * Only the desk's own front edge is carried on: the plate's last tenth of rows,
             * bare wood and light, drawn ten times taller and then mirrored, so it meets the
             * desk exactly at the edge and no reflected notebook or phone follows it down.
             */}
            <div className="absolute inset-x-0 bottom-0 h-1/2 -scale-y-100 overflow-hidden">
              <Image
                src={desk}
                alt=""
                fill
                sizes="480px"
                className="origin-bottom scale-y-[10] object-cover blur-[28px]"
                unoptimized={FINANCE_ARTWORK_IS_DIRECT}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          {/*
           * ─── The room behind the copy (xl and up) ───────────────────────────────────────
           *
           * The same plate, blurred until only its light and colour are left, across the hero
           * row and fading out before the benefits. It is only ever seen through the veil, as
           * the tone of the wall around the words. Blurred this far it holds no detail to lose,
           * so the optimiser may send a small copy.
           */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 -z-20 hidden h-[calc(var(--finance-desk-w)*0.5628)] overflow-hidden [mask-image:linear-gradient(to_bottom,#000_70%,transparent)] xl:block"
          >
            <Image
              src={desk}
              alt=""
              fill
              sizes="480px"
              className="scale-110 object-cover object-left blur-[48px]"
              unoptimized={FINANCE_ARTWORK_IS_DIRECT}
            />
          </div>
        </>
      )}

      {/*
       * The veil (xl and up), in the wall's colour. From the left edge to the copy's right
       * edge, which is further out once the type steps up on very wide sections, it eases from
       * its edge strength to its copy strength, then falls to nothing over 8rem on a
       * smoothstep: no corner at either end for the eye to catch as a vertical line, and none
       * of it left over the books.
       */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 hidden [--finance-copy-end:29rem] xl:block @min-[120rem]:[--finance-copy-end:33.5rem]"
        style={{
          background: `linear-gradient(to right,
            color-mix(in oklab, var(--finance-wall) var(--finance-veil-edge), transparent) 0,
            color-mix(in oklab, var(--finance-wall) var(--finance-veil-copy), transparent) var(--finance-copy-end),
            color-mix(in oklab, var(--finance-wall) calc(var(--finance-veil-copy) * 0.9), transparent) calc(var(--finance-copy-end) + 1.6rem),
            color-mix(in oklab, var(--finance-wall) calc(var(--finance-veil-copy) * 0.65), transparent) calc(var(--finance-copy-end) + 3.2rem),
            color-mix(in oklab, var(--finance-wall) calc(var(--finance-veil-copy) * 0.35), transparent) calc(var(--finance-copy-end) + 4.8rem),
            color-mix(in oklab, var(--finance-wall) calc(var(--finance-veil-copy) * 0.1), transparent) calc(var(--finance-copy-end) + 6.4rem),
            transparent calc(var(--finance-copy-end) + 8rem))`,
        }}
      />

      {/*
       * ─── What Finance is for ──────────────────────────────────────────────────────
       *
       * One band divided by hairlines, not four cards: these describe the feature, and
       * nothing here can be pressed.
       */}
      <div className={cn("relative px-5 sm:px-10", light && "xl:flex-1")}>
        {light ? (
          /*
           * Daylight: the benefits' own veil, anchored to them rather than to the desk, so it
           * is thickest where their text is and nowhere else. It begins 7rem above their rule
           * and reaches only a third there, two thirds at their titles, and 80% just as the
           * descriptions begin, which with the photograph thinning below the desk's edge holds
           * every description above 4.8:1 from 1280 to 2560 (measured on the real plate);
           * only below the text does it close to the clean wall at the page's foot. The
           * wrapper grows to the foot of the section on xl so the veil can reach it.
           */
          <div
            aria-hidden="true"
            className="absolute inset-x-0 -top-28 -bottom-16 -z-10 hidden xl:block"
            style={{
              background: `linear-gradient(to bottom,
                transparent 0,
                color-mix(in oklab, var(--finance-wall) 10%, transparent) 3.5rem,
                color-mix(in oklab, var(--finance-wall) 32%, transparent) 7rem,
                color-mix(in oklab, var(--finance-wall) 52%, transparent) 9rem,
                color-mix(in oklab, var(--finance-wall) 68%, transparent) 11.5rem,
                color-mix(in oklab, var(--finance-wall) 80%, transparent) 13.5rem,
                color-mix(in oklab, var(--finance-wall) 84%, transparent) 16.5rem,
                var(--finance-wall) 100%)`,
            }}
          />
        ) : null}
        <h2 className="sr-only">What Finance will do</h2>
        <ul className="border-line grid grid-cols-1 border-t sm:grid-cols-2 xl:grid-cols-4">
          {BENEFITS.map(({ icon: Icon, title, body }, index) => (
            <li
              key={title}
              className={cn(
                "border-line py-7 sm:px-7 xl:py-8",
                index > 0 && "border-t sm:border-t-0",
                index >= 2 && "sm:border-t xl:border-t-0",
                index % 2 === 1 ? "sm:border-l" : "sm:pl-0",
                index === 2 && "xl:border-l xl:pl-7",
              )}
            >
              {/* In ink, not emerald: the accent is rationed, and this screen already spends it on the heading and the action. */}
              <Icon
                className="text-text size-6"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <h3 className="text-text mt-4 text-[1.0625rem] font-semibold">
                {title}
              </h3>
              <p className="text-muted mt-1.5 max-w-[17rem] text-small leading-[1.55]">
                {body}
              </p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
