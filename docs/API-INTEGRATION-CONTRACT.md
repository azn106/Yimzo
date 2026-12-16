# Yimzo API integration contract

**Status:** Full Yimzo API parity audit and implementation in progress  
**API base:** `/api`  
**Contract source:** `packages/contracts/src` (Zod schemas and shared TypeScript event types)  
**OpenAPI:** `GET /api/docs.json`
**Parity roadmap:** [API-PARITY-AUDIT.md](./API-PARITY-AUDIT.md) — compares current Yimzo API capabilities with the Downtify server/mobile feature surface.

## API inventory status

The OpenAPI document now lists all current NestJS controller operations: 129 controller operations plus the documented audio `HEAD` operation. A route-inventory unit test guards the 103 unique paths and 130 operations. This verifies documentation coverage only; it does not imply that the parity gaps in the API parity audit have been implemented or tested.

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

## Queue parity: API implementation status

The queue API is being completed against the existing `download_jobs` and `download_track_jobs` records and the current BullMQ worker lifecycle. No second queue table or compatibility backend is introduced.

- Implemented: `GET /api/downloader/queue` provides a flattened, ordered track read model, queue positions, status counts, submitted-source statistics, and parent batch progress. `GET /api/downloader/jobs` remains available. The `queuePosition` is a stable UI ordering derived from persisted creation/track position; it is not a promise of BullMQ's exact execution order or worker scheduling.
- Implemented: individual track cancellation and retry. Retry is restricted to failed tracks, resets transfer state, emits a versioned queued event, safely clears retained terminal BullMQ records, and redispatches with the stable track ID. A bulk retry-failed action is also available.
- Implemented: clear-completed removes ready track rows without deleting failed siblings; clear-all requests cancellation for queued/active work, removes only unstarted BullMQ entries, and deletes terminal history while active workers complete their cancellation path.
- Implemented: authenticated queue state plus admin-only global pause/resume using BullMQ. Pause prevents new jobs starting; active tracks continue.
- Implemented: yt-dlp newline progress is parsed by the worker, persisted monotonically to the existing `progress` column in meaningful increments, and exposed by the queue read model. Clients can poll the queue read model every three seconds; status transitions continue through the existing outbox/realtime path.
- Queue items expose `retryCount`, backed by the existing `download_track_jobs.retry_count` column. Each successful manual retry increments it atomically with the queued-state transition.
- Implemented: `GET /api/downloader/queue/missing` returns failed queue-origin tracks that remain unresolved, with retryability and failure details. Retryability is false when the parent batch is cancelling or cancelled, matching the repository's retry eligibility rules. Watch-derived missing items are not included yet; the response explicitly reports `monitoringItemsAvailable: false` until Phase 5 monitoring persistence is implemented.
- Implemented: failed-by-source and source statistics are grouped by the submitted URL type (`spotify`, `youtube`, or metadata-only). They are not presented as provider-attempt telemetry because per-provider attempt records are not persisted by the current pipeline.

Existing whole-job cancellation and terminal-history cleanup remain available. The cancellation helper removes only BullMQ jobs that have not started; active jobs retain the database/audio-engine cancellation path. The karaoke `queue_items` table is a room queue, not the download queue.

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
- Download track records expose persisted transfer progress. The worker parses yt-dlp newline progress output and persists monotonic updates; clients can reconcile percentage changes by polling the queue read model.
- Worker cancellation finalisation emits the typed `download.track.cancelled` outbox event after atomically marking the track cancelled and advancing its aggregate version.
- `DELETE /api/downloader/tracks/:trackJobId` requests cancellation for one track. Queued tracks are cancelled transactionally with a versioned outbox event; downloading/processing tracks transition to `cancelling` and are stopped by the existing worker cancellation poll. Only the owner or an admin can cancel a track, and queued BullMQ entries are removed only when they have not started.
- `POST /api/downloader/tracks/:trackJobId/retry` retries one failed track for its owner or an admin. It resets persisted transfer progress/error, advances the track aggregate version, emits `download.track.queued`, reopens the parent job as needed, removes only retained terminal BullMQ records (`completed`/`failed`), and redispatches using the existing track ID. Active/nonterminal queue entries are never removed. If dispatch fails after the database transition, normal queued-job recovery remains responsible for redispatch.
- `POST /api/downloader/queue/retry-failed` retries all eligible failed tracks for the signed-in user (or all users for an admin), skipping any track with a nonterminal BullMQ entry. Dispatch failures are returned while persisted queued tracks remain recoverable by worker startup reconciliation.
- `GET /api/downloader/queue` exposes the flattened track queue, status counts, queue positions, submitted-source statistics, and parent batch progress. `GET /api/downloader/queue/failed-by-source` groups failed tracks by their submitted URL type (`spotify`, `youtube`, or metadata-only); this is not a claim about which provider ultimately failed.
- `DELETE /api/downloader/queue/completed` removes only `ready` track rows, scoped to the signed-in user unless the caller is an admin. Failed siblings are retained and their parent batch totals/status are recalculated; empty parent jobs are removed.
- yt-dlp now emits newline-delimited transfer progress only when a progress callback is requested. The worker persists monotonic per-track progress (throttled to meaningful increments), exposes it through the queue read model, and marks ready tracks at 100%. The web client can reconcile progress with a 3-second queue poll, matching Downtify's existing polling cadence; status transitions continue through the existing outbox/realtime path.
- `GET /api/downloader/queue/missing` currently includes only unresolved failed tracks originating in the download queue. It does not include watch-derived missing items because playlist/artist monitoring membership and per-item missing state are not yet persisted; the response advertises this with `monitoringItemsAvailable: false`.
- `DELETE /api/downloader/queue` clears the caller's entire queue/history: active jobs receive the existing transactional cancellation request, queued BullMQ entries are removed only if they have not started, active workers finish cancellation through their existing polling/finalisation path, and terminal history is then deleted. This endpoint does not forcibly terminate an active worker or delete active database rows.
- Queue-management repository reads are unbounded and user-scoped, unlike the normal recent-jobs listing, so clear-all does not silently stop at the most recent 50 jobs.
