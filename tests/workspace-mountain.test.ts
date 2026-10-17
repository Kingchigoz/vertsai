import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

/*
 * The mountain behind the workspaces that keep it (Accounts and Account Detail; Finance, Calendar,
 * Playbook, Insights, the account forms and Coach dropped it on 2026-10-14) is one component, drawn by a page and by the loading
 * boundary it streams in behind. Two failures are invisible in a still frame and obvious
 * in motion: a page with a mountain behind a skeleton without one (the mountain pops in
 * after the heading on a cold visit), and a skeleton with a mountain in front of a page
 * without one (it flashes and vanishes). These check the route tree for both, by parsing
 * every page and loading file. Paint timing itself is measured in production Chrome.
 */

const ROOT = new URL("..", import.meta.url).pathname;
const APP = join(ROOT, "app/app");

function files(dir: string, name: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return files(path, name);
    return entry === name ? [path] : [];
  });
}

/** Every JSX tag a file renders, and every module it imports. */
function read(path: string) {
  const source = readFileSync(path, "utf8");
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const tags = new Set<string>();
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) tags.add(node.tagName.getText());
    node.forEachChild(visit);
  };
  visit(file);
  const imports = file.statements.filter(ts.isImportDeclaration).map((d) => (d.moduleSpecifier as ts.StringLiteral).text);
  return { tags, imports };
}

/** The loading boundary a route streams in behind: its own, or the nearest ancestor's. */
function boundaryOf(page: string): string | null {
  for (let dir = dirname(page); dir.startsWith(APP); dir = dirname(dir)) {
    const loading = join(dir, "loading.tsx");
    if (existsSync(loading)) return loading;
  }
  return null;
}

const MOUNTAIN_PAGE_TAGS = ["WorkspaceBackdrop"];
const drawsMountain = (tags: Set<string>) => MOUNTAIN_PAGE_TAGS.some((tag) => tags.has(tag));

/*
 * A workspace whose shell persists across its pages (Coach) draws the mountain in a layout
 * rather than in each page. Such a page is drawn with the mountain, and the skeleton that
 * matters for it is the one ABOVE that layout: a loading file in the layout's own folder is
 * nested inside the layout and never stands in for it.
 */
const mountainLayouts = files(APP, "layout.tsx").filter((path) => drawsMountain(read(path).tags));
const layoutAbove = (page: string) => mountainLayouts.find((layout) => page.startsWith(dirname(layout) + "/"));
function boundaryAbove(layout: string): string | null {
  for (let dir = dirname(dirname(layout)); dir.startsWith(APP); dir = dirname(dir)) {
    const loading = join(dir, "loading.tsx");
    if (existsSync(loading)) return loading;
  }
  return null;
}
const pages = files(APP, "page.tsx").map((path) => {
  const own = read(path);
  const layout = layoutAbove(path);
  /* Drawn by its persistent layout: tagged as drawing it, and arriving behind the skeleton above that layout. */
  return layout ? { path, imports: own.imports, tags: new Set([...own.tags, "WorkspaceBackdrop"]), boundary: boundaryAbove(layout) } : { path, ...own, boundary: undefined };
});
/*
 * Trades' boundary also serves the importer, which has no mountain, so it cannot wrap every
 * frame. Its list frames draw the same cookie-themed mountain inside TradesEntryLoading
 * (pinned by tests/trades-loading-state.test.ts) and count as drawing it here.
 */
const loadingDrawsMountain = (path: string) => read(path).tags.has("WorkspaceLoadingBackdrop");
/* For the Trades list only: its delegate draws the mountain; the importer's frame does not. */
const loadingDrawsMountainFor = (path: string, page: string) => loadingDrawsMountain(path) || (name(page) === "app/app/trades/page.tsx" && read(path).tags.has("TradesEntryLoading"));
const name = (path: string) => relative(ROOT, path);

describe("the workspace mountain", () => {
  it("is drawn by every workspace this treatment was approved for", () => {
    const expected = [
      "app/app/accounts/page.tsx",
      "app/app/accounts/[accountId]/page.tsx",
    ];
    for (const path of expected) {
      const page = pages.find((p) => name(p.path) === path);
      assert.ok(page, `${path} exists`);
      assert.ok(drawsMountain(page.tags), `${path} draws the mountain`);
    }
  });

  it("never arrives after the heading: every page that draws it loads behind a skeleton that draws it too", () => {
    const late = pages
      .filter((page) => drawsMountain(page.tags))
      .filter((page) => {
        /*
         * A persistent layout with no loading boundary above it is itself the first frame
         * drawn, mountain included (Coach's room), so nothing can arrive before it.
         */
        if (page.boundary === null) return false;
        const boundary = page.boundary !== undefined ? page.boundary : boundaryOf(page.path);
        return !boundary || !loadingDrawsMountainFor(boundary, page.path);
      })
      .map((page) => name(page.path));
    assert.deepEqual(late, []);
  });

  it("never flashes and vanishes: every page behind a mountain skeleton draws the mountain itself", () => {
    const vanishing = pages
      .filter((page) => page.tags.size > 0) // a page that only redirects renders nothing
      .filter((page) => {
        const boundary = boundaryOf(page.path);
        return boundary && loadingDrawsMountain(boundary) && !drawsMountain(page.tags);
      })
      .map((page) => name(page.path));
    assert.deepEqual(vanishing, []);
  });

  it("has one definition: no other workspace file draws the mountain plates", () => {
    const sources = [...walkTsx(join(ROOT, "components/app")), ...walkTsx(APP)];
    const drawing = sources
      .filter((path) => read(path).imports.some((m) => /\/brand\/mountain(-light)?\.png$/.test(m)))
      .map(name);
    assert.deepEqual(drawing, ["components/app/WorkspaceMountain.tsx"]);
  });

  // MOBILE-GLITCH-001 (intentional update): the loading frame now resolves its theme through
  // loadingTheme(), which reads the theme cookie first and only without a valid cookie asks the
  // per-request cached session and the stored preference (a first load after sign-in on a phone
  // with no cookie). The backdrop itself still touches no session or database directly.
  it("resolves the loading theme cookie-first through loadingTheme: no direct session or database", () => {
    const { imports } = read(join(ROOT, "components/app/WorkspaceLoadingBackdrop.tsx"));
    assert.ok(imports.includes("./workspace-theme"));
    assert.deepEqual(imports.filter((m) => /firestore|firebase|auth|preferences|next\/headers/.test(m)), []);
    const helper = readFileSync(join(ROOT, "components/app/workspace-theme.ts"), "utf8");
    const body = helper.slice(helper.indexOf("export async function loadingTheme"));
    const cookie = body.indexOf("cookies()");
    const session = body.indexOf("getRequestSessionUser()");
    assert.ok(cookie > 0 && session > cookie, "the cookie is read before any session lookup");
    assert.match(body.slice(0, body.indexOf("\n}\n")), /if \(cookieTheme\) return cookieTheme;/);
  });
});

function walkTsx(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) return walkTsx(path);
    return /\.tsx?$/.test(entry) ? [path] : [];
  });
}
