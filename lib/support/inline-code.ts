/**
 * Sophia's approved help articles write in-app locations as inline code, e.g. "`/app/accounts/new`"
 * (KB-001). Messages are plain text, so the backticks used to show literally. This splits text on
 * those spans: a span that is a safe internal app path becomes a link, any other span keeps its
 * words and loses the backticks. Pure and dependency-free; it never produces HTML.
 */
export type MessagePart = { kind: "text"; text: string } | { kind: "link"; href: string };

/** `/app` or `/app/a/b`: no scheme, `//`, `..`, query, fragment, backslash or whitespace. */
const SAFE_APP_PATH = /^\/app(?:\/[A-Za-z0-9_-]+)*\/?$/;

export function isSafeAppPath(value: string): boolean {
  return SAFE_APP_PATH.test(value);
}

export function messageParts(text: string): MessagePart[] {
  const parts: MessagePart[] = [];
  let last = 0;
  const push = (chunk: string) => {
    if (!chunk) return;
    const prev = parts[parts.length - 1];
    if (prev?.kind === "text") prev.text += chunk;
    else parts.push({ kind: "text", text: chunk });
  };
  for (const match of text.matchAll(/`([^`\n]+)`/g)) {
    push(text.slice(last, match.index));
    const code = match[1]!;
    if (isSafeAppPath(code)) parts.push({ kind: "link", href: code });
    else push(code);
    last = match.index + match[0].length;
  }
  push(text.slice(last));
  return parts;
}
