# Yimzo API parity audit

## Objective

Provide one Yimzo-native API for the Yimly, Yimsta and Yimzo clients, including the useful capabilities represented by the Downtify server/mobile API. Reuse Yimzo's PostgreSQL, Redis/BullMQ, media assets, workers, audio engine and realtime infrastructure. Do not proxy to or depend on a Downtify backend.

This is an implementation audit, not a claim that every capability below is complete.

## Current Yimzo API coverage

The current NestJS controllers expose 129 route operations across setup/auth/users, catalogue and media streaming, discovery/imported library entries, playlists/favorites, lyrics, karaoke sessions, platform settings, downloader queue, replacement jobs and audio separation.

- [x] Setup, authentication, session profile and admin user management.
- [x] Library configuration and scanning.
- [x] Catalogue search, songs, artists, albums and artwork.
- [x] Audio streaming with original/instrumental/vocal variant selection and scoped stream tickets.
- [x] Playlists, import, ordering, sharing, covers and favorites.
- [x] External discovery and library-entry matching.
- [x] LRC/eLRC retrieval, editing, offsets, provider settings and fetch.
- [x] Karaoke sessions, guest joining, queue, playback commands, variant selection and lyric settings.
- [x] Download resolution/jobs, queue state, pause/resume, retry, cancellation, clear operations, progress, failed-by-source and unresolved queue-origin items.
- [x] Audio replacement and separation job APIs.
- [x] Platform settings, YouTube cookie management, fonts and health checks.
- [x] OpenAPI route inventory includes every current controller operation (129 controller operations; 130 documented operations including the audio HEAD operation).

## Downtify capability comparison — gaps to assess and implement

The following are visible in Downtify's server/mobile route modules but do not have equivalent dedicated Yimzo API workflows confirmed by the current controller inventory. Some may be satisfied by an existing Yimzo primitive; verify before creating new storage or endpoints.

### Monitoring and wanted library
- [ ] Artist/playlist monitoring definitions, CRUD and artwork.
- [ ] Artist suggestion and target resolution.
- [ ] Monitored artist release discovery, inventory checks, missing-release download and release selection.
- [ ] Monitoring tracks, stats, progress, provenance and failure management.
- [ ] Wanted-library aggregate view, check-all, download-all, stop and job status.
- [ ] Unified missing-items response combining failed queue items and monitoring-derived missing items.

### Listening statistics
- [ ] Listening history ingestion from playback clients.
- [ ] Aggregate listening statistics and year summaries.
- [ ] User-scoped history/privacy and clear-history operations.

### Library maintenance and audio quality
- [ ] Low-bitrate report, candidate search, replacement workflow and forget/protect state.
- [ ] Library replacement candidate/protection APIs and safe manual audio upload replacement.
- [ ] Loudness analysis results, job status and start/pause/resume/cancel controls.
- [ ] Library upgrade/scan workflow and job lifecycle.
- [ ] Album compilation metadata editing.
- [ ] Per-track loudness API for mobile playback.

### Mobile client parity
- [ ] Stable mobile library pagination/sync contract.
- [ ] Track details and lyrics/media metadata contract.
- [ ] Playlist follow/unfollow, favorite, seen, hidden-song and likes operations where required by the Android UX.
- [ ] Single and batch track metadata editing.
- [ ] Signed mobile stream/cover access using Yimzo authentication and stream tickets.
- [ ] Android-specific session and realtime handshake verification.

## Existing Yimzo primitives to reuse

- Songs and media assets remain the canonical catalogue; do not add a duplicate tracks table.
- Original, instrumental and vocal are media variants of the same song, not separate catalogue songs.
- Media assets and the media storage service remain the source of truth for media paths and variants.
- Existing download/replacement/separation jobs and outbox events should power operational status and realtime updates.
- Existing user IDs, session authentication and authorization guards must scope all new records and actions.
- Monitoring and listening-history persistence must be designed against existing migrations before endpoints are added. Do not store durable state only in process memory.

## Implementation order

1. Complete this parity audit against the full Downtify route modules and Yimzo schema/repositories.
2. Design missing persistence and contracts before adding endpoints.
3. Implement monitoring/wanted workflows and combine their missing items with queue-origin failures.
4. Implement listening statistics/history.
5. Implement library maintenance, loudness and low-bitrate workflows only where supported by existing Yimzo workers/audio engine; otherwise define the missing worker contract.
6. Complete Android/mobile contracts using the shared Yimzo API.
7. Expand OpenAPI with request/response schemas, auth requirements, parameter definitions and error responses.
8. Run unit, integration, type-check, build and live-stack verification; audit migrations and deployment safety.

## Known limitations / verification gates

- The current /api/downloader/queue/missing endpoint only covers unresolved failed queue-origin tracks. Monitoring-derived missing items are not persisted/exposed yet.
- Queue queuePosition is a presentation order based on persisted creation/track position, not a guarantee of BullMQ execution order.
- Failed-by-source is grouped by submitted URL type, not per-provider attempt telemetry.
- Android client repository and native cookie/Socket.IO handshake have not yet been verified.
- The OpenAPI route inventory is complete, but detailed request/response schemas and per-operation security declarations still need a full contract audit.
- No test/build result is implied by this document. Acceptance requires recorded execution evidence.
