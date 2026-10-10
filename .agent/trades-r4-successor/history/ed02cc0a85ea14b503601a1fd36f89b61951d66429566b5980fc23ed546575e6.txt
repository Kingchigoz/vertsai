/** Named trade evidence is selected from trader text only, using the existing account/date parser. */
import { accountWords, namedForMemory, namesAnUnknownAccount, readMemoryIntent, periodsIn, type Period } from "./coach-memory-intent.ts";
import type { TradingAccount } from "./trading/accounts.ts";

export const JOURNAL_CANDIDATES_MAX = 20;
export const JOURNAL_TRADES_MAX = 3;
export const JOURNAL_REFERENCE_LOOKBACK = 3;
export const journalReference = (text: string) => /\b(?:journal|that trade|this trade|same trade)\b/iu.test(text);

// Deictic references can arrive in any case. Keep them out of the uppercase
// symbol scanner while retaining explicit $symbols, account clauses and dates.
const journalIdentityText = (text: string) => text.replace(/(?<![$A-Za-z0-9.:/_-])\b(?:(?:my|review|for)\s+)?(?:this|that|same)\s+trade\b/giu, phrase => phrase.toLowerCase());
const hasNamedTradeIdentity = (text: string) => [...text.matchAll(/\b(?:my|review|for)\s+(\S+)\s+trade\b/giu)].some(match => !["THIS", "THAT", "SAME", "JOURNAL"].includes(match[1].toUpperCase()));
// The shared parser deliberately discards rejected civil dates after blocking
// shorter month matches. A rejected explicit date still blocks subject fallback.
const JOURNAL_MONTH = "(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const JOURNAL_DATE = new RegExp(`\\b(?:\\d{4}-\\d{2}-\\d{2}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${JOURNAL_MONTH}(?:,?\\s+\\d{4})?|${JOURNAL_MONTH}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)\\b`, "giu");
// Three-part numeric dates and year/month clauses remain refused clues.
// Two-part fractions and price ranges are prose, never date interpretations.
const JOURNAL_NUMERIC_DATE_CLAUSE = /\b(?:on|from|since|between|to|until|till|through|and)\s*(\d{1,4}[/-]\d{1,4}[/-]\d{1,4}|\d{4}[/-]\d{1,2})(?![\d/-])\b/giu;
const hasRejectedJournalDate = (text: string, today: string) => [...text.matchAll(JOURNAL_DATE)].map(match => match[0]).concat([...text.matchAll(JOURNAL_NUMERIC_DATE_CLAUSE)].map(match => match[1])).some(candidate => !periodsIn(candidate, today).some(period => period.unit === "day"));
// Tokens directly before trade can retain punctuation. Without that word,
// explicit lead-ins require a colon qualifier or dollar prefix, not prose such
// as risk-reward. Requiring the syntax inside the regex preserves overlapping
// lead-ins (about my NASDAQ:THIS) and excludes clock times and field labels.
// Prefixless qualified references stay unresolved rather than becoming a suffix
// symbol or the conversation subject; explicit my/review/for tokens resolve below.
const qualifiedJournalIdentityTokens = (text: string) => [...text.matchAll(/(?<![$A-Za-z0-9.:/_-])([$]?[A-Za-z0-9][A-Za-z0-9.:/_-]*)\s+trade\b/giu), ...text.matchAll(/\b(?:about|for|my|review)\s+((?:[$][A-Za-z][A-Za-z0-9.:/_-]*|[A-Za-z][A-Za-z0-9._/-]*:[A-Za-z0-9][A-Za-z0-9.:/_-]*))\b/giu)].map(match => match[1].replace(/^\$/u, "").toUpperCase()).filter(token => /[.:/_-]/u.test(token));

export function namedJournalIntent(text: string, today: string, accounts: readonly TradingAccount[]) {
  if (hasRejectedJournalDate(text, today)) return null;
  const intent = readMemoryIntent(journalIdentityText(text), today);
  const excluded = new Set(accountWords(accounts));
  const named = [...text.matchAll(/\b(?:my|review|for)\s+([$]?[A-Za-z0-9][A-Za-z0-9.:/_-]{0,31})\s+trade\b/giu)].map(match=>match[1].replace(/^\$/u,"").toUpperCase()).filter(symbol=>!["THIS","THAT","SAME","JOURNAL"].includes(symbol));
  if (qualifiedJournalIdentityTokens(text).some(token => !named.includes(token))) return null;
  const symbols = [...new Set([...named,...intent.symbols.filter(s => !excluded.has(s.token)&&!named.some(symbol=>symbol.split(/[^A-Z0-9]+/u).includes(s.token))).map(s => s.token)])];
  const dates = intent.periods.filter((p):p is Period => p.unit === "day" && p.from === p.to);
  if (symbols.length !== 1 || dates.length !== 1 || intent.periods.length !== 1 || intent.compareWord || intent.lastN !== null) return null;
  return { symbol: symbols[0], tradingDay: dates[0].from };
}

/** Preflight only decides whether to resolve; it never establishes ownership or a unique match. */
export function mayNameJournalTrade(text:string,today:string) {
  const intent=readMemoryIntent(journalIdentityText(text),today);
  return hasNamedTradeIdentity(text) || (intent.symbols.length>0 && intent.periods.some(p=>p.unit==="day"&&p.from===p.to));
}
export function hasJournalIdentityClues(text:string,today:string,accounts:readonly TradingAccount[]) {
  const intent=readMemoryIntent(journalIdentityText(text),today);
  const excluded=new Set(accountWords(accounts));
  return namedForMemory(text,accounts.map(a=>({...a,archived:a.status==="archived"}))).length>0 || namesAnUnknownAccount(text) || intent.periods.length>0 || hasRejectedJournalDate(text,today) || qualifiedJournalIdentityTokens(text).length>0 || hasNamedTradeIdentity(text) || intent.symbols.some(s=>!excluded.has(s.token));
}
