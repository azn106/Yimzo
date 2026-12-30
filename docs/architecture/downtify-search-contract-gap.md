# Search and link-resolution contract gap (handler-level)

Reference source: `henriquesebastiao/downtify` `main`, `downtify/web/routes/search.py`, `downtify/web/routes/downloads.py`, `frontend/src/model/api.js`, and `frontend/src/views/SearchView.vue`.

Target source: `azn106/Yimzo` branch `feature/downtify-search-parity`, `apps/api/src/modules/search.controller.ts`, `apps/client/src/pages/Search.tsx`.

This records verified differences from source inspection. It is not an acceptance document.

## Reference search operations

| Operation | Reference contract |
|---|---|
| `GET /api/songs/search?query=` | Bare array of song rows; default query is empty. Standard search returns provider rows marked `download_by_metadata: true`. If no provider result and Soulseek is enabled, parse free text into a downloadable stub; otherwise return an empty array. In library-only mode, search the caller-visible local library. |
| `GET /api/albums/search?query=&limit=25` | Bare array of album summaries; limit 1–50. User preference `search_albums` overrides server setting. Empty array when disabled. Local catalogue in library-only mode. |
| `GET /api/artists/search?query=` | Bare array of artist rows. |
| `GET /api/finder/search?query=&limit=25` | Object `{songs, albums, artists}`; Deezer Finder in normal mode or local catalogue in library-only mode. |
| `GET /api/finder/artist?artist_id=&lang=en` | Artist profile: photo, fans, album count, plain-text bio, social links, related artists, top songs. Numeric Deezer ID required. |
| `GET /api/finder/artist/songs?artist_id=&name=` | Object `{songs, albums: [], artists: []}`; songs restricted to requested Deezer artist ID. |
| `GET /api/finder/artist/albums?artist_id=` | Artist discography, newest first. |
| `GET /api/finder/albums/track_counts?ids=id,id` | Object mapping album IDs to known track counts. |
| `GET /api/finder/album?album_id=` | Full Deezer album details including metadata and downloadable song rows. |
| `GET /api/song/url?url=` and alias `GET /api/url?url=` | Resolve Spotify, YouTube Music, Deezer track/album/playlist/artist URLs and SoundCloud track URLs. Artist links resolve to release summaries; playlist/album links resolve tracks. Invalid URL returns 400; missing entities 404; upstream failures 502. |
| `GET /api/url/resolve?url=` | Stable object `{kind,name,subtitle,cover_url,year,tracks,albums}`; artist fills `albums`, other kinds fill `tracks`. |
| `GET /api/preview?artist=&title=&duration=` | `{preview_url}`; empty string when Deezer has no match; 503 on provider failure. |
| `GET /api/buy?artist=&title=&album=&country=` | `{kind,query,links}`; artist required; links include store/search sources and saved artist website where available. |
| `GET /api/similar/tracks?artist=&track=&limit=20` | YouTube Music radio-based similar song rows plus match information; limit 1–50. |

## Verified target gaps

1. **Only four SearchController operations exist.** The target implements `/api/songs/search`, `/api/albums/search`, `/api/artists/search` and `/api/similar/tracks`. Finder, URL resolution, preview and buy-link operations are absent from this controller.
2. **Song search semantics differ.** Target requires 1–200 characters, requires a Yimzo host and authenticated Yimzo user, and delegates to `discoveryService.searchCatalogue`. Downtify permits an empty query, has library-only behaviour, uses its configured providers, marks standard rows `download_by_metadata`, and has a Soulseek free-text fallback. These are observable contract differences.
3. **Album search semantics differ.** Target uses the Yimzo catalogue service and returns its catalogue DTO array. Downtify honours the per-user/server `search_albums` preference, supports library-only search and accepts a bounded `limit` parameter.
4. **Artist search semantics differ.** Target applies Yimzo blocked-artist filtering and returns catalogue DTOs. Reference returns provider artist rows; its own filtering and library-only behaviour must be implemented from reference service code, not inferred from target behaviour.
5. **Similar tracks are not yet proven equivalent.** Target proxies an audio-engine `/similar/tracks` endpoint and validates `artist`/ `track` differently. Reference calls `providers.youtube_similar_tracks`; compare row shape, match score, limits, error cases and provider implementation before accepting.
6. **Search page calls non-reference Yimzo video endpoints.** Target calls `/api/music-video/capabilities`, `/api/music-video/preview/{id}`, `/api/music-video/preview/{id}/status`, `/api/music-video/songs/{songId}/save` and `/save-status`. Downtify's reference music-video search and preview/download endpoints have different paths and contracts; the target must not treat these custom paths as Downtify parity.
7. **Target UI adds Yimzo-only recent-search persistence and local catalogue semantics.** These must be removed unless the reference UI demonstrably has the same behaviour.
8. **Entity selection differs by data model.** Target `openItem` chooses local numeric artist/album routes when `localArtistId`/`localAlbumId` exists and provider routes otherwise. Downtify's Search result cards and link resolution must be traced to their exact route/navigation contracts; local Yimzo entity IDs are not a substitute.
9. **Target search result type is not the reference row contract.** It expects `CatalogueTrack` and `DiscoveryItemDto`, then maps a custom video DTO. Reference song rows include provider metadata and fields used by TrackRow, ReleaseCard and MusicVideoCard. A shared DTO must be derived from reference rows and tested, not adapted from current Yimzo catalogue DTOs.

## Implementation requirements

- Build TypeScript provider adapters for YouTube Music, Deezer, Spotify and SoundCloud link parsing/resolution where supported by the reference; preserve provider-specific errors and response fields.
- Add typed DTOs and NestJS routes for every operation in the table.
- Match the reference's query defaults, limits, response arrays/objects, provider fallback behaviour and library-only rules.
- Replace the Yimzo Search page's custom video save/preview contract and local-catalogue navigation with reference-equivalent interactions.
- Add fixture-based contract tests for each route, including blank/invalid query, empty result, provider unavailable, unknown entity, mixed provider success/failure and library-only cases.
- Complete the SearchView.vue → Search.tsx component/interaction diff separately from API parity. Passing compilation is not evidence of behavioural equivalence.


## Additional source-to-target implementation trace (verified)

### Current TypeScript discovery service

The target's `packages/domain/src/catalogue-discovery.ts` currently uses:
- YouTube Music filtered search for songs, albums, artists and music videos.
- Deezer's public `/search/playlist` endpoint for playlists.
- Deezer track search and iTunes search as a preview fallback.
- A Yimzo-specific local-library overlay/cache and blocked-artist filtering.

It does **not** currently implement the reference Finder provider surface. In particular, no matching Deezer artist/album Finder search, artist profile/discography, album detail/track-count operations, or cross-provider URL resolver was found in this service. The existing Deezer playlist search is not equivalent to Finder.

### Current Search page

The target's `apps/client/src/pages/Search.tsx` currently:
- Persists recents under `yimzo_search_recent`, whereas the reference uses `downtify-recent-searches`.
- Calls Yimzo-specific music-video capability, preview-status and save-status routes in addition to the four search routes.
- Uses the Yimzo `PlaybackContext` and `CatalogueUi` components, not the reference `SongRow`, `ReleaseCard`, `MusicVideoCard` and their player/download/library model interactions.
- Uses local catalogue result types (`CatalogueTrack`, `DiscoveryItemDto`) rather than the provider song/release/video row contracts consumed by Downtify's Search components.
- Contains custom Yimzo action state for video saving, local playback, track/album downloads and similar-track loading.

### Target app bootstrap remains coupled to Yimsta

The current `apps/api/src/main.ts` starts `createYimstaNestApp`. `AppModule` registers `YIMSTA_CONTEXT`, `KaraokeGateway`, and Yimzo/Yimsta product controllers. The `YimstaContext` owns Karaoke defaults, background music settings, separation queues and lyrics providers. These are product-level dependencies, not infrastructure necessities. They must be dependency-mapped and replaced by the Downtify product context while retaining the existing database, Redis, HTTP server, Socket.IO infrastructure and worker deployment boundaries.

### CI regression classification

Run `52371078965` for commit `80212da`:
- workspace build: passed
- type-check: passed
- Docker/Compose/Caddy/shell/PowerShell validation: passed
- web image build and web smoke test: passed
- Playwright: 55 passed, 5 failed
- unit/integration and audio-engine tests were skipped after the Playwright failure.

The five failures are old Yimzo product assertions:
- Link page import preview and selection UI
- Top Songs ranked tracks and selection controls
- Discover local playback and external track download behaviour
- Monitor playlist overview and controls
- Monitor artist/wanted UI-only controls

These tests should be replaced by reference-derived Downtify route and interaction tests. Do not restore Yimzo-only product behaviour merely to satisfy them. Add replacement tests before removing these checks so coverage is not weakened.

## Next implementation gate

The Search slice is not implementable by simply changing the page's JSX: the backend lacks the required Finder, provider resolution, preview and buy contracts. First build the typed provider/service layer and route handlers, with fixture-backed contracts; then replace Search page and card components against those DTOs. Only after that should the Yimzo-specific discovery/playback/product context be removed from the app bootstrap.
