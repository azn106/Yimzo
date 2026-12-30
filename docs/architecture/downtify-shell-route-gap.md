# Yimzo app-shell and route parity findings

Snapshot date: 2026-12-29  
Target: `azn106/Yimzo`, branch `feature/downtify-search-parity`  
Reference route source: [Downtify router](https://github.com/henriquesebastiao/downtify/blob/main/frontend/src/router/index.js)

## Current target shell is still multi-experience Yimzo/Yimsta

The current `apps/client/src/App.tsx`:
- resolves `appExperience` from host, `/api/app-config`, and session storage;
- switches root page between legacy Yimsta `Home` and `DowntifyHome`;
- wraps the app globally in Yimzo `PlaybackProvider` and `ReplacementProvider`;
- loads Karaoke/Rooms/Join pages and routes them for the Yimsta experience;
- gates most catalogue and Downtify-named routes on `appExperience === 'yimzo'`;
- uses legacy Yimzo auth/setup bootstrap routes.

This is not yet the requested single Downtify product shell. The current app still imports and activates product-specific Yimzo/Yimsta providers and experience resolution. The existence of lazy-loaded Downtify-named pages does not make the app a like-for-like Downtify rebuild.

## Current route inventory (target)

The current router declares these product areas:
- Setup and Login
- Join and Rooms / Room Session
- Home and Discover
- Artist, Album and Playlist detail
- Search, Songs, Playlists, Link and Top Songs
- Finder browse
- Library and library detail tabs
- Statistics and Year Recap
- Similar tracks, Charts
- Storage, Trash, Maintenance, Upgrade, Low Bitrate and YouTube Upgrade
- Users, Settings, Management
- Pipelines, Download, Queue
- Monitor and Monitor Watch
- Podcasts and Podcast Show

Several target routes are Yimzo-only or Yimsta-only and have no matching Downtify view contract. Conversely, some Downtify route paths and redirect semantics still need exact comparison; a page component with a similar name is not enough.

## Shell-level migration requirements

Before accepting UI parity:
1. Replace host/appExperience mode switching with the single canonical Yimzo-hosted Downtify experience.
2. Remove legacy Karaoke/Rooms/Join route registrations and their product UI imports.
3. Remove global Yimzo playback/replacement providers from the new shell unless a matching Downtify feature contract requires a newly implemented equivalent.
4. Rebuild shared shell interactions from the reference: navigation, global search/link input, player, queue, dialogs, shortcuts, auth state, responsive navigation and route progress.
5. Reconcile route names, paths, redirects, optional parameters, query/hash state, lazy loading and nested route metadata against the reference router.
6. Remove legacy app identity/session-storage switching and Yimsta-specific bootstrap assumptions, while retaining the existing host, reverse proxy, TLS and service deployment structure.

## API coupling that blocks safe UI cleanup

The target `AppModule` currently registers `PlatformController`, `AuthController`, `SearchController`, `StreamingController`, `CatalogController`, `DiscoveryController`, `LyricsController`, `PipelineController`, `RoomsController` and `YimzoMusicVideoController`. It provides `YIMSTA_CONTEXT` and `KaraokeGateway`.

The target bootstrap in `main.ts` calls `createYimstaNestApp`. The runtime context and controller dependencies are coupled to legacy product services and data. This is a major refactor boundary: retain the NestJS service/runtime architecture, DB/Redis, Caddy, Docker and worker boundaries, but replace the product-facing modules and contracts. Do not simply delete controllers or providers before mapping shared persistence, worker, realtime, auth and deployment dependencies.

## Current conclusion

The client shell and API registration are still structurally centred on the Yimzo/Yimsta multi-app product. A complete Downtify rebuild requires replacing that product layer, not merely adding more Downtify-style pages. No route or API parity acceptance has been established by this snapshot.
