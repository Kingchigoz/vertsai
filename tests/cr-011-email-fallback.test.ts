import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { createElement, type ComponentType } from "react";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

import * as contact from "../lib/contact.ts";
import * as copy from "../lib/support/copy.ts";

const read = (path: string) => readFileSync(path, "utf8");
const fallbackPath = "components/app/support/SupportEmailFallback.tsx";
const pages = [
  ["app/app/support/page.tsx", "<SophiaAskForm"],
  ["app/app/support/person/page.tsx", "<form action={talkToPersonAction}"],
  ["app/app/support/issues/[issueId]/page.tsx", "<form action={traderReplyAction}"],
];

// Use the same TypeScript-to-CommonJS approach as the existing component test loaders.
function renderFallback(): string {
  const exports: { SupportEmailFallback?: ComponentType } = {};
  const dependencies: Record<string, unknown> = {
    "react/jsx-runtime": jsx,
    "@/lib/contact": contact,
    "@/lib/support/copy": copy,
  };
  const code = ts.transpileModule(read(fallbackPath), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  runInNewContext(code, { exports, require(name: string) {
    assert.ok(Object.hasOwn(dependencies, name), `Unexpected fallback dependency: ${name}`);
    return dependencies[name];
  } }, { filename: fallbackPath });
  assert.ok(exports.SupportEmailFallback);
  return renderToStaticMarkup(createElement(exports.SupportEmailFallback));
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.(?:[cm]?[jt]sx?|mdx)$/.test(entry.name) ? [path] : [];
  });
}

describe("CR-011 support email fallback", () => {
  it("renders exactly Victoria's sentence as small plain text, with only the address linked", () => {
    const source = read(fallbackPath);
    assert.doesNotMatch(source, /["']use client["']/);
    assert.match(source, /import \{ CONTACT_EMAIL \} from "@\/lib\/contact"/);
    assert.doesNotMatch(source, /support@vertsai\.com/);
    const html = renderFallback();
    const text = html.replace(/<[^>]*>/g, "").replace(/&#x27;|&#39;|&apos;/g, "'");
    assert.equal(text, "If Sophia isn't working, email support@vertsai.com.");
    assert.match(html, /^<p class="text-faint text-\[0\.8125rem\]">[^<]*<a href="mailto:support@vertsai\.com" class="s-link">support@vertsai\.com<\/a>\.<\/p>$/);
    const links = [...html.matchAll(/<a\b[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)];
    assert.deepEqual(links.map((link) => [link[1], link[2]]), [["mailto:support@vertsai.com", "support@vertsai.com"]]);
  });

  for (const [page, form] of pages) {
    it(`${page} puts the fallback last, below the header and all in-app options`, () => {
      const source = read(page);
      assert.match(source, /import \{ SupportEmailFallback \} from "@\/components\/app\/support\/SupportEmailFallback"/);
      assert.equal((source.match(/<SupportEmailFallback\s*\/>/g) ?? []).length, 1);
      const position = source.indexOf("<SupportEmailFallback />");
      for (const preceding of ["<SophiaHeader", form, "</Card>"]) {
        assert.ok(source.includes(preceding), `${page}: missing ${preceding}`);
        assert.ok(position > source.lastIndexOf(preceding), `${page}: fallback must follow ${preceding}`);
      }
      assert.match(source.slice(position), /^<SupportEmailFallback \/>\s*<\/AppPage>/);
    });
  }

  it("keeps all email text out of the header and removes the old copy export", () => {
    assert.doesNotMatch(read("components/app/support/SophiaHeader.tsx"), /mailto|email/i);
    assert.ok(!Object.hasOwn(copy, "EMAIL_FALLBACK"));
  });

  it("Settings retains the same sentence and shared contact address link under Ask Sophia", () => {
    const source = read("app/app/settings/settings-screen.tsx");
    assert.match(source, /import \{ CONTACT_EMAIL \} from "@\/lib\/contact"/);
    assert.match(source, /\{ASK_SOPHIA\} <SophiaBadge \/>[\s\S]*?<p className="text-faint pb-3\.5 text-\[0\.8125rem\]">\s*If Sophia isn&apos;t working, email <a href=\{`mailto:\$\{CONTACT_EMAIL\}`\} className="s-link">\{CONTACT_EMAIL\}<\/a>\.\s*<\/p>/);
  });

  it("allows 'or email us' only in the exact approved Privacy policy phrase", () => {
    const phrase = "or email us because you can&apos;t sign in";
    const occurrences = ["app", "components", "lib"].flatMap(sourceFiles).flatMap((file) => {
      const source = read(file);
      return [...source.matchAll(/or email us/gi)].map((match) => ({ file, phrase: source.slice(match.index, match.index + phrase.length) }));
    });
    assert.deepEqual(occurrences, [{ file: "app/(marketing)/privacy/page.tsx", phrase }]);
  });

  it("SophiaPopup contains no mailto link when present in this working copy", (t) => {
    const popup = "components/app/support/SophiaPopup.tsx";
    if (!existsSync(popup)) return t.skip("SophiaPopup.tsx is absent from this working copy");
    assert.doesNotMatch(read(popup), /mailto/i);
  });
});
