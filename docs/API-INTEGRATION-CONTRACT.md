# Yimzo API integration contract

**Status:** Phase 1 foundation  
**API base:** `/api`  
**Contract source:** `packages/contracts/src` (Zod schemas and shared TypeScript event types)  
**OpenAPI:** `GET /api/docs.json`

## Product and compatibility rules

- Yimzo is the only backend and source of truth for both the rebuilt web client and the Android client.
- Clients call Yimzo-native endpoints. Do not add Downtify route aliases, a Downtify API facade, or a second backend.
- Extend the existing contracts package and OpenAPI document. Do not introduce a parallel API specification.
- Keep existing database entities and pipelines. The shared catalogue remains `songs` and `media_assets`; use the song `publicId` as the stable cross-client identifier where the API exposes it.
- Preserve current endpoints and response shapes unless a deliberate, versioned contract change is approved.
- Do not change download extraction, YouTube player-client, cookie/PO-token, separation, tagging, or media-storage behaviour as part of client integration.

## Existing API capabilities to reuse

| Client capability | Yimzo API contract |
| --- | --- |
| Sign in / session | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Bootstrap / server identity | `GET /api/app-config`, `GET /api/health` |
| Song catalogue and search | `GET /api/songs`, `GET /api/search/instant` |
| Artists / albums | `GET /api/artists`, `GET /api/artists/:id`, `GET /api/albums`, `GET /api/albums/:id` |
| Playlists | `/api/playlists` and its detail, import, song, reorder and sharing routes |
| Favourites | `GET /api/favorites`, `POST /api/favorites/:songId`, `DELETE /api/favorites/:songId` |
| Audio playback | `POST /api/songs/:id/stream-ticket`, `GET/HEAD /api/songs/:id/audio` |
| Lyrics | `GET/PUT/DELETE /api/songs/:id/lyrics`, lyrics fetch and offset routes |
| Download admission and job listing | `POST /api/downloader/jobs`, `GET /api/downloader/jobs` |
| Stem separation | `POST /api/songs/:id/separate`, `GET /api/pipelines/separations` |
| Karaoke rooms | `/api/karaoke/sessions` and room state, queue and playback routes |
| Admin / maintenance | Existing users, settings, library, font and YouTube-cookie management routes |

The clients must map their own view models to these contracts. For example, Android lyrics should map Yimzo's `lrc`, `elrc` and offset fields into its local lyric model; the server should not add the old Android/Downtify DTO solely to avoid client mapping.

## Authentication and realtime

- Browser login currently establishes the HTTP-only `yimsta_token` session cookie and returns `{ user }`. Logout revokes the session and clears the cookie.
- Native Android must use a secure, persistent authentication mechanism and send the same authenticated identity to REST and Socket.IO. Verify cookie-jar behaviour before deciding whether a separate native token exchange is necessary. Do not weaken session revocation or invent an admin auto-grant.
- Realtime is authenticated Socket.IO, not the Downtify raw `/api/ws` protocol.
- Existing typed events include room state/playback, pipeline job updates and song separation updates. Extend the existing realtime contracts for new client events; do not add a parallel raw WebSocket server.
- Personal listening history is not the same thing as karaoke-room playback. A personal activity API is a separate product decision and is not assumed by this contract.

## Queue parity: known backend gaps

The current download-job API is not yet a complete equivalent of the Downtify Queue manager. The following must be designed against the existing download job/track records and worker lifecycle before UI controls are wired:

1. A queue read model with stable track-level identifiers, status, ordering, source, parent job and song association.
2. Individual track retry and cancellation/removal, including safe handling of queued versus actively executing BullMQ work.
3. Separate clear-completed and clear-all semantics. Clear-all must explicitly define whether active work is cancelled; it must never silently delete active work.
4. Global pause/resume with an observable state machine and safe worker coordination. The API context already owns a BullMQ Queue for the same Redis queue consumed by the worker, so evaluate BullMQ's global pause/resume and paused-state inspection before introducing any new persisted flag. Pausing should stop new work, not interrupt an already active track.
5. Genuine per-track transfer progress. The database already has a `download_track_jobs.progress` column, but the shared `DownloadTrackJobRecord` and PostgreSQL mapper do not expose it. The yt-dlp executor currently captures stdout/stderr only after process exit; it has no streaming progress callback. Its download arguments do not disable progress, so the next implementation can stream and parse yt-dlp progress output (with newline output enabled), persist track progress, and emit a typed update. Parent-job percentage represents terminal batch completion, not bytes transferred.
6. Missing-download views and the data needed to explain why an item is missing.

Existing whole-job cancellation and terminal-history cleanup are not substitutes for these operations. The existing cancellation helper removes only BullMQ jobs that have not started; active jobs retain the database/audio-engine cancellation path. Cancellation finalisation now emits `download.track.cancelled` through the transactional outbox in both PostgreSQL and in-memory repository modes. Individual track actions must preserve that distinction. The karaoke `queue_items` table is a room queue, not the download queue.

## Monitoring and policy gaps

Playlist/artist monitoring, scheduled checks, release discovery, exclusions and a combined missing-download view require a separate audit of persistence, scheduling and provenance. Do not model these as client-only flags or conflate them with karaoke room queues.

## Android integration decisions

- Reuse Yimzo catalogue, playlist, favourites, lyrics, stream-ticket and audio endpoints.
- Adapt the Android networking/data layers to Yimzo response schemas and Socket.IO events.
- Use Yimzo's paginated catalogue unless offline incremental sync is explicitly required; a Downtify-style change-feed is not assumed to exist.
- Playback activity/listen reporting and loudness analysis are optional features with no confirmed equivalent in the inspected Yimzo API/schema. They are not blockers for initial client connection.

## Phase 1 acceptance checks

- Public bootstrap and OpenAPI identify the product as Yimzo while preserving existing `appUrls`.
- Existing API paths and response shapes remain compatible.
- Shared Zod contracts remain the single source of truth.
- Web and Android clients can be mapped to native Yimzo endpoints without Downtify backend routes.
- Download and separation worker behaviour, settings, data and migrations remain unchanged.


### Implemented queue foundations (branch work)

- `GET /api/downloader/queue/state` returns `running` or `paused` for authenticated users.
- `POST /api/downloader/queue/pause` and `POST /api/downloader/queue/resume` are admin-only and use BullMQ global pause/resume. Pausing stops new jobs from starting; active jobs continue.
- Download track records now expose the existing persisted `progress` value, and new tracks initialize it to `0`. This is not live transfer progress yet; yt-dlp streaming and persistence wiring remain outstanding.
- Worker cancellation finalisation emits the typed `download.track.cancelled` outbox event after atomically marking the track cancelled and advancing its aggregate version.
- `DELETE /api/downloader/tracks/:trackJobId` requests cancellation for one track. Queued tracks are cancelled transactionally with a versioned outbox event; downloading/processing tracks transition to `cancelling` and are stopped by the existing worker cancellation poll. Only the owner or an admin can cancel a track, and queued BullMQ entries are removed only when they have not started.
- `POST /api/downloader/tracks/:trackJobId/retry` retries one failed track for its owner or an admin. It resets persisted transfer progress/error, advances the track aggregate version, emits `download.track.queued`, reopens the parent job as needed, removes only retained terminal BullMQ records (`completed`/`failed`), and redispatches using the existing track ID. Active/nonterminal queue entries are never removed. If dispatch fails after the database transition, normal queued-job recovery remains responsible for redispatch.
- `POST /api/downloader/queue/retry-failed` retries all eligible failed tracks for the signed-in user (or all users for an admin), skipping any track with a nonterminal BullMQ entry. Dispatch failures are returned while persisted queued tracks remain recoverable by worker startup reconciliation.
- `GET /api/downloader/queue` exposes the flattened track queue, status counts, queue positions, submitted-source statistics, and parent batch progress. `GET /api/downloader/queue/failed-by-source` groups failed tracks by their submitted URL type (`spotify`, `youtube`, or metadata-only); this is not a claim about which provider ultimately failed.
- `DELETE /api/downloader/queue/completed` removes only `ready` track rows, scoped to the signed-in user unless the caller is an admin. Failed siblings are retained and their parent batch totals/status are recalculated; empty parent jobs are removed.
- yt-dlp now emits newline-delimited transfer progress only when a progress callback is requested. The worker persists monotonic per-track progress (throttled to meaningful increments), exposes it through the queue read model, and marks ready tracks at 100%. The web client can reconcile progress with a 3-second queue poll, matching Downtify's existing polling cadence; status transitions continue through the existing outbox/realtime path.
- A dedicated `Missing` list is not yet safely derivable from the current download schema: Yimzo does not yet persist playlist-monitor membership or per-item missing state. That endpoint depends on the monitoring persistence/API work in Phase 5; do not mislabel generic failed downloads as missing.
- `DELETE /api/downloader/queue` clears the caller's entire queue/history: active jobs receive the existing transactional cancellation request, queued BullMQ entries are removed only if they have not started, active workers finish cancellation through their existing polling/finalisation path, and terminal history is then deleted. This endpoint does not forcibly terminate an active worker or delete active database rows.
- Queue-management repository reads are unbounded and user-scoped, unlike the normal recent-jobs listing, so clear-all does not silently stop at the most recent 50 jobs.
