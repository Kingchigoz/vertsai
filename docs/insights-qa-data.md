# Insights QA / test data — remove before real use

Everything listed here is synthetic. It exists only in the **vertsai-dev** Firebase project, under the
developer's own user, and was created on 2026-10-07 to verify Vertsai Insights end to end. Nothing here is
a real trade or account. Every name ends with "(synthetic)" or "(synthetic QA)".

It was created by the dev-only tool at `app/dev/insights-qa` (refuses outside development against
vertsai-dev), through the same validators and repository functions the product's own forms use, so it is
stored exactly as typed-in data would be. The history is generated from a fixed seed, so recreating it gives
the same trades.

Remove **exactly these documents and nothing else**. Paths are `users/{uid}/...`.

## Account: QA Insights (synthetic)

- `accounts/1Dcuwv27Uz5FavZOI2BI` named "QA Insights (synthetic)": cash, USD, $25,000, stocks, America/New_York, broker
  "QA Broker (synthetic QA)".
- Its trades also wrote `accountDays` rollups for the days below.

## Setup

- `setups/{id}` named "QA Pullback (synthetic QA)".

## Trades (239)

Every trade whose `accountId` is the QA Insights account: weekdays 6 Jul to 6 Oct 2026, 2 to 5 a day,
symbols SYNA / SYNB / SYNC, 100 shares, all closed. Patterns planted on purpose: the trade right after a loss
does worse, Tuesdays do worse, trades linked to the QA setup do better, and the last five sessions (30 Sep to
6 Oct) are all green.

## Account: QA Insights CAD (synthetic) — added 2026-10-08 for All accounts

- `accounts/3VwMh9T45ANX8rO40x27` named "QA Insights CAD (synthetic)": cash, **CAD**, $25,000, stocks,
  America/New_York, broker "QA Broker (synthetic QA)". Created by the second button on `app/dev/insights-qa`.
- Every trade (224) whose `accountId` is this account: weekdays 6 Jul to 6 Oct 2026, 2 to 5 a day, symbols SYNA / SYNB /
  SYNC, no setup, all closed, from a second fixed seed. Planted: the trade right after a loss does worse (the same
  pattern as the USD account, so All accounts can show it "across accounts" in two currencies) and Fridays do
  better (a finding of its own). Its trades also wrote `accountDays` rollups.

## Insights records

Written by Insights itself while it was verified, for every scope that was viewed:

- `insights/{scopeKey}`: the stored report (and wording) per scope, e.g. `insights/all` and
  `insights/account-1Dcuwv27Uz5FavZOI2BI`. These are derived and safe to delete at any time; Insights recomputes them.
- `insightsUsage/2026-10-07` and `insightsUsage/2026-10-08`: each day's wording-generation count.
- Each account scope viewed, including `insights/account-3VwMh9T45ANX8rO40x27`; All accounts also writes each account's
  report while it computes (`insights/account-{id}` for every account).

## Coach records created while verifying "Ask Coach" (2026-10-07)

- `coachConversations/ejC7W47oe6GusK1gLYoo`: an Insight conversation about "The trade after a loss is where
  results slip" on the QA Insights account, with Nora. Its only message is the written opening question; no
  model reply was generated. A second "Ask Coach" on the same Insight reopened it rather than creating another.

## Coach records created while verifying All accounts (2026-10-08)

- `coachConversations/9enZlkzIQebnr5v0ul3K`: an Insight conversation about "Fridays are your strongest day", opened
  from All accounts on a finding that belongs to the QA Insights CAD account (its scope reads that account). Its only
  message is the written opening question; no model reply was generated.
