# Project entry

The canonical contract belongs to `docs/architecture/domore-channel-entry.md` in the Project Git. The MAH entry uses the app component, internal display, and foreground preparation. The preparer starts or reuses the service and exits without opening a browser. Successful preparation alone does not prove that the workbench loaded in the MAH main window.

Run from the project root with Node.js 24.22.1 or later.

```sh
npm --prefix components/app run project-entry -- --project-root /absolute/project/root --port 4317
```

Alternatively run `components/app/scripts/project-entry.mjs` with the same arguments using Node. The preparer reads `.mah-project/project.json` and verifies the explicit project ID and real app path. It does not infer identity from environment variables. Success prints machine-readable instance and content information. Failure returns a nonzero exit with a stable code.

The default private directory is `~/.domore-submission/project-services/<project_id>/`, with mode 0700. `state.sqlite` binds the existing Store to that project. The preparer does not discover or migrate older databases. `coordination.sqlite` holds the process lock, `service.json` registers the instance, and `service.log` contains bounded startup diagnostics without business content. `--state-root /absolute/private/path` selects an external private parent directory, and `--port 14317` isolates testing. Runtime directories cannot be inside Git or use symlinks.

Without an explicit port, the project ID digest determines the port. This project's registered entry explicitly uses 4317 and a project-bound content URL. Port conflicts fail rather than silently selecting another service. Copies with the same project ID use the same default local state directory on that machine.

An exclusive SQLite transaction protects preparation across processes and creates one detached service on cold start. Process exit releases the lock. The preparer never removes a live lock by age. Changes to `src`, `public`, `package.json`, or either entry script cause a verified old instance to shut down normally and restart on the same port and database. Unchanged source reuses the instance.

`SERVICE_MISMATCH` indicates an identity or registration mismatch. `OWNER_UNVERIFIED` indicates that ownership or termination cannot be verified. Check `ps`, `lsof`, and port ownership, and retry after the original service exits normally. The preparer does not kill a process solely by PID or force termination.

The host wrapper uses the existing `createApp`, retaining loopback Host, same origin, CSRF, CSP, and live sending disabled. Preparation and read-only viewing do not search, poll mail, write, import, generate reports, or send. New-store initialization creates schema, default configuration, and project binding without business records.

`src/config.mjs` owns the frozen resource URL, relative file, and MIME registry, shared by the service and readiness probe. Only registered GET resources are accepted. Entry scripts run from source and are outside the normal `src`/`public`/`package.json` build artifact.

`test/project-entry.test.mjs` covers independent-process cold start, sequential and concurrent reuse, restart and retry, host dependency failures, identity, source digest, asset bytes, and CSP. Cross-project tests verify separate services, configurations, reports, frontend cache invalidation, and rejection of stale or mismatched responses. Database snapshots verify that preparation and read-only refresh preserve business history. These tests complement independent verification of internal display in MAH.
