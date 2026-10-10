/**
 * The evaluator for each focus family. One place maps a rule to the code that measures it, so a
 * family cannot exist without an evaluator and an evaluator cannot be reached for the wrong rule.
 */

import type { FocusRule, OutcomeContext, Situation } from "../types.ts";
import { postLossReset } from "./post-loss-reset.ts";
import { sessionLimit, timeWindow } from "./sessions.ts";
import type { EvaluatorContext, EvaluatorResult } from "./shared.ts";

export function situationsFor(rule: FocusRule, ctx: EvaluatorContext): EvaluatorResult {
  switch (rule.family) {
    case "post-loss-reset":
      return postLossReset.situations(rule, ctx);
    case "session-limit":
      return sessionLimit.situations(rule, ctx);
    case "time-window":
      return timeWindow.situations(rule, ctx);
  }
}

export function outcomeFor(rule: FocusRule, situations: readonly Situation[], ctx: EvaluatorContext): OutcomeContext {
  switch (rule.family) {
    case "post-loss-reset":
      return postLossReset.outcome(rule, situations, ctx);
    case "session-limit":
      return sessionLimit.outcome(rule, situations, ctx);
    case "time-window":
      return timeWindow.outcome(rule, situations, ctx);
  }
}

export type { EvaluatorContext, EvaluatorResult } from "./shared.ts";
export { ordinal, windowLabel } from "./sessions.ts";
