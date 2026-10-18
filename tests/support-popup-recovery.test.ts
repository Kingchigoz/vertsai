import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";

type Props = Record<string, unknown>;
type Element = { type: unknown; props: Props };
const jsx = (type: unknown, props: Props): Element => ({ type, props });
const children = (value: unknown): Element[] => {
  if (!value || typeof value !== "object" || !("props" in value)) return [];
  const element = value as Element;
  return [element, ...[element.props.children].flat(Infinity).flatMap(children)];
};
const stub = () => null;

function component(file: string, dependencies: Record<string, unknown>) {
  let stateAt = 0;
  let refAt = 0;
  const states: unknown[] = [];
  const refs: { current: unknown }[] = [];
  const react = {
    useState(initial: unknown) {
      const at = stateAt++;
      if (!(at in states)) states[at] = initial;
      return [states[at], (next: unknown) => { states[at] = typeof next === "function" ? (next as (value: unknown) => unknown)(states[at]) : next; }];
    },
    useRef(initial: unknown) {
      const at = refAt++;
      return refs[at] ?? (refs[at] = { current: initial });
    },
    useEffect() {},
  };
  const exports: Record<string, (...args: never[]) => Element> = {};
  const code = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText;
  runInNewContext(code, {
    exports,
    crypto: { randomUUID: () => "a1234567-b123-4123-8123-123456789abc" },
    require(name: string) {
      if (name === "react") return react;
      if (name === "react/jsx-runtime") return { jsx, jsxs: jsx };
      assert.ok(Object.hasOwn(dependencies, name), `Unexpected component dependency ${name}`);
      return dependencies[name];
    },
  }, { filename: file });
  return {
    exports,
    refs,
    render(name: string, props: Props): Element {
      stateAt = 0;
      refAt = 0;
      return exports[name](props as never);
    },
  };
}

function popup(readChat: (id: string) => Promise<unknown>) {
  return component("components/app/support/SophiaPopup.tsx", {
    "next/link": { __esModule: true, default: stub },
    "lucide-react": { Minus: stub, X: stub },
    "@/app/app/support/actions": { sophiaChatAction: readChat },
    "@/lib/support/copy": {
      SOPHIA_DAILY_LIMIT_REACHED: "limit", SOPHIA_HANDOFF_OFFER: "handoff", SOPHIA_NAME: "Sophia",
      SOPHIA_POPUP_GREETING: "greeting", SUPPORT_ISSUE_LIMIT_REACHED: "issue limit", TALK_TO_PERSON: "person",
    },
    "./SophiaAskForm": { SophiaAskForm: stub },
    "./SophiaBadge": { SophiaBadge: stub },
    "./SophiaMessages": { SophiaMessages: stub },
  });
}

const popupProps = { open: true, onMinimize() {}, onClose() {} };
const issueResult = (chatId: string | null) => ({ chatId, issueId: "issue-privacy", limited: false, issueLimit: false });
const find = (tree: Element, predicate: (element: Element) => boolean) => children(tree).find(predicate);
const askForm = (tree: Element) => find(tree, element => typeof element.type === "function" && (element.type as { name: string }).name === "stub" && element.props.variant === "popup");

describe("Sophia popup recovery", () => {
  it("shows the issue returned from a first privacy question with no chat, then resets on Ask something else", async () => {
    const h = popup(async () => assert.fail("No chat read is possible without a chat ID"));
    await (askForm(h.render("SophiaPopup", popupProps))!.props.onAsked as (result: unknown) => Promise<void>)(issueResult(null));
    let tree = h.render("SophiaPopup", popupProps);
    assert.ok(find(tree, element => element.props.href === "/app/support/issues/issue-privacy"));
    assert.equal(askForm(tree), undefined);
    const reset = find(tree, element => element.type === "button" && element.props.children === "Ask something else")!;
    (reset.props.onClick as () => void)();
    tree = h.render("SophiaPopup", popupProps);
    assert.equal(find(tree, element => element.props.href === "/app/support/issues/issue-privacy"), undefined);
    assert.ok(askForm(tree));
  });

  it("keeps the returned issue link when chat read-back fails", async () => {
    const h = popup(async () => { throw Error("read failed"); });
    await (askForm(h.render("SophiaPopup", popupProps))!.props.onAsked as (result: unknown) => Promise<void>)(issueResult("chat-1"));
    const tree = h.render("SophiaPopup", popupProps);
    assert.ok(find(tree, element => element.props.href === "/app/support/issues/issue-privacy"));
    assert.equal(askForm(tree), undefined);
  });

  it("returns busy to false through the popup failure callback", () => {
    const h = popup(async () => null);
    let form = askForm(h.render("SophiaPopup", popupProps));
    (form!.props.onAsking as () => void)();
    form = askForm(h.render("SophiaPopup", popupProps));
    assert.equal(form!.props.busy, true);
    (form!.props.onFailed as () => void)();
    form = askForm(h.render("SophiaPopup", popupProps));
    assert.equal(form!.props.busy, false);
  });
});

describe("Sophia popup form retry", () => {
  function form(ask: (data: FormData) => Promise<unknown>, pending = false) {
    return component("components/app/support/SophiaAskForm.tsx", {
      "firebase/app-check": { getLimitedUseToken: async () => ({ token: "token" }) },
      "lucide-react": { Send: stub },
      "react-dom": { useFormStatus: () => ({ pending }) },
      "@/components/ui/Button": { Button: stub },
      "@/lib/firebase-app-check": { getFirebaseAppCheck: () => ({}) },
      "@/lib/support/copy": { ASK_SOPHIA: "Ask Sophia" },
      "@/app/app/support/actions": { askSophiaAction: ask },
    });
  }

  it("shows the exact typing status and spinning disabled send on both surfaces", () => {
    for (const variant of ["page", "popup"] as const) {
      const h = form(async () => null, true);
      const tree = h.render("SophiaAskForm", { variant, chatId: null });
      const status = find(tree, element => typeof element.type === "function" && (element.type as { name: string }).name === "PendingStatus")!;
      const renderedStatus = (status.type as (props: Props) => Element)(status.props);
      assert.ok(find(renderedStatus, element => element.props.children === "Sophia is typing…"), variant);
      const button = find(tree, element => typeof element.type === "function" && (element.type as { name: string }).name === (variant === "page" ? "AskButton" : "SendButton"))!;
      const renderedButton = (button.type as (props: Props) => Element)(button.props);
      assert.equal(renderedButton.props.disabled, true, variant);
      assert.equal(renderedButton.props["aria-busy"], true, variant);
      assert.ok(find(renderedButton, element => typeof element.props.className === "string" && element.props.className.includes("animate-spin")), variant);
    }
    const h = form(async () => null);
    const tree = h.render("SophiaAskForm", { variant: "popup", chatId: null, busy: true });
    const status = find(tree, element => typeof element.type === "function" && (element.type as { name: string }).name === "PendingStatus")!;
    assert.ok(find((status.type as (props: Props) => Element)(status.props), element => element.props.children === "Sophia is typing…"));
  });

  it("retains question and request ID after an uncertain failure, then clears both after success", async () => {
    const calls: { question: unknown; requestId: unknown }[] = [];
    let fail = true;
    const h = form(async data => {
      calls.push({ question: data.get("question"), requestId: data.get("requestId") });
      if (fail) throw Error("network failed after server commit");
      return { chatId: "chat-1", issueId: null, limited: false, issueLimit: false };
    });
    let failures = 0;
    let successes = 0;
    const props = { variant: "popup", chatId: null, onAsking() {}, onAsked() { successes++; }, onFailed() { failures++; } };
    let tree = h.render("SophiaAskForm", props);
    const requestId = { value: "" };
    h.refs[0].current = requestId;
    const text = find(tree, element => element.type === "textarea")!;
    (text.props.onChange as (event: unknown) => void)({ target: { value: "Please delete my data" } });
    tree = h.render("SophiaAskForm", props);
    (tree.props.onSubmit as () => void)();
    const firstId = requestId.value;
    assert.ok(firstId);
    const submit = async (tree: Element) => {
      const data = new FormData();
      data.set("question", find(tree, element => element.type === "textarea")!.props.value as string);
      data.set("requestId", requestId.value);
      await (tree.props.action as (data: FormData) => Promise<void>)(data);
    };
    await submit(tree);
    tree = h.render("SophiaAskForm", props);
    let resetPrevented = 0;
    (tree.props.onReset as (event: { preventDefault: () => void }) => void)({ preventDefault() { resetPrevented++; } });
    assert.equal(resetPrevented, 1, "a resolved popup action must not let React reset the retry payload");
    assert.equal(find(tree, element => element.type === "textarea")!.props.value, "Please delete my data");
    assert.equal(find(tree, element => element.type === "input" && element.props.name === "requestId")!.props.value, firstId, "React's form reset must reapply the controlled retry ID");
    assert.equal(requestId.value, firstId);
    assert.equal(failures, 1);
    assert.equal(successes, 0);
    fail = false;
    await submit(tree);
    tree = h.render("SophiaAskForm", props);
    assert.equal(find(tree, element => element.type === "textarea")!.props.value, "");
    assert.equal(find(tree, element => element.type === "input" && element.props.name === "requestId")!.props.value, "");
    assert.equal(requestId.value, "");
    assert.deepEqual(calls, [
      { question: "Please delete my data", requestId: firstId },
      { question: "Please delete my data", requestId: firstId },
    ]);
    assert.equal(successes, 1);
  });

  it("lets a full-page action redirect error propagate", async () => {
    const redirect = Error("NEXT_REDIRECT");
    const h = form(async () => { throw redirect; });
    let failures = 0;
    const tree = h.render("SophiaAskForm", { variant: "page", chatId: null, onFailed() { failures++; } });
    assert.equal(tree.props.onReset, undefined);
    await assert.rejects((tree.props.action as (data: FormData) => Promise<void>)(new FormData()), error => error === redirect);
    assert.equal(failures, 0);
  });
});
