import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { detailRoute, renderComponent, assertHeaderEdit, trade } from "./helpers/trades-ux-behavior.ts";

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const panel = read("components/app/TradeReview.tsx");
const detail = read("app/app/trades/[tradeId]/page.tsx");
const actions = read("app/app/trades/actions.ts");
const repository = read("lib/firestore/reviews.ts");
const trades = read("lib/firestore/trades.ts");

describe("where a review is offered", () => {
  it("has no product detail panel or legacy disclosure under any tab or query", async () => {
    for (const hasSetup of [false,true]) for(const tab of ["overview","chart","fills","journal"] as const) for(const show of [false,true]) {
      const result=await detailRoute({hasSetup,tab,show});
      assert.equal(result.reviewProps,null);assert.deepEqual(result.reads.filter(r=>r.kind==="review"),[]);
    }
    const form=read("components/app/TradeForm.tsx");
    for(const retired of ["TradeReview","adherence","name=\"notes\"","name=\"reflection\""])assert.equal(form.includes(retired),false);
    for(const retired of ["TradeNoteCard","TradeReview","Earlier notes and review","legacyHref"])assert.equal(detail.includes(retired),false);
  });

  it("waits to be asked rather than opening a questionnaire", () => {
    assert.match(panel, /The numbers show what happened\. Your review records how you traded it\./);
    assert.match(panel, /Review this trade/);
    // The empty state renders prose and one button, not the form.
    const empty = panel.slice(panel.indexOf("Deliberately not a form"), panel.indexOf("/* ─", panel.indexOf("Deliberately not a form")));
    assert.equal(empty.includes("<ReviewForm"), false);
  });

  it("shows a summary once saved, not the form left standing open", () => {
    assert.match(panel, /\) : editing \? \(\n\s*<ReviewForm/);
    assert.match(panel, /\) : review \? \(\n\s*<ReviewSummary/);
    assert.match(panel, /Edit review/);
    assert.match(panel, /Keep reviewing honestly\. Patterns become useful when they repeat\./);
  });

  it("does not read malformed or unavailable retired reviews even with the old disclosure query", async () => {
    for(const hasSetup of [false,true]) for(const failure of [Error("unexpected"),Object.assign(Error("permission denied"),{code:7}),Error("storage unavailable")]) {
      const result=await detailRoute({malformed:true,hasSetup,failure});
      assert.equal(result.reviewProps,null);assert.deepEqual(result.reads.filter(r=>r.kind==="review"),[]);
    }
    // The retained reusable renderer still refuses to turn corrupt saved review data into a new form.
    for(const hasSetup of [false,true]) {
      const html=renderComponent("components/app/TradeReview.tsx","TradeReview",{tradeId:trade.id,hasSetup,review:null,unavailable:true,saveReview:()=>{throw Error("Unexpected save");}});
      assert.match(html,/role="alert"/);assert.match(html,/stored record is inconsistent/);assert.doesNotMatch(html,/Review this trade|<form|<textarea/);
    }
  });

  it("prints only the reflections that were written", () => {
    for (const field of ["wentWell", "differently", "mindset"]) {
      assert.match(panel, new RegExp(`\\{review\\.${field} \\? \\(`), field);
    }
  });

  it("reads back in the words the trader was asked in", () => {
    const summary = panel.slice(panel.indexOf("function ReviewSummary"), panel.indexOf("/* ─", panel.indexOf("function ReviewSummary")));

    for (const label of [
      "What affected this trade?",
      "What went well?",
      "What would you do differently?",
      "Mindset at the time",
      "Execution",
    ]) {
      assert.ok(summary.includes(label), label);
    }
    // The adherence heading still follows whether the trade has a setup.
    assert.match(summary, /label=\{adherenceSummaryLabel\(hasSetup\)\}/);

    // The old shorthand headings are gone.
    for (const old of ['label="Affected by"', 'label="Would do differently"', 'label="Mindset"']) {
      assert.equal(summary.includes(old), false, old);
    }
  });

  it("gives the written answers the full width, and the two choices a row", () => {
    const summary = panel.slice(panel.indexOf("function ReviewSummary"), panel.indexOf("/* ─", panel.indexOf("function ReviewSummary")));

    // Only the first row is two columns; nothing below it is split.
    assert.equal(summary.match(/sm:grid-cols-2/g)?.length, 1);
    const belowChoices = summary.slice(summary.indexOf("What affected this trade?"));
    assert.equal(belowChoices.includes("grid-cols"), false, "a reflection must not be columned");

    assert.match(summary, /<div className="space-y-8">/, "room between the sections");
    assert.equal(summary.match(/max-w-prose whitespace-pre-wrap/g)?.length, 3);
  });

  /*
   * Four observations joined by middots read as one phrase the trader never wrote.
   * Separated, each is its own thing — which is what they will be counted as later.
   */
  it("shows the factors as understated read-only tags", () => {
    const summary = panel.slice(panel.indexOf("function ReviewSummary"), panel.indexOf("/* ─", panel.indexOf("function ReviewSummary")));

    assert.equal(summary.includes('join(" · ")'), false, "the joined sentence is gone");
    assert.match(summary, /<ul className="flex flex-wrap gap-2">/);
    assert.match(summary, /<li\n\s+key=\{factor\}/);
    assert.match(summary, /border-line bg-surface-raised text-muted rounded-full border px-2\.5 py-1 text-small/);

    // Labels, not controls: nothing here is clickable and nothing is accented.
    assert.equal(/onClick|<button|type="checkbox"/.test(summary), false);
    assert.equal(/accent/.test(summary), false, "read-only tags are not the accent colour");

    // None still reads as none, rather than as a tag saying so.
    assert.match(summary, /factor !== NO_FACTORS/);
    assert.match(summary, /Nothing the trader named\./);
  });
});

/*
 * The shortcut, and the one thing it must never become: a second review form.
 */
describe("the shortcut to the review", () => {
  const cta = read("components/app/TradeReviewCta.tsx");
  const button = read("components/ui/Button.tsx");

  it("leaves saved review data intact while removing its product shortcut", async () => {
    const saved={revision:2,adherence:"yes",execution:"yes",factors:[],wentWell:"Trader words",differently:null,mindset:null};
    const before=structuredClone(saved),result=await detailRoute({review:saved,user:"second-session"});
    assert.equal(result.reviewProps,null);assert.deepEqual(result.reads.filter(r=>r.kind==="review"),[]);assert.deepEqual(saved,before);
    assert.doesNotMatch(read("components/app/trades/TradeOverview.tsx"),/legacyHref|Earlier notes and review/);
  });

  it("is accented while the review is outstanding, and only then", () => {
    // The card: highlighted unreviewed, an ordinary DashPanel surface once reviewed.
    assert.match(cta, /reviewed \? "border-line bg-surface" : "border-accent\/30 bg-accent\/\[0\.06\]"/);
    assert.match(cta, /reviewed \? "text-faint" : "text-accent"/);
  });

  /*
   * The product keeps one emerald gradient per screen. Spending it here made the
   * shortcut louder than the trade's own result, which is the figure the page exists to
   * show — so the control is tinted rather than filled.
   */
  it("is obvious without outshouting the result", () => {
    assert.equal(cta.includes("bg-linear-to-r"), false, "the primary gradient belongs elsewhere");
    assert.equal(cta.includes('variant="primary"'), false);

    // Still the only accented control in the column, and still full width.
    assert.match(cta, /variant=\{reviewed \? "secondary" : "accent-subtle"\}/);
    assert.match(button, /border border-accent\/40 bg-accent\/\[0\.10\] text-accent/);
    assert.match(button, /hover:border-accent\/60 hover:bg-accent\/\[0\.16\]/);
    assert.match(cta, /size="md"/);
    assert.match(cta, /className="mt-4 w-full"/);

    /*
     * Reviewed, it drops to the ordinary secondary treatment — hovering to the step
     * above the card rather than to the card's own colour, which would have been a
     * hover state that changed nothing, since the reviewed card is bg-surface.
     */
    assert.match(button, /secondary: "border border-line-strong text-text hover:bg-surface-raised"/);
    assert.equal(/hover:bg-surface"/.test(button), false, "the card is already bg-surface");

    // Both states change something on hover, and the focus ring is the global one.
    for (const state of ["hover:bg-surface-raised", "hover:bg-accent/[0.16]"]) {
      assert.ok(button.includes(state), state);
    }
    assert.equal(cta.includes("focus-visible:"), false, "focus is handled once, in globals");
  });

  it("says what it will do, and changes once a review exists", () => {
    assert.match(cta, /\{reviewed \? "View review" : "Review this trade"\}/);
  });

  it("holds no form, no route and nothing that saves", () => {
    for (const forbidden of ["<textarea", "type=\"radio\"", "type=\"checkbox\"", "saveReview", "<form", "href="]) {
      assert.equal(cta.includes(forbidden), false, `${forbidden} belongs to the one panel`);
    }
    assert.match(cta, /OPEN_TRADE_REVIEW_EVENT/);
    assert.match(cta, /TRADE_REVIEW_ANCHOR/);
  });

  it("uses the same interaction primitive as the detail-page actions", () => {
    assert.match(cta, /import \{ Button \} from "@\/components\/ui\/Button"/);
    assert.match(cta, /<Button\n\s+type="button"/);
    assert.match(button, /inline-flex cursor-pointer/);
    assertHeaderEdit();
  });

  it("opens the panel before measuring where to scroll", () => {
    assert.match(cta, /if \(!reviewed\) window\.dispatchEvent\(new Event\(OPEN_TRADE_REVIEW_EVENT\)\);/);
    // A frame later, so the scroll targets the opened form rather than the collapsed panel.
    assert.match(cta, /requestAnimationFrame\(\(\) => \{/);
    assert.ok(cta.indexOf("dispatchEvent") < cta.indexOf("requestAnimationFrame"));
  });

  it("respects a request for less motion", () => {
    assert.match(cta, /prefers-reduced-motion: reduce/);
    assert.match(cta, /behavior: reduced \? "auto" : "smooth", block: "start"/);
  });

  it("takes focus with it, and names what it controls", () => {
    assert.match(cta, /aria-controls=\{TRADE_REVIEW_ANCHOR\}/);
    assert.match(cta, /aria-labelledby="trade-review-cta-title"/);
    assert.match(cta, /<h2 id="trade-review-cta-title"/);
    assert.match(cta, /target\.focus\(\{ preventScroll: true \}\)/);

    // The panel is focusable so focus can land on it, without drawing a ring on a div.
    assert.match(panel, /id=\{TRADE_REVIEW_ANCHOR\}/);
    assert.match(panel, /tabIndex=\{-1\}/);
    assert.match(panel, /className="scroll-mt-24 focus:outline-none"/);
  });

  it("opens the existing panel rather than a copy of it", () => {
    assert.match(panel, /window\.addEventListener\(OPEN_TRADE_REVIEW_EVENT, onOpen\)/);
    assert.match(panel, /window\.removeEventListener\(OPEN_TRADE_REVIEW_EVENT, onOpen\)/);
    assert.match(panel, /if \(!editing\) open\(\);/);

    // The reusable panel remains testable, but the product detail route no longer mounts it.
    assert.equal(detail.match(/<TradeReview\b/g)?.length ?? 0, 0);
    assert.equal(cta.includes("ReviewForm"), false);
  });
});

describe("the questions themselves", () => {
  it("asks about the setup only when the trade has one", () => {
    assert.match(panel, /legend=\{adherenceQuestion\(hasSetup\)\}/);
    assert.match(panel, /adherenceSummaryLabel\(hasSetup\)/);
    // Neither wording is written out in the component; both come from the domain.
    assert.equal(panel.includes("Did you follow your setup?"), false);
  });

  it("keeps execution separate from the result, and unscored", () => {
    assert.match(panel, /How was your execution\?/);
    /*
     * Whole words: "reviewing" contains "win", and a substring check here would fail on
     * the one line of copy this panel exists to end on.
     */
    for (const banned of ["netPnl", "profit", "win", "loss", "score", "rating", "slider", "mood"]) {
      assert.equal(
        new RegExp(`\\b${banned}\\b`, "i").test(panel),
        false,
        `${banned} must not reach this panel`,
      );
    }
  });

  it("never colours a choice as good or bad", () => {
    // One selected treatment, the product's own accent, for every answer alike.
    assert.equal(/text-green|bg-green|text-red\b|bg-red\b|emerald|rose-/.test(panel), false);
    assert.equal(panel.match(/border-accent\/45 bg-accent\/\[0\.08\] text-text/g)?.length, 2);
  });

  it("derives none of the answers", async () => {
    assert.equal(panel.includes("walkFills"), false);
    assert.equal(panel.includes("trade.netPnlMinor"), false);
    const review = { revision: 2, adherence: "partly", execution: "clean", factors: ["hesitation"], wentWell: "My words", differently: null, mindset: "Calm" };
    for (const hasSetup of [false, true]) {
      const html=renderComponent("components/app/TradeReview.tsx","TradeReview",{tradeId:trade.id,hasSetup,review,unavailable:false,saveReview:()=>{throw Error("Unexpected save");}});
      assert.match(html,/My words/);assert.match(html,/Calm/);assert.match(html,/Hesitation/);assert.match(html,/Clean/);assert.doesNotMatch(html,/<form|<textarea/);
    }
  });
});

describe("the controls a keyboard has to reach", () => {
  it("uses real radios for the two single choices", () => {
    assert.match(panel, /<fieldset(?:\s|>)/);
    assert.match(panel, /<legend/);
    assert.match(panel, /type="radio"/);
    assert.match(panel, /name=\{name\}/);
    assert.match(panel, /checked=\{active\}/);
    assert.match(panel, /<fieldset\n\s+aria-invalid=\{error \? true : undefined\}/);
    assert.match(panel, /border-error\/60 bg-error\/\[0\.04\]/);
  });

  it("uses real checkboxes for the factors, not clickable divs", () => {
    const factors = panel.slice(panel.indexOf("What affected this trade?"), panel.indexOf("review-went-well"));
    assert.match(factors, /type="checkbox"/);
    assert.match(factors, /checked=\{active\}/);
    assert.match(factors, /<label/);
    assert.equal(/onClick=\{/.test(factors), false, "a div with onClick is not a control");
    assert.match(panel, /aria-describedby=\{errors\.factors \? "factors-error factors-hint" : "factors-hint"\}/);
    assert.match(panel, /id="factors-error" role="alert"/);
  });

  it("labels and describes every text field", () => {
    assert.match(panel, /<label htmlFor=\{id\}/);
    assert.match(panel, /aria-describedby=\{error \? `\$\{id\}-error \$\{id\}-hint` : `\$\{id\}-hint`\}/);
    assert.match(panel, /aria-invalid=\{error \? true : undefined\}/);
    assert.match(panel, /role="alert"/);
  });

  it("keeps Save, Edit and Cancel as buttons", () => {
    assert.match(panel, /Save review/);
    assert.match(panel, /onClick=\{onCancel\}/);
    assert.equal(panel.match(/type="button"/g)!.length >= 3, true);
  });
});

describe("saving", () => {
  it("cannot send a second write while the first is in flight", () => {
    assert.match(panel, /if \(pending\) return;/);
    assert.match(panel, /\{pending \? "Saving…" : "Save review"\}/);
    assert.match(panel, /disabled=\{pending\}/);
  });

  it("keeps what the trader wrote when a save fails", () => {
    const save = panel.slice(panel.indexOf("const save = "), panel.indexOf("const set = "));
    assert.match(save, /setErrors\(result\.errors\);/);
    assert.match(save, /setMessage\(result\.message\);/);
    /*
     * setEditing(false) happens on success and only there, so a failed save leaves the
     * form open still holding every answer. Checked for presence first: indexOf returns
     * -1 for a line that is not there, which would satisfy an ordering test on its own.
     */
    const closes = save.indexOf("setEditing(false);");
    const fails = save.indexOf("setErrors(result.errors);");
    assert.ok(closes > -1, "a successful save must close the form");
    assert.ok(fails > -1, "a failed save must report why");
    assert.ok(closes < fails, "closing belongs to the success branch");
    assert.match(panel, /The stored review is untouched; the discarded draft is simply forgotten\./);
  });

  it("carries the revision it read, so a stale tab cannot overwrite", () => {
    assert.match(panel, /review\?\.revision \?\? null/);
    assert.match(actions, /expectedRevision: number \| null/);
    assert.match(repository, /if \(stored\.revision !== expectedRevision\)/);
  });

  it("validates on the server, whatever the browser sent", () => {
    assert.match(actions, /const checked = validateReviewInput\(input\);/);
    assert.match(actions, /if \(!isSafeTradeId\(tradeId\)\)/);
    assert.match(actions, /const uid = await requireUid\(\);/);
    // No client-supplied owner anywhere in the action.
    assert.equal(/userId|uid:\s*input|input\.uid/.test(actions.slice(actions.indexOf("saveTradeReviewAction"), actions.indexOf("/* ──", actions.indexOf("saveTradeReviewAction")))), false);
  });
});

describe("the shape of the stored record", () => {
  it("is its own document, keyed by the trade", () => {
    assert.match(repository, /users\/\{uid\}\/reviews\/\{tradeId\}/);
    assert.match(repository, /reviewsCollection\(uid\)\.doc\(tradeId\)/);
    // Ownership is the path, and the trade is re-read inside the write transaction.
    assert.match(repository, /const trade = await transaction\.get\(tradeRef\);/);
    assert.match(repository, /if \(!trade\.exists\)/);
  });

  it("is removed with its trade, inside the same transaction", () => {
    assert.match(trades, /deleteReviewInTransaction\(transaction, uid, tradeId\);/);
    const del = trades.slice(trades.indexOf("export async function deleteTrade"));
    assert.ok(del.indexOf("transaction.delete(ref)") < del.indexOf("deleteReviewInTransaction"));
    // And there is no way to remove a review on its own.
    assert.equal(/export (async )?function deleteReview\b/.test(repository), false);
  });

  it("keeps nothing the playbook owns", () => {
    for (const borrowed of ["rules", "conditions", "invalidation", "setupId", "revisionRules"]) {
      assert.equal(repository.includes(`draft.${borrowed}`), false, borrowed);
    }
    assert.equal(repository.includes("freezeSetupRevision"), false);
  });
});
