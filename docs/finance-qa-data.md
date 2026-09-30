# Finance QA / test data — remove before real use

Everything listed here is synthetic. It exists only in the **vertsai-dev** Firebase project and was
created to test the Finance workspace. Nothing here is a real financial record.

Keep it until testing is finished. Before Finance is used with real records (and before launch),
remove **exactly these documents and nothing else**. Do not bulk-delete by collection.

Inventory taken read-only on 2026-09-30 from Firestore (`collectionGroup` listing). At that time
these two accounts held **all** Finance documents in the project — there were no others.

Paths are `users/{uid}/accounts/{accountId}/{collection}/{docId}`.

## Account: QA Funded 50K — entirely synthetic

- Account id `FBF08wxD90ikQf5GLryY`, prop firm "Trade The Pool", funded, USD, created 2026-09-30.
- Created through the normal Add Account form solely for Finance QA. **The whole account is test
  data** and can be deleted once its Finance records are gone (account deletion is refused while
  any subcollection exists).

### financeEntries

| docId | category | date | amount | status | description | created by |
|---|---|---|---|---|---|---|
| b0d42d0a35554b7694ff13b61a59acd1 | activation | 2026-06-05 | 149.00 | | QA activation fee | Claude |
| 94a1b7c533fb4c3383f136a6671beee0 | platform_data | 2026-07-02 | 15.00 | | QA TradingView | Claude |
| 218a8f56fc234a9f84a569d241fdaca8 | platform_data | 2026-08-02 | 15.00 | | QA TradingView | Claude |
| b2ac4a2f0ccf4d408e44cb2260cff1a9 | software_tools | 2026-08-20 | 19.00 | | QA journal software | Claude |
| 717cf39cc3534568b53dc32f7bb26053 | payout | 2026-07-10 | 900.00 | received | QA July payout | Claude |
| 7d9f8728b3254182b1e240fcaf3b2e8b | payout | 2026-09-21 | 1,000.00 | received | QA September payout | Claude |
| 674f90c8d177432a88ed335fec7b10bf | payout | 2026-09-28 | 600.00 | rejected | QA requested payout | Claude (status later changed by you) |
| 7530e1e3ad444ac8bf039f729ebd0199 | refund | 2026-08-25 | 50.00 | | QA activation refund | Claude |
| 657a4445f2964a2194cddefd775b6491 | payout | 2026-09-30 | 10,500.00 | received | Trade The pool Payout | you, during testing |
| 0233dbee563942519f483b1258a5e4c1 | payout | 2026-09-30 | 17,500.00 | received | Apex | you, during testing |
| c0c92537722a45c9bc5d50e48a56f44c | payout | 2026-07-03 | 24,500.00 | received | Funded account paid | you, during testing |
| 2fd1dc4c62bb4839a2dc610a8cd3753e | payout | 2026-09-30 | 13,425.60 | received | payout ahhja | you, during testing |
| 50a0e77b7a9e4981856ab4989273767c | other_cost | 2026-09-02 | 12.34 | | QA pagination record | Claude, added 2026-09-30 to push the ledger past one page (13 rows) |

### payoutAllocations (docId = the payout it belongs to)

`7d9f8728b3254182b1e240fcaf3b2e8b`, `717cf39cc3534568b53dc32f7bb26053`,
`657a4445f2964a2194cddefd775b6491`, `c0c92537722a45c9bc5d50e48a56f44c`,
`0233dbee563942519f483b1258a5e4c1`, `2fd1dc4c62bb4839a2dc610a8cd3753e`

### financeSettings

`allocationPlan` (40 / 25 / 20 / 10 / 5) — synthetic.

## Account: MAX50 — real account, synthetic Finance records only

- Account id `EyDY4g90wON3l4FF4cyz`, evaluation. **The account itself is yours and is not test data.
  Do not delete the account.** Only the Finance records below are synthetic.
- Side effect to know: because Finance records exist, MAX50's currency and account type are locked
  in the edit form. Removing these records unlocks them.

| collection | docId | what | amount | note |
|---|---|---|---|---|
| financeEntries | 797b5cae8f404987ade6788e49605537 | reset, 2026-08-14, "QA reset", linked to the evaluation below | 75.00 | Claude |
| financeEntries | 29a5dfc4d46a46a197e4d0324a0452ae-fee | evaluation fee, 2026-08-01 | 97.00 | Claude; deleted with its evaluation |
| financeEvaluations | 29a5dfc4d46a46a197e4d0324a0452ae | evaluation started 2026-08-01, notes "QA evaluation" | — | Claude; status later set to passed by you |

## Removal order (when the time comes)

1. MAX50: delete the reset `797b5cae…` first (an evaluation with linked charges refuses deletion),
   then delete the evaluation `29a5dfc4…`, which removes its fee entry with it.
2. QA Funded 50K: delete each payout (its allocation is removed with it), the remaining entries,
   and `financeSettings/allocationPlan`; then delete the account.
3. Re-run the read-only inventory and confirm zero Finance documents remain before real use.

Any record added for further testing must be appended here with its docId.
