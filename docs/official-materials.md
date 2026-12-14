# Official product materials

Stage 02 stores reviewed official material packages in immutable SQLite versions. Pages, capabilities, scenarios, page languages, screenshots, citations, and Agent reviews share one version. Updates require the current parent version. Conflicts preserve existing history, and database triggers reject historical edits or deletion. Sending boundaries remain unchanged.

The source root is `https://app.domore.bot/`. Other pages require an actual parent link, parent content digest, and purpose decision forming an authorization chain back to that root. HTTP, third-party and deceptive hosts, explicit ports, credentials, and redirects are rejected. `collectOfficialPage` performs only authorized GET requests, with a default five-second timeout, 256 KiB limit, and HTML or plain-text content. Startup, viewing, import, and build do not invoke collection.

`src/official-snapshot.json` contains the reviewed public snapshot. Its schema version 1 package contains `pages`, `capabilities`, `scenarios`, `localizations`, and `screenshots`, with globally unique IDs. Citations bind a package page and an excerpt present in its evidence. Pages retain URL, fetch time, and raw-content digest. Scenarios reference package capability IDs. Page language does not prove product UI language. Unverified screenshot format and dimensions remain null with a reason. Asset URLs must occur in the cited page links; verified attributes retain file digests and review notes.

`review.packageDigest` binds the complete key-sorted package. Reviews retain the accountable Agent, model, time, rationale, limits, obligations, and item-level conclusions and references. Structural checks reject missing or unknown fields, broken references, and digest mismatches. They do not decide meaning or approve content. New snapshots require source review before inclusion. Clients cannot upload facts or approvals.

- `GET /api/state` supplies the page token.
- `GET /api/materials`, `/api/materials/history`, and `/api/materials/{version}` require `x-csrf-token` and same origin when Origin is present.
- `POST /api/materials/import` accepts only `{parentVersion:null}` or the current integer version, imports the fixed reviewed snapshot, and requires same origin, the token, JSON, and an 8192-byte maximum body.

External content uses `textContent`, without external HTML or screenshot loading. Dates use the viewing machine's local settings. Existing versions remain independently viewable.

`test/materials.test.mjs` covers source rejection, rollback, digest binding, scenario references, uncertain language and asset attributes, version conflicts, process recovery, immutable history, migration, collection limits, and protected HTTP import/history. Controlled fixtures and actual snapshot review are distinct evidence. Browser acceptance is recorded separately.
