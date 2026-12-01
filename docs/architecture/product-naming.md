# Yimzo product and experience naming

Yimzo is the unified platform. It provides shared identity, catalogue, PostgreSQL data, media library, API, realtime services, processing workers, and deployment infrastructure.

## User-facing experiences

- **Yimly — Jukebox.** Music browsing, artist/album/song discovery, playlists, background music, queue management, and jukebox playback.
- **Yimsta — Karaoke.** Karaoke rooms and sessions, song queueing, synchronised LRC/eLRC lyrics, TV Stage playback, and mobile guest controllers.
- **Yimzo — Management.** The platform administration interface for users, library administration, downloads, processing pipelines, settings, and installation status.

## Headless backend

The shared backend is called **Yimzo Core** internally. It has no user-facing UI of its own. It consists of the NestJS API and Socket.IO gateway, PostgreSQL/Drizzle, Redis/BullMQ, background worker, Python audio engine, media storage, and deployment infrastructure.

There is one shared API, not a separate API per experience and not an extra API application in front of the backend. The API is modular internally and exposes the contracts needed by all three clients.

## First-run public URLs

First-run setup asks for one public URL for each user-facing app:

- Yimly (Jukebox)
- Yimsta (Karaoke)
- Yimzo (Management)

Yimzo Core does not require a separate public website or public API hostname by default. Caddy routes the three app hostnames to their respective frontend services and routes API/realtime requests to the shared API. A dedicated public API hostname may be configured later if a deployment specifically needs one.

Each URL accepts a bare hostname or a value beginning with http:// or https://. Normalisation always saves https://, removes any supplied scheme and trailing slash, validates the hostname, and rejects unexpected paths, credentials, query strings, and fragments. HTTP requests are redirected to HTTPS when the deployment's TLS configuration is ready.

## Shared platform rules

- All three experiences use the same authoritative catalogue, users, PostgreSQL database, media library, API, and supporting services.
- Browser clients communicate with Yimzo Core through the shared API and Socket.IO. They never connect directly to PostgreSQL, Redis, or the host filesystem.
- Keep each experience visually distinct and preserve the established Yimly UI/UX where it belongs. Rebrand and integrate; do not gratuitously redesign established workflows.
- Each app owns its settings interface for its domain. Shared settings are centrally persisted and validated by Yimzo Core through the shared API; there are no per-app settings databases.
- Yimly owns jukebox settings; Yimsta owns karaoke and lyrics settings; Yimzo Management owns administration, library, processing and deployment settings.
- Do not create separate databases, catalogues, identities, or media stores for the three experiences.
- Use explicit product names in navigation, page titles, manifests, documentation, service descriptions, and deployment labels.
