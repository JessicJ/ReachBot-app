# Foundation and verification

The canonical specification is `docs/architecture/domore-editorial-submission.md` in the Project Git. This document describes component contracts. Historical foundation acceptance covered items 01-01 through 01-10. Current capability and release boundaries are described in [controlled acceptance](controlled-acceptance.md).

`Store(path)` requires an absolute path outside Git repositories, a dedicated directory with mode 0700, and a database with mode 0600. Database and directory symlinks and non-private directories are rejected. SQLite and runtime artifacts never belong in source control.

Configuration schema version 1 rejects unknown or missing fields and invalid types. Suggested defaults are Germany and the United Kingdom, 10:00 in the machine timezone, three deliveries per day, 20 calls per run and day, 12 search requests, a 900-second search window, and reports on the home view. `confirmed` defaults to false. Markets are distinct nonempty uppercase two-letter country codes. Times use 24-hour notation and runtime-supported IANA timezones. Structural validity does not establish user approval. Hard maxima are 100 deliveries per day, 1000 calls per run and day, 1000 search requests, and 86400 seconds per search window, with a minimum of one. Report location is `home` or `history`.

Historical schema migration initializes configuration and a closed switch, supports a bounded legacy settings fixture, and adds call and schedule ledgers. Unknown schemas are rejected. Saving settings closes operation. Restart does not enable live sending. `reserveCall(runId, now)` uses a shared `BEGIN IMMEDIATE` transaction for per-run and configured-business-day quota. Failed, unknown, and retried calls consume reservations. Per-run usage stays cumulative. `actualTokens` remains null when unverified.

`createOutbound({mode, serviceOrigin, authorization})` owns controlled HTTP output. Only explicit controlled mode and an authorized loopback HTTP origin are accepted. Credentials in URLs, redirects, other origins, and missing simulated permissions are rejected. Controlled references are permission references, without real secrets. `submitControlledForm` performs a GET preflight, rejects login, CAPTCHA, or unsupported forms, and requires confirmation and a nonempty receipt after POST. This verifies a controlled protocol and does not implement arbitrary internet forms.

The real Gmail integration is pending. Proposed permissions are `gmail.send` and `gmail.readonly`, with application access restricted to related threads. Future OAuth uses official authorization, the system browser, PKCE, and loopback redirects. Credentials do not belong in chat or repositories. Relevant references are the [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [thread API](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.threads/get), [sync guide](https://developers.google.com/workspace/gmail/api/guides/sync), and [native-app OAuth guide](https://developers.google.com/identity/protocols/oauth2/native-app).

`ControlledSchedule({store,port,clock})` uses the public MAH persistent cron shape `{kind:'cron',expression,timezone}`. Injected ports own preview and trigger translation. SQLite reserves one trigger per business day at the configured minute. Unknown triggers are not replayed. A controlled trigger does not prove natural MAH execution.

`createApp({dataPath,port})` exposes the server, store, listen, and close operations. `/api/state` supplies configuration, read-only progress, CSRF, and schedule preview. `/api/config` saves complete settings, `/api/stop` closes operation, and `/api/enable` always rejects live enabling. Writes require exact Origin, a CSRF header, JSON, loopback Host, and a maximum 8192-byte body. Errors use stable public messages without paths or raw values. CSP limits scripts, styles, and network to the same origin.

The catalog is generated from the canonical design with `node scripts/generate-catalog.mjs`; generated `src/catalog.json` is never edited directly. Evidence files associate accountable item observations with stable IDs. Tests do not automatically approve completion. Raw machine evidence stays outside product copy.

`build({output,sourceCommit,gitExecutable})` copies `src`, `public`, and `package.json` into a self-contained artifact with per-file SHA-256 and source identity. A compatible Node runtime is still required. Uncommitted source is marked as working tree. Custom output requires an empty new directory. `validateArtifact(target)` owns complete-tree verification for builds and release readback. It rejects invalid manifests or paths, missing or altered files, extra files or directories, symlinks, special files, and nested manifests. Default rebuild validates before cleaning only its own registered files, preserving unknown or damaged trees on failure.

```sh
node --test test/*.test.mjs
node scripts/verify-profile.mjs submission-foundation
node scripts/verify-profile.mjs --validate ../../.mah-project/verification-profiles.json
node scripts/build.mjs
```

The project holds verification and release declarations under `.mah-project`. The component's `domore/verification-profile/1` validator owns item-level contracts. `submission-controlled-acceptance` runs nine business scenarios and five isolated checks before delivery. `submission-runtime` is read-only post-release observation and can return `not_ready` even when historical records exist.

The `submission-development` adapter checks Node eligibility, a clean component, current HEAD and exact bytes, then builds a private development artifact. Readback validates the complete tree, source identity, fingerprint, and raw manifest digest. Published records expose only verified artifacts. Repeated effects reuse matching artifacts. Invalid existing artifacts are rejected without repair or deletion. No production deployment, mailbox connection, or schedule creation occurs. Historical tests, builds, and controlled adapter results do not establish real authorization, natural scheduling, or acceptance of the current release.
