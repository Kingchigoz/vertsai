# Privacy export request

This is a manual operator procedure, not wired into the app. Only King runs this on production, and only for a verified request. The script reads Firestore; it does not change account data. No default Firebase project is configured by the helper.

1. Log the request type, channel, how identity was confirmed, who acted, date received, date answered, and outcome. Set the deadline to 30 days from receipt. One extension of up to 30 days is allowed only with written notice before day 30, explaining the reason and the right to complain to the Privacy Commissioner. Provide the export free of charge.
2. Verify identity following CR-013 section A. A signed-in Sophia session identifies the account: act only on that account. For a locked-out email request, the sender must be the account's sign-in email and must confirm a one-time confirmation sent to that sign-in email before export. If the addresses do not match, take no action and do not confirm an account exists. Never accept a name, screenshots, birth date, payment details alone, or requests on behalf of someone else as identity proof.
3. Verify the uid and explicit project id, then run in the repository with operator-provided admin credentials in the server environment:

   ```sh
   node --experimental-strip-types scripts/privacy-export.ts --uid VERIFIED_UID --project EXPLICIT_PROJECT_ID
   # Optional outside-repository directory or file (never overwrites):
   node --experimental-strip-types scripts/privacy-export.ts --uid VERIFIED_UID --project EXPLICIT_PROJECT_ID --out /private/tmp/privacy-delivery/export.json
   ```

   The default output is `~/Developer/vertsai-tmp/privacy-exports/<uid>-<YYYYMMDDTHHMMSSZ>.json`. Output paths inside the repository are refused, including symlinks into it. New output directories use mode 0700; files use mode 0600 and exclusive creation. The terminal prints only the path, counts per section, the internal note count, and stripped-field count. Inspect warnings in the protected file; unknown direct user collections are preserved in `sections.other` with a warning. Resolve missing-email lookup warnings before delivery if email-keyed billing records should exist. Internal notes are separate in `internal_notes`, never in `sections.support`.
4. King reviews internal notes before sending and removes anything that names another person.
5. Deliver only to the account's sign-in email, through an expiring link. Never deliver to another address or send the file as a plain attachment. Fill each placeholder, confirm the explanation matches the live Privacy Policy, and include this CR-013 section C letter:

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

6. Record the date answered and outcome in the request log. Delete the local export file after delivery, including any reviewed local copy, and let the delivery link expire as promised.

## What is stripped and why

`SECRET_STRIP_PATTERNS` in `lib/privacy/export.ts` is the source of truth. Matching is case-insensitive and recursive through objects and arrays. Every removed field is recorded in `stripped` with its document path, field path, field name, and reason; its value is never recorded there.

- `mutationToken` fields (e.g. tradeFinancialMutationToken, tradeMutationToken, reviewMutationToken): internal write-concurrency token.
- `(?:fcm|push|messaging).*token`: push/messaging token; a credential, not personal information.
- `token` (including appCheckToken, refreshToken, idToken, accessToken): authentication/integrity token; a credential, not personal information.
- `secret|api_?key`: API key/secret.
- `password|private_?key|credential|session_?cookie|authorization`: authentication credential, not personal information.

## What is excluded and why

`EXPORT_EXCLUSIONS` in `lib/privacy/export.ts` is the source of truth. These exclusions apply to top-level operational/aggregate data; the user's subtree is recursively exported, including their own import-learning content.

- `_importWorkerQueue`, `_importSourceCleanup`, `_importWorkerQuarantine`, `_importWorkerSlots`: operational job queues/slots; transient, hold no user content beyond ids, deleted after processing.
- `importLearningCohorts`, `voters`, `exposures`, `importLearningTransitions`: cross-user aggregate learning statistics. Per-user markers are one-way hashes, not attributable without re-identification. The user's own `importLearningPrivate` record (including nested `cohorts`) IS exported.

## Open item: Cloud Storage images

Cloud Storage files (screenshot images, including playbook examples) are not in this Firestore export; only their metadata is included. This remains an open item: arrange verified access to the account's image files separately before claiming a complete copy of all personal information has been delivered.

## Coverage and format

All mapped sections are present even when empty: profile, settings, trades, accounts, journal, reviews, coach (profile, commitments, chats, usage, development), playbook, calendar, insights, billing, imports, support, and other. Documents carry `id`, `path`, `data`, and recursively nested `subcollections`; journal entries also identify their trade. Timestamps become ISO strings, references become paths, geographic points become latitude/longitude objects, and bytes become explicitly labelled base64. Trial ledger ids reproduce billing email normalization: trim/lowercase, strip plus suffixes, map googlemail.com to gmail.com, remove Gmail local-part dots, then SHA-256. UID-keyed Coach trial replies are also checked. Missing profile email produces a warning.

The completeness test unions user-scoped rules matches, literal collection usage in source (including attachment scope unions and Coach trial/support constants), and the seven declared SUP-001 collection names. Every discovered name must be mapped or explicitly excluded. SUP-001's admin-only deny blocks are recognized by their declared model names because those blocks have no client UID expression.
