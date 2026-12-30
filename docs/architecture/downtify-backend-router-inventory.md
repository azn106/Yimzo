# Downtify backend router inventory

Snapshot date: 2026-12-29  
Reference: [Downtify `downtify/web/routers.py`](https://github.com/henriquesebastiao/downtify/blob/main/downtify/web/routers.py) and the route modules it includes.

## Router composition matters

The reference app does not expose one flat set of generic routes. It composes:
- `API_ROUTERS`: 14 primary web-app router groups (system, search, artists, discover, settings, downloads, library, library tools, playlists, queue, likes, stream, podcasts, monitor).
- Additional routers for auth/accounts, quotas, stats, ListenBrainz, mobile, trash, doctor/AI, low-bitrate, YouTube upgrades, ratings, AcoustID, download policy, wanted items, backups, notifications, maintenance, covers, diagnostics, Spotify companion, Aurral and yt-dlp.
- The Subsonic compatibility router at `/rest/{name}`.
- File/library routes outside the `/api` namespace, including `/list`, `/tracks`, `/media/{file_path:path}`, `/delete`, `/lyrics`, `/cover` and playlist covers.

The app includes the API routers first, then the additional routers, then Subsonic, and finally the file routes. This ordering is intentional where routes can overlap. A faithful TypeScript port must preserve observable route precedence, path shape, HTTP methods and response semantics.

## Route-module inventory

The counts below are the route decorators enumerated from each reference module. They are a navigation aid, not a complete API acceptance test. The Subsonic module has one catch-all dispatcher whose internal method surface must be audited separately.

| Module | Decorators | Domain |
|---|---:|---|
| `accounts` | 23 | Accounts, user profiles, activity, playback sessions and sync |
| `acoustid` | 3 | AcoustID configuration and test |
| `artists` | 22 | Artist search, top songs/albums, art, profile, biography and social links |
| `aurral` | 8 | Aurral search, jobs, generated files and API key |
| `auth` | 21 | Server info, login, OIDC, devices, pairing, Subsonic credentials and WS tickets |
| `backups` | 6 | Backup listing, creation, schedule, restore and download |
| `covers` | 3 | Cover-check job lifecycle |
| `diagnostics` | 1 | Diagnostics export |
| `discover` | 10 | Charts, discovery, external collections, listens and blocked artists |
| `doctor` | 26 | Maintenance/repair scans, duplicate handling, broken files, playlists and albums |
| `doctor_ai` | 7 | AI-assisted diagnosis lifecycle and settings |
| `download_policy` | 3 | Download exclusions |
| `downloads` | 12 | Music videos and URL/batch/CSV/album downloads |
| `files` | 11 | Library listing, media delivery, archive, deletion, lyrics and artwork |
| `library` | 13 | Library reconcile/sync, summary, albums, artists, visibility and usage |
| `library_tools` | 21 | Audio replacement, lyrics offset, compilation, upgrades, loudness and song details |
| `likes` | 3 | Likes read/write/clear |
| `listenbrainz` | 5 | ListenBrainz integration and discovery watches |
| `low_bitrate` | 4 | Low-bitrate report/search/replace/forget |
| `maintenance` | 6 | Maintenance run lifecycle and focus |
| `mobile` | 25 | Mobile API: library, tracks, playlists, likes, stream, cover and metadata |
| `monitor` | 22 | Monitored artists/playlists, releases, checks, progress and reconciliation |
| `navidrome_ratings` | 3 | Navidrome rating sync |
| `notifications` | 3 | Notification settings and test |
| `playlists` | 27 | Library playlists, saved links, external imports, follow/visibility and Spotify batches |
| `podcasts` | 11 | Podcast search, subscriptions, shows, episodes and playback |
| `queue` | 8 | Queue state, missing items, clear/remove/pause/resume |
| `search` | 14 | Song/album/Finder search, URL resolution, previews, buy links and similar tracks |
| `settings` | 13 | Settings, cookies, directories and provider connection tests |
| `spotify_companion` | 10 | Companion configuration, agent, extension, watches, polling and results |
| `stats` | 4 | Statistics, yearly stats and listen history |
| `storage_quota` | 5 | User storage and quota management |
| `stream` | 3 | Stream URL, file stream and prefetch |
| `subsonic` | 1 | Subsonic REST compatibility endpoint (dispatches methods internally) |
| `system` | 3 | Version, health and update check |
| `trash` | 9 | Trash capabilities, preview, confirm, list, restore, retry and exclusions |
| `wanted` | 5 | Wanted items and batch check/download job |
| `youtube_upgrade` | 8 | YouTube upgrade status, files, start/stop/retry/nightly/recheck |
| `ytdlp` | 6 | yt-dlp settings, check, repair, selection and restart |

## Key contracts that need special treatment

1. **Authentication and identity:** cookie/session and token flows, OIDC callbacks, pairing, device revocation, WebSocket tickets, admin-only operations, and the distinction between unauthenticated and forbidden responses.
2. **Realtime:** the frontend opens `/api/ws`, reconnects with backoff, and consumes progress messages. The API client's socket contract is not represented by Axios endpoint counts.
3. **Media/file delivery:** direct stream/file routes, HEAD support, media path safety, lyrics/covers, archives, and Subsonic compatibility are not ordinary JSON CRUD endpoints.
4. **Long-running work:** downloads, queue, doctor, monitor, maintenance, podcast downloads, trash jobs and upgrade jobs need worker ownership, progress state, cancellation, retries and durable job records.
5. **User data and persistence:** playlists, likes, listens, user preferences, quotas, backups and library metadata need explicit ownership and authorization rules.
6. **External providers:** Deezer/Finder, YouTube, Spotify, ListenBrainz, AcoustID, Navidrome, Aurral and podcast providers have distinct request/response and failure behaviour.

## Current Yimzo comparison status

This reference inventory has not yet been fully matched to target NestJS routes. The current Yimzo branch has controller files for auth, catalogue, discovery, lyrics, pipeline, platform, rooms, search, streaming and music-video operations, but controller count is not a meaningful parity measure. Each route must be compared by method + path + DTO + response + auth + side effects.

The Yimzo rebuild must implement required reference contracts natively in TypeScript within the existing NestJS/API and worker architecture. It must not copy Downtify's Python runtime or retain Yimzo-only product features as requirements.

## Follow-on verification

For each route decorator in each module:
- record full effective path (router prefix + decorator path), method, status code and response model;
- record query/path/body schemas and validation;
- record dependencies, auth/admin guard and library-only guard;
- inspect all side effects, storage paths, DB writes, BullMQ tasks and WebSocket events;
- trace all frontend callers;
- implement matching NestJS DTO/controller/service and worker integration;
- add positive, validation, authorization, not-found, conflict, provider-failure and job-lifecycle tests where applicable.
