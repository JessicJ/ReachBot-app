# Run controls, schedules, and budgets

Stage 08 is defined in `docs/architecture/domore-editorial-submission.md`. One `ControlledSchedule` and `RunControl` share SQLite, business switches, call reservations, and first-pitch and follow-up intents. Live sending remains disabled.

`GET /api/schedule` returns the configured schedule and latest execution. `POST /api/schedule/bind` accepts an empty object. `/api/schedule/tick` optionally accepts only `scheduledFor`, a UTC whole-minute instant matching the configured business date and minute. It allows up to five minutes of MAH startup delay. Without that field, the current minute must match. Binding requires an explicitly injected external schedule port. All endpoints enforce loopback Host, same origin, CSRF, JSON, and body limits.

At a due trigger, the service checks confirmed timezone, configured minute, active owner, and generation, then atomically reserves once-per-business-day execution. It processes eligible saved drafts, polls sent threads, and generates a report. Unknown triggers are not replayed, and reopening does not remove the daily reservation. Controlled adapter tests do not prove natural MAH scheduling.

Controlled operation requires explicit server-bound loopback services, confirmed settings, simulated read and send permission, and user activation. Settings changes or lost authorization close operation. Creation, migration, restart, and recovery never enable it automatically. The UI distinguishes controlled runs from live sending and does not collect mailbox passwords or codes.

A persisted business run owns its executor, generation, recovery barrier, and progress. It is distinct from search windows, drafts, and submission IDs. Repeated enable, reopen, new windows, changed drafts, and restarts cannot reset per-run budgets. Stop and request start share transactional ordering across search, writing, first pitch, form preflight/submission, and follow-up. In-flight results remain recorded. Older generations cannot regain eligibility or overwrite later contact preferences.

Unknown submissions and follow-ups allow verification only. Explicit read-only polling while stopped does not grant search, writing, or delivery permission. Reopening first verifies unknown outcomes and catches up from the last complete polling boundary. All pages, associations, and required semantic review must complete, with takeover and opt-outs applied first. Failures retain the barrier and never imply zero replies. Recovery uses the confirmed current business day's quota, preserves history, and creates no catch-up queue.

Actual adapter calls reserve per-run and daily usage before starting. Search, writing, understanding, verification, failures, and retries share the ledger. Plain HTTP and fixed imports do not invent model calls. `actualTokens` remains null when unverified. The system enforces call counts without fabricated token or currency estimates. Costs for qualifying outlets and ready pitches reconcile with actual calls and completed objects, counting shared calls once and retaining failed work. Zero completion has no unit-cost estimate.

```sh
node scripts/verify-profile.mjs --validate ../../.mah-project/verification-profiles.json
node scripts/verify-profile.mjs submission-run-control
node --test test/*.test.mjs
node scripts/build.mjs
```

The dedicated profile runs `test/run-control.test.mjs` and `test/run-control-api.test.mjs`. Tests cover activation gates, stop ordering, duplicate triggers, process ownership, stale generations, cross-module and cross-day budgets, recovery, and cost reconciliation using private SQLite, loopback HTTP, controlled time, and independent processes. UI observations remain separate from source and API tests. `src/run-control-evidence.json` associates historical observations with acceptance items and preserves earlier failures and corrections. Later phases, natural scheduling, and release acceptance retain their own obligations.
