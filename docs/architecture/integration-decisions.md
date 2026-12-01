# Integration Decisions and Audit Findings

This document records source-level findings from the initial Yimly/Yimsta review. It is a working record; implementation decisions must be validated against current source before migration.

## Confirmed direction

- Use Yimly as the UI/UX baseline for Karaoke and Jukebox.
- Use Yimsta as the backend/service architecture baseline.
- Build a unified client and backend platform in this repository.
- Keep the original Yimly and Yimsta repositories unchanged.
- Use PostgreSQL/Drizzle as the only authoritative application database.
- Keep Management as an administration experience within the shared client.
- Use one installer/updater entry point.

## Integration mismatches identified

### Frontend/API contracts

The Yimly frontend and Yimsta API differ in setup-state names, room creation response shape, active-session routes, authentication and realtime connection conventions. A deliberate API adapter/compatibility layer is required. Do not force a broad UI rewrite to match backend response shapes.

### Storage layout

Yimsta has safe media-storage and versioning capabilities, but its current path conventions do not fully match the desired artist-folder layout. The Yimzo layout is artist folders with song files and sidecars together, no per-song directories, and permanent song IDs in PostgreSQL. Preserve safe staging, atomic writes, versioning and recovery around that layout.

### Deployment routing

The existing Yimsta Compose/Caddy configuration has a web-service routing and health-check inconsistency. Yimzo must define a single explicit client route and API/realtime routes, and verify all required services.

### Installation/update

Both source projects have deployment and update scripts, but neither alone meets the combined Yimzo requirements. A unified first-run/update script must include backups before migrations, data preservation, safe failure handling and health checks.

### Test coverage

Yimly's standard test command selects a limited set of test files despite additional regression tests being present. Yimzo must ensure all intended test suites are selected by CI. Yimsta provides a stronger starting point for broad workspace testing.

### Credential hygiene

A provider token file was found tracked in the public Yimly source. Do not copy it or any live credentials into Yimzo. Secrets belong in environment configuration or secret stores. Rotate/revoke exposed credentials where appropriate.

## Open technical work before code migration

- Map each Yimly page/component and its data dependencies to Yimzo API contracts.
- Confirm the exact source revision/commit for every ported component.
- Reconcile session, queue, playback and reconnect semantics.
- Reconcile authentication/cookie/CORS/CSRF behaviour.
- Design storage migration and rollback without modifying existing source data.
- Decide client routing and deployment topology.
- Validate current source code and tests at implementation time; this audit is not a substitute for running them.
