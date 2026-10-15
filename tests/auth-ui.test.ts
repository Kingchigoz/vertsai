import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

import { safeNext } from "../lib/auth/safe-next.ts";

// Execute the actual client/components with controlled SDK, network and hook
// boundaries. These are component-logic tests, not browser layout/OAuth tests.
type Element = { type: unknown; props: Record<string, unknown> };
type Effect = () => void | (() => void);
const jsx = (type: unknown, props: Element["props"]): Element => ({ type, props });

function load<T>(path: string, imports: Record<string, unknown>, globals = {}): T {
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
    },
  });
  const exports = {};
  runInNewContext(outputText, {
    exports,
    URLSearchParams,
    ...globals,
    require: (name: string) => {
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx };
      assert.ok(name in imports, `Unexpected import: ${name}`);
      return imports[name];
    },
  });
  return exports as T;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

function hooks() {
  const values: unknown[] = [];
  const effects: Effect[] = [];
  let index = 0;
  return {
    effects,
    render<T>(component: () => T): T { index = 0; return component(); },
    react: {
      useState<T>(initial: T) {
        const slot = index++;
        if (!(slot in values)) values[slot] = initial;
        return [values[slot], (value: T) => { values[slot] = value; }];
      },
      useEffect(effect: Effect) { effects.push(effect); },
      /* The name editor's save (Settings, Edit name): idle, never submitted in these tests. */
      useActionState<T>(_action: unknown, initial: T) { return [initial, () => {}, false]; },
      useId: () => "drawer",
      useRef<T>(initial: T) {
        const slot = index++;
        if (!(slot in values)) values[slot] = { current: initial };
        return values[slot];
      },
    },
  };
}

function elements(tree: unknown, visibleOnly = true): Element[] {
  if (Array.isArray(tree)) return tree.flatMap((item) => elements(item, visibleOnly));
  if (!tree || typeof tree !== "object" || !("props" in tree)) return [];
  const element = tree as Element;
  if (visibleOnly && element.props.hidden) return [];
  return [element, ...elements(element.props.children, visibleOnly)];
}

function text(tree: unknown): string {
  if (typeof tree === "string") return tree;
  if (Array.isArray(tree)) return tree.map(text).join(" ");
  if (!tree || typeof tree !== "object" || !("props" in tree)) return "";
  const element = tree as Element;
  return element.props.hidden ? "" : text(element.props.children);
}

function find(tree: unknown, predicate: (element: Element) => boolean): Element {
  const found = elements(tree).find(predicate);
  assert.ok(found, "Expected rendered element");
  return found;
}

function clientHarness() {
  const popup = deferred<unknown>();
  const redirect = deferred<unknown>();
  const token = deferred<string>();
  const session = deferred<{ ok: boolean }>();
  const events: string[] = [];
  const credential = { user: { getIdToken: (force: boolean) => {
    assert.equal(force, true);
    events.push("token");
    return token.promise;
  } } };
  const auth = { currentUser: credential.user };
  const client = load<typeof import("../lib/auth/client")>("lib/auth/client.ts", {
    "firebase/auth": {
      GoogleAuthProvider: class { setCustomParameters() {} },
      getRedirectResult: () => { events.push("redirect-result"); return redirect.promise; },
      signInWithPopup: () => { events.push("popup"); return popup.promise; },
      signInWithRedirect: () => { events.push("redirect-start"); return new Promise(() => {}); },
      signInWithEmailAndPassword: () => { events.push("email"); return popup.promise; },
      signOut: async () => { events.push("sign-out"); },
    },
    "@/lib/firebase": { getFirebaseAuth: () => auth },
  }, {
    fetch: (_url: string, options: { method: string; body?: string }) => {
      events.push(options.method);
      if (options.method === "POST") {
        assert.equal(JSON.parse(options.body!).idToken, "test-token");
        return session.promise;
      }
      return Promise.resolve({ ok: true });
    },
  });
  return { client, popup, redirect, token, session, events, credential };
}

function formHarness(client: ReturnType<typeof clientHarness>["client"], next = "/app/playbook", mode: "login" | "signup" = "login") {
  const hook = hooks();
  const navigation: string[] = [];
  const router = { replace: (path: string) => navigation.push(path), refresh: () => navigation.push("refresh") };
  const { AuthForm } = load<{ AuthForm: (props: { mode: string }) => Element }>("components/auth/AuthForm.tsx", {
    react: hook.react,
    "next/link": "Link",
    "next/navigation": { useRouter: () => router, useSearchParams: () => new URLSearchParams({ next }) },
    "@/components/ui/Button": { Button: "Button" },
    "@/components/ui/Field": { Field: "Field", Input: "Input" },
    "@/components/auth/GoogleButton": { GoogleButton: "GoogleButton" },
    "@/lib/auth/client": client,
    "@/lib/auth/safe-next": { safeNext },
  });
  return { hook, navigation, render: () => hook.render(() => AuthForm({ mode })) };
}

for (const [next, expected] of [["/app/playbook", "/app/playbook"], ["https://evil.invalid", "/app"]]) {
  test(`popup progress waits for session and navigates safely: ${next}`, async () => {
    const h = clientHarness();
    const f = formHarness(h.client, next);
    f.render();
    f.hook.effects[0]();
    h.redirect.resolve(null);
    await flush();
    const click = find(f.render(), (el) => el.type === "GoogleButton").props.onClick as () => Promise<void>;
    const completing = click();
    // Popup starts synchronously in the click handler, before any await.
    assert.ok(h.events.includes("popup"));
    assert.match(text(f.render()), /Continue in the Google window/);
    assert.doesNotMatch(text(f.render()), /Welcome back/);
    h.popup.resolve(h.credential);
    await flush();
    assert.match(text(f.render()), /Completing sign-in/);
    assert.deepEqual(f.navigation, []);
    h.token.resolve("test-token");
    await flush();
    assert.ok(h.events.includes("POST"));
    assert.doesNotMatch(text(f.render()), /Welcome back/);
    assert.deepEqual(f.navigation, []);
    h.session.resolve({ ok: true });
    await completing;
    assert.deepEqual(f.navigation, [expected, "refresh"]);
    assert.match(text(f.render()), /Completing sign-in/);
  });
}

test("popup cancellation restores the form and readable error", async () => {
  const h = clientHarness();
  const f = formHarness(h.client);
  f.render(); f.hook.effects[0](); h.redirect.resolve(null); await flush();
  const completing = (find(f.render(), (el) => el.type === "GoogleButton").props.onClick as () => Promise<void>)();
  h.popup.reject({ code: "auth/popup-closed-by-user" });
  await completing;
  assert.match(text(f.render()), /Welcome back/);
  assert.match(text(f.render()), /Google sign-in was cancelled/);
  assert.deepEqual(f.navigation, []);
  assert.ok(!h.events.includes("POST"));
});

test("session rejection restores the form without navigation", async () => {
  const h = clientHarness();
  const f = formHarness(h.client);
  f.render(); f.hook.effects[0](); h.redirect.resolve(null); await flush();
  const completing = (find(f.render(), (el) => el.type === "GoogleButton").props.onClick as () => Promise<void>)();
  h.popup.resolve(h.credential); h.token.resolve("test-token"); h.session.resolve({ ok: false });
  await completing;
  assert.match(text(f.render()), /could not start a secure session/);
  assert.match(text(f.render()), /Welcome back/);
  assert.ok(h.events.includes("sign-out"));
  assert.deepEqual(f.navigation, []);
});

test("blocked popup starts redirect without completing or navigating", async () => {
  const h = clientHarness();
  let credentialCallback = false;
  void h.client.signInWithGoogle(() => { credentialCallback = true; });
  h.popup.reject({ code: "auth/popup-blocked" });
  await flush();
  assert.ok(h.events.includes("redirect-start"));
  assert.equal(credentialCallback, false);
  assert.ok(!h.events.includes("POST"));
});

test("redirect success survives effect replay with one POST and no later replay", async () => {
  const h = clientHarness();
  const f = formHarness(h.client);
  f.render();
  const cleanup = f.hook.effects[0]();
  assert.equal(typeof cleanup, "function");
  cleanup!();
  f.hook.effects[0]();
  h.redirect.resolve(h.credential);
  h.token.resolve("test-token");
  await flush();
  assert.deepEqual(f.navigation, []);
  assert.doesNotMatch(text(f.render()), /Welcome back/);
  h.session.resolve({ ok: true });
  await flush();
  assert.deepEqual(f.navigation, ["/app/playbook", "refresh"]);
  assert.equal(h.events.filter((event) => event === "POST").length, 1);
  assert.equal(h.events.filter((event) => event === "redirect-result").length, 1);
  assert.equal(await h.client.completeGoogleRedirect(), false);
});

test("null redirect never exchanges currentUser and restores ordinary login", async () => {
  const h = clientHarness();
  const f = formHarness(h.client);
  f.render(); f.hook.effects[0]();
  h.redirect.resolve(null); await flush();
  assert.match(text(f.render()), /Welcome back/);
  assert.ok(!h.events.includes("POST"));
  assert.deepEqual(f.navigation, []);
});

test("redirect session rejection is shared, reported and never navigates", async () => {
  const h = clientHarness();
  const f = formHarness(h.client);
  f.render();
  const cleanup = f.hook.effects[0]();
  cleanup!();
  f.hook.effects[0]();
  h.redirect.resolve(h.credential);
  h.token.resolve("test-token");
  h.session.resolve({ ok: false });
  await flush();
  assert.match(text(f.render()), /Welcome back/);
  assert.match(text(f.render()), /could not start a secure session/);
  assert.equal(h.events.filter((event) => event === "POST").length, 1);
  assert.deepEqual(f.navigation, []);
});

for (const code of ["auth/popup-closed-by-user", "auth/network-request-failed"]) {
  test(`redirect error restores the form: ${code}`, async () => {
    const h = clientHarness();
    const f = formHarness(h.client);
    f.render(); f.hook.effects[0]();
    h.redirect.reject({ code }); await flush();
    assert.match(text(f.render()), /Welcome back/);
    assert.match(text(f.render()), /cancelled|Network problem/);
    assert.ok(!h.events.includes("POST"));
    assert.deepEqual(f.navigation, []);
  });
}

for (const mode of ["login", "signup"] as const) {
  test(`${mode} switch link preserves only validated next`, async () => {
    for (const next of ["/app/playbook?view=week", "//evil.invalid"]) {
      const h = clientHarness();
      const f = formHarness(h.client, next, mode);
      f.render(); f.hook.effects[0](); h.redirect.resolve(null); await flush();
      const href = find(f.render(), (el) => el.type === "Link").props.href as string;
      const url = new URL(href, "https://vertsai.invalid");
      assert.equal(url.pathname, mode === "login" ? "/signup" : "/login");
      assert.equal(url.searchParams.get("next"), safeNext(next));
    }
  });

  test(`${mode} server page verifies cookie before respecting safe next`, async () => {
    let signedIn = true;
    const page = load<{ default: (props: { searchParams: Promise<object> }) => Promise<Element> }>(`app/(auth)/${mode}/page.tsx`, {
      react: { Suspense: "Suspense" },
      "next/navigation": { redirect: (path: string) => { throw new Error(`redirect:${path}`); } },
      "@/components/auth/AuthForm": { AuthForm: "AuthForm" },
      "@/lib/auth/session": { getSessionUser: async () => signedIn ? { uid: "test" } : null },
      "@/lib/auth/safe-next": { safeNext },
    });
    for (const [next, expected] of [["/app/playbook", "/app/playbook"], ["https://evil.invalid", "/app"], [["/app/playbook", "//evil.invalid"], "/app"]]) {
      await assert.rejects(page.default({ searchParams: Promise.resolve({ next }) }), { message: `redirect:${expected}` });
    }
    signedIn = false;
    const tree = await page.default({ searchParams: Promise.resolve({ next: "/app/playbook" }) });
    assert.ok(elements(tree).some((el) => el.type === "AuthForm"));
  });
}

test("email sign-in still waits for the same session exchange", async () => {
  const h = clientHarness();
  let finished = false;
  const login = h.client.signInWithEmail("test@example.invalid", "test-password").then(() => { finished = true; });
  h.popup.resolve(h.credential); h.token.resolve("test-token"); await flush();
  assert.ok(h.events.includes("POST"));
  assert.equal(finished, false);
  h.session.resolve({ ok: true }); await login;
  assert.equal(finished, true);
});

test("the Settings account action keeps DELETE then Firebase sign-out then navigation", async () => {
  const h = clientHarness();
  const hook = hooks();
  const { SidebarUser } = load<{ SidebarUser: (props: object) => Element }>("components/layout/SidebarUser.tsx", {
    react: hook.react,
    "next/navigation": { useRouter: () => ({ replace: (path: string) => h.events.push(path), refresh: () => h.events.push("refresh") }) },
    "lucide-react": { Check: "Check", LogOut: "LogOut" },
    "@/lib/auth/client": h.client,
    "@/lib/display-name": { checkDisplayName: () => ({ ok: true }), DISPLAY_NAME_MAX: 60 },
    "@/lib/cn": { cn: (...parts: unknown[]) => parts.filter(Boolean).join(" ") },
  });
  const render = () => hook.render(() => SidebarUser({ name: "Trader", email: "test@example.invalid" }));
  const click = find(render(), (el) => el.type === "button" && "aria-busy" in el.props).props.onClick as () => Promise<void>;
  const exiting = click();
  assert.equal(find(render(), (el) => el.type === "button" && "aria-busy" in el.props).props.disabled, true);
  await exiting;
  assert.deepEqual(h.events, ["DELETE", "sign-out", "/login", "refresh"]);
});

test("a failed sign-out says so and can be tried again, instead of quietly resetting", async () => {
  const hook = hooks();
  const events: string[] = [];
  const { SidebarUser } = load<{ SidebarUser: (props: object) => Element }>("components/layout/SidebarUser.tsx", {
    react: hook.react,
    "next/navigation": { useRouter: () => ({ replace: (path: string) => events.push(path), refresh: () => events.push("refresh") }) },
    "lucide-react": { Check: "Check", LogOut: "LogOut" },
    "@/lib/display-name": { checkDisplayName: () => ({ ok: true }), DISPLAY_NAME_MAX: 60 },
    "@/lib/auth/client": { signOutEverywhereOnThisDevice: async () => { throw new Error("offline"); } },
    "@/lib/cn": { cn: (...parts: unknown[]) => parts.filter(Boolean).join(" ") },
  });
  const render = () => hook.render(() => SidebarUser({ name: "Trader", email: "test@example.invalid" }));
  assert.ok(!elements(render()).some((el) => el.props.role === "alert"));
  await (find(render(), (el) => el.type === "button" && "aria-busy" in el.props).props.onClick as () => Promise<void>)();
  const tree = render();
  assert.match(String(find(tree, (el) => el.props.role === "alert").props.children), /Could not sign out/);
  assert.equal(find(tree, (el) => el.type === "button" && "aria-busy" in el.props).props.disabled, false);
  assert.deepEqual(events, [], "never leaves for /login when the session was not ended");
});

test("mobile drawer ends on its links, scrolls, preserves safe areas and traps enabled controls", () => {
  const hook = hooks();
  const listeners = new Map<string, (event: object) => void>();
  const document = {
    activeElement: null as unknown,
    body: { style: { overflow: "auto" } },
    addEventListener: (type: string, listener: (event: object) => void) => listeners.set(type, listener),
    removeEventListener: (type: string) => listeners.delete(type),
  };
  const { MobileNav } = load<{ MobileNav: (props: object) => Element }>("components/layout/MobileNav.tsx", {
    react: hook.react,
    "next/link": "Link",
    "next/navigation": { usePathname: () => "/app", useSearchParams: () => new URLSearchParams() },
    "lucide-react": { Menu: "Menu", X: "X" },
    "@/components/brand/Logo": { Logo: "Logo" },
    "@/lib/navigation": { APP_NAV: [{ href: "/app", label: "Overview", icon: "Icon" }], isActiveRoute: () => true, navHref: (item: { href: string }) => item.href },
    "@/lib/cn": { cn: (...parts: unknown[]) => parts.filter(Boolean).join(" ") },
  }, { document });
  const render = () => hook.render(() => MobileNav({}));
  const trigger = find(render(), (el) => el.props["aria-label"] === "Open navigation");
  let focused = "";
  (trigger.props.ref as { current: unknown }).current = { focus: () => { focused = "trigger"; } };
  (trigger.props.onClick as () => void)();
  const tree = render();
  const panel = find(tree, (el) => el.props.role === "dialog");
  assert.match(panel.props.className as string, /overflow-y-auto/);
  assert.match(panel.props.className as string, /safe-area-inset-bottom/);
  // Identity and sign-out moved into Settings; the drawer no longer carries them.
  assert.ok(!elements(tree).some((el) => el.type === "SidebarUser" || el.type === "button" && /sign out/i.test(String(el.props.children))));
  const first = { focus: () => { focused = "first"; } };
  const last = { focus: () => { focused = "last"; } };
  (panel.props.ref as { current: unknown }).current = {
    querySelector: () => first,
    querySelectorAll: (selector: string) => {
      assert.match(selector, /button:not\(:disabled\)/);
      return [first, last];
    },
  };
  const cleanup = hook.effects.at(-1)!();
  assert.equal(focused, "first");
  assert.equal(document.body.style.overflow, "hidden");
  document.activeElement = last;
  let prevented = false;
  listeners.get("keydown")!({ key: "Tab", preventDefault: () => { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(focused, "first");
  document.activeElement = first;
  listeners.get("keydown")!({ key: "Tab", shiftKey: true, preventDefault() {} });
  assert.equal(focused, "last");
  listeners.get("keydown")!({ key: "Escape" });
  assert.equal(focused, "trigger");
  assert.ok(!elements(render()).some((el) => el.props.role === "dialog"));
  cleanup!();
  assert.equal(document.body.style.overflow, "auto");
});
