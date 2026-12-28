# Downtify-to-Yimzo implementation gap snapshot

Snapshot date: 2026-12-29
Target: `azn106/Yimzo`, branch `feature/downtify-search-parity`
Reference: `henriquesebastiao/downtify`, branch `main`

## Evidence gathered

- The target branch currently contains 520 Git tree entries.
- The target has 33 files under `apps/client/src/pages/`, including both Downtify-named page implementations and legacy Yimzo/Karaoke pages.
- The target currently has 10 NestJS controller files in `apps/api/src/modules/`.
- The Downtify frontend API client inventory contains 320 named functions and 295 direct Axios request call sites. See [downtify-api-contract-inventory.md](./downtify-api-contract-inventory.md).
- The target's current API controllers and page files are listed below as a starting point for dependency tracing, not as evidence of parity.

## Target page files currently present

| File | Audit status |
|---|---|
| `apps/client/src/pages/AlbumDetailPage.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/ArtistDetailPage.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Charts.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/DiscoveryCatalogue.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Download.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/DowntifyCollectionPages.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/DowntifyHome.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/DowntifyUtilityPages.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Home.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Join.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/KaraokeLibrary.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/LibraryPage.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Link.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Login.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/ManagementDashboard.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/ManagementLibrary.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Monitor.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/MonitorWatch.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Pipelines.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/PlaylistDetailPage.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Playlists.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/PodcastShow.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Podcasts.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Queue.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/RoomSession.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Rooms.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Search.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Settings.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Setup.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Songs.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Statistics.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/TopSongs.tsx` | Present; route, behaviour, and reference parity not yet verified |
| `apps/client/src/pages/Users.tsx` | Present; route, behaviour, and reference parity not yet verified |

## Target NestJS controller files currently present

| Controller | Audit status |
|---|---|
| `apps/api/src/modules/auth.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/catalog.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/discovery.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/lyrics.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/pipeline.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/platform.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/rooms.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/search.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/streaming.controller.ts` | Present; route/DTO/side-effect parity not yet verified |
| `apps/api/src/modules/yimzo-music-video.controller.ts` | Present; route/DTO/side-effect parity not yet verified |

## Immediate gap implications

1. File-name overlap does not establish functional parity. Each Downtify route must be matched to a rendered target route, including redirects, query/hash state, nested route behaviour, guards, and responsive navigation.
2. The existing controller count is not comparable to Downtify's route-module count. Controllers may aggregate multiple paths or omit whole reference domains. The only valid comparison is endpoint-by-endpoint against the reference handler and UI caller.
3. The presence of `Rooms.tsx`, `RoomSession.tsx`, `KaraokeLibrary.tsx`, and `rooms.controller.ts` identifies legacy Yimzo product surface that must not be mistaken for Downtify requirements. Remove or disconnect only after confirming no shared infrastructure dependency.
4. Existing `PlaybackContext`, Socket.IO, BullMQ, database models, and audio services require dependency tracing. Preserve infrastructure boundaries and persistent data; replace only product-specific behaviours that are outside the Downtify reference.
5. The current PR is still a partial Search-era change set. It is not eligible for merge under the locked full-application scope.

## Required next work

- Extract the exact Downtify route table, including redirects and lazy-loaded views.
- For every route, trace UI component call sites to API client methods.
- Inspect each corresponding Downtify Python handler and port its observable contract to NestJS services/controllers/DTOs.
- Build a target dependency map for database entities, queues, worker jobs, media storage, auth, and realtime events.
- Implement in complete vertical slices and add contract, component, E2E, and worker tests.
- Maintain a per-operation status ledger with evidence. Do not mark a route or endpoint complete based on file existence or successful compilation alone.
