import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { KB_SNAPSHOT } from "../lib/support/kb-snapshot.ts";
import { articleAnswer } from "../lib/support/answer.ts";
import { isSafeAppPath, messageParts } from "../lib/support/inline-code.ts";

/*
 * SUP-UI-002: Sophia's reply used to show "`/app/accounts/new`" with literal backticks, because
 * the approved article text (KB-001) writes the path as inline code and SophiaMessages printed
 * the text as is. The renderer now links safe in-app paths and drops the backticks elsewhere.
 */
const links = (text: string) => messageParts(text).filter((p) => p.kind === "link").map((p) => (p as { href: string }).href);
const plain = (text: string) => messageParts(text).map((p) => (p.kind === "text" ? p.text : p.href)).join("");

describe("SUP-UI-002 Sophia inline code in messages", () => {
  it("KB-001's account text renders a link to /app/accounts/new and no backticks", () => {
    const article = (KB_SNAPSHOT.articles as unknown as { id: string; title: string; body: string }[]).find((a) => a.id === "kb-001-add-a-trading-account")!;
    assert.match(article.body, /`\/app\/accounts\/new`/, "the KB text carries the backticks (the cause)");
    const reply = articleAnswer(article.body);
    assert.deepEqual(links(reply), ["/app/accounts/new"]);
    assert.doesNotMatch(plain(reply), /`/);
    assert.match(plain(reply), /Add an account at \/app\/accounts\/new \(Accounts in the menu\)\./);
  });

  it("every inline /app path in the approved articles becomes a link", () => {
    for (const a of KB_SNAPSHOT.articles as unknown as { body: string }[]) {
      for (const m of a.body.matchAll(/`(\/app[^`\n]*)`/g)) {
        assert.equal(isSafeAppPath(m[1]!), true, m[1]);
        assert.ok(links(a.body).includes(m[1]!), m[1]);
      }
      assert.doesNotMatch(plain(a.body), /`/);
    }
  });

  for (const unsafe of ["https://evil.example/app", "//evil.com", "/app/../x", "/app/x/../../y", "javascript:alert(1)", "/api/x", "/app/x?y=1", "/app/x#top", "/app\\x", "/app/a b", "/appx", "/app//x", "app/x", "/"]) {
    it(`${JSON.stringify(unsafe)} is not a link and loses its backticks`, () => {
      const text = `See \`${unsafe}\` now`;
      assert.deepEqual(links(text), []);
      assert.equal(plain(text), `See ${unsafe} now`);
    });
  }

  it("safe shapes: /app, nested paths and a trailing slash", () => {
    assert.deepEqual(links("`/app` and `/app/trades/import` and `/app/settings/`"), ["/app", "/app/trades/import", "/app/settings/"]);
  });

  it("other code spans keep their words without backticks; unmatched backticks are left as typed", () => {
    assert.equal(plain("Press `Save trade`."), "Press Save trade.");
    assert.equal(plain("one ` stray"), "one ` stray");
    assert.equal(plain("a `` b"), "a `` b");
  });

  it("text is never turned into HTML: markup in a span stays text", () => {
    const parts = messageParts("`<script>alert(1)</script>` and `/app/x`");
    assert.deepEqual(parts, [{ kind: "text", text: "<script>alert(1)</script> and " }, { kind: "link", href: "/app/x" }]);
  });

  it("SophiaMessages renders traders verbatim and Sophia/team through the link renderer", () => {
    const source = readFileSync("components/app/support/SophiaMessages.tsx", "utf8");
    assert.match(source, /m\.from === "trader" \? m\.text : <MessageText text=\{m\.text\} \/>/);
    /* s-link lives in the public site's stylesheet, which /app never loads: the path looked like plain text. */
    assert.match(source, /<Link key=\{i\} className="text-text underline underline-offset-4 break-words" href=\{part\.href\}>/);
    assert.doesNotMatch(source, /s-link/);
    assert.doesNotMatch(source, /dangerouslySetInnerHTML/);
    assert.match(readFileSync("components/app/support/SophiaPopup.tsx", "utf8"), /<SophiaMessages /);
  });
});

describe("Sophia never mentions help articles or sources (King)", () => {
  it("her instructions forbid it, the reply has no source line, and the page intro doesn't mention articles", async () => {
    const { SOPHIA_SYSTEM_PROMPT } = await import("../lib/support/prompt.ts");
    assert.match(SOPHIA_SYSTEM_PROMPT, /Never mention help articles, sources, documents or where the answer came from/);
    const copy = await import("../lib/support/copy.ts");
    assert.equal((copy as Record<string, unknown>).SOPHIA_SOURCE_PREFIX, undefined);
    assert.doesNotMatch(copy.SOPHIA_INTRO, /article/i);
    assert.equal(articleAnswer("  Open Accounts, then Add account.  "), "Open Accounts, then Add account.");
  });
});
