# Native Downtify parity implementation inventory

Reference: `henriquesebastiao/downtify` at `6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.
Target: `azn106/Yimzo`, greenfield branch `feature/downtify-native-rebuild`.

This is a source inventory, not a completion claim. The reference is treated as behavioural truth; no reference source is copied into the runtime.

## Reference frontend views (24)

- `frontend/src/views/AlbumView.vue`
- `frontend/src/views/ArtistView.vue`
- `frontend/src/views/ChartsView.vue`
- `frontend/src/views/DiscoverHubView.vue`
- `frontend/src/views/DiscoverView.vue`
- `frontend/src/views/FinderBrowseView.vue`
- `frontend/src/views/HomeView.vue`
- `frontend/src/views/LibraryView.vue`
- `frontend/src/views/LinkView.vue`
- `frontend/src/views/MaintenanceView.vue`
- `frontend/src/views/MonitorView.vue`
- `frontend/src/views/PlaylistView.vue`
- `frontend/src/views/PodcastShowView.vue`
- `frontend/src/views/PodcastsView.vue`
- `frontend/src/views/QueueView.vue`
- `frontend/src/views/SearchView.vue`
- `frontend/src/views/SettingsView.vue`
- `frontend/src/views/SimilarView.vue`
- `frontend/src/views/StatsView.vue`
- `frontend/src/views/StorageView.vue`
- `frontend/src/views/TopSongsView.vue`
- `frontend/src/views/TrashView.vue`
- `frontend/src/views/WatchView.vue`
- `frontend/src/views/YearRecapView.vue`

## Reference frontend API client

- `frontend/src/model/api.js` — complete client contract surface. Every exported/request function must be traced to a TypeScript client method and a NestJS handler.
- `frontend/src/router/index.js` — route contract.
- `frontend/src/App.vue` — application-level composition.
- `frontend/src/components/shell/AppShell.vue`
- `frontend/src/components/shell/SideNav.vue`
- `frontend/src/components/shell/TopBar.vue`
- `frontend/src/components/shell/GlobalSearch.vue`
- `frontend/src/components/shell/MiniPlayer.vue`
- `frontend/src/components/shell/NowPlaying.vue`
- `frontend/src/components/shell/BottomNav.vue`

## Reference backend source inventory



## Target legacy areas to replace after dependency isolation

### Client
- Existing client pages and shells are legacy Yimzo/Yimsta mixed surfaces. Yimzo's page tree and shell will be replaced by Downtify-equivalent TypeScript/TSX.
- Keep Yimsta page modules and route branch protected; do not delete shared modules until dependency tracing proves they are Yimzo-only.

### API
- Existing NestJS controllers and `YimstaContext` are not accepted as the Downtify API architecture by default.
- Build new Downtify-native NestJS modules, DTOs, provider adapters and domain services. Isolate Yimsta controllers/gateway/context so they remain operational without inheriting Yimzo's replacement contracts.

### Database
- Existing Drizzle schema is not presumed adequate. Model the complete Downtify persistence requirements and design a clean schema/repository layer.
- Use forward migrations with validation and recoverability. No destructive reset or production data wipe.
- Preserve Yimsta tables and existing records, with explicit schema ownership and isolation.

## Required contract mapping

For every frontend request in `frontend/src/model/api.js`, record:
1. HTTP method and path
2. query and path parameters
3. request DTO and response DTO
4. auth/session/role requirements
5. error status and error body
6. file/stream response semantics
7. persistence reads/writes
8. worker/realtime side effects
9. target NestJS module/service/repository
10. contract and integration test identifiers

## Execution status

- [x] Greenfield branch created from `main`
- [x] Rebuild decision and protection boundaries documented
- [x] Reference revision and source paths inventoried
- [ ] Complete route/API/provider/worker/realtime contract extraction
- [ ] Clean TypeScript domain and API architecture
- [ ] Full TSX UI replacement
- [ ] Database schema and safe migration implementation
- [ ] Worker and provider implementation
- [ ] Full parity and Yimsta regression tests
- [ ] Final diff audit and merge
