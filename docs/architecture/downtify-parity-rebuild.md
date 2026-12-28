# Downtify application parity rebuild

## Locked objective

Rebuild the complete Downtify application in TypeScript/TSX inside the existing Yimzo architecture. Downtify is the behavioural and UI source of truth. This is a native TypeScript reimplementation, not a source-code import, proxy, or visual-only mock.

## Architecture boundary

Preserve the Yimzo deployment and infrastructure boundaries:
- Docker Compose and the existing service topology.
- Caddy, existing hostnames, TLS and reverse-proxy routing.
- PostgreSQL and Redis, including existing persistent volumes.
- The TypeScript API, web client and worker service boundaries.
- Existing CI, lockfiles, migration history and operational scripts.

Do not replace the infrastructure with Downtify's Python/FastAPI deployment. Implement required backend contracts and behaviour in the existing TypeScript API/worker architecture. Preserve existing data and migrations; no destructive reset or data wipe.

Services or integrations that exist only to support removed Yimzo-specific product features must be evaluated for removal only after dependency mapping. Infrastructure boundaries are preserved even where an individual worker job or module is replaced.

## Source-of-truth inventory

### Downtify frontend views

The reference tree currently contains 24 views:
- Home
- Search
- Link resolution
- Top songs
- Queue
- Maintenance
- Library
- Storage
- Trash
- Album detail
- Artist detail
- Playlist detail
- Watch detail
- Monitor
- Discover hub
- Finder browse
- Statistics
- Year recap
- Podcasts
- Podcast show
- Charts
- Similar tracks
- Settings
- Discover

All routes, redirects, query parameters, tabs and route-level loading behaviour in `frontend/src/router/index.js` must be represented. Do not limit the rebuild to Search or the currently implemented Downtify-styled subset.

### Shared frontend shell

Recreate the reference shell and its behaviours, including:
- App shell, top bar and side/bottom navigation.
- Global search and link submission.
- Mini-player, Now Playing, player controls and device volume.
- Queue visibility and global controls.
- Route progress, keyboard shortcuts and dialogs.
- Account/sign-in state and responsive navigation.

### Downtify API surface

The reference backend exposes route groups in `downtify/web/routers.py`, implemented across these route modules:
- accounts, acoustid, artists, aurral, auth, backups, covers, diagnostics
- discover, doctor, doctor_ai, download_policy, downloads, files
- library, library_tools, likes, listenbrainz, low_bitrate, maintenance
- mobile, monitor, navidrome_ratings, notifications, playlists, podcasts
- queue, search, settings, stats, storage_quota, stream, subsonic
- system, trash, wanted, youtube_upgrade, ytdlp

The TypeScript implementation must reproduce the API operations actually used by the complete UI, including request methods, paths, query/body shapes, response DTOs, pagination, errors, auth/role rules, event updates and side effects. Also audit the non-`/api` file/media routes and Subsonic compatibility routes where the UI or supported clients rely on them. Do not infer parity from route names alone; compare each reference handler and its callers.

### Existing Yimzo implementation areas to audit

The current client includes the app shell, React Router pages, Yimzo/Jukebox components, playback contexts and legacy product-specific pages. The current API is a NestJS TypeScript application with controllers, domain packages, DB packages, contracts, BullMQ workers and Socket.IO. The current schema and migrations contain substantial Yimzo/Yimsta-specific data models.

These are implementation material to audit, not requirements to preserve as product behaviour. Reuse infrastructure and generic primitives only when they can support the Downtify contract without leaking Yimzo-specific semantics.

## Required implementation phases

1. **Reference audit:** enumerate every route/view, shared component, model/API client call, backend handler, worker job, persistence dependency and real-time event.
2. **Parity matrix:** map every reference feature and API operation to its Yimzo TypeScript destination, status, dependencies and test.
3. **Architecture foundation:** establish Downtify-compatible route groups, DTO/contracts, service boundaries and worker job contracts within the existing monorepo.
4. **Frontend rebuild:** replace the current product shell and pages with the complete Downtify-equivalent TypeScript/TSX implementation. Use lazy routes and equivalent responsive/loading/error/empty states.
5. **Backend rebuild:** implement all required API operations in TypeScript, including persistence, provider integration, background work, media/file delivery and real-time updates.
6. **Parity tests:** contract tests for every API operation; component/page interaction tests; end-to-end route workflows; worker lifecycle and failure/retry tests.
7. **Diff and operational audit:** ensure no unintended Yimzo product UI/features remain, no architecture/data loss, no broken routes, and no unimplemented API calls.
8. **Acceptance:** run workspace build, typecheck, unit/integration/e2e tests and deployment validation. Merge to `main` only after the complete parity matrix is verified.

## Explicit exclusions

Do not carry forward Yimzo-only karaoke rooms, Yimsta/Yimly host modes, Yimzo-specific player/queue/download semantics, song separation, Yimzo favourites/playlist management or other legacy UI/API behaviour unless the Downtify reference has a corresponding feature and the implementation is rebuilt to match that reference contract. Do not retain a Yimzo feature merely because an existing component or API already implements it.

## Current known blocker

PR #90 (`feature/downtify-search-parity`) is not an acceptance candidate as-is. Its current head is `c543dd5c9cf242f5928a8d369110ab3f4f7f21b0`, it changes 36 files, and its latest recorded CI failure is a TypeScript build error in `apps/client/src/components/jukebox/CatalogueUi.tsx`: unresolved `onSimilar` references at lines 287 and 290. More importantly, the PR is Search-scoped and retains Yimzo-specific playback/download interactions, so it does not satisfy this full-application objective.

## Acceptance rule

No claim of completion and no merge until every Downtify view/route and every UI-required API contract has a verified TypeScript implementation and passing parity tests, while the existing Yimzo deployment architecture and user data remain intact.
