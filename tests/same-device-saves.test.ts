import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Preserve offsets while hiding comments and literals: a quoted/commented call is not evidence.
function codeOnly(source: string): string {
  return source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/gu,
    (literal) => literal.replace(/[^\n]/gu, " "),
  );
}

// Match delimiters rather than slicing at the next declaration or the first closing brace.
function closing(code: string, start: number, open: string, close: string): number {
  assert.equal(code[start], open, `expected ${open} at ${start}`);
  let depth = 0;
  for (let i = start; i < code.length; i += 1) {
    if (code[i] === open) depth += 1;
    if (code[i] === close && --depth === 0) return i;
  }
  assert.fail(`unclosed ${open} at ${start}`);
}

function blockAfter(code: string, start: number): string {
  const open = code.indexOf("{", start);
  assert.ok(open >= 0, "expected a block");
  return code.slice(open + 1, closing(code, open, "{", "}"));
}

function functions(source: string) {
  const code = codeOnly(source);
  const declarations = [...code.matchAll(/^(export\s+)?(async\s+)?function\s+(\w+)\s*\(/gmu)];
  return declarations.map((match) => {
    const name = match[3];
    const params = match.index + match[0].lastIndexOf("(");
    let cursor = closing(code, params, "(", ")") + 1;
    // Skip generic return types, including Promise<{ ... } | { ... }>.
    let angles = 0;
    for (; cursor < code.length; cursor += 1) {
      const char = code[cursor];
      if (char === "<") angles += 1;
      if (char === ">" && angles > 0) angles -= 1;
      if (char === "{" && angles === 0) break;
    }
    assert.ok(cursor < code.length, `${name}: expected a function body`);
    const end = closing(code, cursor, "{", "}");
    return { name, exportedAction: Boolean(match[1] && match[2]), body: code.slice(cursor + 1, end) };
  });
}

type ActionFile = { path: string; allowlist: Record<string, string> };

const files: ActionFile[] = [
  {
    path: "app/app/trades/actions.ts",
    allowlist: {
      reserveScreenshotAction: "Reserves an unpublished upload slot; finalization publishes and revalidates it.",
      abandonScreenshotAction: "Releases an unpublished failed-upload slot; no saved screenshot changes.",
      signScreenshotOriginalAction: "Mints a read URL for an existing original; no tab-visible data is saved.",
    },
  },
  {
    path: "app/app/trades/[tradeId]/journal-actions.ts",
    allowlist: {
      loadJournalAction: "Reads an existing journal without saving data.",
    },
  },
  { path: "app/app/accounts/actions.ts", allowlist: {} },
  {
    path: "app/app/playbook/actions.ts",
    allowlist: {
      reserveExampleAction: "Reserves an unpublished upload slot; finalization publishes and revalidates it.",
      abandonExampleAction: "Releases an unpublished failed-upload slot; no saved example changes.",
      signExampleAction: "Mints a read URL for an existing chart; no tab-visible data is saved.",
    },
  },
  { path: "app/app/finance/actions.ts", allowlist: {} },
];

const callsRevalidate = (body: string) => /\brevalidatePath\s*\(/u.test(body);

describe("TAB-FLASH-001: same-device saves invalidate every kept page", () => {
  it("extracts complete nested bodies independently of object types, literals and comments", () => {
    const extracted = functions(`
export async function nested(input: { value: string }): Promise<{ ok: boolean }> {
  const text = "} revalidatePath(";
  // } revalidatePath(
  if (input.value) { const result = { ok: true }; void result; }
  revalidatePath("/app/trades");
}
export async function next() { /* revalidatePath( */ return { message: "revalidatePath(" }; }
`);
    assert.deepEqual(extracted.map(({ name }) => name), ["nested", "next"]);
    assert.ok(callsRevalidate(extracted[0].body));
    assert.ok(!callsRevalidate(extracted[1].body));
  });

  for (const { path, allowlist } of files) {
    const declared = functions(read(path));
    const actions = declared.filter(({ exportedAction }) => exportedAction);
    const helpers = declared.filter(({ exportedAction, body }) => !exportedAction && callsRevalidate(body));

    describe(path, () => {
      it("has exported actions and no obsolete allowlist entries", () => {
        assert.ok(actions.length > 0, `${path}: action enumeration must not be empty`);
        for (const [name, reason] of Object.entries(allowlist)) {
          assert.ok(actions.some((action) => action.name === name), `${path}: stale allowlist entry ${name}`);
          assert.ok(reason.trim().length > 0 && !reason.includes("\n"), `${name}: give a one-line reason`);
        }
      });

      for (const action of actions) {
        const helper = helpers.find(({ name }) => new RegExp(`\\b${name}\\s*\\(`, "u").test(action.body));
        const via = callsRevalidate(action.body) ? "revalidatePath" : helper?.name;
        const reason = Object.hasOwn(allowlist, action.name) ? allowlist[action.name] : undefined;
        it(`${action.name}: ${via ? `save via ${via}()` : reason ?? "UNCLASSIFIED"}`, () => {
          assert.ok(
            via || reason,
            `${path}: ${action.name} must call revalidatePath(), call a local revalidating helper, or have an explicit non-save allowlist reason`,
          );
          assert.ok(!(via && reason), `${path}: ${action.name} now revalidates; remove its non-save allowlist entry`);
        });
      }
    });
  }

  it("Next evicts BFCache and the entire prefetch cache in the Server Action revalidation branch", () => {
    const reducer = codeOnly(read("node_modules/next/dist/client/components/router-reducer/reducers/server-action-reducer.js"));
    const condition = /if\s*\(revalidationKind\s*!==\s*\w+\.ActionDidNotRevalidate\)\s*\{/u.exec(reducer);
    assert.ok(condition, "Next must handle revalidating Server Action responses");
    const branch = blockAfter(reducer, condition.index);
    assert.match(branch, /\.invalidateBfCache\)\(\)/u, "evict all previously visited pages");
    assert.match(branch, /action\.didRevalidate\s*=\s*true/u);
    const fullRevalidation = /if\s*\(revalidationKind\s*===\s*\w+\.ActionDidRevalidateStaticAndDynamic\)\s*\{/u.exec(branch);
    assert.ok(fullRevalidation, "revalidatePath's full revalidation must evict prefetches too");
    assert.match(
      blockAfter(branch, fullRevalidation.index),
      /\.invalidateEntirePrefetchCache\)\(nextUrl,\s*state\.tree\)/u,
      "evict the entire prefetch cache, independent of the paths named by the save",
    );
    const serverFunctions = functions(read("node_modules/next/dist/server/web/spec-extension/revalidate.js"));
    const revalidatePath = serverFunctions.find(({ name }) => name === "revalidatePath");
    const revalidate = serverFunctions.find(({ name }) => name === "revalidate");
    assert.ok(revalidatePath);
    assert.ok(revalidate);
    assert.match(revalidatePath.body, /return revalidate\(tags,/u);
    assert.match(revalidate.body, /store\.pathWasRevalidated\s*=\s*\w+\.ActionDidRevalidateStaticAndDynamic/u);
  });

  it("RouteFreshness has no time-based refresh fallback after F1", () => {
    const freshness = read("components/app/RouteFreshness.tsx");
    assert.doesNotMatch(freshness, /\bREFRESH_AFTER_MS\b/u);
    assert.doesNotMatch(codeOnly(freshness), /\b(?:setTimeout|setInterval)\s*\(/u);
  });
});
