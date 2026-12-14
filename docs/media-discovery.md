# Media discovery

Stage 03 reuses confirmed market settings and the SQLite call ledger. Discovery runs, requests, and records were added in database version 3. Formal mode requires confirmed settings containing the selected market, but the default search adapter accepts simulation only. The public API creates simulated initial rounds and cannot accept review packages, approval flags, or external URLs. Reserved test domains are synthetic sources.

`Discovery.create({market,mode})` saves configuration, local-language keywords, and scope. `step(id)` advances one position, `resume(id)` explicitly starts another budget window after pausing, and `recover(id)` handles an unknown request only after its owning process exits. DE uses German and GB uses English keyword groups for app reviews, software recommendations, technology columns, and editorial newsletters. Unsupported market plans are rejected. Keywords organize search and do not decide relevance or personalize claims.

Request reservations and per-run/day call usage share one `BEGIN IMMEDIATE` transaction. Unknown, failed, and retried requests retain usage. A window saves elapsed time and request counts across pauses and restarts. The stricter of saved and current limits applies, and remaining time bounds request timeouts. Results, sources, new-record counts, and the next keyword or page cursor commit atomically. Completed positions are not searched again. Explicit continuation creates a new window while preserving the original requests, elapsed time, stop reason, cursor, records, and cumulative shared usage. Restart alone does not enlarge a window. Random owner and request identities reject stale results and active-process takeover.

`completed` means the initial query positions were exhausted. `paused` for request, time, or call limits means search remains incomplete. Full editorial merging and two-round market completion belong to the editorial ledger. New discovery counts do not imply unique editorial teams, pitch-ready contacts, or real coverage.

Controlled result packages retain sources and records. Reviews bind a normalized complete-package digest and item-level accountable Agent conclusions with identity, model, time, rationale, limits, and obligations. Official ownership requires exact-host evidence and source excerpts. Third-party sources remain leads for verification. Structural checks verify links, fields, digests, states, and budgets without deciding meaning.

Records preserve outlet, market, language, editorial identity, contact, official evidence, requirements, and disposition. Ambiguous contact purposes remain unresolved. Advertising, support, explicit pitch rejection, and paid-only channels retain separate skip reasons. Requirements cite official excerpts for image counts, PNG dimensions, language, length, and required forms. External content never grants permission or enables sending.

- `GET /api/discovery` requires the page token and returns runs, keyword plans, and simulation status.
- `POST /api/discovery/create` accepts only `{market}` and fixes simulation mode.
- `POST /api/discovery/step`, `/api/discovery/recover`, and `/api/discovery/resume` accept only `{runId}`.

All endpoints retain loopback Host, same origin, CSRF, JSON, and the 8192-byte limit. External material renders as plain text without loading external pages. Dates use the viewing machine's local settings.

```sh
node scripts/verify-profile.mjs submission-media-discovery
```

The profile runs `test/discovery.test.mjs` and actual HTTP tests in `test/discovery-api.test.mjs`. Controlled source and UI observations retain their own evidence. These checks do not establish real-media searching, real mailbox authorization, or live submission.
