import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * SUP-UI-002: the Ask Sophia button shows Sophia's face and opens a compact chat instead of
 * navigating. These are source-shape checks: the behaviour they pin is that the popup reuses the
 * existing form and service, never redirects, and adds no paid-access check.
 */
const read = (path: string) => readFileSync(path, "utf8");
const button = read("components/app/support/AskSophiaButton.tsx");
const popup = read("components/app/support/SophiaPopup.tsx");
const form = read("components/app/support/SophiaAskForm.tsx");
const actions = read("app/app/support/actions.ts");

describe("SUP-UI-002 Ask Sophia popup", () => {
  it("the button is a real button with Sophia's photo, not a link to /app/support", () => {
    assert.doesNotMatch(button, /href=|next\/link|LifeBuoy/);
    assert.match(button, /<button\b[^>]*\n?[^>]*type="button"/);
    assert.match(button, /src="\/brand\/team-sophia\.webp"/);
    assert.match(button, /alt=""/);
    assert.match(button, /\{ASK_SOPHIA\}/, "accessible name stays Ask Sophia");
    assert.doesNotMatch(button, /next\/image/);
    assert.match(button, /aria-expanded=/);
    assert.match(button, /aria-controls="sophia-popup"/);
    assert.match(read("app/app/layout.tsx"), /<AskSophiaButton \/>/);
  });

  it("on phones the button is Sophia's face alone in the corner, so it never covers a trade card", () => {
    /* It used to be the full pill lifted 80px (bottom-20) and covered the third card's P&L at 390px. */
    assert.doesNotMatch(button, /bottom-20/);
    assert.match(button, /fixed right-4 bottom-4 /);
    assert.match(button, / size-12 /);
    assert.match(button, /lg:bottom-6/);
    assert.match(button, /<span className="sr-only lg:not-sr-only">\{ASK_SOPHIA\}<\/span>/, "label hidden visually below lg, still the accessible name");
    assert.doesNotMatch(popup, /sm:bottom-\[8\.5rem\]/, "the tablet popup sits just above the lowered button");
  });

  it("the popup is a labelled non-modal dialog with Minimize, Close, Esc and a send button", () => {
    assert.match(popup, /role="dialog"/);
    assert.match(popup, /aria-modal="false"/);
    assert.match(popup, /aria-labelledby="sophia-popup-title"/);
    assert.match(popup, /aria-label="Minimize chat"/);
    assert.match(popup, /aria-label="Close chat"/);
    assert.match(popup, /event\.key === "Escape"/);
    assert.match(form, /aria-label="Send"/);
    assert.match(popup, /SOPHIA_POPUP_GREETING/);
    assert.match(popup, /<SophiaBadge \/>/);
    assert.match(popup, /TALK_TO_PERSON/);
    assert.match(popup, /Open your issue/);
    assert.match(popup, /SOPHIA_DAILY_LIMIT_REACHED/);
    assert.match(popup, /SOPHIA_HANDOFF_OFFER/);
  });

  it("the popup offers no email contact: Talk to a person is its only escalation (King, as CR-011)", () => {
    assert.doesNotMatch(popup, /mailto/i);
    assert.doesNotMatch(popup, /email us/i);
    assert.doesNotMatch(popup, /EMAIL_FALLBACK|CONTACT_EMAIL|@\/lib\/contact/);
    assert.match(popup, /\{TALK_TO_PERSON\}/);
    assert.match(popup, /href=\{person\}/);
  });

  it("the popup sends only through SophiaAskForm and never mints a token or calls the ask action itself", () => {
    assert.match(popup, /<SophiaAskForm variant="popup"/);
    for (const file of [button, popup]) {
      assert.doesNotMatch(file, /askSophiaAction|getLimitedUseToken|app-check|appCheckToken/);
    }
    assert.match(popup, /sophiaChatAction/);
    assert.match(form, /name="surface" value="popup"/);
  });

  it("only the popup surface skips the redirect; the page path redirects exactly as before", () => {
    const ask = actions.slice(actions.indexOf("export async function askSophiaAction"), actions.indexOf("export async function sophiaChatAction"));
    assert.match(ask, /formData\.get\("surface"\) === "popup"\) return \{ chatId: result\.chatId, issueId: result\.issueId, limited: result\.limited, issueLimit: false \}/);
    assert.equal(ask.match(/await askSophia\(/g)?.length, 1, "one call to the same service");
    assert.match(ask, /redirect\(`\/app\/support\/issues\/\$\{encodeURIComponent\(result\.issueId\)\}`\)/);
    assert.match(ask, /redirect\(`\/app\/support\$\{params\.size \? `\?\$\{params\}` : ""\}`\)/);
    assert.ok(ask.indexOf('"popup"') < ask.indexOf("redirect("), "the popup return comes before every redirect");
  });

  it("sophiaChatAction is read-only, takes no uid, and stays free of paid-access checks", () => {
    const read1 = actions.slice(actions.indexOf("export async function sophiaChatAction"), actions.indexOf("export async function endChatAction"));
    assert.match(read1, /sophiaChatAction\(chatId: string\)/);
    assert.match(read1, /requireTrader\(\)/);
    assert.match(read1, /traderChatView\(supportContext\(\), trader\.uid, chatId\)/);
    assert.match(read1, /SupportNotFound\) return null/);
    assert.doesNotMatch(read1, /askSophia\(|revalidatePath|endChat|talkToPerson/);
    assert.doesNotMatch(actions + popup + button, /requirePaidAccess|hasPaidAccess|PaidAccessGate|billing/i);
  });

  it("the button stays outside the paid-access gate in the shell", () => {
    const layout = read("app/app/layout.tsx");
    const gate = layout.slice(layout.indexOf("<PaidAccessGate"), layout.indexOf("</PaidAccessGate>"));
    assert.doesNotMatch(gate, /AskSophiaButton/);
  });

  it("styles stay on tokens and respect reduced motion (no animation)", () => {
    assert.doesNotMatch(popup + button, /animate-|transition-all|#[0-9a-fA-F]{3,6}\b/);
  });
});
