# Downtify HTTP contract extraction — first pass

Reference: `henriquesebastiao/downtify` at `6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.
Source: `downtify/web/routes/*.py` route decorators. This is an endpoint inventory only; request/response DTOs, authorization, side effects and persistence still require per-handler tracing.

## Extracted route groups

### Search and provider resolution — `search.py`
- GET `/api/songs/search`
- GET `/api/albums/search`
- GET `/api/finder/search`
- GET `/api/finder/artist`
- GET `/api/finder/artist/songs`
- GET `/api/finder/artist/albums`
- GET `/api/finder/albums/track_counts`
- GET `/api/finder/album`
- GET `/api/song/url`
- GET `/api/url`
- GET `/api/url/resolve`
- GET `/api/preview`
- GET `/api/buy`
- GET `/api/similar/tracks`

### Library — `library.py`
- POST `/api/library/reconcile`
- POST `/api/library/external/sync`
- GET `/api/library/external/sync`
- POST `/api/library/external/unmap`
- GET `/api/library/summary`
- GET `/api/library/albums`
- GET `/api/library/albums/complete`
- GET `/api/library/artists`
- GET `/api/library/visibility`
- POST `/api/library/visibility`
- POST `/api/library/lookup`
- GET `/api/library/usage`
- GET `/api/library/usage/scan`

### Downloads and music videos — `downloads.py`
- GET `/api/music-video`
- GET `/api/music-video/file`
- GET `/api/music-videos`
- GET `/api/music-video/poster`
- GET `/api/music-video/search`
- GET `/api/music-video/preview`
- GET `/api/music-video/song`
- POST `/api/music-video/download`
- POST `/api/download/url`
- POST `/api/download/batch`
- POST `/api/download/csv`
- POST `/api/download/album`

### Queue — `queue.py`
- GET `/api/queue`
- GET `/api/queue/missing`
- DELETE `/api/queue`
- DELETE `/api/queue/completed`
- DELETE `/api/queue/item`
- GET `/api/queue/state`
- POST `/api/queue/pause`
- POST `/api/queue/resume`

### Playlists — `playlists.py`
- POST `/api/library/playlists`
- PUT `/api/library/playlists/cover`
- DELETE `/api/library/playlists/cover`
- GET `/api/library/playlists/external`
- POST `/api/library/playlists/external`
- POST `/api/library/playlists/tracks`
- PUT `/api/library/playlists/order`
- POST `/api/library/playlists/rename`
- PUT `/api/library/playlists/favorite`
- GET `/api/library/saved-links`
- PUT `/api/library/saved-links`
- DELETE `/api/library/saved-links`
- PUT `/api/library/playlists/visibility`
- POST `/api/library/playlists/copy`
- POST `/api/library/playlists/detach`
- GET `/api/library/playlists/details`
- GET `/api/library/playlists/diagnostics`
- GET `/api/library/playlists/hidden`
- POST `/api/library/playlists/hidden`
- DELETE `/api/library/playlist`
- GET `/api/playlists/batches`
- GET `/api/playlists/batches/{spotify_playlist_id}`
- POST `/api/playlists/batches/{spotify_playlist_id}/link-existing`
- DELETE `/api/playlists/batches/{spotify_playlist_id}`
- GET `/api/playlists/incomplete`
- POST `/api/playlists/incomplete/download-missing`
- POST `/api/playlist/m3u`

### Authentication and server identity — `auth.py`
- GET `/api/server/info`
- PATCH `/api/server`
- GET `/api/server/port`
- PUT `/api/server/port`
- GET `/api/auth/status`
- GET `/api/auth/oidc`
- GET `/api/auth/oidc/callback`
- POST `/api/auth/login`
- POST `/api/auth/logout`
- GET `/api/auth/devices`
- PATCH `/api/auth/devices/{device_id}`
- DELETE `/api/auth/devices/{device_id}`
- POST `/api/auth/revoke-all`
- GET `/api/auth/subsonic`
- POST `/api/auth/subsonic`
- POST `/api/auth/pairing`
- GET `/api/auth/pairing/{pairing_id}`
- DELETE `/api/auth/pairing/{pairing_id}`
- POST `/api/auth/pair`
- POST `/api/auth/token`
- POST `/api/auth/ws-ticket`

### Settings and provider configuration — `settings.py`
- GET `/api/slskd/misses`
- DELETE `/api/slskd/misses`
- GET `/api/cookies`
- POST `/api/cookies`
- POST `/api/cookies/check`
- DELETE `/api/cookies`
- GET `/api/settings`
- GET `/api/fs/dirs`
- POST `/api/settings/update`
- POST `/api/deemix/test`
- POST `/api/slskd/test`
- POST `/api/navidrome/test`
- POST `/api/proxy/test`

### Monitor — `monitor.py`
- GET `/api/monitor/artist-suggestions`
- GET `/api/monitor/artist-suggestions/resolve`
- GET `/api/monitor/playlists`
- GET `/api/monitor/playlists/{playlist_id}/cover`
- POST `/api/monitor/playlists`
- PATCH `/api/monitor/playlists/{playlist_id}`
- PATCH `/api/monitor/playlists`
- DELETE `/api/monitor/playlists/{playlist_id}`
- GET `/api/monitor/playlists/{playlist_id}/releases`
- GET `/api/monitor/playlists/{playlist_id}/releases/tracks`
- POST `/api/monitor/playlists/{playlist_id}/releases/inventory`
- POST `/api/monitor/playlists/{playlist_id}/releases/download-missing`
- PATCH `/api/monitor/playlists/{playlist_id}/releases`
- POST `/api/monitor/playlists/{playlist_id}/check`
- GET `/api/monitor/stats`
- GET `/api/monitor/progress`
- GET `/api/monitor/provenance`
- DELETE `/api/monitor/playlists/{playlist_id}/failures`
- GET `/api/monitor/playlists/{playlist_id}/tracks`
- GET `/api/monitor/reconcile`
- POST `/api/monitor/reconcile/forget`
- POST `/api/monitor/reconcile/clear`

### Discovery — `discover.py`
- GET `/api/discover/chart`
- POST `/api/discover`
- POST `/api/discover/collections`
- POST `/api/discover/collections/deezer`
- POST `/api/discover/collections/spotify`
- POST `/api/discover/listens`
- DELETE `/api/discover/listens`
- GET `/api/discover/blocked`
- POST `/api/discover/blocked`
- DELETE `/api/discover/blocked`

### Statistics — `stats.py`
- GET `/api/stats`
- GET `/api/stats/year`
- POST `/api/stats/listens`
- DELETE `/api/stats/listens`

### Podcasts — `podcasts.py`
- POST `/api/podcasts/resolve`
- GET `/api/podcasts/search`
- POST `/api/podcasts/subscribe`
- GET `/api/podcasts/shows`
- GET `/api/podcasts/shows/{show_id}`
- GET `/api/podcasts/shows/{show_id}/episodes`
- PATCH `/api/podcasts/shows/{show_id}`
- DELETE `/api/podcasts/shows/{show_id}`
- POST `/api/podcasts/episodes/{episode_id}/download`
- DELETE `/api/podcasts/episodes/{episode_id}`
- PUT `/api/podcasts/episodes/{episode_id}/playback`

## Still to extract

The full reference contains 39 route modules. The remaining modules include accounts, acoustid, artists, aurral, backups, covers, diagnostics, doctor, doctor_ai, download_policy, files, library_tools, likes, listenbrainz, low_bitrate, maintenance, mobile, navidrome_ratings, notifications, storage_quota, stream, subsonic, system, trash, wanted, youtube_upgrade and ytdlp. Their decorators and handler implementations must be traced before API completeness can be claimed.

## Acceptance rule

A matching path alone is not parity. Each operation needs exact method, parameter and body schemas, response schema, auth/permission rules, errors, streaming/file semantics, persistence, provider calls, worker/realtime effects and tests.
