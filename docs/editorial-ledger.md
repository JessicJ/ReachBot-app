# Editorial identity and market progress

Stage 04 adds canonical editorial identities, stable topics, first-pitch intents, handling history, and follow-up market searches to the existing SQLite store and shared call budget. Controlled operations do not contact real outlets. Live sending remains disabled.

Identity decisions retain exact official excerpts, the preferred entry rationale, and aliases. Ambiguous contacts cannot receive a first pitch. Regional offices require evidence of independent editorial teams and independent submission channels. Names, domains, or discovered IDs alone do not decide identity. Merging identities retains history and existing intents continue to block a second first pitch.

A first-pitch intent is transactionally unique for a canonical editorial team and stable topic. Unknown outcomes never regain sending eligibility after a crash or restart. Advertising, support, rejected pitches, paid-only entries, and unsuitable channels preserve their reasons. Permanent opt-outs apply across topics. Temporary skips, pending materials, and unresolved identity remain actionable. Conditional recontact retains the condition and requires later evidence that it is satisfied.

After the agreed initial search, additional searches use different local-language keywords. Pagination, duplicates, and aliases do not count as new outlets. A new discovery resets the consecutive complete zero-new-result rounds. Requests share the original call ledger, saved position, and explicit budget windows. Restarting does not refund usage.

Market progress distinguishes searching, budget exhausted with search incomplete, search finished with pending actions, round finished, and waiting for a new topic. A round ends only after the required complete searches and explicit handling of known outlets. Waiting does not trigger daily rediscovery. New evidence can reopen a round. No result claims exhaustive country-wide coverage.

`GET /api/editorial-ledger` provides protected state. Controlled writes require same origin, CSRF, strict JSON, and field validation. Clients cannot upload semantic decisions, arbitrary destinations, or terminal states. External content is plain text.

```sh
node scripts/verify-profile.mjs submission-editorial-ledger
```

Independent-process, migration, concurrency, crash, search recovery, state, and HTTP tests support the controlled contract. They do not establish real-media verification or post-release acceptance.
