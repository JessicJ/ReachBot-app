# Daily reports and progress

Reports use saved facts from the existing SQLite database. Generating a report does not search, poll mail, call a model, or gain sending permission. Reports remain available while stopped. Live sending remains disabled.

A new report requires saved, confirmed runtime settings and a business date in that configured timezone. History remains readable without confirmation. Messages and delivery actions use their saved instants, while call and delivery reservations reconcile against their original ledger business dates. Per-run usage stays cumulative across calendar boundaries. The UI displays dates and instants using the viewing machine's local settings.

Reports contain action items, replies, deliveries, exceptions, market progress, and usage. Missing-material items retain the required scene, count, format, dimensions, official source, and unknown attributes. Reply counts distinguish editors, automatic acknowledgements, bounces, and user messages. Service acceptance does not prove delivery, reading, or adoption. Unknown outcomes permit verification only. First pitches and follow-ups share delivery quota.

Zero replies can be claimed only after complete successful polling covers all relevant threads and the report interval, with no unresolved association or semantic review. The coverage boundary is the start of pagination, distinct from successful completion time. Failed, partial, absent, and unknown polling retain their actual state and previous success time. Later empty polls do not erase earlier replies.

Every generation attempt is independent. Successful snapshots and source versions are immutable, and repeated generation adds history. Failed attempts preserve earlier successes. Protected endpoints accept only dates or existing report IDs and enforce loopback Host, same origin, CSRF, field allowlists, and body limits.

```sh
node scripts/verify-profile.mjs submission-daily-report
node --test test/*.test.mjs
node scripts/build.mjs
```

`src/daily-report-evidence.json` associates historical observations with items 09-01 through 09-10. Tests cover ledger reconciliation, mixed replies, missing materials, exceptions, market states, quota, zero delivery, successful empty polling, failed polling recovery, independent-process restart, and date boundaries. Saved evidence and browser observations remain separate from generated catalog state and later release acceptance.
