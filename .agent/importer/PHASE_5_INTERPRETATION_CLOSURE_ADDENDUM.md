# Phase5 P5-A4 — durable historical interpretation closure

Status: COMPLETE IMPLEMENTABLE SCHEMA CLARIFICATION. This makes the existing no-dangling-evidence requirement exact; it does not redefine financial semantics, retention, the phase or acceptance. Sol continues the full implementation/gate. No additional production/test file scope is needed.

## Actual gap

The current FinancialEvidenceEnvelope retains canonical observations/events/source cells and CanonicalValueProvenance nodes, but each node's mapping object contains only digest/version and confirmationRefs. The accepted archive deletes the draft/current mapping storage after complete durable handoff. Digests cannot recover selected transforms and their parameters, declared constants, actual confirmation acceptedValues or workflow interpretation. Keep the existing archive policy and persist the necessary typed interpretation inside new financial evidence before approving work.

## Exact schema

Every newly admitted v2 source evidence envelope, including group evidence and originalSourceEvidence, must contain a required `interpretation` object:

```
{
  version: 1,
  purpose: "historical-import-evidence",
  schema: SourceSchema,
  specification: GenericMappingSpecification,
  confirmations: MappingConfirmation[],
  mappingRevision: number,
  workflowContext: ImportWorkflowContext,
  accountContext: ImportAccountContext,
  accountContextDigest: string,
  interpretationDigest: string
}
```

No optional/extra keys or untyped metadata bag. Reuse the existing exact types and validators, including P5-A2/A3 interpretation semantics. `schema` is the original bounded delimiter/ordered header schema, not CSV rows or sample content. Store the exact full confirmed specification because its digest binds all entries/constants/transforms, ordering, time/currency/fee/external-identifier/financial semantics and origin; do not prune it and then pretend its old digest still matches. Store the exact validated current confirmation set that produced envelope.confirmationDigest, sorted by confirmationRef for deterministic serialization. Stale/unrelated draft histories are not included. Full specification and this one confirmation set are the minimum digest-preimage closure; no other saved-template version, suggestions, UI state, account name, credentials, live session token, raw full CSV or revision history.

`workflowContext` is the actual confirmed execution granularity/SourcePrecision/report-split context used by evaluation. `accountContext` is the exact existing ImportAccountContext snapshot used for that preview (accountId, status, currency, markets, category/capitalKind, timezone/day boundary and version), not the full TradingAccount document. It records the original destination and interpretation; it does not update when a later legitimate account edit/move occurs. No ownerUid is taken from this object. Authenticated repository UID/path and approved handoff remain the ownership authority.

Set interpretationDigest to the existing canonical SHA256 digest of `["vertsai.financial-interpretation",1,payloadWithoutInterpretationDigest]`. Preserve array ordering of schema/spec entries/transforms; confirmations are deterministically sorted. Reuse the accepted digest semantics rather than introducing another JSON canonicalization algorithm. Envelope digest/full work digest/group descriptor digest include this entire object. Execution/claim identity excludes it as before. Semantic financial signatures continue to bind values/authority/completeness/precision/allocation as defined in the base contract, without acquiring timestamps or artifact-location identity; the full evidence/work digest is the stronger audit binding. A change to constants/transforms that changes financial semantics must be reflected in recomputed financial facts/signature as well as the interpretation digest.

No schema migration is needed: Phase5 has not been accepted/deployed and these v2 financial envelopes are still candidates. Keep FinancialEvidenceEnvelope.version1 but require interpretation on this new candidate shape. A v2 envelope missing the closure is invalid, not silently repaired from whichever live draft happens to remain. Accepted legacy trades/jobs without v2 evidence remain unchanged and require no fabricated closure.

## Validation and replay

Before copying interpretation into a candidate, use trusted server-loaded current specification, exact confirmations, retained source schema, workflow context and account context. The client cannot supply a persisted evidence envelope or substitute a closure. Construction checks:

1. Runtime closed shapes and resource checks precede traversal. fingerprintSourceSchema(schema).structural equals envelope.structuralSchemaFingerprint and specification.schemaFingerprint. Every mapped ordinal/header/compose input is valid against this exact schema. Ignore matching-only schema fingerprints as authority.
2. mappingSpecificationDigest(specification) equals envelope.mappingDigest; mappingRevision equals the revision derived from the existing origin contract and all provenance mapping versions. Provider-preset/saved-mapping references remain historical declarations, not provider authority.
3. Validate all MappingConfirmations with the exact schema/mapping digest/revision; recompute the existing genericConfirmationDigest and require equality with envelope.confirmationDigest. Run validateMappingSpecification with this schema/header array and confirmation set. Every confirmationRef reachable from a provenance node, constant, time/currency/fee/action/external identifier/financial semantics must resolve to the correct acceptedValue and exact bound context. A record with the right ref but wrong kind/value/digest/revision is invalid. Missing or duplicate references fail; no dropping malformed records.
4. decodeImportWorkflowContext succeeds, its canonical digest equals envelope.workflowContextDigest, and granularity/precision equal the envelope fields. decodeImportAccountContext succeeds and importAccountContextDigest equals the stored digest. Original account currency equals source/envelope currency under the accepted no-FX checks. Original timezone/day boundary are the ones used for source/group trading-day attribution.
5. validateProvenance replays each present node using this specification/confirmation set/schema size/artifact binding and expected origin. Validate canonical events and financial observations as already required. A2 checks every raw monetary tag regardless of partial/advisory/malformed/null amount; A3 exact connector and timestamp confirmation remain enforced. Constants and transforms must reproduce normalized values and source signs exactly. Envelope sourceRows/events/provenance cross-links remain required.
6. At live preview/approval/handoff, also require closure accountContextDigest and all mapping/confirmation/workflow/schema bindings to equal the actual current approved receipt/context; validate the full source against the accepted source manifest. Work cannot become executable merely because its historical closure validates structurally. Worker/retention validate the immutable approved full plan and its bound closure, preserving all existing owner/account/current-context/fence checks.

After archive, read-only evidence validation uses only the persisted closure, surviving sourceRows/events/provenance/group evidence and existing durable plan. It need not and must not recreate the full original CSV from a subset of rows. It can prove the bound mapped facts for the retained event subset; it cannot claim byte-for-byte reconstruction of omitted unmapped cells. Original artifact/retained-source digest remains the historical file binding. Do not synthesize filler rows/cells and call that the original retained source or bypass the earlier complete-source approval check. Replay of available mapped facts must not require the deleted draft or live saved template.

This closure is historical evidence, not a transferable live permission. Reading it does not approve a new import, recreate confirmations in a new session, satisfy a changed account context, set current acknowledgment checkboxes, update claims, revive a job or trigger a worker. A read after a legitimate same-currency move may retain a different original accountId/context; this is historical provenance, not corruption. Current repository ownership/destination/currency rules and explicit edit/move transition decide access and active financial basis. Group historical references still follow the base contract's original-account visibility rules. Do not fetch a foreign user's account based on closure fields.

## Group and edit behavior

A group retains its shared observations/raw financial cells once in the group's envelope, as already contracted. Member envelopes may repeat the small declarative interpretation closure for self-contained event provenance; they must not repeat the group's observations or report as individual financial authority. During full-plan/group validation, all source-valid member/group interpretations for the same original source/workflow must have the identical interpretationDigest. Missing group observation references still require the validated bound group; a closure does not manufacture them.

Metadata/journal-only edits preserve the complete closure byte-for-byte. Economic invalidation preserves the original closure in originalSourceEvidence or the already retained original group binding, not a rewritten interpretation reflecting new manual data. Repeated edits never append histories or duplicate both identical full envelopes. Explicit manual replacement uses its existing manual financial basis; the historical original confirmations never authorize the replacement amount. Same-currency account moves preserve the original closure while active current destination validation remains separate. Source archival is permitted only when the already required full-plan validation includes this closure; do not change archive timing, deletion set, quota/lock/fence policy or retain the whole draft as a workaround.

## Bounds

Interpretation is at most80,000 serialized UTF-8 JSON bytes,16,384 structural edges and depth32; use the existing bounded-runtime approach and reject cycles/getters/exotic objects before evaluation. It inherits the stricter existing per-field bounds: at most128schema columns/entries,512-character scalar/header/acceptedValue limits,8transforms per mapping,8composition inputs and1,024confirmations with all existing ref and per-node confirmation-ref limits. Existing lower bounds continue to apply. Count the complete closure, including constants and confirmation strings, not only its digest.

The entire evidence envelope remains at most160,000bytes. The complete trade financial snapshot including active/original evidence remains at most160,000bytes; whole work item remains at most200,000bytes. Group record256,000bytes, anchor item200,000bytes, shard700,000bytes and entire plan4,000,000bytes remain unchanged. No reservation of free bytes outside these caps. If closure pushes a formerly fitting item over budget, refuse before durable publication with the existing financial-evidence/resource-limit class and preserve the source for review. Never truncate entries/confirmations/provenance or replace them with dangling hashes to fit. Structural/node/byte boundary controls are required.

## Scope and immutable evidence

PHASE_5_INTERPRETATION_CLOSURE_AUTHORIZATION.json binds the current in-progress files needed for this clarification. All are already in the base allowlist; no new path or relaxation of protected modules is authorized. Existing pure validators are reused without changing their contracts. Builder argument plumbing may carry the trusted interpretation through already authorized generic evaluation/reconstruction/financial-plan/handoff paths. Decoder/persistence/detail tests are already authorized. Root may capture newer current implementation bytes if Sol changes independent files; this evidence is not an accepted candidate.

Base contract/allowlist/gates, P5-A1/A2/A3 and historical inventories remain immutable. Add this clarification and its authorization/definition hashes as scope_addenda evidence in the Phase5 candidate manifest/verification, with zero additional paths. Existing candidate file hashes update normally. No extra phase audit or restart: Sol implements this as part of the current complete phase.

## Required acceptance controls

- Actual desktop and reversal retained-source→preview→approval→engine→archive flow deletes live draft/source under the existing policy; trade/group evidence still contains exact declared money transform(currency/separators/order), original constants, two-space time format, current-at-approval confirmations and original context. Independent replay succeeds without touching deleted draft/template/source storage. Financial results and group observation-once assertions remain exact.
- Forged/missing/extra closure fields; unknown versions; missing constants/transform parameter; reordered transform; wrong schema/header; stale/duplicate/missing confirmation; acceptedValue/ref substitution; changed workflow precision or original account context; tampered interpretation/envelope/work digest all refuse at appropriate decode/approval/plan boundaries. A digest-only closure is invalid. Tagged wrong-denomination money and null normalized values cannot bypass checks.
- Changing live account/template after approval does not rewrite historical evidence or silently approve new work. A valid historical closure presented to another UID/account/session/current revision cannot serve as live authority. Same-currency move and economic/manual edit retain original closure exactly while applying contracted invalidation; journal-only edits are byte-exact. Group members do not duplicate shared reports.
- Boundary cases cover interpretation bytes/edges/depth/confirmation counts and resulting160KBsnapshot/200KBitem/4MBplan limits; failure precedes publication and no truncation occurs. Malicious getters/cycles fail safely. Existing legacy numeric jobs/records and archive/ownership/lease/quota controls remain intact.

Include these assertions in the already named Phase5 knowledge/persistence/group/edit/security/E2E files and the full existing gate. Independent wholePhase5 acceptance remains deferred until Sol completes everything and root verifies the final Chrome/candidate evidence.
