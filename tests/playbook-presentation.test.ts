import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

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
const preview = read("components/app/SetupScreenshotPreview.tsx");

const card = page.slice(page.indexOf("function SetupCard("), page.indexOf("function Metrics("));

describe("the Playbook header", () => {
  it("has no Active or Inactive filter and no setup counter", () => {
    assert.doesNotMatch(page, /aria-label="Setup status"/);
    assert.doesNotMatch(page, /STATUSES|params\.status|query\.set\("status"/);
    assert.doesNotMatch(page, /setups\.length\}\s*\{?setups|"setups"|\bsetups<|aria-live/);
  });

  it("puts the filters on the left and sort with the view switch on the right", () => {
    const start = page.indexOf('aria-label="Filter setups"');
    const toolbar = page.slice(start, page.indexOf("library ──", start));
    assert.ok(toolbar.indexOf('label="Market"') < toolbar.indexOf('label="Sort"'));
    assert.match(page, /xl:flex-row xl:items-center xl:justify-between/);
  });

  it("labels only inactive setups, on cards and rows alike, never every row Active", () => {
    const row = page.slice(page.indexOf("function SetupRow("));
    assert.doesNotMatch(row, /"Active"/);
    assert.match(row, /\{inactive \? <Chip tone="status" className="shrink-0">Inactive<\/Chip> : null\}/);
  });

  it("keeps marking a setup inactive, and says so on its card", () => {
    assert.match(card, /<Chip tone="status" className="shrink-0">Inactive<\/Chip>/);
    assert.match(card, /statusAction=\{setSetupStatusAction\}/);
  });
});

describe("the card grid", () => {
  it("is one card a row on a phone and four from a tablet up, never more", () => {
    assert.match(page, /grid grid-cols-1 gap-4 md:grid-cols-4/);
    assert.doesNotMatch(page, /grid-cols-[5-9]/);
  });

  it("opens the setup from the whole card, with no separate View button", () => {
    assert.doesNotMatch(card, />\s*View\s*</);
    assert.match(card, /after:absolute after:inset-0/);
    assert.match(card, /focus-visible:after:outline-2/, "the card shows keyboard focus as a whole");
  });

  it("keeps the star and the menu above the card's link, so pressing them opens nothing", () => {
    assert.match(card, /absolute top-2 right-2 z-\[2\]/);
    assert.match(card, /<FavoriteButton/);
    assert.match(card, /<SetupActionsMenu[^>]*overlay/);
  });

  it("puts spare height after the tags, before the figures", () => {
    const tags = card.indexOf("<SetupTags");
    const spacer = card.indexOf('className="min-h-5 flex-1"');
    const figures = card.indexOf("<Metrics");
    assert.ok(tags < spacer && spacer < figures);
  });
});

describe("a long setup type", () => {
  it("is a plain 20-character text input with a count, not a dropdown", () => {
    const field = form.slice(form.indexOf('id="setupType"'), form.indexOf('id="market"'));
    assert.match(field, /<input\s+id="setupType"/);
    assert.match(field, /maxLength=\{MAX_SETUP_TYPE\}/);
    assert.doesNotMatch(field, /ComboInput|datalist|list=|ChevronDown|SelectShell/);
    assert.match(form, /count=\{`\$\{setupTypeLength\}\/\$\{MAX_SETUP_TYPE\}`\}/);
  });

  it("keeps the description to one line under the name, pointing the detail to Personal notes", () => {
    const field = form.slice(form.indexOf('id="description"'), form.indexOf('id="market"'));
    assert.match(field, /<input\s+id="description"/);
    assert.match(field, /maxLength=\{MAX_SETUP_DESCRIPTION\}/);
    assert.match(field, /Briefly describe the setup\. Add detailed observations to Personal notes\./);
    assert.ok(form.indexOf('id="setupType"') < form.indexOf('id="description"'));
    assert.ok(form.indexOf('id="description"') < form.indexOf('id="market"'));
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

  it("stays compact on a card when an older one is longer, with its full text kept", () => {
    assert.match(parts, /capped \? "max-w-\[min\(100%,10\.5rem\)\]"/);
    assert.match(parts, /<Chip key=\{tag\} capped title=/);
  });

  it("is shown whole on the setup's page", () => {
    assert.match(detail, /details\.setupType \? <Chip wrap>/);
  });
});

describe("the screenshot preview", () => {
  it("opens a modal dialog from the screenshot and loads the original through the setup's own action", () => {
    assert.match(detail, /<SetupScreenshotPreview[^>]*signOriginal=\{signExampleAction\}/);
    assert.match(preview, /dialog\.current\?\.showModal\(\)/);
    assert.match(preview, /aria-haspopup="dialog"/);
  });

  it("closes from its Close button and the backdrop, and Escape through the native dialog", () => {
    assert.match(preview, /onClick=\{\(\) => dialog\.current\?\.close\(\)\}/);
    assert.match(preview, /event\.target === event\.currentTarget\) event\.currentTarget\.close\(\)/);
    assert.match(preview, /<dialog/);
  });

  it("returns focus to the screenshot that opened it", () => {
    assert.match(preview, /opener\.current = source/);
    assert.match(preview, /onClose=\{\(\) => \{[\s\S]*opener\.current\?\.focus/);
  });

  it("shows the whole image, never cropped", () => {
    const image = preview.slice(preview.indexOf("<img"), preview.indexOf("/>", preview.indexOf("<img")));
    assert.match(image, /object-contain/);
    assert.match(image, /width=\{current\.width\}/);
    assert.doesNotMatch(image, /object-cover/);
  });
});
