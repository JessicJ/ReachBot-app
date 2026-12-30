# Controlled mail and form submission

Real discovered candidates can use [Gmail connection and outreach](gmail.md). The controlled historical workflow below retains its own verification and authorization boundary.

Stage 06 covers controlled submission in an isolated local environment. Real mailboxes, external forms, real login, and live enabling remain unavailable. Loopback acceptance does not prove receipt, reading, or adoption by a real outlet.

The `Submission` coordinator owns every action. Legacy ledger actions also require an explicit saved reviewed draft. Writing checks do not replace current entry, opt-out, format, attachment, signature, and review-binding checks. Controlled services and authorization resolvers are injected on the server. The browser cannot change destinations, authorization, or approval. The sender name and signature remain DoMore Team.

SQLite retains the unique editorial-team/topic intent, draft and entry snapshots, daily quota association, request state, receipts, and verification history. There is no separate send queue. Failed and unknown requests retain quota. The short pre-request transaction shares the stop lock. If stop commits first, no new request starts. In-flight results are still recorded. Timeouts, malformed responses, crashes, and later business days cannot renew sending eligibility. Only the existing intent may be verified.

Mail is marked sent only on service acceptance. Forms require a real confirmation receipt matching the intent, draft, and entry. Login, CAPTCHA, and unknown requirements remain pending form work. Missing, unauthorized, conflicting, or interrupted verification keeps the outcome uncertain. Plain HTTP does not count as a model call. Actual model calls use shared reservations and unknown tokens remain unknown.

```sh
node scripts/verify-profile.mjs --validate ../../.mah-project/verification-profiles.json
node scripts/verify-profile.mjs submission-submission
node --test test/*.test.mjs
node scripts/build.mjs
```

Tests use external private temporary SQLite, actual loopback mailbox/form HTTP services, controlled time, independent processes, and injected failures. Cleanup affects only test-owned directories. Browser observations separately verify draft, method, signature, state, stop and quota behavior, pending-form reasons, and evidence. Secrets and internal digests do not appear in product text, logs, or public evidence. Dates use the viewing machine's local settings.

`src/submission-evidence.json` associates item observations with the canonical design. Historical definitions, dependencies, successes, and failures remain intact. These tests do not approve real authorization, later phases, or post-release operation.
