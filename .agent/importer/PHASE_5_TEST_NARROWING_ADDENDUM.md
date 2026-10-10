# Phase5 addendum P5-A1 — two legacy known-value assertions

Status: COMPLETE, exact mechanical scope amendment only. This is not a phase/milestone audit or acceptance. Sol continues the whole Phase5 implementation and validation loop. Root owns actor/state transitions.

## Reason and precise authorization

The actual Phase5 `Trade` union legitimately exposes nullable `feesTotalMinor` and `pnlAdjustmentMinor` on its financial arm. The protected test file still verifies two legacy records through the public repository reader, whose return type admits both arms. Its unchanged arithmetic at baseline lines890 and908 therefore requires an explicit assertion of the known legacy values. Narrowing production repository reads to legacy trades would be incorrect; unchecked casts/non-null assertions would hide the runtime invariant.

Authorize only the two exact `assert.ok` insertions described in PHASE_5_TEST_NARROWING_AUTHORIZATION.json (SHA256 `e32c8a5e78cb14859235b585bfb55af2d04957f42aa1a2fa3662a5e90e825d42`). No existing assertion, amount, arithmetic expression, test name, fixture, mock, export or whitespace elsewhere may change. These assertions strengthen the legacy-known-value invariant and provide TypeScript narrowing. The second assertion checks both fee and adjustment. This supplements the base contract's exclusion of tests/trade-validation.test.ts only at those two insertion sites.

File before: `d55a23eace35e9f192293618c8ef9889e1c54c7dcbdd7173b9fe86236a6c2f72`. Exact allowed file after: `93d964bae76f1f94478a6bafea3f5c7ca24d0af1ac40f7c0b99b304b509b55b5`. These are the only accepted before/after bytes; all other edits require separate authorization. Original contract8eb4e3a3a1aec87dc5decc62a3d9e9ec7ce0499ecadff34303ee8876b9a2c55f and allowlista01bd9d25a4a4787cade0ea3ab16058b167d35deabb01a3121888041a604c148 remain immutable.

## Frozen Account boundary

The stale-empty Account deletion test at baseline lines768–778 has 507 UTF-8 bytes and SHA256 `311e98991256caafea9c86ba086071125323528ebb882db048c393d460c15700`. Its exact text is in the machine authorization. Preserve it byte-for-byte, including its existing expected rejection and attempt count. The complete exact post-file hash also freezes the shared harness and every surrounding Account fixture/test. No `.empty` property, QuerySnapshot behavior, Account code or assertion is changed. The known unrelated full-suite failure remains separately classified.

## Hash accounting and validation

Do not change either immutable base scope artifact or any accepted inventory. Add this addendum and its machine authorization as a separately hash-bound `scope_addenda` entry in the new Phase5 manifest/verification. Record this path as an additional narrow existing-file supersession, using the immutable extended source baseline's old hash and exactly the expected post-edit hash above. It is not an accepted159-file supersession. The Phase5 hash verifier may recognize this one supplemental path only after checking both addendum/authorization hashes, exact pre/post bindings and both original base scope SHAs. No blanket exception or directory-wide relaxation.

Sol must verify the expected exact resulting file SHA, frozen Account case bytes, and that reversing only the two insertions restores the original full-file hash. Run the two existing legacy provenance cases meaningfully, unchanged actual TypeScript and zero-warning lint; include the test file in final whole-phase validation and keep the existing full-suite Account failure classification. Existing amounts, fee arithmetic, reported9780, adjustment−220 and security assertions are retained. No extra Astra review is needed until the complete Phase5 gate.

Astra performed read-only source/type inspection and wrote only this definition/authorization evidence. Sol performs the authorized insertions. No Git, deployment, production operation or broader implementation is authorized here.
