import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";
import { describe, it } from "node:test";
import ts from "typescript";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

// Preserve offsets while hiding comments and literals for the Next implementation checks below.
function codeOnly(source: string): string {
  return source.replace(
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`/gu,
    (literal) => literal.replace(/[^\n]/gu, " "),
  );
}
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

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) && Boolean(ts.getModifiers(node)?.some((modifier) => modifier.kind === kind));
const serverDirective = (statements: ts.NodeArray<ts.Statement>) => {
  const first = statements[0];
  return Boolean(first && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "use server");
};
function unwrap(expression: ts.Expression): ts.Expression {
  while (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isTypeAssertionExpression(expression)) expression = expression.expression;
  return expression;
}

type Callable = { name: string; exportedAction: boolean; inline: boolean; body: string; calls: string[]; node: ts.FunctionLikeDeclaration };
function inspect(source: string, path: string, moduleOverride?: boolean) {
  // Syntax only: discovery never imports an action or contacts a provider/database.
  const parsed = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const serverModule = moduleOverride ?? serverDirective(parsed.statements);
  const fail = (detail: string): never => assert.fail(`${path}: unclassifiable action export: ${detail}`);
  const declared = new Map<string, Callable>();
  const types = new Set<string>();
  const values = new Set<string>();
  const code = codeOnly(source);
  const exports: { local: string; name: string }[] = [];
  const imports = new Map<string, { path: string; name: string }>();
  const inline: Callable[] = [];
  function callable(name: string, node: ts.FunctionLikeDeclaration): Callable {
    const body = node.body!;
    const calls: string[] = [];
    function visit(child: ts.Node) {
      // A nested function's invalidation is not evidence that its parent calls it.
      if (ts.isFunctionLike(child)) return;
      if (ts.isCallExpression(child) && ts.isIdentifier(child.expression)) calls.push(child.expression.text);
      ts.forEachChild(child, visit);
    }
    if (ts.isBlock(body)) ts.forEachChild(body, visit);
    else visit(body);
    const start = body.getStart(parsed);
    return { name, exportedAction: false, inline: false, body: ts.isBlock(body) ? code.slice(start + 1, body.end - 1) : code.slice(start, body.end), calls, node };
  }
  function register(name: string, node: ts.FunctionLikeDeclaration) {
    values.add(name);
    if (node.body) declared.set(name, callable(name, node));
  }
  for (const statement of parsed.statements) {
    const exported = serverModule && hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);
    if (ts.isImportDeclaration(statement) && ts.isStringLiteral(statement.moduleSpecifier)) {
      const bindings = statement.importClause?.namedBindings;
      if (!statement.importClause?.isTypeOnly && bindings && ts.isNamedImports(bindings)) {
        for (const specifier of bindings.elements) if (!specifier.isTypeOnly) imports.set(specifier.name.text, { path: statement.moduleSpecifier.text, name: (specifier.propertyName ?? specifier.name).text });
      }
    }
    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text ?? (isDefault ? "default" : undefined);
      if (name) { register(name, statement); if (exported) exports.push({ local: name, name: isDefault ? "default" : name }); }
      else if (exported) fail("anonymous function without a default export");
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        if (!ts.isIdentifier(declaration.name)) { if (exported) fail("destructured variable declaration"); continue; }
        const name = declaration.name.text;
        values.add(name);
        const initializer = declaration.initializer && unwrap(declaration.initializer);
        if (initializer && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))) register(name, initializer);
        if (exported) exports.push({ local: name, name });
      }
    } else if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
      types.add(statement.name.text);
    } else if (serverModule && ts.isExportAssignment(statement)) {
      const expression = unwrap(statement.expression);
      if (statement.isExportEquals) fail("export = is not a server action");
      if (ts.isIdentifier(expression)) exports.push({ local: expression.text, name: "default" });
      else if (ts.isArrowFunction(expression) || ts.isFunctionExpression(expression)) { register("default", expression); exports.push({ local: "default", name: "default" }); }
      else fail("default value is not a locally classifiable async function");
    } else if (serverModule && ts.isExportDeclaration(statement)) {
      if (statement.isTypeOnly) continue;
      const clause = statement.exportClause;
      if (clause && ts.isNamedExports(clause) && clause.elements.every((specifier) => specifier.isTypeOnly)) continue;
      if (statement.moduleSpecifier) fail("re-export from another module cannot be classified locally");
      if (!clause || !ts.isNamedExports(clause)) return fail("export must name local async functions");
      for (const specifier of clause.elements) if (!specifier.isTypeOnly) exports.push({ local: (specifier.propertyName ?? specifier.name).text, name: specifier.name.text });
    } else if (exported) fail(`unsupported declaration: ${ts.SyntaxKind[statement.kind]}`);
  }
  const actions = exports.filter(({ local }) => !types.has(local) || values.has(local)).map(({ local, name }) => {
    const fn = declared.get(local);
    if (!fn || !hasModifier(fn.node, ts.SyntaxKind.AsyncKeyword)) return fail(`${name} (local ${local}) is not a locally declared async function`);
    return { ...fn, name, exportedAction: true };
  });
  function visit(node: ts.Node) {
    if (ts.isFunctionLike(node) && "body" in node && node.body && ts.isBlock(node.body) && serverDirective(node.body.statements)) {
      if (!hasModifier(node, ts.SyntaxKind.AsyncKeyword)) fail("inline use server function must be async");
      const parent = node.parent;
      const name = node.name?.getText(parsed) ?? (ts.isVariableDeclaration(parent) ? parent.name.getText(parsed) : `inline@${parsed.getLineAndCharacterOfPosition(node.getStart(parsed)).line + 1}`);
      const fn = callable(name, node as ts.FunctionLikeDeclaration);
      // An exported module action carrying its own directive is still one endpoint.
      if (!actions.some((action) => action.node === node)) inline.push({ ...fn, inline: true, exportedAction: true });
    }
    ts.forEachChild(node, visit);
  }
  visit(parsed);
  const actionNames = actions.concat(inline).map(({ name }) => name);
  assert.equal(new Set(actionNames).size, actionNames.length, `${path}: duplicate action names need explicit scope classification`);
  return { serverModule, declared, actions: actions.concat(inline), imports };
}
function functions(source: string, path = "source", moduleOverride = true) {
  const result = inspect(source, path, moduleOverride);
  const exportedNodes = new Set(result.actions.map(({ node }) => node));
  return [...result.declared.values()].filter(({ node }) => !exportedNodes.has(node)).concat(result.actions);
}
function discover() {
  const found = new Map<string, ReturnType<typeof inspect>>();
  const skipped = new Set(["node_modules", ".next", ".agent", "tests"]);
  function walk(directory: string) {
    for (const entry of readdirSync(new URL(`../${directory}`, import.meta.url), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (skipped.has(entry.name)) continue;
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && /\.[cm]?[jt]sx?$/u.test(entry.name)) {
        const result = inspect(read(path), path);
        if (result.serverModule || result.actions.length) found.set(path, result);
      }
    }
  }
  for (const directory of ["app", "lib", "components"]) walk(directory);
  return found;
}

// Each endpoint must be listed, even when another action in the same file revalidates.
// Strings beginning "via " are verified against actual calls; all other strings are explicit exceptions.
type Classification = Record<string, Record<string, string>>;
const classifications: Classification = {
  "app/app/(home)/day-note-actions.ts": {
    "writeDayNoteAction": "via revalidatePath"
  },
  "app/app/accounts/actions.ts": {
    "createAccountAction": "via revalidatePath",
    "updateAccountAction": "via revalidatePath",
    "rebuildAccountDaysAction": "via revalidatePath",
    "archiveAccountAction": "via revalidatePath",
    "deleteAccountAction": "via revalidatePath",
    "setScopeAction": "via revalidatePath"
  },
  "app/app/admin/support/actions.ts": {
    "acceptIssueAction": "via apply",
    "reassignIssueAction": "via apply",
    "replyToTraderAction": "via apply",
    "handOffToEngineeringAction": "via apply",
    "markFixedAction": "via apply",
    "reopenIssueAction": "via apply",
    "linkDuplicateAction": "via apply",
    "addInternalNoteAction": "via apply",
    "placeHoldAction": "via revalidateIssue",
    "markHoldReviewedAction": "via apply",
    "liftHoldAction": "via revalidateIssue",
    "reapplyHoldAction": "via revalidateIssue",
    "liftOutOfSyncHoldAction": "via revalidateIssue"
  },
  "app/app/ai-coach/actions.ts": {
    "chooseCoachAction": "via revalidatePath",
    "saveStageAction": "via revalidatePath",
    "confirmBriefAction": "via revalidatePath"
  },
  "app/app/ai-coach/conversation-actions.ts": {
    "startConversationAction": "via revalidatePath",
    "sendMessageAction": "via revalidatePath",
    "requestReplyAction": "via revalidatePath",
    "deleteConversationAction": "via revalidatePath",
    "pinConversationAction": "via revalidatePath",
    "listConversationsAction": "Reads the trader's conversation history for the history sheet; saves nothing.",
    "subjectChoicesAction": "Reads trade/day/week subjects for the conversation picker; saves nothing.",
    "addCommitmentAction": "via revalidatePath",
    "settleCommitmentAction": "via revalidatePath"
  },
  "app/app/calendar/actions.ts": {
    "addEventAction": "via revalidatePath",
    "addNoteAction": "via revalidatePath",
    "deleteEventAction": "via revalidatePath",
    "deleteNoteAction": "via revalidatePath",
    "editEventAction": "via revalidatePath",
    "editNoteAction": "via revalidatePath"
  },
  "app/app/calendar/review-actions.ts": {
    "readDayReviewsAction": "Reads existing review statuses for one Calendar day; saves nothing."
  },
  "app/app/development/actions.ts": {
    "startFocusAction": "via revalidatePath",
    "changeFocusAction": "via revalidatePath"
  },
  "app/app/finance/actions.ts": {
    "saveEntryAction": "via guard",
    "deleteEntryAction": "via guard",
    "saveEvaluationAction": "via guard",
    "deleteEvaluationAction": "via guard",
    "saveAllocationAction": "via guard",
    "deleteAllocationAction": "via guard",
    "savePlanAction": "via guard"
  },
  "app/app/insights/actions.ts": {
    "wordInsightsAction": "via revalidatePath"
  },
  "app/app/playbook/actions.ts": {
    "createSetupAction": "via revalidatePath",
    "updateSetupAction": "via revalidatePath",
    "saveSetupNotesAction": "via revalidatePath",
    "setSetupFavoriteAction": "via revalidatePath",
    "setSetupStatusAction": "via revalidatePath",
    "deleteSetupAction": "via revalidatePath",
    "reserveExampleAction": "Reserves an unpublished Playbook example upload; finalizeExampleAction publishes and revalidates it.",
    "finalizeExampleAction": "via revalidateScreenshots",
    "abandonExampleAction": "Releases an unpublished failed Playbook upload slot; no saved example changes.",
    "updateExampleAction": "via revalidateScreenshots",
    "deleteExampleAction": "via revalidateScreenshots",
    "signExampleAction": "Signs a read URL for an existing Playbook chart; saves no tab-visible data."
  },
  "app/app/settings/actions.ts": {
    "setThemeAction": "via revalidatePath",
    "saveDisplayNameAction": "via revalidatePath",
    "saveCoachChoiceAction": "via revalidatePath",
    "saveCoachStyleAction": "via revalidatePath"
  },
  "app/app/support/actions.ts": {
    "askSophiaAction": "via revalidatePath",
    "sophiaChatAction": "Reads the trader's existing chat for the popup; saves nothing.",
    "endChatAction": "via revalidatePath",
    "talkToPersonAction": "via revalidatePath",
    "traderReplyAction": "via revalidatePath",
    "traderReopenAction": "via revalidatePath",
    "shareTradeAction": "via revalidatePath"
  },
  "app/app/trades/[tradeId]/journal-actions.ts": {
    "saveJournalAction": "via revalidatePath",
    "loadJournalAction": "Reads an existing trade journal; saves nothing."
  },
  "app/app/trades/[tradeId]/page.tsx": {
    "deleteInContext": "via deleteTradeAction"
  },
  "app/app/trades/actions.ts": {
    "createTradeAction": "via revalidatePath",
    "updateTradeAction": "via revalidatePath",
    "deleteTradeAction": "via revalidatePath",
    "deleteTradesAction": "via revalidatePath",
    "saveTradeReviewAction": "via revalidatePath",
    "reserveScreenshotAction": "Reserves an unpublished trade screenshot upload; finalizeScreenshotAction publishes and revalidates it.",
    "finalizeScreenshotAction": "via revalidatePath",
    "abandonScreenshotAction": "Releases an unpublished failed trade upload slot; no saved screenshot changes.",
    "deleteScreenshotAction": "via revalidatePath",
    "signScreenshotOriginalAction": "Signs a read URL for an existing trade screenshot original; saves no tab-visible data."
  },
  "app/app/trades/import/actions.ts": {
    "importJobStatusAction": "Reads durable legacy-import job status for the wizard; saves nothing.",
    "previewImportAction": "Parses the uploaded legacy CSV and returns a duplicate-checked preview; persists nothing.",
    "importAction": "via resumeImportAction",
    "commitImportAction": "via revalidatePath"
  },
  "app/app/trades/import/batch-actions.ts": {
    "applyImportDraftBatchAction": "Saves only staged review edits; the wizard consumes the returned mutation, with no committed trade changes.",
    "confirmImportDetailsBatchAction": "Saves only staged detail confirmations; the wizard consumes the returned mutation, with no committed trade changes."
  },
  "app/app/trades/import/enrichment-actions.ts": {
    "listEnrichmentUnitsAction": "Reads candidate financial enrichment units for the current wizard session; saves nothing.",
    "previewEnrichmentUnitAction": "Stores only an enrichment proof preview under the import session; saved trade finances remain unchanged.",
    "readEnrichmentPreviewAction": "Reads the staged enrichment proof preview for the wizard; saves nothing.",
    "applyEnrichmentUnitAction": "covered by the import wizard close refresh (D-TF3)",
    "readEnrichmentReceiptAction": "Reads immutable evidence of an already applied enrichment; saves nothing."
  },
  "app/app/trades/import/handoff-actions.ts": {
    "approveImportSessionPreviewAction": "Covered by the import wizard close refresh and cross-tab saved broadcast (D-TF3); its subsequent successful legacy resume also revalidates while open. Remount initialize refetches sessions/hinted progress; history requires an explicit Load/Refresh click.",
    "readImportSessionHandoffAction": "Reads the approved session handoff and linked job state for the wizard; saves nothing."
  },
  "app/app/trades/import/inspection-actions.ts": {
    "getImportSessionInspectionAction": "Reads source inspection columns/pages for the wizard; saves nothing."
  },
  "app/app/trades/import/job-actions.ts": {
    "getImportJobProgressAction": "Reads current import job progress for the wizard; saves nothing.",
    "listImportJobPageAction": "Reads paginated import job history for the wizard; saves nothing.",
    "controlImportJobAction": "covered by the import wizard close refresh (D-TF3)",
    "archiveImportSessionSourceAction": "Archives completed-job source/session evidence only; committed trades and aggregates are unchanged and the wizard consumes the returned archive.",
    "getArchivedImportSessionAction": "Reads archived source/session evidence for the wizard; saves nothing."
  },
  "app/app/trades/import/learning-actions.ts": {
    "offerSharedImportLayoutAction": "Offers only column-layout learning metadata from the staged session; no committed trade data changes."
  },
  "app/app/trades/import/mapping-actions.ts": {
    "saveImportMappingAction": "Saves a reusable column mapping for the import wizard; the wizard consumes the returned mapping and other tabs do not render it.",
    "readImportMappingAction": "Reads one saved column mapping for the wizard; saves nothing.",
    "listImportMappingsAction": "Reads saved column mappings for the wizard picker; saves nothing.",
    "removeImportMappingAction": "Removes a saved column mapping used only by the wizard picker; no committed trade data changes.",
    "applyImportMappingAction": "Copies a saved mapping into staged session review state; no committed trade data changes."
  },
  "app/app/trades/import/platform-actions.ts": {
    "setImportPlatformAction": "Saves only the current import session platform selection; no committed trade data changes.",
    "readImportPlatformAction": "Reads the current import session platform selection; saves nothing."
  },
  "app/app/trades/import/preset-actions.ts": {
    "listImportProviderPresetsAction": "Reads applicable column presets for the current wizard session; saves nothing.",
    "applyImportProviderPresetAction": "Applies column defaults only to staged session review state; no committed trade data changes."
  },
  "app/app/trades/import/preview-actions.ts": {
    "buildImportSessionPreviewAction": "Stores an evaluated preview under the staged session; creates no committed trades.",
    "readImportSessionPreviewAction": "Reads the staged preview and receipt for the wizard; saves nothing.",
    "readImportSessionPreviewPageAction": "Reads one staged preview page for the wizard; saves nothing.",
    "returnImportSessionToReviewAction": "Returns a staged preview to review and invalidates its receipt; committed trades remain unchanged."
  },
  "app/app/trades/import/recovery-actions.ts": {
    "getImportSessionPreviewRecoveryAction": "Reads a coherent staged-preview recovery snapshot; it does not resume or commit trades."
  },
  "app/app/trades/import/workflow-actions.ts": {
    "beginImportSessionAction": "Reserves a staged wizard session and returns its view; creates no committed trades.",
    "acceptImportUploadAction": "Stores CSV source and draft metadata under the staged session; creates no committed trades.",
    "getImportSessionAction": "Reads the current staged session view for the wizard; saves nothing.",
    "listImportSessionsAction": "Reads staged/resumable session views for the wizard; saves nothing.",
    "removeImportSessionAction": "Removes an unlinked staged session only; committed jobs/trades are protected and unchanged.",
    "getImportSessionReviewAction": "Reads staged mappings, confirmations and review state for the wizard; saves nothing.",
    "applyImportSessionReviewAction": "Saves staged mappings/confirmations only and returns the mutation to the wizard; no committed trade data changes."
  },
  "app/app/trial-note-actions.ts": {
    "writeTrialNoteAction": "via revalidatePath"
  },
  "app/dev/app-check/scenario-action.ts": {
    "runCoachScenario": "QA scenario refuses unless NODE_ENV and VERTSAI_ENV are development, then requires both Firebase project IDs to match DEVELOPMENT_PROJECT_ID."
  },
  "app/dev/app-check/server-probe-action.ts": {
    "serverGeminiProbe": "QA Gemini probe calls devOnlyRefusal before dispatch; NODE_ENV and VERTSAI_ENV must be development and Firebase project IDs must match DEVELOPMENT_PROJECT_ID."
  },
  "app/dev/coach-qa/seed-action.ts": {
    "seedCoachQa": "Synthetic Coach seed calls refusal before writes; NODE_ENV and VERTSAI_ENV must be development and both Firebase project IDs must match DEVELOPMENT_PROJECT_ID.",
    "setQaBrief": "Synthetic Coach brief calls refusal before writes; NODE_ENV and VERTSAI_ENV must be development and both Firebase project IDs must match DEVELOPMENT_PROJECT_ID."
  },
  "app/dev/insights-qa/seed-action.ts": {
    "seedInsightsQa": "Primary synthetic Insights seed delegates to seed/refusal; NODE_ENV and VERTSAI_ENV must be development and both Firebase project IDs must match DEVELOPMENT_PROJECT_ID.",
    "seedInsightsQaSecond": "CAD synthetic Insights seed delegates to seed/refusal; NODE_ENV and VERTSAI_ENV must be development and both Firebase project IDs must match DEVELOPMENT_PROJECT_ID."
  },
  "lib/billing/actions.ts": {
    "dismissTrialNotice": "via revalidatePath"
  }
};

function resolveActionImport(from: string, specifier: string, found: Map<string, ReturnType<typeof inspect>>) {
  const base = specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? posix.normalize(posix.join(posix.dirname(from), specifier)) : null;
  return base && [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find((path) => found.has(path));
}
function revalidationVia(path: string, fn: Callable, found: Map<string, ReturnType<typeof inspect>>, seen = new Set<ts.Node>()): string | undefined {
  if (seen.has(fn.node)) return;
  seen.add(fn.node);
  const file = found.get(path)!;
  for (const name of fn.calls) {
    const imported = file.imports.get(name);
    if (imported?.path === "next/cache" && ["revalidatePath", "revalidateTag"].includes(imported.name)) return name;
    const local = file.declared.get(name);
    if (local && revalidationVia(path, local, found, seen)) return name;
    if (imported) {
      const target = resolveActionImport(path, imported.path, found);
      const action = target && found.get(target)!.actions.find((candidate) => candidate.name === imported.name);
      if (target && action && revalidationVia(target, action, found, seen)) return name;
    }
  }
}
const callsRevalidate = (body: string) => /\b(?:revalidatePath|revalidateTag)\s*\(/u.test(body);

function assertClassification(path: string, file: ReturnType<typeof inspect>, table: Classification, found: Map<string, ReturnType<typeof inspect>>) {
  assert.ok(Object.hasOwn(table, path), `${path}: discovered server-action file is missing from classification table`);
  const rows = table[path];
  assert.deepEqual(Object.keys(rows).sort(), file.actions.map(({ name }) => name).sort(), `${path}: missing or stale action classifications`);
  for (const action of file.actions) {
    const classification = rows[action.name];
    assert.ok(classification.trim() && !classification.includes("\n"), `${path}:${action.name}: give a specific one-line classification`);
    const via = revalidationVia(path, action, found);
    if (classification.startsWith("via ")) assert.equal(via, classification.slice(4), `${path}:${action.name}: revalidation call chain changed or disappeared`);
    else assert.equal(via, undefined, `${path}:${action.name}: now revalidates; remove obsolete exception`);
  }
}

describe("TAB-FLASH-001: same-device saves invalidate every kept page", () => {
  it("covers approval on wizard close; mount refetches sessions/hinted progress, not job history", () => {
    const path = "app/app/trades/import/handoff-actions.ts", name = "approveImportSessionPreviewAction";
    const action = functions(read(path), path).find(action => action.name === name);
    assert.ok(action);
    assert.equal(callsRevalidate(action.body), false, "approval must not revalidate the open wizard");
    assert.match(classifications[path][name], /^Covered by the import wizard close refresh and cross-tab saved broadcast/u);
    for (const path of ["components/app/import/TradeImportEntry.tsx", "components/app/import-flow/ImportFlow.tsx"]) {
      const code = codeOnly(read(path));
      assert.match(code, /\buseImportCloseRefresh\s*\(\s*\)/u);
      assert.match(code, /\bcontroller\.initialize\s*\(\s*\)/u);
    }
    const hook = codeOnly(read("components/app/import/useImportCloseRefresh.ts"));
    assert.match(hook, /session\.close\(\)/u);
    assert.match(hook, /\bconst\s+marked\s*=\s*clearFreshnessMark\(\);\s*if\s*\(decision\.refresh\s*\|\|\s*marked\)\s*router\.refresh\(\)/u);
    assert.match(hook, /if\s*\(decision\.broadcast\)\s*postDataSaved\(\)/u);
    const controller = read("lib/trading/import/import-ui-state.ts");
    const approve = codeOnly(controller.slice(controller.indexOf("async approve()"), controller.indexOf("async resume()")));
    assert.match(approve, /const handoff = take\(result\);[\s\S]*this\.onSavedDataChanged\(\)/u);
    assert.match(approve, /await this\.resumeOnce\(valid\)/u);
    assert.match(approve, /await this\.port\.resume\(ref\.accountId, handoff\.jobId\)/u);
    const initialize = codeOnly(controller.slice(controller.indexOf("async initialize()"), controller.indexOf("async refresh()")));
    assert.match(initialize, /await this\.port\.list\(this\.state\.accountId\)/u);
    assert.match(initialize, /if\s*\(this\.state\.jobId\)\s*await this\.readJob\(valid\)/u);
    assert.doesNotMatch(initialize, /\.history\(|\.jobPage[!(]/u);
    const readJob = codeOnly(controller.slice(controller.indexOf("private async readJob("), controller.indexOf("async refreshJob()")));
    assert.match(readJob, /await this\.port\.progress\(/u);
    const port = codeOnly(read("components/app/import/import-client-port.ts"));
    assert.match(port, /progress:jobs\.getImportJobProgressAction/u);
    assert.match(port, /jobPage:jobs\.listImportJobPageAction/u);
    assert.match(port, /resume:[\s\S]*return importAction\(EMPTY_IMPORT_STATE, form\)/u);
    assert.match(read("components/app/import/import-client-port.ts"), /form\.set\("intent", "resume"\)/u);
    const legacyActions = functions(read("app/app/trades/import/actions.ts"));
    const dispatch = legacyActions.find(action => action.name === "importAction");
    const resume = legacyActions.find(action => action.name === "resumeImportAction");
    assert.ok(dispatch && resume);
    assert.match(dispatch.body, /return resumeImportAction\(previous, formData\)/u);
    assert.match(resume.body, /await resumeImport\(uid, accountId, importId\);\s*revalidatePath\(/u);
    const history = codeOnly(read("components/app/import/ImportJobHistory.tsx"));
    assert.doesNotMatch(history, /\buseEffect\b|setInterval|setTimeout|visibilitychange/u);
    assert.match(history, /onClick=\{\(\)=>void controller\.history\(/u);
  });
  it("covers enrichment and continue-once through both wizard close hooks without server revalidation", () => {
    for (const path of ["components/app/import/TradeImportEntry.tsx", "components/app/import-flow/ImportFlow.tsx"]) {
      assert.match(codeOnly(read(path)), /\buseImportCloseRefresh\s*\(\s*\)/u);
    }
    for (const [path, name] of [
      ["app/app/trades/import/enrichment-actions.ts", "applyEnrichmentUnitAction"],
      ["app/app/trades/import/job-actions.ts", "controlImportJobAction"],
    ]) {
      const action = functions(read(path), path).find(action => action.name === name);
      assert.ok(action);
      assert.equal(callsRevalidate(action.body), false, `${name}: defer freshness until wizard close`);
      assert.equal(classifications[path][name], "covered by the import wizard close refresh (D-TF3)");
    }
    assert.ok(Object.values(classifications).every(rows => Object.values(rows).every(value => !value.startsWith("GAP:"))));
  });
  for (const kind of ["const", "let", "var"]) {
    for (const initializer of ["async () => {}", "async function () {}", "async function named() {}", "async () => revalidatePath('/app')"]) {
      it(`enumerates exported ${kind} callables: ${initializer}`, () => {
        const extracted = functions(`export ${kind} save = ${initializer};`);
        assert.deepEqual(extracted.map(({ name, exportedAction }) => ({ name, exportedAction })), [{ name: "save", exportedAction: true }]);
        assert.equal(callsRevalidate(extracted[0].body), initializer.includes("revalidatePath"));
      });
    }
  }
  it("resolves export lists, aliases and declarations after the export", () => {
    const extracted = functions(`export { a, b as c }; const a = async () => {}; async function b() { revalidatePath('/app'); } const decoy = 'export const fake = async () => {}'; // export default async function () {}`);
    assert.deepEqual(extracted.map(({ name, exportedAction }) => ({ name, exportedAction })), [{ name: "a", exportedAction: true }, { name: "c", exportedAction: true }]);
    assert.equal(callsRevalidate(extracted[0].body), false);
    assert.equal(callsRevalidate(extracted[1].body), true);
  });
  for (const source of [
    'export { x } from "./elsewhere";', 'export * from "./elsewhere";', "export { missing };",
    "const value = 1; export { value as save };", "export const save = importedFunction;",
    "export const value = 1;", "export let save = () => {};", "export function save() {}",
    "export default importedFunction;", "export default 1;", "export default (() => {});", "export default function named() {}",
  ]) {
    it(`rejects unclassifiable or non-async value exports: ${source}`, () => {
      assert.throws(() => functions(source, "example/actions.ts"), /example\/actions\.ts: unclassifiable action export:/u);
    });
  }
  for (const source of [
    "export default async function () {}", "export default async function named() {}", "export default (async () => {});",
    "const save = async () => {}; export { save as default };", "const save = async () => {}; export default save;",
  ]) {
    it(`classifies locally provable async default exports: ${source}`, () => {
      assert.deepEqual(functions(source).filter(({ exportedAction }) => exportedAction).map(({ name }) => name), ["default"]);
    });
  }
  it("ignores erased type/interface exports, including type lists and re-exports", () => {
    const source = `export interface State {} export type Result = State; type Local = State; export { Local }; export type { Other } from './types'; export { type More } from './types'; export const save = async () => {};`;
    assert.deepEqual(functions(source).map(({ name }) => name), ["save"]);
    assert.deepEqual(inspect('"use server"; export type State = { ok: boolean };', "types.ts").actions, []);
    assert.throws(() => inspect('"use server"; export type State = {}; export const EMPTY = {};', "state.ts"), /EMPTY.*not a locally declared async function/u);
    assert.throws(() => inspect('"use server"; export type State = {}; export const State = {};', "state.ts"), /State.*not a locally declared async function/u);
    assert.deepEqual(functions('export interface save {} export async function save() {}').map(({ name }) => name), ["save"]);
  });
  it("discovers only the first statement directive after comments/whitespace", () => {
    assert.equal(inspect(' /* leading */\n // comment\n "use server"; export const save = async () => {};', "actions.ts").serverModule, true);
    for (const source of [
      '// "use server";\n export const EMPTY = {};', '/* "use server" */ export const EMPTY = {};',
      'const text = "use server";', '"use strict"; "use server";', '; "use server";', '(`use server`);',
      'function ordinary() { const text = "use server"; }', 'function ordinary() { /* "use server" */ }',
      'async function ordinary() { "other"; "use server"; }',
    ]) {
      const result = inspect(source, "ordinary.ts");
      assert.equal(result.serverModule, false);
      assert.deepEqual(result.actions, []);
    }
    for (const path of ["lib/trading/accounts.ts", "lib/trading/import/preview.ts", "app/app/finance/finance-action-state.ts"]) {
      const result = inspect(read(path), path);
      assert.equal(result.serverModule, false, `${path}: comment mentions are not directives`);
      assert.deepEqual(result.actions, []);
    }
  });
  it("discovers nested declarations, arrows, expressions and anonymous inline actions in TSX", () => {
    const source = `export default function Page() {
      async function save() { /* comment */ "use server"; }
      const arrow = async () => { "use server"; };
      const expression = async function () { "use server"; };
      return <form action={async () => { "use server"; }} />;
    }`;
    const result = inspect(source, "page.tsx");
    assert.equal(result.serverModule, false);
    assert.deepEqual(result.actions.map(({ name }) => name), ["save", "arrow", "expression", "inline@5"]);
    assert.ok(result.actions.every(({ inline }) => inline));
    assert.throws(() => inspect('function save() { "use server"; }', "page.tsx"), /inline use server function must be async/u);
    assert.equal(inspect('"use server"; export async function save() { "use server"; }', "actions.ts").actions.length, 1);
  });
  it("extracts complete nested bodies independently of object types, literals and comments", () => {
    const extracted = functions(`export async function nested(input: { value: string }): Promise<{ ok: boolean }> {
      const text = "} revalidatePath("; // } revalidatePath(
      if (input.value) { const result = { ok: true }; void result; }
      revalidatePath("/app/trades");
    }
    export async function next() { /* revalidatePath( */ return { message: "revalidatePath(" }; }`);
    assert.deepEqual(extracted.map(({ name }) => name), ["nested", "next"]);
    assert.ok(callsRevalidate(extracted[0].body));
    assert.ok(!callsRevalidate(extracted[1].body));
  });
  it("proves transitive helpers, revalidateTag aliases and imported action delegates without nested-function decoys", () => {
    const path = "app/actions.ts";
    const source = `"use server"; import { revalidateTag as invalidate } from "next/cache";
      function refresh() { invalidate('trades', 'max'); }
      function helper() { refresh(); }
      export const save = async () => { helper(); };
      export const decoy = async () => { const unused = () => { invalidate('trades'); }; void unused; };
      export const fake = async () => { const text = 'invalidate('; /* invalidate() */ };`;
    const file = inspect(source, path);
    const inlinePath = "app/page.tsx";
    const inline = inspect(`import { save as persist } from './actions'; async function wrapper() { "use server"; return persist(); }`, inlinePath);
    const found = new Map([[path, file], [inlinePath, inline]]);
    assert.equal(revalidationVia(path, file.actions[0], found), "helper");
    assert.equal(revalidationVia(path, file.actions[1], found), undefined);
    assert.equal(revalidationVia(path, file.actions[2], found), undefined);
    assert.equal(revalidationVia(inlinePath, inline.actions[0], found), "persist");
    const cyclic = inspect('"use server"; function a() { b(); } function b() { a(); } export async function save() { a(); }', path);
    assert.equal(revalidationVia(path, cyclic.actions[0], new Map([[path, cyclic]])), undefined);
  });
  it("fails missing files/actions and stale classifications, including newly revalidating exceptions", () => {
    const path = "app/new-actions.ts", file = inspect('"use server"; export async function save() {}', path), found = new Map([[path, file]]);
    assert.throws(() => assertClassification(path, file, {}, found), /missing from classification table/u);
    assert.throws(() => assertClassification(path, file, { [path]: {} }, found), /missing or stale action/u);
    assert.throws(() => assertClassification(path, file, { [path]: { save: "Read only.", removed: "Read only." } }, found), /missing or stale action/u);
    assert.throws(() => assertClassification(path, file, { [path]: { save: "via revalidatePath" } }, found), /call chain changed or disappeared/u);
    const changed = inspect('"use server"; import { revalidatePath } from "next/cache"; export async function save() { revalidatePath("/app"); }', path);
    assert.throws(() => assertClassification(path, changed, { [path]: { save: "Read only." } }, new Map([[path, changed]])), /remove obsolete exception/u);
  });

  const discovered = discover();
  it("has no missing or stale file classifications across app, lib and components", () => {
    assert.deepEqual([...discovered.keys()].sort(), Object.keys(classifications).sort(), "update the explicit file/action table for new or removed server actions");
  });
  for (const [path, file] of discovered) {
    describe(path, () => {
      it("lists every action and no stale entries", () => assertClassification(path, file, classifications, discovered));
      for (const action of file.actions) {
        const classification = classifications[path]?.[action.name];
        it(`${action.name}: ${classification ?? "UNCLASSIFIED"}`, () => {
          assert.ok(classification, `${path}:${action.name}: missing classification`);
          const via = revalidationVia(path, action, discovered);
          if (classification.startsWith("via ")) assert.equal(via, classification.slice(4));
          else assert.equal(via, undefined, "remove the stale allowlist reason now that this action revalidates");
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
    const serverFunctions = functions(read("node_modules/next/dist/server/web/spec-extension/revalidate.js"), "revalidate.js", false);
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
