# Privacy export request

This is a manual operator procedure, not wired into the app. Only King runs this on production, and only for a verified request. The script reads Firestore; it does not change account data. No default Firebase project is configured by the helper.

1. Log the request type, channel, how identity was confirmed, who acted, date received, date answered, and outcome. Set the deadline to 30 days from receipt. One extension of up to 30 days is allowed only with written notice before day 30, explaining the reason and the right to complain to the Privacy Commissioner. Provide the export free of charge.
2. Verify identity following CR-013 section A. A signed-in Sophia session identifies the account: act only on that account. For a locked-out email request, the sender must be the account's sign-in email and must confirm a one-time confirmation sent to that sign-in email before export. If the addresses do not match, take no action and do not confirm an account exists. Never accept a name, screenshots, birth date, payment details alone, or requests on behalf of someone else as identity proof.
3. Verify the uid and explicit project id, then run in the repository with operator-provided admin credentials in the server environment:

   ```sh
   node --experimental-strip-types scripts/privacy-export.ts --uid VERIFIED_UID --project vertsai --confirm-production
   # Optional directory or file outside every git working tree (never overwrites):
   node --experimental-strip-types scripts/privacy-export.ts --uid VERIFIED_UID --project vertsai --confirm-production --out /private/tmp/privacy-delivery/export.json
   ```

   The default output is `~/Developer/vertsai-tmp/privacy-exports/<uid>-<YYYYMMDDTHHMMSSZ>.json`. Outputs inside any git working tree (this repo, sibling worktrees, or any checkout) are refused, including symlinks into them and paths listed by `git worktree list --porcelain`. Every project except exactly `vertsai-dev` requires `--confirm-production` (byte-exact, with no trimming or case folding); only King runs this on production. New output directories use mode 0700; files use mode 0600 and exclusive creation. The terminal prints only the output file path, counts per section, counts for internal notes/audit/issue admin fields, the manual download checklist total, and stripped-field count. Storage paths appear only in the protected file. Inspect warnings there; unknown direct user collections are preserved in `sections.other` with a warning. Resolve missing-email lookup warnings before delivery if email-keyed billing records should exist. Internal notes are separate in `internal_notes`, never in `sections.support`.
4. King reviews internal notes before sending and removes anything that names another person.

   `internal_notes` contains the admin notes (`notes`), the support audit trail (`audit`), and the admin-only issue fields (`issue_admin_fields`: `ownerEmail`, `evidence`, `holdReason`, `holdStartedAt`, `holdPlacedBy`, `holdReviewedAt`, `kingApproval`, `routedTo`, `deadlineAt`, `privacyDueAt`). King reviews all three. Internal deadlines are never shown to traders.
5. King downloads each file listed in `storage_files_for_manual_download` from Cloud Storage (the project's default bucket), using that exact list. Add the files to the delivery package keeping their paths, and tick off each path; the stdout count is the checklist total. Record any path that cannot be downloaded in the request log. The export lists paths only; EXPORT-002 (post-launch) automates downloading the image files.
6. **Deletion-log check (mandatory).**

   - The deletion-log check for the uid is mandatory on every request, and King logs it with the request.
   - Any hold copy with information that isn't in the export goes into the response, including when its live record is gone. King pulls it by hand, Victoria checks it, and it all goes out within the same 30 days. Asking Victoria happens inside that deadline, never instead of it.
   - Deletion-log hold records contain only the hold reason and dates already shown in the issue's audit trail.
   - Tombstones for the uid go into the response as a short plain list: the record type deleted, when, and why, with no internal ids.
   - For the "why" in the tombstone list, King takes the reason from the deletion request itself, because the tombstone doesn't store a reason.
   - The same manual path covers a request about an account that's already deleted, where deletion-log may be the only data left. Identity is checked under CR-013 A.2 by sign-in email match.

   Automating the deletion-log part stays post-launch as EXPORT-003. SUP-001 keeps tombstones and hold copies (`holds/`) in a separate Firestore database named by `DELETION_LOG_DATABASE_ID`, default `deletion-log`. This script reads only the main database, so this check is manual.
7. Deliver only to the account's sign-in email, through an expiring link. Never deliver to another address or send the file as a plain attachment. Fill each placeholder, confirm the explanation matches the live Privacy Policy, and include this CR-013 section C letter:

```text
Subject: Your Vertsai data

Hi {preferredName},

Here's a copy of the personal information Vertsai holds about your account, as you asked on {requestDate}. The link works until {linkExpiry}. After that, ask us again through support in the app.

What's in the file: your profile and settings; the trades and accounts you entered; your journal entries and reviews; your AI Coach profile, commitments and chats; and your support conversations and issue records.

How we use it: to run Vertsai for you, including your analytics, journal and AI Coach, and to answer your support requests.

Who it's shared with:
- Google (Firebase and Cloud Firestore) stores your information in the United States.
- Google's Gemini service, through Firebase, generates AI Coach and support replies from the information described in our Privacy Policy. On our paid plan Google doesn't use it to improve its products; it may log it for a limited time to detect abuse.
We don't sell your information.

If something is wrong, tell us through support in the app and we'll correct it, or note that you disagree. If you're unhappy with how we handled your request, you can contact our Privacy Officer the same way, or complain to the Office of the Privacy Commissioner of Canada (priv.gc.ca), or, in Alberta, the Office of the Information and Privacy Commissioner of Alberta (oipc.ab.ca).

Vertsai
```

The payment-provider line is added only once billing is live and the provider is confirmed. Add this exact line then: `{if billing live: - Our payment provider processes your payment details. We don't hold your card number.}`

8. Record the date answered and outcome in the request log. Delete the local export file after delivery, including any reviewed local copy, and let the delivery link expire as promised.

## What is stripped and why

`SECRET_STRIP_PATTERNS` in `lib/privacy/export.ts` is the source of truth. Secret matching is case-insensitive and recursive through objects and arrays. Before those patterns, `TOKEN_COUNT_KEEP` retains a field only when its name ends with `Tokens` or `TokenCount` (case-sensitive) and its value is a finite number, preserving usage counts such as `outputTokens`, `inputTokens`, `totalTokens`, `promptTokenCount`, and `candidatesTokenCount`. Strings under those names are still stripped, as are non-finite values and credential fields such as `fcmToken`. Every removed field is recorded in `stripped` with its document path, field path, field name, and reason; its value is never recorded there.

- `mutationToken` fields (e.g. tradeFinancialMutationToken, tradeMutationToken, reviewMutationToken): internal write-concurrency token.
- `(?:fcm|push|messaging).*token`: push/messaging token; a credential, not personal information.
- `token` (including appCheckToken, refreshToken, idToken, accessToken): authentication/integrity token; a credential, not personal information.
- `secret|api_?key`: API key/secret.
- `password|private_?key|credential|session_?cookie|authorization`: authentication credential, not personal information.

## What is excluded and why

`EXPORT_EXCLUSIONS` in `lib/privacy/export.ts` is the source of truth. These exclusions apply to top-level operational/aggregate data; the user's subtree is recursively exported, including their own import-learning content.

- `_importWorkerQueue`, `_importSourceCleanup`, `_importWorkerQuarantine`, `_importWorkerSlots`: operational job queues/slots; transient, hold no user content beyond ids, deleted after processing.
- `importLearningCohorts`, `importLearningCohorts/voters`, `importLearningCohorts/exposures`, `importLearningTransitions`: cross-user aggregate learning statistics. Per-user markers are one-way hashes, not attributable without re-identification. The user's own `importLearningPrivate` record (including nested `cohorts`) IS exported.

## Coverage and format

All mapped sections are present even when empty: profile, settings, trades, accounts, journal, reviews, coach (profile, commitments, chats, usage, development), playbook, calendar, insights, billing, imports, support, and other. Documents carry `id`, `path`, `data`, and recursively nested `subcollections`; journal entries also identify their trade. Timestamps become ISO strings, references become paths, geographic points become latitude/longitude objects, and bytes become explicitly labelled base64. Trial ledger ids reproduce billing email normalization: trim/lowercase, strip plus suffixes, map googlemail.com to gmail.com, remove Gmail local-part dots, then SHA-256. UID-keyed Coach trial replies are also checked. Missing profile email produces a warning.

`sections.support` contains issues, chats, messages, shared items, and usage. Audit documents appear only in `internal_notes.audit`; the ten admin-only issue fields are removed from the issue copies and stored by issue id in `internal_notes.issue_admin_fields` as `{ path, fields }`, retaining present null values. Internal deadlines are never shown to traders. Admin notes remain in `internal_notes.notes`, alongside the unchanged `reviewNote`. Secret stripping applies to all three groups.

The top-level `storage_files_for_manual_download` array lists original and preview paths discovered throughout the user's subtree before secret stripping, sorted by path and de-duplicated. Each entry carries `path`, `kind`, `parent`, `parentId`, `recordCollection`, `recordId`, `recordPath`, and `status`; unavailable scope or status values are null. Only paths starting with `users/<uid>/` are listed; rejected paths produce warnings without disclosing those paths. Cloud Storage bytes are downloaded manually in step 5.

The completeness test unions user-scoped rules matches, literal collection usage and document-path prefixes in source (including backticks, attachment scope unions, migration targets, and Coach trial/support constants), and the seven declared SUP-001 collection names. Every discovered name must be mapped or explicitly excluded. Top-level source collections require plain keys; nested collections accept plain or parent-keyed entries, and rules use their real parent. Generic nested entries are parent-keyed (`imports/items`, `imports/plan`, `importSessions/state`, `importSessions/source`, `importSessions/preview`, `importSessions/handoff`, `importSessions/learningOffers`, `importEnrichments/proof`, `importLearningPrivate/cohorts`), while their output remains inside each parent document’s `subcollections`. Every non-literal collection/collection-group argument must match `NON_LITERAL_COLLECTION_ALLOWLIST` by repository-relative file and exact trimmed argument expression, with a reason; otherwise completeness fails with `file:line expression`. SUP-001's admin-only deny blocks are recognized by their declared model names because those blocks have no client UID expression.
