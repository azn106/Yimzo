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
- [x] Native `GET /api/finder/search` endpoint implemented in the Yimzo API.
  It queries Deezer server-side and returns Downtify-shaped song, album and
  artist results; album/artist enrichment remains optional when those Deezer
  endpoints fail, while a failed song search is surfaced as a provider error.
- [ ] Other Finder detail endpoints, general song search providers, URL
  resolution, downloads, playback, authentication and persistence are not yet
  implemented. One Finder endpoint is not full API parity.
- [x] Source audit confirms Finder is a real, separate Downtify feature: its
  Discover workflow searches Deezer and browses artist → discography → album
  tracks. Keep the Finder endpoint; do not route global Search through it.
- [ ] The four global Search providers (songs, albums, artists and music
  videos) still need native TypeScript implementations. The Web calls the
  four correct endpoint contracts independently, but the API handlers are
  not yet implemented.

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

GitHub Actions run `52750254349` completed with failure in the pre-existing
frontend browser smoke suite. The logs show 19 failures in legacy monitoring
UI assertions (including missing "Monitoring statistics period" and "New
releases only" controls). This is not a passing build and is not evidence that
the new Yimzo application is validated. The failures must be triaged as part of
replacing the legacy UI; do not weaken or delete those tests merely to get a
green run.

The native API Finder service tests are included in the root Vitest suite via
`vitest.config.ts`. Run `pnpm test:e2e:yimzo-native` for the independent native
Web browser suite. The completed run `52925156860` passed the workspace build,
type-check and earlier validation steps, then failed in the existing frontend
browser regression suite: 18 monitoring assertions target legacy controls.
The native-specific browser suite was added after that run and therefore has
not yet been executed by CI.

## Acceptance rule

Do not merge to main or claim Downtify parity until the native Yimzo application
implements all 23 canonical views and their required APIs, passes unit,
integration, browser, migration and deployment tests, and the protected Yimsta
application passes regression checks without modifications.
