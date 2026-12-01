# Yimzo Architecture

## Product shape

Yimzo is one platform with three separate user-facing experiences:

1. **Karaoke** — Yimly's existing karaoke workflow and visual experience.
2. **Jukebox** — Yimly's existing music browsing and playback workflow.
3. **Management** — administration of users, downloads, pipelines, library content and settings.

They share one identity system, catalogue, PostgreSQL database and media library. They are not separate products with separate databases.

## Runtime services

| Service | Responsibility |
|---|---|
| Client | React/Vite application hosting Karaoke, Jukebox and Management experiences |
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
- Media files live in the configured media mount.
- The preferred song layout is `/media/songs/<Artist>/<Song Title>.<ext>`, with instrumental audio, song artwork, LRC and eLRC sidecars beside the source audio.
- Artist artwork is stored in the artist directory as `artist.jpg`, `artist.png` or `artist.webp` matching the actual image format.
- Do not create per-song directories or encode permanent song IDs in directory names.
- MP3 artwork should be embedded in the MP3 metadata.
- The library root must be the dedicated media mount (default `/media`), never the application data mount.

Safe staging, atomic replacement, version history, path traversal protection and crash recovery must be retained around this user-facing layout. The final storage migration design must be approved before any existing data migration is run.

## Karaoke playback ownership

- TV Stage is the authoritative playback owner for a karaoke session.
- Host and guest devices control the session through the API/realtime gateway.
- Mobile guests do not independently become playback authorities.
- Room state and playback events must be recoverable after reconnects.

## Job and cancellation model

- PostgreSQL is the durable source of truth for job and entity state.
- Redis is used for BullMQ and coordination, not as an independent durable state machine.
- Cancellation must reach the actual download or audio-engine process.
- Demucs cancellation must terminate the spawned process/process group, not rely on an in-process interrupt.
- Cancellation operations must be validated, idempotent and report an explicit outcome.
- GPU separation concurrency is one.

## Network routing

Caddy must route the client application and API/realtime endpoints intentionally. Karaoke, Jukebox and Management are experiences in the same client application, not separate backends. Health checks must cover every required runtime service. No container should be built and started without being included in routing, orchestration or an explicitly documented internal-only role.

## Installation and updates

One `update-yimzo.bat` is the supported Windows entry point:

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
- Frontend regression tests for the preserved Yimly workflows.
- Migration, Docker Compose and installation/update validation.
- Diff audit and explicit acceptance before merge.
