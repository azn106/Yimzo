# Yimly client ↔ Yimsta API integration audit

> **Historical document:** this audit describes the former three-experience design. It is superseded by the current two-experience architecture: Yimzo is the music platform and Yimsta remains the separate karaoke experience. The Yimly UI has been removed; the old Yimly hostname is retained only as a compatibility alias to Yimzo.

**Original source audit basis**
- Yimly-Karaoke `main` at `f299251146d0f0b44bd3ba4ea48835b2bedde79e`
- Yimsta `main` at `80d5d9706bf0161d03d0af7021dd2315e5561d40`
- Initial Yimzo foundation at `cacdd4289ad5c70b097ab42465c23d7e35068140`

This document began as a source-level compatibility audit. It now records the Phase 2 integration work and the remaining UI-level gaps. It is not a claim of visual parity or full end-to-end operation of every imported Yimly screen.

## 1. Authentication and setup — Phase 2 baseline integrated

- The client reads `setupCompleted` from `GET /api/setup/status` and loads public app configuration from `GET /api/app-config`.
- Setup and login use `POST /api/setup` and `POST /api/auth/login`; both use the HttpOnly `yimsta_token` cookie.
- The client does not persist bearer credentials in browser-accessible storage. API calls use cookie credentials.
- Auth bootstrap uses `GET /api/auth/me`; logout uses `POST /api/auth/logout`.
- First-run setup collects separate Yimly, Yimsta and Yimzo public URLs. URLs are normalised and stored as HTTPS.
- The three hostnames select an experience in the shared client. They do not create three API deployments or require a separate public API URL.
- Cookie-authenticated same-origin writes are accepted when the browser origin matches the forwarded public host and protocol. Missing or untrusted origins remain rejected. A regression test covers this behaviour.

## 2. Catalogue and Library — baseline contracts integrated; advanced actions deferred

The client now consumes the shared API response envelopes:
- Songs: `{ items, total }`
- Artists: `{ artists }`
- Albums: `{ albums }`
- Playlists: `{ playlists }`
- Libraries: `{ libraries }`
- Favourites: `{ songIds }`

The Library client now:
- Uses `GET /api/songs?query=...` instead of the unsupported legacy `/api/search`.
- Uses the shared song pagination metadata.
- Uses the current library, artist, album and playlist collection response shapes.
- Adds playlist songs with `{ songIds: [...] }`.
- Reads playlist detail from the shared playlist response.
- Uses the shared library scan and favourite contracts.
- Uses `POST /api/songs/:id/replace-audio` rather than the legacy `replace-source` path.
- Uses the supported `GET /api/songs/:id/verified-source` endpoint.

The following imported Library actions are intentionally not claimed as complete and remain Phase 3/4 work:
- Song deletion (`DELETE /api/songs/:id`) is not implemented by the current catalogue API.
- Artist and album detail routes and album artwork serving.
- Artist artwork refresh action.
- Playlist duplicate, clear, cover upload/removal and reorder operations.

Do not silently substitute another endpoint for these unsupported operations. Implement them deliberately when the corresponding UI workflow is integrated.

## 3. Lyrics and settings — baseline routes aligned

Confirmed shared API routes:
- `GET /api/songs/:id/lyrics`
- `PUT /api/songs/:id/lyrics`
- `PUT /api/songs/:id/lyrics/offset`
- `POST /api/songs/:id/lyrics/fetch`
- `GET|PUT /api/lyrics/providers`

The client uses the shared font endpoints:
- `POST /api/fonts` with multipart field `font`
- `DELETE /api/fonts/:filename`

Lyrics style and settings UI design, user-specific persistence and full visual verification remain later application work. Preserve LRC/eLRC calibration and do not change lyric timestamps when appearance settings change.

## 4. Downloads and replacements — baseline contracts aligned

The Download client uses:
- `POST /api/downloader/resolve`
- `GET /api/downloader/jobs`
- `POST /api/downloader/jobs`
- `DELETE /api/downloader/jobs/:id`

Retrying failed tracks creates a new job using the supported create-job route; no unsupported retry endpoint is assumed.

Replacement flows use:
- `POST /api/songs/:id/replace-audio`
- `POST /api/songs/:id/replace-instrumental`
- `GET /api/songs/:id/replacement-jobs`
- `GET /api/replacement-jobs/:jobId`
- `GET /api/replacement-jobs/active` (added as the shared active-status feed)
- `GET /api/songs/:id/verified-source` (added for the replacement source UI)

The active replacement feed returns the status fields consumed by the client replacement badges.

## 5. Karaoke rooms and realtime — Phase 2 baseline integrated

The client uses the shared REST routes under `/api/karaoke/sessions`, including:
- `GET /sessions`, `POST /sessions`, `POST /sessions/join`
- `GET /sessions/:id/state`, `POST /sessions/:id/heartbeat`
- `POST /sessions/:id/queue`, queue removal and reorder routes
- `POST /sessions/:id/command`, playback commands and variant selection
- `PUT /sessions/:id/lyrics-settings`, `POST /sessions/:id/close`

The client uses Socket.IO namespace `/karaoke`, not a native `/ws/karaoke` WebSocket. It emits/handles the shared room and playback events, uses cookie auth for signed-in users and room-scoped guest credentials for guests.

The legacy `/active-sessions` path has been replaced with `/sessions`. Song stream tickets are used for room audio playback.

## 6. Deployment, storage and service boundaries

- Caddy routes the Yimly, Yimsta and Yimzo hostnames to the shared client and proxies API/Socket.IO paths to the one shared API.
- The browser client has no direct PostgreSQL, Redis, worker-queue or host-filesystem connection.
- `/media` is the user library mount and default selectable library root.
- `/data/media` is the internal versioned asset store used for atomic activation, replacement history and recovery. It must never be selected as the user's library root.
- API and worker Compose configuration explicitly keeps `MEDIA_ROOT=/data/media` separate from the `/media` library mount.
- PostgreSQL migrations 0000–0013 and service integration regressions are included in CI.

The final user-visible artist-folder layout remains a Phase 5 implementation/verification item. Do not infer that the current runtime folder layout already matches every requested sidecar/artwork detail.

## 7. Verification status

- Phase 2 CI run [#105](https://github.com/azn106/Yimzo/actions/runs/46788805727) completed successfully on 2026-12-02.
- Deployment configuration and script validation passed.
- Production builds for all workspaces passed.
- Type-check for all workspaces passed.
- Unit and integration regression tests passed, including PostgreSQL/Redis-backed checks and the same-origin CSRF regression.
- Python audio-engine validation passed.
- The combined workspace lockfile was already current; CI made no additional lockfile commit.
- Diff audit from the previous Phase 2 checkpoint to the final implementation contained only the expected client/API/deployment/test/documentation files.
- No changes were made to the original Yimly-Karaoke or Yimsta repositories.
- No merge to Yimzo `main` has occurred.

Phase 2 is complete on `develop/phase-2-backend-integration`. Remaining unsupported Library actions and visual parity are tracked in Phases 3 and 4, not represented as finished functionality.
