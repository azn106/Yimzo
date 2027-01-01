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
- [x] Native Finder search and detail route handlers are implemented: `/api/finder/search`, `/api/finder/artist`, `/api/finder/artist/songs`, `/api/finder/artist/albums`, `/api/finder/albums/track_counts`, and `/api/finder/album`.
- [x] Finder service includes Deezer artist summary, related artists, top songs, artist-song filtering, discography pagination, track-count lookup and album metadata/tracklist mapping.
- [ ] Finder parity still needs response-fixture comparisons against the pinned Python implementation, including Deezer bio/social enrichment, exact release-type/cover mapping, throttling/cache semantics and multi-page album tracklists.
- [ ] URL resolution, downloads, playback, authentication and persistence are not yet implemented. Finder endpoint coverage is not full API parity.
- [x] Source audit confirms Finder is a real, separate Downtify feature: its
  Discover workflow searches Deezer and browses artist → discography → album
  tracks. Keep the Finder endpoint; do not route global Search through it.
- [x] Four global Search API handlers are implemented in native TypeScript for songs, albums, artists and music videos, using the native YouTube Music adapter. The native Search browser tests exercise the independent requests and provider-failure behaviour.
- [ ] Search results and detail interactions still need full UI parity and response-fixture comparison with Downtify.

## Source inventory

- [x] 23 canonical routed views captured in
  `downtify-native-implementation-inventory.md`.
- [x] 39 backend route modules and 368 route registrations captured in
  `downtify-route-module-inventory.md`.
- [ ] Complete endpoint-by-endpoint request/response/auth/side-effect contracts.
- [x] First native provider integration: Deezer Finder text search, with
  focused service tests for response mapping, blank queries, optional enrichment
  failures and required-provider failures.
- [ ] Implement the remaining native TypeScript services, persistence,
  providers, workers, streaming and realtime behaviour.
- [x] Added a separate Playwright configuration and browser tests for the
  native Yimzo Web app. CI runs this suite before the existing frontend
  regression suite so native Yimzo coverage is not confused with legacy UI
  coverage.

## Validation

GitHub Actions run `53058765249` completed with failure. Workspace build,
type-check, worker/web Docker image builds, web-container smoke test and native
Yimzo Playwright tests all passed. The existing legacy frontend browser suite
then failed 19 tests because it asserts old Yimzo screens and behaviours
(including Audio Studio, legacy library/download workflows and monitoring
controls). Those tests are not proof of Downtify parity and must be replaced
with tests derived from the pinned Downtify application. Do not restore legacy
Yimzo-only features or simply delete assertions to force a green run.

The current Finder detail additions have not yet been validated by CI. Run the
full workspace build/type-check, Finder service/controller tests, native
browser suite and the revised Downtify-derived browser suite after these
changes. The native browser suite passed in run `53058765249`.

## Acceptance rule

Do not merge to main or claim Downtify parity until the native Yimzo application
implements all 23 canonical views and their required APIs, passes unit,
integration, browser, migration and deployment tests, and the protected Yimsta
application passes regression checks without modifications.
