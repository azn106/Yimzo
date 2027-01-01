# Native Yimzo rebuild progress checkpoint

Reference source: Downtify 3.16.1, commit
`6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.

## Application isolation foundations

- [x] Dedicated `apps/yimzo-api` NestJS process and module graph.
- [x] Dedicated `apps/yimzo-web` React/TypeScript/Vite application.
- [x] Separate workspace packages and package scripts.
- [x] Separate development API origin/port (Yimzo API defaults to 3101).
- [x] Yimzo web proxies its API calls to the Yimzo API origin.
- [x] Yimzo runtime does not import Yimsta app packages or modules.
- [ ] Production Docker services, Caddy host routing, secrets, database, worker,
  queues, and realtime isolation are not yet wired.
- [ ] Yimzo native web app is currently a shell scaffold, not a Downtify-parity
  UI. Placeholder views must be replaced by the pinned Downtify view behaviour.

## Native API progress

- [x] Native Finder search and detail route handlers: `/api/finder/search`,
  `/api/finder/artist`, `/api/finder/artist/songs`,
  `/api/finder/artist/albums`, `/api/finder/albums/track_counts`, and
  `/api/finder/album`.
- [ ] Finder response fixtures still need comparison with the pinned Python
  implementation, including bio/social enrichment, exact release-type/cover
  mapping, throttling/cache semantics and multi-page album tracklists.
- [x] Four global Search API handlers for songs, albums, artists and music
  videos using the native YouTube Music adapter.
- [ ] Search result cards, row actions, selection behaviour and detail
  interactions still need full UI parity and response-fixture comparison.
- [x] Discover chart, per-user listen/blocked-artist state and artist
  recommendations are implemented in native TypeScript.
- [x] Deezer Discover collections include album discographies and exact
  `100% Artist` editorial playlist selection with a separate Yimzo cache.
- [x] Spotify Discover collections use anonymous Spotify Web Player search,
  cache search results, exclude owned albums/playlists and build the
  Downtify-style album/Radio/This Is shelves.
- [x] `POST /api/discover/collections/spotify` now maps Spotify album picks
  back to Deezer only when both normalized artist and album title match.
  Unmatched results remain Spotify-backed; exact/missing matches are cached
  separately. The endpoint excludes album keys already shown by the first
  provider and returns only Spotify `This Is` playlists.
- [ ] Spotify provider behaviour and response shape still require fixture
  tests against the pinned Downtify implementation; live provider stability
  is not guaranteed by unit/build success.
- [ ] URL resolution, downloads, playback, complete authentication, persistence,
  queue, workers, streaming and realtime are not yet implemented.
- [ ] Complete endpoint-by-endpoint request/response/auth/side-effect contracts
  remain outstanding.

## Database and startup safety

- [x] Yimzo uses explicit `YIMZO_DATABASE_URL` and
  `YIMZO_MIGRATION_DATABASE_URL`; it does not silently fall back to the
  legacy database URL.
- [x] Migrations are manually applied, transactionally recorded with
  checksums, and protected by an advisory lock.
- [x] API startup refuses to run if the latest native migration is missing.
- [x] Native Discover cache migrations are additive; no production migration
  has been applied as part of this branch work.
- [ ] Production schema migration, backup/restore rehearsal and least-privilege
  runtime/migration credentials remain deployment tasks.

## Source inventory

- [x] 23 canonical routed views captured in
  `downtify-native-implementation-inventory.md`.
- [x] 39 backend route modules and 368 route registrations captured in
  `downtify-route-module-inventory.md`.
- [ ] Complete endpoint-by-endpoint request/response/auth/side-effect contracts.
- [ ] Implement the remaining native TypeScript services, persistence,
  providers, workers, streaming and realtime behaviour.
- [x] Separate Playwright configuration and browser tests for the native Yimzo
  web app. CI runs this suite before the legacy frontend regression suite.

## Validation

Earlier CI runs passed native workspace build/type-check and native Yimzo
Playwright checks but failed in the legacy frontend regression suite, which
still asserts old Yimzo screens and behaviours. Those tests are not proof of
Downtify parity and must be replaced with tests derived from the pinned
Downtify application. Do not restore legacy Yimzo-only features or simply
delete assertions to force a green run.

The first Spotify collections CI attempt exposed a TypeScript syntax error
caused by an escaped newline in the service. That source defect has been
corrected in commit `8953e42a`; the CI run for the preceding commit is not a
validation result for the correction. The current workflow run must complete
before treating the Spotify implementation as build-verified.

## Acceptance rule

Do not merge to main or claim Downtify parity until the native Yimzo
application implements all 23 canonical views and their required APIs, passes
unit, integration, browser, migration and deployment tests, and the protected
Yimsta application passes regression checks without modifications.
