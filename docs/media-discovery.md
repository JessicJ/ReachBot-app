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

## Current public discovery

The controlled initial round above retains its historical scope. Real discovered candidates use [Gmail outreach](gmail.md) after separate review and authorization. Each product saves its own strategy, daily plan and channels. In Schedules, choose a market mode and Discover now. Keywords are generated from product facts. Optional promotion preferences guide planning, while market selection and exclusions define hard boundaries. Never put private information in those preferences.

Automatic matching normally chooses four to six markets, reducing to two when few remain. Selected-only mode accepts one to twelve markets. Mixed mode prioritizes one to eight selected markets and usually adds two to four more, or one when only one additional market is available. The catalog contains 249 countries and territories, with Google News editions configured for 72. Unconfigured editions remain unavailable. These identifiers define query scope and have not all been individually tested. They do not prove a publisher's registered location or audience.

MAH plans local-language queries from public product metadata and a confirmed profile. When no confirmed profile exists, planning prefers the saved public website excerpt, then basic product details. Mailbox details, signatures, manual pitches and unconfirmed AI copy are excluded. Queries and region parameters go to Google News. A market query also reaches Hacker News through Algolia, preferably in English. Public platform entries become leads only when their pages can be read. Changed product evidence stops the current round from adding sources using stale inputs.

Planning and actual requests share per-round and daily call limits, request limits and elapsed-time bounds. A product searches at most three markets concurrently, and the process searches four markets and plans two rounds concurrently. Queries time out after twenty seconds. Transient network, timeout and source-server errors can retry once within remaining limits. Explicit rate limiting does not auto-retry. One market's failure leaves others available. Each search retains at most thirty source hosts, normalizing www. Existing candidate identity, original source, manual draft and follow-up records remain intact. Browse, search, sort and filter without drafting or sending.

### Evidence and recommendations

Channel types and quality preferences constrain the platform catalog and recommendations. With none selected, all nine types are allowed. Original public-search leads remain visible. Sources include technology media, tool directories, software reviews, product launches, specialist media, communities, newsletters, blogs and resource collections. Global sources establish no country coverage. The service samples at most eight sites per round, prioritizes previously unverified sites and reads bounded static public pages, with at most one additional same-origin entry read. Submission, listing, form, editorial email and general contact entries remain distinct. Cost is free, paid, inquiry or unknown. Unknown login or fee evidence remains unknown.

MAH scores a batch using public facts, market, channel excerpts and entry state. Scores allocate 30 for product relevance, 25 for audience, 15 each for relevant coverage and recent activity, 10 for entry feasibility and 5 for market. The server checks excerpts and component bounds before summing. Capture time never substitutes for a publication date, and global sources gain no country points. Invalid evidence retains its sources without an invented score.

Automatic recommendation requires at least 45 overall and 12 for product relevance. High-match filtering requires 75. Entry filtering accepts a submission page, listing entry, online form or editorial email. Combined filters must all pass. Prefer free ranks explicit free evidence first and retains paid or unknown-cost channels. Changed product evidence, verification older than thirty days or failed re-verification removes stale recommendations. Scores compare fit and never predict publication. Normalized-host and explicit-alias deduplication never merges unrelated subdomains. Skipped, manually submitted, already sent and opt-out candidates are excluded. Recheck before sending. Product send and opt-out records are isolated.

After discovery with a confirmed profile, eligible recommendations can enter draft preparation and independent review. Paid channels are excluded from automatic preparation, which respects per-round and automation-call limits. A blocking review or score below 75 prompts one targeted revision and another review. Browsing a channel grants no writing or sending permission. Online forms remain an explicit copy-and-open website action, followed by manual submission recording.

### Timing, recovery and MAH results

Per-product Automatic Promotion and its daily-discovery step create or resume one MAH schedule, initially planning markets and then moving the next trigger to the earliest due market. Each market is claimed once per local date. The service reads successful task receipts, verifies project, product, schedule and enablement time, and deduplicates by task. Saved settings supply the business parameters. Startup considers only the newest valid receipt of each type. A closed page leaves the service running, while a stopped service checks receipts on restart. It does not replay missed past days. Turning off the step pauses the schedule. It never grants email permission. Changing only the time preserves market plans and already-claimed local dates.

MAH also owns website preparation, market planning, channel scoring and pitch tasks. The entry supplies the project root. Standalone deployments may use `DOMORE_PROJECT_ROOT`, whose descriptor identity must match `DOMORE_PROJECT_ID`. The app prefers the installed `~/.local/bin/mah` and otherwise uses PATH. Tasks are submitted with `mah task submit --no-write`, without choosing an Agent or model. Private temporary inputs are cleaned after submission, while task inputs and results can remain in MAH history. Completed-task results must match the project, task, final request, evidence and business revisions.

Each wait lasts at most twenty minutes and never cancels MAH. Website preparation continues polling its original task. Other pending planning, scoring or writing work can resume with unchanged conditions and the original task identity, including after restart. Scoring resumes from collected evidence without repeating search. Changed inputs can require a new task. Late results do not silently overwrite a product or send mail. Existing budgets and authorization checks still apply. Search elapsed-time limits exclude the MAH scoring wait.

`GET /api/channel-state` supplies state and `GET /api/live/progress` supplies progress. The latter and all writes require the selected product's token. Search and strategy writes accept `mode`, `markets`, `exclude`, `brief`, `quality` and `expectedVersion`. `POST /api/automation` owns the main switch and steps. Legacy schedule, pause and candidate-save interfaces keep their saved-version contracts.
