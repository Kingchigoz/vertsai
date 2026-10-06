# Coach QA / test data — remove before real use

Everything listed here is synthetic. It exists only in the **vertsai-dev** Firebase project, under the
developer's own user, and was created on 2026-10-06 to test Vertsai Coach end to end. Nothing here is a
real trade, account or review. Every free-text field ends with "(synthetic QA)".

It was created through the product's own validators and repository functions (Add Account, Add Trade,
trade review, Playbook) by the dev-only tool at `app/dev/coach-qa`, so it is stored exactly as typed-in
data would be.

Remove **exactly these documents and nothing else**. Paths are `users/{uid}/...`.

## Account: QA Coach (synthetic)

- `accounts/ROil3YDwPBTqH5ULubmp`: cash, USD, $25,000, stocks, America/New_York, broker "QA Broker (synthetic QA)".
- Its trades also wrote `accountDays` rollups for the days below.

## Setup

- `setups/bMjU9ssqVGOQCNBFIhBi`: "QA Opening Range (synthetic QA)".

## Trades (32) and reviews (27)

Synthetic tickers SYNA / SYNB, 100 shares each. Reviews live at `reviews/{tradeId}`; the 5 trades with no
review are marked "no review".

| day | trades |
|---|---|
| Wed 23 Sep | S00OwGKlegDd9spr8ftn, 56bRIJfBErtrCOHiPiEH |
| Thu 24 Sep | 1qhq6r6pq2paXABEMQcs, mtYfpsP68AAxShk5vmj9, kLDBDN0s4zzrGlF1AMJZ, vbPXljXGETqXV53Kjje1, fVxI0JTmeM0nvgYnxz91, AKqAVRK5eoxVMndlo0KT |
| Fri 25 Sep | GYeBLIaPK5R9BazBEagk |
| Mon 28 Sep | uCU6SaM5FJnp9tl1sYHR, 2LOgZS1k75tZxDf7muMb, XhCLudrl8e73RxR2yiBC, 251L4JDoFcT3glPgBktu, Mw9FaEWDmP3eoDeCsx6u, vGN55chdO6ATSRHud44v |
| Tue 29 Sep | pkUJDa7AIPJXHwNMVrgV, X9MI8jfLZ5o43bWVHgAs, Keh500449S42Mt8FyT96 (no review) |
| Wed 30 Sep | HY2tjVMRIXAtRvWrBLBJ, ZhBLVNts47bzb5VCH3hZ, Yti7XrTL8ycXDnggdNp6, QmLHyQLp5XA8Ekm6tEQb |
| Thu 1 Oct | aBzQ68IOz8QecsXpr9jU, tKxytEXfHXF7EM2Cf6wO |
| Fri 2 Oct | foTULk7ly8GRCESu1uaR, 1yxProMIQIuRAi10WaSB, qO990SyAn3aMJtE4Vv4t (no review), 4d4iA6zx6T5xmvW8ravK (no review), 0eWZivgdFjgKAL38hrRL (no review) |
| Mon 5 Oct | dJDHObhzEuunKIEZCW0L, EO6KnxlogcBZoPDjkKQm |
| Tue 6 Oct | e69O3lGDCxLVxIHEmwGy (still open, no review) |

## Coach records created during QA (2026-10-06)

Conversations whose evidence is the QA account only (`coachConversations/{id}`):

| id | subject | coach | content |
|---|---|---|---|
| xGcgqPIdeUfJwc93qRbk | Wednesday 30 Sep | Nora | 9 messages, 4 replies (includes 2 messages typed by the developer by hand) |
| gREfYv1Myzilet5fnuFH | Week of 28 Sep | Theo | 11 messages, 5 replies |
| MM8E2iS89vLxDpPBqU76 | SYNA short, Wed 30 Sep | Theo | 3 messages, 1 reply |
| Ubkx5G34HYEB9tZhWbRk | Friday 2 Oct | Theo | 3 messages, 1 reply |
| 1h3g1QB7fKhk8YlteLeu | Wednesday 23 Sep | Nora | 3 messages, 1 reply |
| P9ZWs3bgTsLjl5io85E3 | Thursday 1 Oct | Nora | 8 messages, 3 replies; its stored `facts.omitted` was set to 3 on purpose to test partial evidence |
| OHRsVCOFKnjrQ6KxRvkU | Week of 5 Oct | Theo | 3 messages, 1 reply |

Three earlier Wednesday 30 Sep conversations were created and deleted through the UI while comparing styles.

- `coachCommitments/XtL2pkXmHt2w82WH2eVL`: "Step away 5 minutes after any stop-out (synthetic QA)", active.
- `coachUsage/2026-10-06`: 19 replies counted during QA.
- Also from before: `coachConversations` "Synthetic wiring test message. No trading data." (an open conversation whose
  fact sheet snapshotted the developer's recent trades; never sent to a model).

## Coach brief

During QA the developer's Coach brief was set to a synthetic one ("QA Trader", no personal note). The
original was backed up outside the repository and restored after QA.

## Account-awareness QA (2026-10-06)

Created through the Coach UI to verify account scopes; 3 real Gemini replies (counted in `coachUsage/2026-10-06`).

| id | subject | evidence | content |
|---|---|---|---|
| lTbBzcSE8rRhWLaJvd75 | SYNA long, Mon 5 Oct (trade, scoped to QA Coach) | QA account only | 3 messages, 1 reply |
| xd2WUTHKq70Zuure0SJ3 | "How is my account doing lately?" (open, trader-wide) | **not QA-only**: its recent-trades sheet includes the developer's MAX50 trade, and it lists all 7 account names | 4 messages, 2 replies |
| f60Xfwnyp0HHauYmhIND | "How is my account doing lately?" (open, trader-wide, after data minimisation) | **not QA-only**: recent-trades sheet includes the MAX50 trade; scope stores the 7 account ids and names | 2 messages, 1 reply |

`xd2WUTHKq70Zuure0SJ3` was created before the product decision that removed the trader-facing account list, so its frozen
sheet still ends with a "Their accounts" section and its stored scope still carries capital types. Both are QA-only records.
