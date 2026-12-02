# Yimzo Roadmap

Work is delivered one controlled task at a time:

**AUDIT → FIX/IMPLEMENT → TEST → DIFF AUDIT → ACCEPT/MERGE → NEXT**

No task is marked complete without evidence. Changes to user data, migrations, deployment volumes or source repositories require explicit safeguards. Original Yimly and Yimsta repositories remain untouched. Work is currently kept on the development branch; nothing has been merged to \`main\`.

## Phase 1 — Repository foundation

- [x] Create private Yimzo repository.
- [x] Establish development branch.
- [x] Add root workspace and shared TypeScript configuration.
- [x] Establish application/service folder boundaries.
- [x] Record architecture, UI preservation and integration decisions.
- [x] Add initial CI foundation-validation workflow.
- [x] Validate foundation workflow on the Phase 1 branch.

## Phase 2 — Backend integration

- [x] Port Yimsta NestJS API, Socket.IO gateway and runtime modules.
- [x] Port config, contracts, PostgreSQL/Drizzle, domain and shared packages.
- [x] Port Yimsta database migrations 0000–0013.
- [x] Port worker download, replacement, artwork and GPU coordination code.
- [x] Port Python audio engine and its test suite.
- [x] Port backend unit and integration regression tests.
- [x] Port PostgreSQL bootstrap and backup/restore scripts.
- [x] Reconcile the active client shell with shared cookie authentication, setup, catalogue, downloader, replacement, lyrics, room REST and Socket.IO contracts.
- [x] Generate and commit the combined workspace lockfile.
- [x] Pass full workspace production build and type-check.
- [x] Pass unit and integration regression tests, including PostgreSQL/Redis-backed checks.
- [x] Pass Python audio-engine validation.
- [x] Audit migration, environment and service contracts in the unified architecture.
- [x] Adapt deployment routing so Yimly, Yimsta and Yimzo hostnames serve their selected experience through one client and shared API/realtime gateway.

**Phase 2 verification:** CI run [#105](https://github.com/azn106/Yimzo/actions/runs/46788805727) passed on 2026-12-02. The final implementation is committed on \`develop/phase-2-backend-integration\` at \`7731b13\`. The combined lockfile was already current during CI. No merge to \`main\` has occurred.

Phase 2 closes the shared backend and transport foundation; it does not claim that the three user-facing applications are visually complete. Remaining legacy Yimly Library actions that need additional UI/backend work are tracked in Phases 3 and 4, including song deletion, artist/album drill-down, artwork refresh, and advanced playlist operations.

## Phase 3 — Yimly client integration

- [ ] Inventory and map all Yimly screens/components.
- [ ] Port Karaoke and Jukebox UI with visual/interaction parity.
- [ ] Complete remaining Library browsing and playlist UI/API gaps.
- [ ] Implement API/auth/realtime compatibility adapters for every integrated screen.
- [ ] Validate TV Stage, guest controls, queues, lyrics and playback recovery.
- [ ] Run desktop, mobile and TV Stage visual/interaction audits.

## Phase 4 — Management

- [ ] Integrate download and processing management.
- [ ] Integrate user and permission management.
- [ ] Integrate library management and editing workflows, including song deletion.
- [ ] Implement approved playlist management actions and validate their API contracts.
- [ ] Validate management actions against API contracts.

## Phase 5 — Media and deployment

- [ ] Implement and verify the approved artist-folder media layout under the user library mount.
- [ ] Validate artwork and lyrics sidecars, including artist artwork and embedded MP3 artwork.
- [ ] Build unified first-run/update entry point with separate Yimly, Yimsta and Yimzo URLs.
- [ ] Implement backup/restore and recovery.
- [ ] Validate Docker Compose, Caddy and all health checks.

## Phase 6 — Release readiness

- [ ] Full end-to-end regression suite.
- [ ] Desktop, mobile and TV Stage visual audit.
- [ ] Security and secrets audit.
- [ ] Clean first-run installation test.
- [ ] In-place update and rollback test.
- [ ] Final diff audit and release acceptance.
