# Downtify HTTP contract extraction — second pass

Reference: `henriquesebastiao/downtify` at `6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.
The decorators below are copied as declared in their router modules. For routers with a module-level prefix, preserve that prefix when composing the effective HTTP path; the route decorator alone is not the complete path.

## Stream — `stream.py`
- GET `/api/stream`
- GET `/api/stream/file`
- POST `/api/stream/prefetch`

## Trash — `trash.py` (module prefix must be applied)
- GET `/capabilities`
- POST `/preview` (202)
- GET `/preview/{job_id}`
- POST `/confirm` (202)
- GET `/`
- GET `/exclusions`
- POST `/restore` (202)
- POST `/allow-download`
- POST `/retry` (202)

## Maintenance — `maintenance.py` (module prefix must be applied)
- GET `/`
- POST `/start/{kind}`
- DELETE `/runs/{run_id}`
- POST `/runs/{run_id}/move`
- POST `/pause`
- POST `/focus`

## Artists — `artists.py`
- GET `/api/artists/search`
- GET `/api/artists/top_songs`
- GET `/api/artists/top_albums`
- GET `/api/artists/info`
- GET `/api/artists/similar`
- GET `/api/artists/art`
- GET `/api/artists/photo-proxy`
- POST `/api/artists/art/bulk`
- GET `/api/artists/art/search`
- GET `/api/artists/art/spotify_candidate`
- POST `/api/artists/art/from_url`
- POST `/api/artists/art/upload`
- DELETE `/api/artists/art`
- GET `/api/artists/profile`
- GET `/api/artists/top_songs/spotify`
- POST `/api/artists/profile/ensure`
- POST `/api/artists/profile/bio`
- POST `/api/artists/profile/bio/preview`
- DELETE `/api/artists/profile/bio`
- PUT `/api/artists/profile/bio`
- PUT `/api/artists/profile/social`
- GET `/api/artists/top_songs/url`

## Accounts and playback — `accounts.py`
- GET `/api/me`
- PATCH `/api/me`
- PUT `/api/me/password`
- GET `/api/me/preferences`
- PUT `/api/me/preferences`
- POST `/api/me/sign-out-everywhere`
- GET `/api/users`
- POST `/api/users`
- PATCH `/api/users/{user_id}`
- DELETE `/api/users/{user_id}`
- GET `/api/users/stats`
- GET `/api/activity`
- GET `/api/activity/now`
- POST `/api/activity/playback`
- GET `/api/playback/sessions`
- POST `/api/playback/transfer`
- POST `/api/playback/command`
- GET `/api/playback/sync`
- POST `/api/playback/sync`
- POST `/api/playback/sync/leave`
- POST `/api/playback/sync/lead`
- POST `/api/playback/sync/output`
- DELETE `/api/playback/sync`

## Likes — `likes.py`
- GET `/api/likes`
- PUT `/api/likes`
- POST `/api/likes/clear`

## Remaining modules

The full route-module list is in the first-pass inventory. Remaining unextracted modules include acoustid, aurral, backups, covers, diagnostics, doctor, doctor_ai, download_policy, files, library_tools, listenbrainz, low_bitrate, mobile, navidrome_ratings, notifications, storage_quota, subsonic, system, wanted, youtube_upgrade and ytdlp.

## Important

Do not treat this list as a complete API specification. The implementation pass must inspect every handler and router registration to determine effective prefix, parameter validation, DTOs, response/error shape, admin gating, media streaming, DB transactions, worker enqueueing and WebSocket effects.
