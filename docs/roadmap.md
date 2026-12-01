# Yimzo Roadmap

Work is delivered one controlled task at a time:

**AUDIT → FIX/IMPLEMENT → TEST → DIFF AUDIT → ACCEPT/MERGE → NEXT**

No task is marked complete without evidence. Changes to user data, migrations, deployment volumes or source repositories require explicit safeguards. Original Yimly and Yimsta repositories remain untouched.

## Phase 1 — Repository foundation

- [x] Create private Yimzo repository.
- [x] Establish development branch.
- [x] Add root workspace and shared TypeScript configuration.
- [x] Establish application/service folder boundaries.
- [x] Record architecture, UI preservation and integration decisions.
- [x] Add initial CI foundation-validation workflow.
- [ ] Validate workspace configuration and confirm initial CI run.

## Phase 2 — Backend integration

- [ ] Port/adapt Yimsta API and shared packages.
- [ ] Port/adapt Worker and Audio Engine.
- [ ] Validate database migrations and service contracts.
- [ ] Implement integration and cancellation regression tests.

## Phase 3 — Yimly client integration

- [ ] Inventory and map all Yimly screens/components.
- [ ] Port Karaoke and Jukebox UI with visual/interaction parity.
- [ ] Implement API/auth/realtime compatibility adapters.
- [ ] Validate TV Stage, guest controls, queues and lyrics.

## Phase 4 — Management

- [ ] Integrate download and processing management.
- [ ] Integrate user and permission management.
- [ ] Integrate library management and editing workflows.
- [ ] Validate management actions against API contracts.

## Phase 5 — Media and deployment

- [ ] Implement approved artist-folder media layout.
- [ ] Validate artwork and lyrics sidecars.
- [ ] Build unified first-run/update entry point.
- [ ] Implement backup/restore and recovery.
- [ ] Validate Docker Compose, Caddy and all health checks.

## Phase 6 — Release readiness

- [ ] Full end-to-end regression suite.
- [ ] Desktop, mobile and TV Stage visual audit.
- [ ] Security and secrets audit.
- [ ] Clean first-run installation test.
- [ ] In-place update and rollback test.
- [ ] Final diff audit and release acceptance.
