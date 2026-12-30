# Reply tracking and one follow-up

Real discovered candidates can use [Gmail connection and outreach](gmail.md). The controlled historical workflow below retains its own verification and authorization boundary.

Stage 07 is defined in `docs/architecture/domore-editorial-submission.md`. Live sending remains disabled and no real Gmail connection is provided. Controlled mailbox observations do not establish production authorization or later release acceptance.

A first pitch needs verifiable controlled acceptance evidence before its thread can be linked. Subject matching alone cannot associate unsupported old records. External mail is data and cannot authorize actions. An accountable Agent reviews each concrete message and source, retaining the summary, rationale, obligations, limits, and original references. Uncertain meaning remains unresolved. Reliably linked messages without a final review are reconsidered by the server review port on later polling even without new mail.

Original messages remain unchanged. Reviews, takeover, and opt-out decisions append transactionally. Editor replies, automatic acknowledgements, bounces, and user replies are counted separately and deduplicated. User takeover binds its source message and persists. Permanent opt-outs apply across aliases, topics, and restarts. Both prevent automatic follow-up. Conditional recontact requires saved conditions and verifiable evidence that they were later met. Requests for assets, codes, or pricing create user action items without commitments.

Each polling page and recovery cursor are saved together. The last fully successful coverage boundary is distinct from a partial cursor. Failures preserve saved pages and cannot claim zero replies. Only complete successful polling updates the success time. Recovery applies takeover and contact preferences before considering follow-up.

A follow-up is a separate action on the original submission and is limited to one. At least 14 days must pass after the trusted first-send instant. An accountable decision must retain the concrete applicability rationale, sources, and outlet requirements. Follow-ups and first pitches share daily delivery quota, and real adapter calls share per-run and daily call reservations. Unknown tokens remain unknown. Unknown, crashed, timed-out, and lost responses permit matching-receipt verification only, with no renewed send eligibility. Stop, takeover, opt-out, and request start share transaction ordering.

The normal service has no controlled connection and cannot send. Tests inject loopback HTTP ports, simulated read/send permissions, and reviewed messages on the server. Public APIs cannot supply service URLs, authorization, semantic approval, or terminal status. External content is plain text and dates use the viewing machine's local settings.

```sh
node scripts/verify-profile.mjs submission-reply-followup
node scripts/verify-profile.mjs --validate ../../.mah-project/verification-profiles.json
node --test test/*.test.mjs
node scripts/build.mjs
```

Tests use reserved domains, loopback HTTP, private external SQLite, a controlled clock, and independent processes. `src/reply-followup-evidence.json` associates historical observations with stable items. Failed fixtures and later corrections remain in evidence. Generated catalog state is not edited directly and does not approve current UI or release behavior.
