# Vertsai — permanent responsive layout directive

Scope: every Vertsai page and every UI change in the signed-in app (`app/app/**`, `components/**`), whoever
makes it. It adds to, and never overrides or weakens, the other project instructions (CLAUDE.md → AGENTS.md)
or the Coach directive (`vertsai-coach-engineering.md`, whose design freeze still governs Coach). Set by the
product owner on 2026-10-09 after pages that looked right on a laptop stretched or spread out on large monitors.

## The requirement

Large screens are not optional polish. A page, or a change to one, is not done until it has been checked at
**desktop, large desktop and ultrawide, tablet and mobile**, and composes well at each:

| Class | Viewport widths to check (CSS px) |
|---|---|
| Laptop / desktop | 1440, 1728 |
| Large desktop | 1920, 2560 |
| Ultrawide | 3440 |
| Tablet | 768–1024 |
| Mobile | 390 |

If a width genuinely cannot be checked, say so in the report — never imply it was. A Chrome window cannot be
made wider than its display; render the page in a same-origin iframe of the exact width instead (it is a real
viewport for media queries and `vw`). Host the harness on a static file (e.g. `/brand/*.png`), not a Next page,
or dev-server hot reloads will wipe it.

## Composition rules

**Calendar, Finance and Trades together are the large-screen reference** (as in the Screen Review directive,
`vertsai-screen-review.md`, which this follows and never replaces). Study how they handle content width, spacing,
alignment, proportions and grouping, and compare every page against all three at the same width. Consistent
composition, not identical pages: preserve each page's own design rather than copying another's layout.

**Wider is not better.** Never stretch content just because the screen has room. A page is only as wide as
its content composes well; related cards, charts, statistics, labels and controls stay visually grouped.

1. **Use the shared frames in `components/layout/AppPage.tsx`; never invent a page-level max-width.**
   - `AppPage` — workspaces that fill (Trades, Calendar, Finance, Insights, Home, Accounts, Account
     detail, Coach, Settings). It grows the gutter from 1728px and caps content at 2560px, centred.
   - Settings sits in `AppPage` like the references, its heading where theirs is. Its sections group
     inside it rather than stretching: stacked before xl, two groups (what can be set now, what is
     still to come) from xl, one column per section from `min-[2200px]`; each control sits directly
     under its label.
   - The Accounts list sits in `AppPage` like Trades. It can, because `AccountsWorkspace`'s
     `GRID_TEMPLATE` shares extra width across every column (`minmax()` tracks keeping the old
     widths as minimums) rather than handing it all to the name; the two belong together, so never
     revert one without the other, or a name stands a screen-width from its figures.
   - Focused forms keep a narrow form measure but are not centred: they sit in `AppPage` and start at
     the frame's left edge, so their heading lines up with Trades, Calendar and Finance. Add/edit trade
     do this (`AppPage` > `max-w-3xl` column, no `mx-auto`); add/edit account still centre theirs
     until they are moved the same way.
   - Playbook's `SECTION_WIDTH` (120rem, centred) is its own documented cap.
   A new page picks one of these. A different frame needs a stated reason in a comment beside it.
2. **The page's loading screen uses the same frame as the page**, so nothing moves or widens when it arrives.
3. **Centred, balanced composition.** Content groups sit together with equal gutters; no page floats a
   laptop-sized island in the middle of a 2560px canvas, and no related items (a label and its control, a name
   and its action) end up a screen-width apart.
4. **Grids distribute, they do not hand all extra width to one column.** Use `fr` tracks with `minmax()`
   minimums (keep the existing minimums so narrow screens are unchanged) rather than one `1fr` beside fixed
   widths.
5. **Nothing stretches without limit.** Charts, cards, prose and form controls keep sensible proportions:
   prose stays within a reading measure (`max-w-prose`/`60ch`-ish), controls within `max-w-xl`–`2xl`, charts
   grow in height as they grow in width (see Calendar/Account detail) or stop growing.
6. **Use existing tokens and breakpoints** (Tailwind `sm/md/lg/xl/2xl`, the `min-[2200px]` large-screen step
   already used by Account detail, Home and Settings). No one-off breakpoints without a reason. Tailwind
   emits `min-[2200px]:` before `xl:`/`2xl:`, so when both set the same property, stack the step on the
   breakpoint it overrides (`xl:min-[2200px]:grid-cols-3`, as Home does with `lg:`).
7. **No horizontal page overflow at any width.** Wide tables scroll inside their own `overflow-x-auto`
   container, never the page. Navigation (rail ≥ lg, mobile nav below) must stay intact.
8. **Intentional exceptions stay exceptions:** the Coach multi-panel workspace, full-bleed first-run heroes
   (Accounts, Development, Insights, Finance first runs), and the focused forms above.
9. **Layout fixes are not redesigns.** Keep typography, colours, components, navigation and branding. Fix the
   frame, distribution and proportions; do not restyle.

## Verification for any page/UI change

- Measure in Chrome at the widths above: heading position, content block width and both gutters, and
  `document.documentElement.scrollWidth <= innerWidth`.
- Look at screenshots at 1440, 1920, 2560 and 3440, plus 768 and 390. Compare against Trades at the same width.
- Update source-shape tests that assert the frame (e.g. `tests/accounts-loading-state.test.ts`) together with it.
- Report which widths were verified and which could not be.
