# Yimzo Master Roadmap — Downtify Parity

**Confirmed: 25 December 2026.** This is the canonical implementation roadmap for Yimzo.

## Product direction

Yimzo should work like Downtify: the same user-facing pages, navigation, layouts, settings, controls, source choices and behaviours, implemented through Yimzo's own backend. Yimzo keeps its pink branding and adds its own instrumental/vocal separation, song-version handling, lyrics and karaoke-related audio features.

There are two active user-facing experiences:

- **Yimzo:** the consolidated Downtify-style music platform — discovery, search, artists, albums, songs, playlists, library, player, downloads, settings and management.
- **Yimsta:** the separate karaoke experience. Its UI and workflows remain untouched unless a specific change is explicitly approved.

The former Yimly UI is removed. The old Yimly hostname and `YIMLY_URL` remain compatibility-only and resolve to Yimzo; they do not represent a third application. The canonical Yimzo hostname remains unchanged.

## Delivery rules

- Work in order, one page or shared subsystem at a time.
- Migrate each page to the shared API client as that page/subsystem is implemented; do not perform a risky all-at-once rewrite.
- Use **AUDIT → FIX/IMPLEMENT → TEST → DIFF AUDIT → ACCEPT/MERGE → NEXT**.
- Compare against the current upstream Downtify baseline (3.16.1 at roadmap approval), not an old screenshot or stale fork.
- Use TypeScript/TSX for Yimzo client work and preserve existing project conventions.
- A feature is complete only when its UI, API, permissions, persistence, errors and real behaviour are verified.
- Do not count preview-only controls, hard-coded examples or disconnected pages as working features.
- Preserve existing PostgreSQL data, migrations, media, paths, workers, queues, authentication, Docker, lockfile and CI.
- Do not rename or rewrite shared internal packages solely to remove historical Yimsta naming; preserve the shared backend boundary.
- No automatic deployment. Merge only after checks and final diff audit pass; the user tests on `main`.

## Phase 1 — Architecture and foundations

**Status: COMPLETE**

- [x] Complete the initial like-for-like Downtify feature and settings audit and record the gap register.
- [x] Confirm the two active experiences: Yimzo music platform and Yimsta karaoke.
- [x] Confirm Yimzo and Yimsta use separate frontend route boundaries over the shared API.
- [x] Remove the Yimly app identity and old Yimly Library route/page from the active frontend.
- [x] Route legacy Yimly host and `?app=yimly` links to the Yimzo experience.
- [x] Preserve the legacy PWA manifest URL as a Yimzo-branded migration manifest.
- [x] Change first-paint Yimzo branding to the required pink theme.
- [x] Update setup/deploy configuration so only Yimzo and Yimsta are active app URLs; keep Yimly origin compatibility-only.
- [x] Update architecture documentation to reflect the two-experience product.
- [x] Pass CI for [PR #69](https://github.com/azn106/Yimzo/pull/69).
- [x] Complete final diff audit and merge Phase 1 app-boundary changes to `main` (squash commit `edc0a8b9`).
- [x] Complete the source-level API-client, DTO and authentication-boundary audit; record findings in [client API boundary audit](architecture/client-api-boundary.md).
- [x] Add `@yimsta/contracts` as a client workspace dependency and implement base `apiRequest` / `apiJson` helpers with structured `ApiError` handling and unit tests.
- [x] Reconcile the core catalogue SongDto against CatalogService responses and replace duplicate local catalogue interfaces with shared contract type exports.
- [x] Verify auth user/session responses and karaoke room state use the existing shared response DTO contracts.
- [x] Add shared pipeline response DTO schemas for resolver pages, download jobs/tracks, queue state/items, missing tracks, retries/cancellations, replacement jobs and separation responses; add contract tests against controller response shapes.
- [x] Verify no stale Yimly UI routes, assets or selectable identities remain; retain only documented compatibility and historical references.

**Phase 1 acceptance:** Yimzo and Yimsta load their correct experiences; the old Yimly entry points open Yimzo; Yimsta's karaoke screens remain unchanged; all shared services and existing data remain intact.

## Phase 2 — Download sources and provider engine

**Status: IN PROGRESS — typed contract, validated persistence, authenticated settings API/UI, and worker source-priority integration are implemented; provider adapters and end-to-end diagnostics remain.**

- [ ] Audit and implement YouTube Music provider parity.
- [ ] Audit and implement YouTube provider parity.
- [ ] Implement SoundCloud provider.
- [ ] Implement Soulseek / slskd provider.
- [ ] Implement Deemix provider where supported and legally/configurationally available.
- [x] Add source enable/disable, ordering, fallback and provider-specific configuration UI and authenticated API. (Validated against the shared contract and persisted through the existing settings store.)
- [x] Apply enabled-provider filtering, configured order and fallback in the worker for implemented YouTube providers; apply provider-specific search timeouts and download retry limits.
- [ ] Add connection tests, health/status feedback, per-provider failure reasons, retries and timeouts.
- [ ] Match supported formats, bitrates, quality, overwrite and verification preferences.
- [ ] Add yt-dlp self-update and repair workflows.
- [ ] Preserve Yimzo's current BullMQ download pipeline and existing media records.

**Phase 2 acceptance:** source selection, fallback and diagnostics behave like Downtify; downloads remain reliable through Yimzo's existing backend.

## Phase 3 — Player and streaming

- [ ] Stream external catalogue results without requiring a prior download.
- [ ] Add stream resolution, caching and preloading parity.
- [ ] Complete Now Playing, queue, lyrics, details and expanded-player panels.
- [ ] Add queue persistence, resume, reorder, play-next and collection playback.
- [ ] Add equalizer, presets, preamp and sleep timer.
- [ ] Complete keyboard shortcuts, media keys and background playback.
- [ ] Add device pairing, remote control, playback handoff and cross-device sync.
- [ ] Integrate original, instrumental and vocal versions into the same player.
- [ ] Preserve Yimsta karaoke playback and session behaviour.

**Phase 3 acceptance:** local and external tracks play consistently with Downtify controls, while Yimzo song versions remain available.

## Phase 4 — Library and media management

- [ ] Establish one authoritative, data-connected Yimzo Library route.
- [ ] Complete external-folder indexing, sync, duplicate matching and primary-folder selection.
- [ ] Connect library filters, sorting, layouts, multi-select and bulk actions.
- [ ] Complete metadata editing, artwork management and reconciliation.
- [ ] Add complete-album lookup and missing-track downloads.
- [ ] Add album and playlist ZIP exports.
- [ ] Complete trash, restore and safe permanent deletion.
- [ ] Connect storage usage, largest files and growth forecast.
- [ ] Complete library upgrade, low-bitrate report and YouTube upgrade workflows.
- [ ] Add music-video search, download, storage and playback.
- [ ] Implement library-only mode with server-side enforcement.
- [ ] Preserve Yimzo instrumental/vocal assets and song-version associations.

**Phase 4 acceptance:** real library files and database records can be managed safely through the Yimzo UI with Downtify-equivalent workflows.

## Phase 5 — Core catalogue pages

- [ ] Home: CSV import, expandable shelves, queue preview and complete shortcuts.
- [ ] Search: music-video results, external streaming, result counts and show-all.
- [ ] Discover: full recommendation shelves, recommended songs, artist actions and source badges.
- [ ] Artists: play all, shuffle, queue all, top songs, profile editing, links and monitoring.
- [ ] Albums: play all, shuffle, queue, complete-album download, ZIP and metadata editing.
- [ ] Songs: metadata, lyrics timing/embedding, audio replacement, identification and ReplayGain.
- [ ] Playlists: monitoring, M3U import/export, collaboration, following, hidden songs and diagnostics.
- [ ] Preserve Yimzo external catalogue, availability states, favourites and download/add-to-playlist actions.
- [ ] Verify every page against Downtify's current UI and real API behaviour.

**Phase 5 acceptance:** all main catalogue pages are fully connected, not visual-only prototypes.

## Phase 6 — Queue and automation

- [ ] Complete active, queued, done, failed, missing and all queue views.
- [ ] Add provider-by-provider attempt history and failure diagnostics.
- [ ] Add alternative download URL recovery.
- [ ] Add download exclusions, focus mode and maintenance priorities.
- [ ] Add memory-aware scheduling and disk-space protection.
- [ ] Add queue virtualisation and large-queue performance safeguards.
- [ ] Complete artist and playlist watches, scheduled checks and wanted releases.
- [ ] Show watch origin, progress, missing tracks and recovery actions.
- [ ] Preserve resumable Yimzo collection imports and current worker concurrency safeguards.

**Phase 6 acceptance:** large queues and monitored collections behave reliably with Downtify-equivalent controls and clear recovery paths.

## Phase 7 — Integrations and supporting services

- [ ] Complete podcast search, RSS subscriptions, episode downloads and resume.
- [ ] Implement saved external album and playlist links.
- [ ] Audit and implement ListenBrainz and Spotify companion integrations.
- [ ] Implement AcoustID identification.
- [ ] Audit and implement Aurral integration.
- [ ] Implement Subsonic / OpenSubsonic API and app passwords.
- [ ] Complete Navidrome connection, scanning, playlist and ratings workflows.
- [ ] Implement Discord, ntfy, Gotify and webhook notifications.
- [ ] Add scheduled backups, backup listing/download and selective restore using existing backup scripts.
- [ ] Complete device pairing and account device management.
- [ ] Expand Doctor diagnostics, repair actions and diagnostic export.

**Phase 7 acceptance:** integrations work end to end, with unavailable provider capabilities documented rather than represented by inactive controls.

## Phase 8 — Statistics, accounts and settings

- [ ] Complete listening/download statistics, charts and year recap.
- [ ] Add recap sharing and image export.
- [ ] Complete per-user libraries and download folders.
- [ ] Complete playlist visibility, sharing, following and collaboration permissions.
- [ ] Add user-specific hidden songs, albums and artists.
- [ ] Complete account activity, session management and app-password controls.
- [ ] Connect every Settings section, setting search, save action and test action.
- [ ] Verify permissions, persistence, validation and defaults for every setting.
- [ ] Verify responsive behaviour across desktop, mobile and supported TV/browser environments.

**Phase 8 acceptance:** all Downtify settings and account features have real persistence and correct permission enforcement.

## Phase 9 — Verification, acceptance and merge

- [ ] Run TypeScript typecheck, lint and workspace production builds.
- [ ] Run unit, integration and PostgreSQL/Redis-backed regression suites.
- [ ] Run browser tests for every page and major workflow.
- [ ] Run backend, worker and Python audio-engine validation.
- [ ] Test large libraries, large queues and external streaming performance.
- [ ] Complete security, permissions, secrets and API-exposure audit.
- [ ] Complete desktop, mobile and TV UI comparison against Downtify.
- [ ] Run final diff audit against Downtify and the existing Yimzo architecture.
- [ ] Confirm no Yimsta changes, data wipes or media/migration regressions.
- [ ] Merge accepted work to `main`.
- [ ] User tests once on `main`; no automatic deployment.

## Current execution status

- Initial Downtify parity audit: complete as a source-level gap register; runtime verification remains part of implementation.
- Phase 1 architecture and app-boundary foundation: complete and merged. Yimzo and Yimsta remain separate experiences; Yimly UI is removed.
- Shared API client, catalogue DTO alignment, auth/room DTO review and shared pipeline response contracts: merged.
- Download page API migration: [PR #71](https://github.com/azn106/Yimzo/pull/71) merged to `main` as `1d9cee09`; CI and final diff audit passed.
- Queue page API migration: [PR #72](https://github.com/azn106/Yimzo/pull/72) merged to `main` as `f6aacd7e`; CI passed.
- Library Downtify parity: [PR #68](https://github.com/azn106/Yimzo/pull/68) merged to `main` as `810b2bcf`; CI and final diff audit passed. The Library now uses live catalogue APIs, bounded paging, virtualized collections, safe local playlist import and authenticated local video playback. ZIP export and video downloading remain gaps.
- Phase 2 — YouTube Music provider audit: Yimzo currently searches YouTube Music through yt-dlp's `#songs` search and prefers the explicitly tested `tv_samsung` player client. Downloads have a fallback to yt-dlp's default player-client selection. Cookie upload, private per-process copies, merge-back and scheduled renewal already exist.
- YouTube Music fallback resilience: [PR #73](https://github.com/azn106/Yimzo/pull/73) merged to `main` as `9d830af6`; the default-client fallback now retains the EJS JavaScript challenge solver, with a regression test and full CI pass.
- Worker image audit: yt-dlp is pinned to `2026.12.06` with a SHA-256-verified binary in `infrastructure/docker/worker.Dockerfile`; the bgutil PO Token plugin is pinned to `2.0.2`. The worker explicitly selects the installed Node.js runtime for yt-dlp's EJS challenge solver and enables `ejs:github`. No Deno dependency is currently required by this configured path; do not add a second JS runtime without validating upstream requirements.
- Runtime diagnostics implementation in progress on `roadmap/ytdlp-runtime-diagnostics`: the worker probes the configured/fallback yt-dlp executable, publishes only its version/state/check time to Redis with a short TTL, and the admin Settings page reads it through an authenticated API endpoint. This is read-only; it does not mutate or update the running binary. CI and diff audit are pending.
- Maintenance workflow remains outstanding: prefer controlled, checksum-verified worker-image updates over mutating the running binary in place; preserve the pinned image and restart model. The `YTDLP_BIN_PATH` override and data/bin fallback still need an explicit, testable update policy.
- Remaining YouTube Music parity gaps to audit/implement: adaptive player-client health/self-repair, richer signed-in YouTube Music catalogue lookup, and user-facing provider diagnostics/configuration.
- Other Phase 2 providers still outstanding: SoundCloud, Soulseek/slskd and Deemix, plus provider ordering/fallback and source-specific settings.
- No deployment has been performed.
