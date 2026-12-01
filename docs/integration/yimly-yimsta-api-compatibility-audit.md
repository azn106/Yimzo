# Yimly client ↔ Yimsta API compatibility audit

**Audit basis**
- Yimly-Karaoke `main` at `f299251146d0f0b44bd3ba4ea48835b2bedde79e`
- Yimsta `main` at `80d5d9706bf0161d03d0af7021dd2315e5561d40`
- Yimzo `develop/phase-1-foundation` at `cacdd4289ad5c70b097ab42465c23d7e35068140`

This is a source-level compatibility audit. It is not a runtime test or a claim that the imported client is operational.

## 1. Authentication and setup

| Client assumption | Yimsta contract | Required adaptation |
|---|---|---|
| `GET /api/setup/status` reads `isSetup` | Returns `{ setupCompleted, needsSetup }` | Normalize to the client setup state; do not infer setup from failed requests |
| Login reads `data.token` and calls `setAuthToken` | `POST /api/auth/login` sets HttpOnly `yimsta_token` cookie and returns `{ user }` | Remove token storage; use cookie credentials |
| Setup reads a token from response | `POST /api/setup` sets the same HttpOnly cookie and returns `{ user, libraryId }` | Same cookie-based flow |
| Legacy fetch interceptor adds Bearer token | API supports cookie auth | Replace global patch with a small explicit API transport using `credentials: 'include'` |
| Client auth persistence | `GET /api/auth/me`; `POST /api/auth/logout` | Hydrate current user from `/auth/me`; logout through server so revocation and cookie clearing occur |

Yimsta also returns `setupCompleted` / `needsSetup`, and setup folder browsing is `GET /api/setup/folders?path=...`. Setup defaults and path validation are enforced server-side; the client must not bypass them.

## 2. Catalogue and library

Confirmed Yimsta routes in `CatalogController`:
- `GET /api/libraries`, `POST /api/libraries`, `POST /api/libraries/:id/scan`, `DELETE /api/libraries/:id`
- `GET /api/songs`, `GET /api/songs/:id`
- `GET /api/songs/:id/stream-ticket` (POST), `GET|HEAD /api/songs/:id/audio`
- `GET /api/songs/:id/artwork`, `GET /api/artists/:id/artwork`
- `GET /api/artists`, `GET /api/albums`
- `GET|POST /api/playlists`, `GET|PATCH|DELETE /api/playlists/:id`
- `POST /api/playlists/:id/songs`, `DELETE /api/playlists/:id/songs/:songId`, `POST /api/playlists/:id/share`
- `GET /api/favorites`, `POST|DELETE /api/favorites/:songId`

Yimsta song DTO uses numeric song IDs and fields such as `hasOriginal`, `hasInstrumental`, `hasLrc`, `hasElrc`, `lrcOffsetMs`, `elrcOffsetMs`, `artworkUrl` and `artistArtworkUrl`.

Legacy client calls with no confirmed equivalent include:
- `/api/libraries/stats`
- `/api/search`
- `/api/songs/:id/verified-source`
- `/api/songs/:id/replace-source`
- `/api/songs/:id` DELETE
- `/api/artists/:id` and `/api/albums/:id` detail endpoints
- `/api/artists/:id/refresh-artwork`
- playlist duplicate, clear, cover-upload and reorder routes
- `/api/karaoke/songs` and legacy song artwork paths used by the room UI

These must be mapped to existing Yimsta behaviour where possible, or deliberately implemented in the backend. Do not silently point unsupported actions at a different endpoint.

## 3. Lyrics

Confirmed Yimsta routes:
- `GET /api/songs/:id/lyrics`
- `PUT /api/songs/:id/lyrics`
- `PUT /api/songs/:id/lyrics/offset`
- `POST /api/songs/:id/lyrics/fetch`
- `GET|PUT /api/lyrics/providers`

The room UI's legacy fetch/save/offset payloads still need to be checked against the Zod schemas and normalized. Preserve the user's LRC/eLRC calibration behaviour and the authoritative per-format offset.

## 4. Downloads and replacements

Confirmed Yimsta routes:
- `POST /api/downloader/resolve`
- `GET /api/downloader/jobs`
- `POST /api/downloader/jobs`
- `DELETE /api/downloader/jobs/:id`
- `DELETE /api/downloader/jobs/history`
- `POST /api/songs/:id/replace-audio`
- `POST /api/songs/:id/replace-instrumental`
- `GET /api/songs/:id/replacement-jobs`
- `GET /api/replacement-jobs/:jobId`
- `DELETE /api/songs/:id/replacement-jobs/:jobId`
- `DELETE /api/replacement-jobs/:jobId`

The imported Download page calls legacy `/downloader/start`, `/downloader/cancel/:id`, `/downloader/jobs/:id` and `retry-failed`. Those calls require explicit UI-to-contract adaptation; no retry endpoint has been confirmed.

## 5. Karaoke rooms and realtime

Confirmed Yimsta REST routes under `/api/karaoke` include:
- `GET /sessions`, `POST /sessions`, `POST /sessions/join`
- `POST /sessions/:id/leave`, `GET /sessions/:id/state`, `POST /sessions/:id/heartbeat`
- `POST /sessions/:id/queue`, `DELETE /sessions/:id/queue/:itemId`, `PUT /sessions/:id/queue/reorder`
- `POST /sessions/:id/command`, `POST /sessions/:id/play`, `POST /sessions/:id/pause`, `POST /sessions/:id/skip`, `POST /sessions/:id/restart`, `POST /sessions/:id/variant`
- `PUT /sessions/:id/lyrics-settings`, `POST /sessions/:id/close`

Legacy client calls `/active-sessions`, `/:id/end`, `/:id/validate`, and uses `/ws/karaoke`. These are not the Yimsta routes.

Yimsta realtime is Socket.IO namespace `/karaoke`, with cookie-aware authentication and guest JWT support. Confirmed gateway messages include:
- Client → server: `room:join`, `room:leave`, `host:heartbeat`, `playback:command`, `playback:sync`
- Server → client: `room:error`, `room:state`, `room:closed`, `playback:sync`, `pipeline:job-updated`

The native WebSocket implementation must be replaced with Socket.IO while preserving the room UI's playback semantics and role boundaries. Use explicit guest credentials only for guest controllers; do not put user tokens in query strings.

## 6. Implementation order

1. Cookie-based API transport and auth/session bootstrap.
2. Catalogue DTO/response adapters and supported Library operations.
3. Lyrics contract adapter, including per-format offsets.
4. Download/replacement contract adapter.
5. Room REST adapter and Socket.IO transport.
6. Close the unsupported-feature gaps (search, library stats, playlist operations, artwork refresh, retry, etc.) by deciding per feature whether to adapt the UI or add a backend endpoint.
7. Restore missing static assets/fonts, install dependencies, run typecheck/build/tests in an actual execution environment, then diff-audit.

## 7. Verification status

- Source inspection completed for the controllers/contracts listed above.
- No client code has been adapted in this audit commit.
- No dependency installation, build, typecheck, browser run or test suite has been executed.
- No changes made to Yimly-Karaoke, Yimsta, or Yimzo `main`.
