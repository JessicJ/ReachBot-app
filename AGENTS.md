<!-- MAH:AGENT-GOVERNANCE:BEGIN -->
## MAH project governance

Before starting any task, select and pin its governance manifest. If the task provides a `MAH governance binding`, use its `manifest_path`; otherwise read `../../.mah/agent-context/current.json` relative to this AGENTS.md directory and pin the referenced bundle. Resolve manifest_path in current.json relative to its project_root.
Read all Rules and the full Skill Catalog identified by the manifest. Read long files in complete chunks; truncated output does not count as a complete read. If the same bundle_sha256 is already loaded in this session, reuse it without reading the bodies again.
Apply all Rules. Use the full Skill Catalog and task evidence to select applicable Skills, then read their complete bodies and follow their resource references. Resolve paths in the manifest and catalog relative to the manifest directory, relative resource references within a Skill relative to that Skill file, and source/document references relative to the bound project workspace.
MAH verifies every bundle file against the manifest before an invocation reads it; do not recompute digests. Report governance loading failure if resources are missing or reads are incomplete; do not claim compliance. Reading governance files does not authorize writes, execution, or publication beyond the task.
<!-- MAH:AGENT-GOVERNANCE:END -->
