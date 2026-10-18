/*
 * The signed-in app's transition rules, drawn once by the app shell (app/app/layout.tsx), so they
 * are in the server's HTML from the first paint. Kept here rather than in app/globals.css, whose
 * bytes a storage checkpoint pins (tests/fixtures/checkpoint-storage-successor-hashes.json).
 *
 * - An empty-screen example already watched this visit (components/app/FirstRunMotion): every
 *   animation inside it lands on its last frame at once. The same end a full play reaches,
 *   without the play.
 * - Populated sections already entered in this browser tab: only their marked entrance
 *   animations land on the last frame immediately. Menus and state-change motion still play.
 * - components/app/LinkPendingIcon: the spinner takes the icon's place only after 120ms, so a
 *   page that comes back at once never flashes it.
 */
const RULES = `
[data-first-run][data-played] *,
[data-first-run][data-played] *::before,
[data-first-run][data-played] *::after { animation-delay: 0s !important; animation-duration: 0s !important; }
[data-entered] .hd-in,
[data-entered] .il-in,
[data-entered] .pb-draw,
[data-entered] .fn-fill,
[data-entered] .fn-grow,
[data-entered] .motion-entry { animation-delay: 0s !important; animation-duration: 0s !important; }
.link-pending-show { opacity: 0; animation: link-pending-show 0ms linear 120ms forwards; }
.link-pending-hide { animation: link-pending-hide 0ms linear 120ms forwards; }
@keyframes link-pending-show { to { opacity: 1; } }
@keyframes link-pending-hide { to { opacity: 0; } }
`;

export function TransitionStyles() {
  return <style>{RULES}</style>;
}
