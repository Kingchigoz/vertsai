/**
 * SUP-001: every word Sophia's screens show, in one place. Sophia is labelled as an AI assistant
 * next to her name on every Sophia screen, and "Talk to a person" is on every Sophia screen
 * (tests/support-screens enumerates them).
 */
export const SOPHIA_NAME = "Sophia";
export const SOPHIA_AI_LABEL = "AI assistant";
export const ASK_SOPHIA = "Ask Sophia";
export const TALK_TO_PERSON = "Talk to a person";
/** CR-011: shown below the in-app support options, linked to the address in lib/contact. */
export const EMAIL_FALLBACK_LEAD = "If Sophia isn't working, email";

export const SOPHIA_INTRO =
  "I answer questions about your account and how Vertsai works. I can't give trading advice or look at your trades.";

/** The compact chat popup's one-line greeting (the full page keeps SOPHIA_INTRO). */
export const SOPHIA_POPUP_GREETING = "Hi, I'm Sophia. Ask me anything about your account or how Vertsai works.";

export const SOPHIA_SMALL_TALK =
  "Hi, I'm Sophia, Vertsai's AI support assistant. You can ask me how to create an account, how to import trades, or how to reset your password.";

export const SOPHIA_NO_ANSWER =
  "I couldn't find an answer to that. Could you rephrase your question? For example, ask how to import trades or how to reset your password. A person from the Vertsai team can help.";

export const SOPHIA_NO_TRADING_ADVICE =
  "I can't help with trading decisions or discuss trades. I can help with your account and how Vertsai works, or you can talk to a person.";

/** CR-012: Sophia never completes or refuses a privacy request or complaint; she hands it to a person. */
export const SOPHIA_PRIVACY_HANDOFF =
  "A person on the Vertsai team handles requests like this, so I've passed it on. They'll reply to you here, under your issues.";

export const SOPHIA_DAILY_LIMIT_REACHED =
  "You've reached today's limit for messages to Sophia. It resets at midnight Mountain time.";
/** Marco: shown whenever Sophia can't help further, including at the daily limit. New non-critical issues have their own daily cap. */
export const SOPHIA_HANDOFF_OFFER = "I can pass this to a person on our team.";
/** A critical report (security, payment, data exposure, locked out) goes straight to a person, limit or not. */
export const SOPHIA_CRITICAL_HANDOFF =
  "This sounds urgent, so I've passed it straight to a person on our team. They'll reply to you here, under your issues.";


export const SUPPORT_ISSUE_LIMIT_REACHED =
  "You've opened 10 support issues today. Please reply in one of your open issues, or try again tomorrow.";

export const ISSUE_RECORDED = "Thanks. Your issue is recorded and the Vertsai team will pick it up.";
export const ISSUE_URGENT_RECORDED = "Thanks. This is marked urgent and has gone to the team's incident queue.";

export const SHARE_ITEM_NOTE =
  "Sharing attaches a reference to this one trade so the team can find it. Nothing else from your account is shared.";

/** Trader-facing wording for the six statuses. A hold is never shown to the trader. */
export const TRADER_STATUS_LABEL: Record<string, string> = {
  recorded: "Recorded",
  "team on it": "Team on it",
  "waiting on trader": "Waiting for your reply",
  "waiting on engineering": "With our engineers",
  fixed: "Fixed",
  reopened: "Reopened",
};
/** Marco: exactly what a trader sees for an issue closed after 14 days with no reply. Never "resolved" or "fixed". */
export const TRADER_AUTO_RESOLVED_LABEL = "Closed. Reply here anytime to reopen it.";

export const ADMIN_BUTTON = "Admin";

/** Admin dashboard: an issue and its hold copy (deletion-log `holds/`) disagree. */
export const HOLD_OUT_OF_SYNC = "Hold out of sync";
export const HOLD_STATUS_UNAVAILABLE = "Hold status unavailable — deletion-log database not reachable.";
