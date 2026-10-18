import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { acquireFreshnessHold, createRouteFreshnessState, isRevalidatingAction, observeActionFetch } from "../lib/route-freshness.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const actionInit = { headers: { "next-action": "save-trade" } };
const actionResponse = (value?: string) => new Response("action payload", {
  headers: value === undefined ? {} : { "x-action-revalidated": value },
});

// Keep offsets so delimiters and call sites can be checked without comment/string decoys.
function codeOnly(source: string): string {
  return source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/gu,
    (literal) => literal.replace(/[^\n]/gu, " "),
  );
}

function closing(code: string, start: number): number {
  const pairs: Record<string, string> = { "(": ")", "{": "}", "[": "]" };
  assert.ok(pairs[code[start]], `expected an opening delimiter at ${start}`);
  const stack = [pairs[code[start]]];
  for (let i = start + 1; i < code.length; i += 1) {
    const char = code[i];
    if (pairs[char]) stack.push(pairs[char]);
    else if (/[)}\]]/u.test(char)) {
      assert.equal(char, stack.pop(), `mismatched delimiter at ${i}`);
      if (stack.length === 0) return i;
    }
  }
  assert.fail(`unclosed delimiter at ${start}`);
}

function observerEffect(source: string): string {
  const code = codeOnly(source);
  const effects = [...code.matchAll(/\buseEffect\s*\(\s*\(\s*\)\s*=>\s*\{/gu)].map((match) => {
    const open = match.index + match[0].lastIndexOf("{");
    return code.slice(open + 1, closing(code, open));
  });
  const observers = effects.filter((body) => /\bconst\s+observedFetch\s*=\s*observeActionFetch\s*\(/u.test(body));
  assert.equal(observers.length, 1, "one effect must create observedFetch");
  return observers[0];
}

describe("RouteFreshness wiring", () => {
  it("installs observedFetch inside the effect that creates it", () => {
    assert.match(
      observerEffect(read("components/app/RouteFreshness.tsx")),
      /\bwindow\s*\.\s*fetch\s*=\s*observedFetch\s*;/u,
      "the effect creating observedFetch must install it as window.fetch",
    );
  });

  it("broadcasts only inside the shared registered observeActionFetch poster, never from a message listener", () => {
    const source = read("components/app/RouteFreshness.tsx");
    const code = codeOnly(source);
    const effect = observerEffect(source);
    const handler = /\bchannel\s*\.\s*onmessage\s*=\s*\([^)]*\)\s*=>\s*\{/u.exec(effect);
    assert.ok(handler, "expected the channel.onmessage handler");
    const handlerOpen = handler.index + handler[0].lastIndexOf("{");
    assert.doesNotMatch(
      effect.slice(handlerOpen + 1, closing(effect, handlerOpen)),
      /\bpostMessage\b/u,
      "channel.onmessage must not call postMessage (message echo loop)",
    );
    assert.equal([...code.matchAll(/\bpostMessage\b/gu)].length, 1, "RouteFreshness must contain exactly one postMessage");

    const poster = /\bconst\s+(\w+)\s*=\s*\(\s*\)\s*=>\s*\{[^{}]*\bchannel\s*\.\s*postMessage\s*\(/u.exec(effect);
    assert.ok(poster, "the sole postMessage must be inside one named shared poster");
    const posterOpen = poster.index + poster[0].indexOf("{");
    assert.match(effect.slice(posterOpen + 1, closing(effect, posterOpen)), /\bpostMessage\s*\(/u);
    assert.match(effect, new RegExp(`\\bobserveActionFetch\\s*\\(\\s*originalFetch\\s*,\\s*${poster[1]}\\s*\\)`, "u"),
      "observeActionFetch must receive the shared poster as its final argument");
    assert.match(effect, new RegExp(`\\bregisterDataSavedPoster\\s*\\(\\s*${poster[1]}\\s*\\)`, "u"),
      "the same poster must be registered for wizard-close broadcasts");
  });

  it("only refreshes after consuming a dirty flag, with no age-based refresh", () => {
    const source = read("components/app/RouteFreshness.tsx");
    assert.match(source, /useEffect\(\(\) => registerRouteFreshness\(freshness\.current\), \[\]\)/u);
    assert.doesNotMatch(source, /REFRESH_AFTER_MS|fetchedAt|setTimeout|setInterval/u);
    assert.equal(source.match(/router\.refresh\(\)/gu)?.length, 2);
    assert.match(source, /if \(freshness\.current\.consumeOnNavigate\(\)\) router\.refresh\(\);/u);
    assert.match(source, /if \(freshness\.current\.consumeOnVisible\(document\.visibilityState === "visible"\)\) router\.refresh\(\);/u);
    assert.match(source, /\[pathname, search, router\]/u);
    assert.match(source, /event\.data\?\.type === "saved"\) freshness\.current\.markDirty\(\)/u);
  });

  it("keeps the accepted five-minute cache lifetime and shell mount", () => {
    const source = read("components/app/RouteFreshness.tsx");
    const seconds = Number(read("next.config.ts").match(/staleTimes: \{ dynamic: (\d+) \}/u)?.[1]);
    const kept = Number(source.match(/export const KEPT_FOR_MS = ([\d_]+);/u)?.[1].replaceAll("_", ""));
    assert.equal(kept, 300_000);
    assert.equal(kept, seconds * 1000);
    assert.match(read("app/app/layout.tsx"), /<RouteFreshness \/>/u);
    assert.doesNotMatch(read("lib/route-freshness.ts"), /from ["'](?:react|next)/u);
  });

  it("guards channel support and cleans up its wrapper without replacing a newer fetch", () => {
    const source = read("components/app/RouteFreshness.tsx");
    assert.match(source, /typeof window\.BroadcastChannel === "undefined"/u);
    assert.match(source, /new window\.BroadcastChannel\("vertsai-data"\)/u);
    assert.match(source, /if \(active\) channel\.postMessage\(\{ type: "saved", at: Date\.now\(\) \}\)/u);
    assert.match(source, /active = false;/u);
    assert.match(source, /channel\.close\(\)/u);
    assert.match(source, /if \(window\.fetch === observedFetch\) window\.fetch = originalFetch;/u);
    assert.match(source, /document\.removeEventListener\("visibilitychange", onVisibilityChange\)/u);
  });
});

describe("action revalidation headers", () => {
  for (const [header, expected] of [
    ["0", false], ["1", true], ["2", true], [undefined, false], ["garbage", false],
    ['"1"', false], ["[1]", false], ["3", false], ["1garbage", false],
  ] as const) {
    it(`handles ${header ?? "missing"} revalidation headers`, () => {
      assert.equal(isRevalidatingAction("/app/trades", actionInit, actionResponse(header)), expected);
    });
  }

  it("ignores non-action requests even with a revalidation response header", () => {
    assert.equal(isRevalidatingAction("/app/trades", undefined, actionResponse("1")), false);
    assert.equal(isRevalidatingAction("/app/trades", { headers: { rsc: "1" } }, actionResponse("2")), false);
  });

  it("supports all header forms and Request inputs, respecting init overrides", () => {
    for (const headers of [new Headers({ "Next-Action": "save" }), [["Next-Action", "save"]], { "Next-Action": "save" }] satisfies HeadersInit[]) {
      assert.equal(isRevalidatingAction("/app", { headers }, actionResponse("1")), true);
    }
    const request = new Request("https://example.test/app", actionInit);
    assert.equal(isRevalidatingAction(request, undefined, actionResponse("2")), true);
    assert.equal(isRevalidatingAction(request, { headers: {} }, actionResponse("2")), false);
  });

  it("ignores header inspection failures", () => {
    const response = actionResponse("1");
    Object.defineProperty(response, "headers", { get() { throw new Error("blocked headers"); } });
    assert.equal(isRevalidatingAction("/app", actionInit, response), false);
  });
});

describe("dirty flag", () => {
  it("retains a held mark through visibility and navigation, then consumes it once", () => {
    for (const consume of ["consumeOnNavigate", "consumeOnVisible"] as const) {
      const state = createRouteFreshnessState();
      const release = acquireFreshnessHold();
      try {
        state.markDirty();
        assert.equal(state.consumeOnVisible(true), false);
        assert.equal(state.consumeOnNavigate(), false);
      } finally { release(); }
      assert.equal(state[consume](true), true);
      assert.equal(state.consumeOnNavigate(), false);
      assert.equal(state.consumeOnVisible(true), false);
    }
  });

  it("ref-counts separate acquisitions and releases each token only once", () => {
    const state = createRouteFreshnessState();
    const first = acquireFreshnessHold(), second = acquireFreshnessHold();
    try {
      state.markDirty();
      first();
      first();
      assert.equal(state.consumeOnNavigate(), false, "the second holder still protects the mark");
      second();
      second();
      assert.equal(state.consumeOnNavigate(), true);
      const third = acquireFreshnessHold();
      try {
        state.markDirty();
        assert.equal(state.consumeOnVisible(true), false, "duplicate releases cannot underflow the count");
      } finally { third(); }
      assert.equal(state.consumeOnVisible(true), true);
    } finally { first(); second(); }
  });

  it("never refreshes without a message", () => {
    const state = createRouteFreshnessState();
    assert.equal(state.consumeOnNavigate(), false);
    assert.equal(state.consumeOnVisible(true), false);
  });

  it("refreshes once on navigation after a message and clears the flag", () => {
    const state = createRouteFreshnessState();
    state.markDirty();
    assert.equal(state.consumeOnNavigate(), true);
    assert.equal(state.consumeOnNavigate(), false);
    assert.equal(state.consumeOnVisible(true), false);
  });

  it("waits while hidden, then refreshes once on visibility", () => {
    const state = createRouteFreshnessState();
    state.markDirty();
    assert.equal(state.consumeOnVisible(false), false);
    assert.equal(state.consumeOnVisible(true), true);
    assert.equal(state.consumeOnVisible(true), false);
    assert.equal(state.consumeOnNavigate(), false);
  });

  it("coalesces messages and allows a later message to trigger a new refresh", () => {
    const state = createRouteFreshnessState();
    state.markDirty();
    state.markDirty();
    assert.equal(state.consumeOnNavigate(), true);
    assert.equal(state.consumeOnNavigate(), false);
    state.markDirty();
    assert.equal(state.consumeOnVisible(true), true);
  });

  it("keeps each tab's flag independent", () => {
    const receivingTab = createRouteFreshnessState();
    const savingTab = createRouteFreshnessState();
    receivingTab.markDirty();
    assert.equal(savingTab.consumeOnNavigate(), false);
    assert.equal(receivingTab.consumeOnNavigate(), true);
  });
});

describe("fetch observer", () => {
  it("forwards identical arguments and receiver and returns the original unconsumed response", async () => {
    const response = actionResponse("1");
    const request = new Request("https://example.test/app");
    const init = { ...actionInit, method: "POST", body: "save" };
    const receiver = {};
    let calls = 0;
    let posts = 0;
    const originalFetch: typeof fetch = async function (this: unknown, ...args) {
      calls++;
      assert.equal(this, receiver);
      assert.equal(args.length, 2);
      assert.equal(args[0], request);
      assert.equal(args[1], init);
      return response;
    };
    const observed = observeActionFetch(originalFetch, () => { posts++; });
    assert.equal(await observed.call(receiver, request, init), response);
    assert.equal(calls, 1);
    assert.equal(posts, 1);
    assert.equal(response.bodyUsed, false);
    assert.equal(await response.text(), "action payload");
  });

  it("posts only for revalidating actions", async () => {
    for (const [header, init, expected] of [
      ["0", actionInit, 0], ["1", actionInit, 1], ["2", actionInit, 1],
      [undefined, actionInit, 0], ["garbage", actionInit, 0], ["1", undefined, 0],
    ] as const) {
      const response = actionResponse(header);
      let posts = 0;
      const observed = observeActionFetch(async () => response, () => { posts++; });
      assert.equal(await observed("/app", init), response);
      assert.equal(posts, expected);
    }
  });

  it("preserves a one-argument fetch call", async () => {
    const response = actionResponse();
    const observed = observeActionFetch(async (...args) => {
      assert.equal(args.length, 1);
      return response;
    }, () => assert.fail("non-action requests must not broadcast"));
    assert.equal(await observed("/app"), response);
  });

  it("returns the response even if posting fails", async () => {
    const response = actionResponse("2");
    const observed = observeActionFetch(async () => response, () => { throw new Error("closed channel"); });
    assert.equal(await observed("/app", actionInit), response);
  });

  it("returns the response even if header inspection fails", async () => {
    const response = actionResponse("1");
    Object.defineProperty(response, "headers", { get() { throw new Error("blocked headers"); } });
    let posts = 0;
    const observed = observeActionFetch(async () => response, () => { posts++; });
    assert.equal(await observed("/app", actionInit), response);
    assert.equal(posts, 0);
  });

  it("preserves fetch rejection and does not post", async () => {
    const failure = new Error("request failed");
    let posts = 0;
    const observed = observeActionFetch(async () => { throw failure; }, () => { posts++; });
    await assert.rejects(observed("/app", actionInit), (error) => error === failure);
    assert.equal(posts, 0);
  });
});
