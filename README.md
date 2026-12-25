# Yimzo

Yimzo is the shared platform for two user-facing experiences:

- **Yimzo** — music discovery, playback, library management, downloads and audio processing, built toward full Downtify feature parity.
- **Yimsta** — the separate karaoke and singing-room experience.

The former Yimly hostname is retained only as a compatibility origin and now opens the Yimzo experience; there is no separate Yimly UI.

Both browser experiences use one shared Yimzo Core API, Socket.IO gateway, PostgreSQL/Drizzle database, Redis coordination, BullMQ workers and Python audio engine. Browser clients never connect directly to PostgreSQL, Redis or the host filesystem.

## First deployment (Windows / Docker Desktop)

1. Clone the private Yimzo repository.
2. Open the cloned repository folder and double-click **Yimzo.bat**. This is the only user-facing launcher.
3. On first run, the launcher calls `setup-yimzo.ps1` when `.env` is missing or incomplete. Enter the public URLs for Yimzo and Yimsta when prompted. The legacy YIMLY_URL is retained automatically for compatibility and is not a separate app.
4. The deployment controller validates configuration, builds images, starts services and waits for health checks.
5. Open the Management app and complete first-run setup. The initial media library defaults to `/media`.

The Yimzo and Yimsta URLs identify the two active app experiences. The legacy Yimly origin also routes to the Yimzo UI for compatibility. These hostnames do not create separate APIs or web containers: they route to the same shared client and Core API/Socket.IO services.

## Launcher workflow

- `Yimzo.bat` — sole file users double-click; starts the deployment controller and propagates its exit code.
- `deploy-yimzo.ps1` — checks prerequisites and a clean `main` checkout, fast-forwards from `origin/main`, validates `.env`, builds and deploys Docker Compose, and checks service health.
- `setup-yimzo.ps1` — first-run configuration and repair helper. It preserves existing `.env` values and secrets while filling missing settings.

Run the launcher from a clean checkout on `main`. Updates stop if the working tree contains tracked, staged or untracked changes, if the branch is not `main`, or if Git cannot fast-forward.

## Services

- `web` — React/Vite client built from `apps/client`
- `api` — NestJS REST API and Socket.IO gateway
- `worker` — BullMQ download, replacement, artwork and separation orchestration
- `audio-engine` — Python / FFmpeg / Demucs processing
- `postgres` — authoritative application state
- `redis` — leases, fencing and queue coordination
- `caddy` — reverse proxy

## Persistent storage

Default host folders are `Yimzo Data` and `Yimzo Media`, mounted as `/data` and `/media` in the containers. Override `YIMZO_DATA_PATH` and `YIMZO_MEDIA_PATH` in the private `.env` to use dedicated drives. Optional additional media drives can be configured by copying `docker-compose.drives.yml.example` to the gitignored `docker-compose.drives.yml`.

The database and Redis use named Docker volumes. **The deployment launcher never resets or deletes persistent volumes, media or application data.**

## Development

- Node.js 22+
- pnpm 12.21.0
- Python 3.11+
- PostgreSQL 16
- Redis 7
- FFmpeg
- NVIDIA Container Toolkit for CUDA Demucs processing

Install dependencies with `pnpm install`, then use `pnpm build`, `pnpm typecheck` and `pnpm test`.
