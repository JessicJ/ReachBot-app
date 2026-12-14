# Controlled end-to-end acceptance

The canonical contract belongs to stage 10 of `docs/architecture/domore-editorial-submission.md` in the Project Git. `src/controlled-acceptance-evidence.json` associates observations with the stable acceptance items. SQLite and the existing modules remain the business sources of truth. Test mailboxes and forms listen on loopback only. Live sending remains disabled.

Use Node.js 24.22.1 or later. No third-party runtime dependencies are required.

```sh
node scripts/verify-profile.mjs submission-controlled-acceptance
node scripts/controlled-acceptance.mjs /absolute/output/scenarios.json /absolute/source-or-build
node scripts/verify-profile.mjs submission-runtime /absolute/input/runtime-options.json
```

The full pre-delivery profile runs nine business scenarios and five isolated runtime checks. `controlledScenarios` in `scripts/verify-profile.mjs` is the ordered scenario source, re-exported by `scripts/controlled-acceptance.mjs` as `scenarioIds`. The lower-level acceptance command accepts the output file first and the target second, and runs only the nine business scenarios. Omitting the target selects the current component.

The scenarios cover a reviewed local-language first pitch, deduplication across entry points and restarts, outlet-specific missing materials, unknown submission recovery and takeover, no backlog after a pause, interrupted mailbox pagination, budget exhaustion versus market completion, opt-out and takeover protection, and normal zero-submission outcomes. The additional checks cover restart, competing processes, default-off behavior and migration, report HTTP reconciliation, and controlled scheduling. Each result binds its inputs, actions, ledger reconciliation, source version, environment, and acceptance mappings. Previous module pass counts do not establish end-to-end acceptance.

The full profile accepts only optional canonical absolute `targetRoot` and `outputPath` values. Unknown fields, accessors, functions, inherited options, and selective scenario or runtime-check overrides are rejected. An `outputPath` receives the complete result. A scenario or check failure exits 2, invalid arguments exit 1, and success exits 0. Standard output and the saved JSON agree. Child processes have time limits and are cleaned up. Lower-level progress callbacks receive copies and cannot modify the internal result.

`sourceTreeSha256` binds the executed business source. `harnessSha256` binds the scenario source, executor, and worker bytes. The test suite checks mappings directly against `.mah-project/verification-profiles.json`, including independent-process digest changes when harness files change.

The `submission-runtime` profile is a separate read-only `post_release` observation. `scripts/released-runtime-observations.mjs` checks only `release-integrity` and `natural-records`. It reads canonical development-release records under the user's private application data and validates the complete artifact. It does not import target business modules, create a database, start or restart a service, migrate, register a schedule, or wait for one.

Runtime options allow `releaseRef`, `sourceCommit`, canonical absolute `targetRoot`, and optional `origin`. The release reference and target must match the canonical adapter record. `origin` must be a canonical loopback HTTP origin with a port, using `127.0.0.1` or `[::1]`, without credentials, paths, queries, or fragments. Only fixed GET state, schedule, and report endpoints are read, with redirects disabled. CSRF stays in memory. Missing services immediately produce `not_ready`.

Natural scheduling requires existing public schedule records and business results bound to the release identity when produced. The current schedule/report protocol lacks that production-time binding, so records alone still produce `not_ready` and exit 2. Existing R-01 evidence for development version 0.9.0 and the historical 87 of 95 verified items remain historical. A new version does not inherit their acceptance. H-01 through H-07 require real user authorization and materials. H-08 requires a separate decision to enable live operation. Controlled tests, a build, and historical release evidence do not grant that authorization. Browser rendering also requires independent UI observation.
