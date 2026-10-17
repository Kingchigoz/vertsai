import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { CONTACT_EMAIL } from "../lib/contact.ts";

/** The page's visible text: JSX entities decoded, <Mail /> as the address, tags and wrapping removed. */
function pageText(path: string): string {
  return readFileSync(path, "utf8")
    .replace(/<Mail \/>/g, CONTACT_EMAIL)
    .replace(/\{" "\}/g, " ")
    .replace(/&apos;/g, "'")
    .replace(/&ldquo;/g, "\u201c")
    .replace(/&rdquo;/g, "\u201d")
    .replace(/<\/?(P|b|>|<\/)>/g, " ")
    .replace(/<Link [^>]*>([^<]*)<\/Link>/g, "$1")
    .replace(/\s+/g, " ");
}

const terms = pageText("app/(marketing)/terms/page.tsx");
const privacy = pageText("app/(marketing)/privacy/page.tsx");

describe("CR-011 Terms (Victoria's final text)", () => {
  it("s.3, s.9 and s.12 read exactly as approved; the old email-only sentences are gone", () => {
    assert.ok(terms.includes(`Tell us straight away through support in the app if you think someone else has used your account. If you can't sign in, email ${CONTACT_EMAIL}.`));
    assert.ok(terms.includes("You can stop using Vertsai and ask us to delete your account at any time by contacting support in the app."));
    assert.ok(terms.includes(`Questions about these terms: contact support in the app. If you can't sign in or don't have an account, email ${CONTACT_EMAIL}. See also our Privacy Policy.`));
    assert.ok(!terms.includes(`Tell us at ${CONTACT_EMAIL}`));
    assert.ok(!terms.includes(`by emailing ${CONTACT_EMAIL}`));
    assert.ok(!terms.includes(`Questions about these terms: ${CONTACT_EMAIL}.`));
  });
  it("the Last updated date is a marked placeholder", () => {
    assert.match(terms, /CR-011 PLACEHOLDER/);
    assert.match(terms, /updated="\[LAST UPDATED: DATE PLACEHOLDER\]"/);
  });
});

describe("CR-012 Privacy (Victoria's final text)", () => {
  const exact = [
    `Ask us through support in the app. Because you're signed in, we know the request comes from you. If you can't sign in, email ${CONTACT_EMAIL} from the address you sign in with, so we can confirm it's you.`,
    "Messages you send us. When you contact support in the app, or email us because you can't sign in, we keep the conversation so we can help, as described under Support conversations.",
    `If you believe someone under 18 has an account, tell us through support in the app, or email ${CONTACT_EMAIL} if you don't have an account, and we will delete it.`,
    "Deleted information may remain in our backups for up to 35 days until those backups expire. We use backups only to restore the service, and if we ever restore from one, we delete again anything that had already been deleted. We keep a short record that the deletion happened, with no other details, for up to 42 days so we can reapply it if we ever restore a backup.",
    "We may keep a record longer, even after your account is deleted, if the law requires it, or if we need it to handle a chargeback, a refund dispute or suspected fraud. We keep only what that requires and delete it once it's no longer needed.",
    "When you contact support in the app, we keep your messages, the details of your issue and anything you share with us so we can help. When our AI support assistant replies to you, its replies are generated using Google's Gemini service through Firebase, which processes your support messages for that purpose. We store support conversations in Google's Cloud Firestore in the United States. This information may also be processed in other countries outside Canada, and while it is outside Canada it may be subject to the laws of those countries, including access by their courts, law enforcement and national security authorities. An issue is resolved when we close it, either because it's fixed or because we haven't heard from you for 14 days after our last reply. Support conversations and issue records are deleted automatically about 30 days after the issue is resolved. If an issue is reopened, it's kept until it's resolved again. You can ask us to delete your support conversations sooner by contacting support in the app, and they're also deleted when your account is deleted. Deleted information may remain in our backups for up to 35 days until those backups expire. We use backups only to restore the service, and if we ever restore from one, we delete again anything that had already been deleted. We may keep a record longer, even after your account is deleted, if the law requires it, or if we need it to handle a chargeback, a refund dispute or suspected fraud. We keep only what that requires and delete it once it's no longer needed.",
    `Our Privacy Officer is responsible for how Vertsai handles your information. For questions, requests or complaints about your information, contact support in the app and ask for the Privacy Officer. If you can't sign in or don't have an account, email ${CONTACT_EMAIL} with \u201cPrivacy Officer\u201d in the subject. See also our Terms.`,
  ];
  it("every approved passage appears exactly", () => {
    for (const text of exact) assert.ok(privacy.includes(text), text.slice(0, 60));
  });
  it("the old sentences are gone", () => {
    for (const old of [
      `Email ${CONTACT_EMAIL} from the address you sign in with, so we know it is you.`,
      "If you email us, we keep the conversation so we can help.",
      "has an account, tell us and we will delete it.",
      `Questions, requests or complaints about your information: ${CONTACT_EMAIL}.`,
    ]) assert.ok(!privacy.includes(old), old);
  });
  it("Support conversations is its own section with the title as lead-in (not duplicated); dates are marked placeholders", () => {
    assert.match(privacy, /id: "support", title: "Support conversations", body: \( When you contact support/);
    assert.ok(!privacy.includes("Support conversations. When you contact"), "lead-in not duplicated in the body");
    assert.match(privacy, /CR-012 PLACEHOLDER/);
    assert.match(privacy, /updated="\[LAST UPDATED: DATE PLACEHOLDER\]"/);
  });
});
