# Yimzo NestJS controller route snapshot vs Downtify

Snapshot date: 2026-12-29  
Target: `azn106/Yimzo`, `feature/downtify-search-parity`  
Reference inventories: [frontend API client](./downtify-api-contract-inventory.md), [backend routers](./downtify-backend-router-inventory.md).

## Target route inventory

The current branch has 10 controller files and **197 NestJS route decorators** across those files. This is a source snapshot only; it does not imply any route is correct, reachable, tested or required by Downtify.

| Target controller | Decorators | Domain | Initial parity finding |
|---|---:|---|---|
| `auth.controller.ts` | 14 | Auth/setup/users | Partial overlap; target setup/password/session contract differs from Downtify auth/OIDC/device/pairing model |
| `catalog.controller.ts` | 68 | Library/catalogue/playlists/favorites/videos | Broad legacy catalogue contract; many Yimzo-specific song/version/artwork/download semantics require replacement or mapping |
| `discovery.controller.ts` | 21 | Discovery and external catalogue | Partial overlap; target provider/entity routes differ from Downtify Finder, charts and collections |
| `lyrics.controller.ts` | 9 | Lyrics | Legacy Yimzo lyrics endpoints; verify whether Downtify UI uses same contract before retaining |
| `pipeline.controller.ts` | 28 | Downloader/queue/replacement/separation | Contains Yimzo download, instrumental separation and replacement behaviours outside the Downtify product contract |
| `platform.controller.ts` | 27 | Platform/settings/Karaoke/YouTube/fonts/stats | Contains explicit Yimzo Karaoke settings and platform surface; not Downtify parity |
| `rooms.controller.ts` | 17 | Karaoke rooms/sessions | Yimzo-only product surface; exclude from rebuilt Downtify UI/API unless independently required as infrastructure (not currently evidenced) |
| `search.controller.ts` | 4 | Search songs/albums/artists/similar | Only a small subset of Downtify search/Finder contract |
| `streaming.controller.ts` | 3 | Stream/file/prefetch | Path names overlap Downtify stream routes, but response/auth/cache semantics require handler-level comparison |
| `yimzo-music-video.controller.ts` | 6 | Yimzo music video capability/search/preview/save | Not equivalent to Downtify's music-video search/preview/song/download API |

## Important contract gaps

### Search and Finder

Target `search.controller.ts` currently exposes:
- `GET songs/search`
- `GET albums/search`
- `GET similar/tracks`
- `GET artists/search`

Downtify's search route module also exposes Finder search, artist/album detail and discography lookup, song URL lookup, URL resolution, preview, buy links and similar tracks. Its frontend additionally expects music-video search and the global chart from other route modules. Target search parity therefore cannot be declared from the four matching-looking endpoints.

### Download, stream and music video

Target pipeline and streaming controllers contain Yimzo download jobs, replacement/separation jobs and queue controls. Downtify's download, stream, queue, music-video and worker contracts must be independently recreated. Similar path names are not sufficient: compare exact input DTOs, response DTOs, status codes, file handling, job states, cancellation, retries, and realtime events.

### Excluded Yimzo product behaviour

The target currently includes `rooms.controller.ts`, Karaoke settings in `platform.controller.ts`, and separation/replacement routes in `pipeline.controller.ts`. These are not Downtify requirements. They must not be carried into the new product UI or API merely because they exist. Before removing code, trace shared DB, worker, media and deployment dependencies; preserve infrastructure and user data.

### Catalogue and playlists

The large target `catalog.controller.ts` includes local song CRUD, song versions, artwork embedding/refetch, Yimzo playlist management, favorites and library video routes. Downtify has its own library/playlist/media model and observable API contract. Reimplement that contract in TypeScript rather than adapting the old Yimzo product model by assumption.

## Work still required before implementation can be accepted

- Resolve NestJS controller prefixes and global guards from module registration.
- Capture every target route's DTO, return shape, auth policy, side effects and dependencies.
- For every Downtify route, identify an exact target implementation or mark it missing; do not infer equivalence from a shared noun/path.
- Read full handler bodies in the Downtify reference modules for schema, response, errors and job semantics.
- Build TypeScript DTOs/services/controllers and worker jobs for the reference contract.
- Add contract tests for success, invalid input, auth/admin, not-found/conflict, provider failures, file delivery and async job lifecycle.
- Only after all route and view parity passes, remove obsolete Yimzo-only product routes and UI, with dependency proof and regression tests.

## Current conclusion

The current target API is still a Yimzo application API, not a complete Downtify API recreation. The Search implementation is a narrow subset; the existing Karaoke/Rooms and separation routes are affirmative evidence that legacy product behaviour remains in the branch. No full-app API parity claim or merge is justified yet.
