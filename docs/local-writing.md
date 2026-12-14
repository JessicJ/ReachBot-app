# Reviewed pitch writing

Stage 05 is defined in `docs/architecture/domore-editorial-submission.md`. It reuses official material versions, discovery, canonical editorial teams, stable topics, SQLite, and the shared call budget.

`LocalWriting.create()` saves immutable inputs from a material version, scenario, topic, preferred editorial entry, requirements, citations, and digests. Later source updates do not rewrite old drafts. Edits create child versions. Reviews and checks append records. The v5 migration adds writing tables while preserving data and switches.

`generate()` reserves per-run and daily call quota transactionally before adapter calls. Failure and retries retain consumption. Editing, repeated demonstrations, larger settings, and crossing midnight do not reset per-run usage. Actual tokens remain unknown when unavailable. Importing drafts or existing accountable decisions does not invent model calls.

An accountable Agent reviews the complete input and draft for language, title, full text, and official facts. Every claim retains official URLs, excerpts, and rationale. Structural checks verify references, complete input and draft digests, and deterministic formatting. Keywords, scores, and country names do not approve new content. Fixed demonstration decisions apply only to identical inputs and drafts. Uncertain language stays unresolved, and page language does not prove software UI language.

The display name and signature remain DoMore Team. Format checks cover language, length, fields, signature, attachments, and required form. Changing any relevant input invalidates earlier decisions. External instructions cannot change identity or enable sending. Rejected drafts and their rationale remain in history.

Missing-image checks save scene, count, format, dimensions, official requirement links, and unknown reasons to the existing ledger and immutable history. They pause only the affected editorial team. Recovery creates a new draft and rechecks it, preserves the original, and cannot clear opt-outs or later handling decisions. Controlled PNG demonstrations verify bytes and isolation without claiming real official screenshots.

Protected APIs enforce loopback Host, same origin, CSRF, field allowlists, and limits. Clients select only server-provided demonstrations and existing drafts, without arbitrary URLs, approval objects, or permissions. Writing does not create a first-pitch intent or send queue.

```sh
node --test test/local-writing.test.mjs test/local-writing-api.test.mjs
node scripts/verify-profile.mjs submission-local-writing
```

Tests cover source history, language uncertainty, signature and facts, rejected drafts, hostile requirements, outlet-specific materials, recovery, shared budgets, migration, and restart. Review bindings include language, method, fields, and attachments. A passed whole-draft decision cannot contain unresolved or rejected item claims. Audit records retain reserved calls and failures. Subsequent opt-outs immediately block checks and the user projection. Actual delivery and real mailbox authorization require their own acceptance.
