# Downtify HTTP API route inventory

Reference: `henriquesebastiao/downtify` at `6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.

This is a decorator-level inventory of the HTTP API modules in `downtify/web/routes`, extracted from the pinned reference. It is a route-surface inventory, **not yet a complete TypeScript API contract**: each operation still needs request DTO, query/path parameter, response schema, authentication/authorization, error mapping, persistence, worker, and realtime side-effect tracing.

## Complete route-module inventory

The reference contains 39 route modules (excluding `__init__.py`). The counts below are route decorators, including WebSocket and multi-method operations where declared. They are not unique URL counts.

| Module | Decorators | Router-level prefix / notes |
|---|---:|---|
| accounts | 23 | no module prefix; paths are absolute `/api/...` |
| acoustid | 3 | `/api/acoustid` (admin) |
| artists | 22 | absolute `/api/...`; library-only guard |
| aurral | 8 | `/api/aurral` |
| auth | 21 | absolute `/api/...` |
| backups | 6 | `/api/backups` |
| covers | 3 | `/api/covers` (admin) |
| diagnostics | 1 | `/api/diagnostics` (admin) |
| discover | 10 | absolute `/api/...`; library-only guard |
| doctor | 24 | `/api/doctor` (admin) |
| doctor_ai | 7 | `/api/doctor/ai` (admin); also exports an MCP router |
| download_policy | 3 | `/api/v1/download-policy` |
| downloads | 12 | absolute `/api/...`; library-only guard |
| files | 11 | absolute paths outside the API namespace for library file operations; also archive API paths |
| library | 13 | absolute `/api/...`; library-only guard |
| library_tools | 21 | absolute `/api/...`; library-only guard |
| likes | 3 | absolute `/api/...`; library-only guard |
| listenbrainz | 5 | absolute `/api/...` |
| low_bitrate | 4 | `/api/library/low-bitrate` (admin) |
| maintenance | 6 | `/api/maintenance` (admin) |
| mobile | 22 | `/api/v1` |
| monitor | 22 | absolute `/api/...`; library-only guard |
| navidrome_ratings | 3 | `/api/navidrome/ratings` (admin) |
| notifications | 3 | `/api/notifications` (admin) |
| playlists | 27 | absolute `/api/...` |
| podcasts | 11 | absolute `/api/...`; library-only guard |
| queue | 8 | absolute `/api/...`; library-only guard |
| search | 14 | absolute `/api/...`; library-only guard |
| settings | 13 | absolute `/api/...`; library-only guard |
| spotify_companion | 10 | `/api/companion` |
| stats | 4 | absolute `/api/...` |
| storage_quota | 5 | absolute `/api/...` |
| stream | 3 | absolute `/api/...`; library-only guard |
| subsonic | 0 | `/rest/{name}` declared with `api_route`, so not counted by the simple HTTP decorator scan; GET and POST |
| system | 4 | absolute `/api/...`; library-only guard |
| trash | 9 | `/api/v1/library/trash` |
| wanted | 5 | `/api/monitor/wanted`; library-only guard |
| youtube_upgrade | 8 | `/api/library/youtube-upgrade` (admin) |
| ytdlp | 6 | `/api/ytdlp` (admin) |

The simple decorator extraction finds **361 operations** across the 39 modules. Subsonic adds a separately declared `GET|POST /rest/{name}` operation. Router-level prefixes must be joined to relative decorator paths before generating the canonical route registry.

## Router inclusion order

The pinned `downtify/web/routers.py` defines the inclusion order. The library-only API group is: system, search, artists, discover, settings, downloads, library, library_tools, playlists, queue, likes, stream, podcasts, monitor. The remaining routers follow: auth, accounts, storage_quota, stats, listenbrainz, mobile, trash, doctor, doctor_ai (plus its MCP router), low_bitrate, youtube_upgrade, navidrome_ratings, acoustid, download_policy, wanted, backups, notifications, maintenance, covers, diagnostics, spotify_companion, aurral, ytdlp, subsonic, and finally files.

Order is significant where route patterns overlap. Preserve this order or prove equivalent route resolution in the TypeScript implementation.

## Required next contract extraction

For every decorator, record:
1. effective HTTP method and fully prefixed path;
2. path/query/header/cookie parameters and validation/defaults;
3. request body DTO and response schema (including binary/file/stream responses);
4. sign-in, admin, library-only, app-password, and public access rules;
5. status codes and error payloads (including 401, 403, 404, 409, 422, 507);
6. repository reads/writes and transaction boundaries;
7. queue/job creation, cancellation, retries, filesystem changes and external-provider calls;
8. WebSocket messages and events emitted as side effects.

Do not implement placeholder endpoints that return invented success payloads. Keep the TypeScript/NestJS runtime independent of the Python reference; use the reference only as the behavioural specification.
