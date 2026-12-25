> Historical record retained for context. This three-experience roadmap was superseded on 2026-12-25 by the current Downtify-parity Yimzo Master Roadmap in `docs/roadmap.md`. Yimly is no longer an active UI; Yimzo is the music platform and Yimsta remains the separate karaoke experience.

# Yimzo Roadmap

Work is delivered one controlled task at a time:

**AUDIT → FIX/IMPLEMENT → TEST → DIFF AUDIT → ACCEPT/MERGE → NEXT**

No task is marked complete without evidence. Changes to user data, migrations, deployment volumes or source repositories require explicit safeguards. Original Yimly and Yimsta repositories remain untouched. Work is currently kept on the development branch; nothing has been merged to `main`.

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

**Phase 2 verification:** CI run [#105](https://github.com/azn106/Yimzo/actions/runs/46788805727) passed on 2026-12-02. No merge to `main` has occurred.

Phase 2 closes the shared backend and transport foundation; it does not claim that the three user-facing applications are visually complete. Remaining management workflows and approved media-layout work are tracked in Phases 4 and 5.

### RM4 — Closed-session reconciliation & host heartbeat lifecycle

- [x] Reconcile `media.track.ready` outbox updates for closed/reaped sessions without reopening rooms or promoting playback, and synchronize client host heartbeat `fenceToken` / session expiry handling (verified via workspace typecheck, `@yimzo/client` build, and Vitest unit suites `rm4-closed-session-reconciliation.spec.ts` and `rm4-host-heartbeat.spec.ts`).
- [ ] Run `tests/integration/rm4-closed-session-reconciliation.spec.ts` against a live PostgreSQL instance (`TEST_DATABASE_URL`; skipped in environments without PostgreSQL).

## Phase 3 — Yimly and Yimsta client integration

### Implemented; browser acceptance still open

- [x] Integrate the shared React/Vite client shell with separate Yimly, Yimsta and Yimzo experiences.
- [x] Add experience-specific routing and navigation, including the Yimsta Home and Library routes.
- [x] Connect integrated client flows to shared cookie authentication and Core API contracts.
- [x] Integrate the Yimly catalogue browsing and baseline playlist operations.
- [x] Integrate Yimsta song library selection and queueing into a selected active room.
- [x] Integrate karaoke host/guest room routes, RoomSession, TV Stage and lyric rendering/reconnect paths.
- [x] Add album artwork streaming and client rendering.
- [x] Simplify Yimsta Home to the agreed Start Session focus.

### Still required for Phase 3 acceptance

- [ ] Run browser-level interaction tests against a running API/client stack.
- [ ] Compare Yimly screens and interactions against the original Yimly experience; fix parity gaps.
- [ ] Audit desktop and tablet layouts, navigation, library browsing and playback controls.
- [ ] Audit mobile navigation, library, room joining and guest controller flows.
- [ ] Audit TV Stage fullscreen, lyrics readability, responsive layout and playback continuity.
- [ ] Verify end-to-end queue, playback, lyric timing, calibration and reconnect behaviour in a running session.
- [ ] Set and preserve experience-specific browser tab titles (`"Yimly"`, `"Yimsta"`, `"Yimzo"`) across routes, refreshes and Docker/Caddy deployment, with matching favicons.
- [ ] Complete the visual/interaction diff audit and record acceptance evidence.

**Latest client change:** Yimsta Home was reduced to the Start Session-focused screen in commit `aeb50757a6a6b5967a7e971a4beb8d9ab8dfe909`. CI run [#131](https://github.com/azn106/Yimzo/actions/runs/46803624908) is running. The previous full CI run [#130](https://github.com/azn106/Yimzo/actions/runs/46797639053) passed builds, type-checks, regression tests, PostgreSQL/Redis checks, Python audio-engine validation and deployment configuration checks.

**Browser test harness:** Playwright smoke coverage is being added to CI for the three hostname-selected experiences, responsive entry screens and Yimsta Start Session interaction. These tests use a mocked Core API and are not a substitute for live-stack tests, visual parity review or TV Stage acceptance. Phase 3 remains open until the browser-level checks above are completed.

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
