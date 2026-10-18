import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { assertPlaybookActivation, assertViewerDismissal, assertViewerFocus, assertViewerFit } from "./helpers/trades-ux-behavior.ts";

/*
 * The Playbook's presentation, read from source. These components are .tsx and the suite
 * runs plain TypeScript, so what is checked here is the wiring the behaviour depends on;
 * the behaviour itself was verified in the browser.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const page = read("app/app/playbook/page.tsx");
const parts = read("components/app/PlaybookParts.tsx");
const form = read("components/app/SetupForm.tsx");
const detail = read("app/app/playbook/[setupId]/page.tsx");

const list = read("components/app/PlaybookList.tsx");
const view = read("components/app/SetupView.tsx");
const header = read("components/app/PlaybookChrome.tsx");

/* The Playbook redesign King approved on 2026-10-14 ("your edge, ranked"). */
describe("the Playbook header", () => {
  it("has no Active or Inactive filter and no setup counter", () => {
    assert.doesNotMatch(page + list, /aria-label="Setup status"/);
    assert.doesNotMatch(page + list, /STATUSES|params\.status|query\.set\("status"/);
    assert.doesNotMatch(page, /aria-live/);
  });

  it("names the page plainly, with no eyebrow label and no coloured word", () => {
    assert.match(header, />Playbook<\/h1>/);
    assert.match(header, /Your setups, ranked by what they have made\./);
    assert.doesNotMatch(header, /SectionLabel|text-accent/);
  });

  it("puts search and the filters first, and the order with the view switch at the end", () => {
    const toolbar = list.slice(list.indexOf('aria-label="Search setups"'), list.indexOf('aria-label="Ranked setups"'));
    assert.ok(toolbar.indexOf('label="Market"') < toolbar.indexOf('label="Order"'));
    assert.ok(toolbar.indexOf('label="Order"') < toolbar.indexOf('aria-label="View"'));
    assert.match(toolbar, /sm:ml-auto/);
  });

  it("keeps the view in the address, so a reload or Back lands on it", () => {
    assert.match(list, /history\.replaceState\(history\.state, "", next\)/);
    assert.match(page, /initial=\{readPlaybookView\(params\)\}/);
  });
});

describe("the ranking", () => {
  it("ranks traded setups, then lists those not traded yet, then folds the inactive ones away", () => {
    assert.ok(list.indexOf('aria-label="Ranked setups"') < list.indexOf('id="pb-untraded"'));
    assert.ok(list.indexOf('id="pb-untraded"') < list.indexOf("inactive setup"));
    assert.match(list, /\{showInactive \? "Hide" : "Show"\} \{inactive\.length\} inactive setup/);
  });

  it("labels only inactive setups, never every row Active", () => {
    assert.doesNotMatch(list, /"Active"/);
    assert.match(list, />Inactive<\/span>/);
  });

  it("keeps marking a setup inactive through the same action", () => {
    assert.match(page, /statusAction=\{setSetupStatusAction\}/);
    assert.match(list, /name="status" value=\{s\.inactive \? "active" : "archived"\}/);
  });

  it("shows every figure from the Playbook's own read, never a new calculation", () => {
    assert.match(page, /const figures = figuresFor\(read\);/);
    assert.match(page, /netText: figures\.netPnl/);
    assert.match(page, /winText: figures\.winRate/);
  });

  it("draws each setup's own result curve beside its figure, scaled to itself (no shared zero-line bars)", () => {
    assert.match(list, /<RowCurve points=\{s\.curve\}/);
    assert.doesNotMatch(list, /pb-bar|maxFor/);
  });

  it("keeps the star and the menu as their own controls on every row and card", () => {
    assert.match(list, /<form action=\{favoriteAction\}>/);
    assert.match(list, /aria-haspopup="menu"/);
  });

  it("refuses deleting a setup with trades filed under it, and offers Mark inactive", () => {
    const dialog = list.slice(list.indexOf("export function DeleteDialog("));
    assert.match(dialog, /const refused = trades === null \|\| trades > 0;/);
    assert.match(dialog, /This setup has trades filed under it/);
    assert.match(dialog, /<input type="hidden" name="status" value="archived" \/>/);
  });

  it("remembers List or Cards on this browser only, falling back to the list", () => {
    assert.match(list, /createSavedView<"list" \| "cards">\(\{ key: "pb-view", values: \["list", "cards"\], fallback: "list" \}\)/);
    assert.match(list, /useSyncExternalStore\(viewStore\.subscribe, viewStore\.getSnapshot, viewStore\.getServerSnapshot\)/);
  });
});

describe("a long setup type", () => {
  it("is a 20-character text input with a count, suggesting the trader's own types", () => {
    const field = form.slice(form.indexOf('id="setupType"'), form.indexOf('id="tradingStyle"'));
    assert.match(field, /<input\s+id="setupType"/);
    assert.match(field, /maxLength=\{MAX_SETUP_TYPE\}/);
    assert.match(field, /counter=\{\[type\.trim\(\)\.length,\s*MAX_SETUP_TYPE\]\}/);
    assert.match(field, /<datalist id="pb-types">/);
  });

  it("keeps the description to one line, pointing the detail to notes", () => {
    const field = form.slice(form.indexOf('id="description"'), form.indexOf('id="rules"'));
    assert.match(field, /<input\s+id="description"/);
    assert.match(field, /One line; the detail goes in notes\./);
  });

  it("caps each condition tag at 20 characters where it is typed", () => {
    const tagInput = form.slice(form.indexOf("function TagInput("));
    assert.match(tagInput, /maxLength=\{MAX_SETUP_TAG\}/);
    assert.match(tagInput, /\.slice\(0, MAX_SETUP_TAG\)/);
  });

  it("keeps a tag count with the tag before it, so '+N' never starts a line alone", () => {
    const tags = parts.slice(parts.indexOf("export function SetupTags("));
    const group = tags.slice(tags.indexOf('<span className="flex max-w-full min-w-0 gap-1.5">'));
    assert.match(group, /^<span className="flex max-w-full min-w-0 gap-1\.5">\s*\{chip\(last\)\}\s*\{more > 0 \?/);
  });

  it("is shown whole on the setup's page", () => {
    assert.match(detail, /\["Setup type", details\.setupType\]/);
    assert.match(view, /<dd className="text-text text-small \[overflow-wrap:anywhere\]">\{value\}<\/dd>/);
  });
});

describe("the setup form", () => {
  it("keeps every rule's stored id, so rewording a rule keeps it the same rule", () => {
    assert.match(form, /<input\s+type="hidden"\s+name=\{`rule\.\$\{section\}\.id`\}\s+value=\{r\.id\}\s*\/>/);
    assert.match(form, /name=\{`rule\.\$\{section\}\.text`\}/);
  });

  it("moves a rule only within its own part (King, 2026-10-14)", () => {
    assert.match(form, /all\[j\]!\.section !== all\[i\]!\.section/);
  });

  it("sends the revision, and offers a reload when a newer version exists", () => {
    assert.match(form, /<input\s+type="hidden"\s+name="revision"\s+value=\{setup\.revision\}\s*\/>/);
    assert.match(form, /state\.conflict \?/);
  });

  it("uploads a screenshot chosen while creating once the setup exists, with a retry", () => {
    assert.match(form, /finishNewSetup\(\s*setupId,\s*file/);
    assert.match(form, /createFormIntent\(savedId\) === "retry-screenshot"/);
    assert.match(form, /Retry screenshot upload/);
  });

  it("asks before leaving with changes", () => {
    assert.match(form, /Leave without saving\?/);
    assert.match(form, /addEventListener\("beforeunload", warn\)/);
  });
});

describe("the screenshot preview", () => {
  it("opens a modal dialog from the screenshot and loads the original through the setup's own action", async () => {
    assert.match(detail, /signOriginal=\{signExampleAction\}/);
    assert.match(view, /<SetupScreenshotPreview setupId=\{s\.id\} setupName=\{s\.name\} shots=\{s\.shots\} signOriginal=\{actions\.signOriginal\} \/>/);
    await assertPlaybookActivation();
  });

  it("closes from its Close button and the backdrop, and Escape through the native dialog", () => {
    assertViewerDismissal();
  });

  it("returns focus to the screenshot that opened it", () => {
    assertViewerFocus();
  });

  it("shows the whole image, never cropped", () => {
    assertViewerFit();
  });
});
