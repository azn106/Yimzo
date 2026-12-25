# Yimzo Architecture

## Product shape

Yimzo is one platform with two user-facing experiences:

1. **Yimzo — Music Platform** — the Downtify-style music discovery, playback, library, downloads, settings and audio-processing experience.
2. **Yimsta — Karaoke** — the separate karaoke, lyrics and singing-room experience.

The former Yimly hostname is a compatibility alias for Yimzo, not a third UI or a separate application.

They share one identity system, catalogue, PostgreSQL database and media library. They are not separate products with separate databases.

## Runtime services

| Service | Responsibility |
|---|---|
| Client | React/Vite application hosting the Yimzo music platform and Yimsta karaoke experiences |
| API | NestJS HTTP API and application boundary |
| Realtime | Socket.IO gateway for room state, playback and guest/host events |
| Worker | BullMQ background jobs |
| Audio Engine | Python service using FFmpeg and Demucs |
| PostgreSQL | Authoritative persistent application state |
| Redis | BullMQ transport, ephemeral coordination, leases and realtime adapter |
| Caddy | Reverse proxy and HTTPS |
| Docker Compose | Reproducible deployment and service lifecycle |

The client must never connect directly to PostgreSQL, Redis, worker queues or host filesystem paths.

## Data and media

- PostgreSQL/Drizzle is authoritative for users, songs, permanent song IDs, sessions, queues, jobs and metadata.
- The user-visible library lives on the dedicated `/media` mount and follows the preferred artist-folder layout: `/media/songs/<Artist>/<Song Title>.<ext>`, with instrumental audio, song artwork, LRC and eLRC sidecars beside the source audio.
- The API/worker also maintain an internal immutable, versioned asset store under `/data/media/songs/<songId>/<variant>/vN/` for atomic activation, replacement history and crash recovery. This is not the selectable library root and must never be exposed as one.
- Keep `MEDIA_ROOT=/data/media` separate from the user library mount `/media`; do not merge these paths.
- Artist artwork is stored in the artist directory as `artist.jpg`, `artist.png` or `artist.webp` matching the actual image format.
- Do not create per-song directories or encode permanent song IDs in directory names.
- MP3 artwork should be embedded in the MP3 metadata.
- The library root must be the dedicated media mount (default `/media`), never the application data mount.

Safe staging, atomic replacement, version history, path traversal protection and crash recovery must be retained around this user-facing layout. The final storage migration design must be approved before any existing data migration is run.

## Karaoke playback and lyrics

- TV Stage is the authoritative playback owner for a karaoke session.
- Host and guest devices control the session through the API/realtime gateway.
- Mobile guests do not independently become playback authorities.
- Room state and playback events must be recoverable after reconnects.
- Lyrics use one shared playback/synchronisation engine for LRC and eLRC. Visual styles are separate built-in renderers layered over that engine.
- Style 1 preserves the current Yimsta lyrics presentation and is the default. Additional fixed, professionally designed styles can be added in later releases.
- Users select an available built-in style; they do not freely rearrange or redesign its layout, animation, positioning or rendering behaviour.
- Shared appearance settings apply across styles: one font-family setting and one font-size setting, plus configurable highlighted and unhighlighted lyric colours. The same font size must apply to both highlighted and unhighlighted text; highlighting must not independently resize text.
- Optional supported appearance controls may include outline, shadow and lyric-panel/background opacity. A style may define how these settings are rendered, but unsupported controls should be clearly disabled or omitted rather than silently ignored.
- Style selection and appearance preferences persist through the shared Yimzo API. Settings must not alter lyric timestamps, offsets, playback position or synchronisation.
- Provide a live preview in Yimsta Settings. Changing style or appearance must not interrupt active playback.

## Settings ownership

Each experience has its own settings interface and domain-specific controls:

- **Yimzo Settings:** music providers and source priorities, discovery, playback and queue behaviour, library/media storage, metadata, downloads, audio separation, users and permissions, health/diagnostics, backups/updates and deployment configuration.
- **Yimsta Settings:** lyric style and appearance, LRC/eLRC preferences, lyric calibration/synchronisation, TV Stage, session/guest controls and karaoke playback/audio.

Shared platform settings are owned centrally by Yimzo Core and exposed through the shared API. These include authentication/security, shared users and permissions, media-library configuration, server/API configuration and global branding/platform preferences. Each app presents the relevant settings in its own UI; there are no separate settings databases. The API owns persistence, validation, authorisation and defaults.

## Job and cancellation model

- PostgreSQL is the durable source of truth for job and entity state.
- Redis is used for BullMQ and coordination, not as an independent durable state machine.
- Cancellation must reach the actual download or audio-engine process.
- Demucs cancellation must terminate the spawned process/process group, not rely on an in-process interrupt.
- Cancellation operations must be validated, idempotent and report an explicit outcome.
- GPU separation concurrency is one.

## Network routing

Caddy must route the client application and API/realtime endpoints intentionally. Yimzo Music Platform and Yimsta Karaoke are experiences in the same client application, not separate backends. Health checks must cover every required runtime service. No container should be built and started without being included in routing, orchestration or an explicitly documented internal-only role.

## Installation and updates

`Yimzo.bat` is the supported Windows entry point (delegating deployment to `deploy-yimzo.ps1` and first-run/repair `.env` setup to `setup-yimzo.ps1`):

- First run: validate prerequisites, configure environment/secrets, establish mounts, build/start services, migrate database and verify health.
- Existing install: validate repository state, back up data, fetch approved updates, build, migrate safely, deploy and verify health.
- Preserve configuration, credentials, database, media and user data.
- Provide explicit backup/restore and failure recovery.
- Do not run destructive Docker volume or filesystem cleanup during normal installation/update.
- Cloudflare integration is optional; local/LAN operation must not require it.

## Quality gates

- Full intended test suites must run in CI; no hidden/unselected regression tests.
- Type checking and production builds for all applications.
- API/worker integration tests against PostgreSQL and Redis.
- Audio-engine process/cancellation tests.
- Frontend regression tests for the Yimzo music platform, preserved Yimsta karaoke workflows and every supported lyrics renderer.
- Migration, Docker Compose and installation/update validation.
- Diff audit and explicit acceptance before merge.
