import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";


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

function resetClient(send: (auth: unknown, email: string) => Promise<void>) {
  const auth = { fixture: true };
  const client = load<typeof import("../lib/auth/client")>("lib/auth/client.ts", {
    "firebase/auth": { sendPasswordResetEmail: send },
    "@/lib/firebase": { getFirebaseAuth: () => auth },
  });
  return { client, auth };
}

test("reset helper sends through Firebase and conceals unknown addresses", async () => {
  const calls: unknown[][] = [];
  const { client, auth } = resetClient(async (...args) => { calls.push(args); });
  await client.requestPasswordReset("trader@example.invalid");
  assert.deepEqual(calls, [[auth, "trader@example.invalid"]]);
  const unknown = resetClient(async () => { throw { code: "auth/user-not-found" }; });
  await unknown.client.requestPasswordReset("unknown@example.invalid");
});

test("reset helper propagates operational failures with readable messages", async () => {
  for (const [code, message] of [
    ["auth/invalid-email", "Enter the email address you sign in with."],
    ["auth/missing-email", "Enter the email address you sign in with."],
    ["auth/too-many-requests", "Too many requests. Wait a few minutes and try again."],
    ["auth/network-request-failed", "Network problem. Check your connection and try again."],
    ["unknown", "We could not send a reset link just now. Please try again."],
  ]) {
    const error = { code };
    const { client } = resetClient(async () => { throw error; });
    await assert.rejects(client.requestPasswordReset("trader@example.invalid"), (caught) => caught === error);
    assert.equal(client.toResetMessage(error), message);
  }
});

function resetFormHarness(requestPasswordReset: (email: string) => Promise<void>) {
  const hook = hooks();
  const { client } = resetClient(async () => {});
  const { ResetForm } = load<{ ResetForm: () => Element }>("components/auth/ResetForm.tsx", {
    react: hook.react,
    "next/link": "Link",
    "@/components/ui/Button": { Button: "Button" },
    "@/components/ui/Field": { Field: "Field", Input: "Input" },
    "@/lib/auth/client": { requestPasswordReset, toResetMessage: client.toResetMessage },
  }, { FormData: class { form: { email: string }; constructor(form: { email: string }) { this.form = form; } get() { return this.form.email; } } });
  const render = () => hook.render(ResetForm);
  const submit = () => (find(render(), (el) => el.type === "form").props.onSubmit as (event: unknown) => Promise<void>)({
    preventDefault() {}, currentTarget: { email: "  trader@example.invalid  " },
  });
  return { render, submit };
}

test("reset form trims email, disables pending controls, and offers another request after confirmation", async () => {
  const request = deferred<void>();
  const emails: string[] = [];
  const form = resetFormHarness((email) => { emails.push(email); return request.promise; });
  const sending = form.submit();
  assert.deepEqual(emails, ["trader@example.invalid"]);
  assert.equal(find(form.render(), (el) => el.type === "Input").props.disabled, true);
  assert.equal(find(form.render(), (el) => el.props.type === "submit").props.disabled, true);
  await form.submit();
  assert.equal(emails.length, 1);
  request.resolve();
  await sending;
  assert.match(text(form.render()), /Check your email/);
  assert.match(text(form.render()), /If an account uses/);
  assert.match(text(form.render()), /trader@example.invalid/);
  (find(form.render(), (el) => el.type === "Button").props.onClick as () => void)();
  assert.match(text(form.render()), /Reset your password/);
});

test("reset form restores input and reports a recoverable failure", async () => {
  const form = resetFormHarness(async () => { throw { code: "auth/network-request-failed" }; });
  await form.submit();
  assert.match(text(form.render()), /Network problem/);
  assert.doesNotMatch(text(form.render()), /Check your email/);
  assert.equal(find(form.render(), (el) => el.type === "Input").props.disabled, false);
});
