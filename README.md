# Yimzo

Yimzo is the shared platform for three separate user-facing experiences:

- **Yimly** — Jukebox
- **Yimsta** — Karaoke
- **Yimzo** — Management

All three browser experiences use one shared Yimzo Core API, Socket.IO gateway, PostgreSQL/Drizzle database, Redis coordination, BullMQ workers and Python audio engine. Browser clients never connect directly to PostgreSQL, Redis or the host filesystem.

## First deployment (Windows / Docker Desktop)

1. Clone the private Yimzo repository.
2. Run `install-yimzo.ps1` from the cloned repository (default install path: `G:\Yimzo`). It creates the isolated `Yimzo Data` and `Yimzo Media` folders, preserves an existing `.env`, and calls the deployment script.
3. The script creates `.env` with unique database, user-JWT and guest-JWT secrets. Existing `.env` files are never overwritten.
4. Wait for the seven services to become healthy.
5. Open the Management app and complete first-run setup. Enter a separate public URL for Yimly, Yimsta and Yimzo. Bare domains and HTTP(S) URLs are accepted; Yimzo Core validates and stores each as HTTPS.
6. Create the first administrator account. The initial media library defaults to `/media`.

The public URLs identify the three app experiences. They do not create three APIs or three separate web containers: all three hostnames route to the same shared client and Core API/Socket.IO services.

## Services

- `web` — React/Vite client built from `apps/client`
- `api` — NestJS REST API and Socket.IO gateway
- `worker` — BullMQ download, replacement, artwork and separation orchestration
- `audio-engine` — Python / FFmpeg / Demucs processing
- `postgres` — authoritative application state
- `redis` — leases, fencing and queue coordination
- `caddy` — reverse proxy; `/api/*` and `/socket.io/*` go to Core, browser routes go to the client

Caddy listens only on the internal Docker port; it does not bind a host port. All three public hostnames (`yimly.robinhort.link`, `yimsta.robinhort.link`, `yimzo.robinhort.link`) target the same `http://yimzo-caddy:80` endpoint. The optional `docker-compose.cloudflare.yml` overlay attaches only Caddy to the existing `cloudflared_bridge` network. The shared client selects the correct experience from the configured hostname.

## Persistent storage

Default host folders are `Yimzo Data` and `Yimzo Media`, mounted as `/data` and `/media` in the containers. Override `YIMZO_DATA_PATH` and `YIMZO_MEDIA_PATH` in the private `.env` to use dedicated drives. Optional additional media drives can be configured by copying `docker-compose.drives.yml.example` to the gitignored `docker-compose.drives.yml`.

The database and Redis use named Docker volumes. `infrastructure/database/backup.ps1` (Windows) and `backup.sh` create a PostgreSQL dump plus separate `/data` and `/media` archives; configured extra media-drive mounts are included. Restore scripts require the operator to type `RESTORE`, replace PostgreSQL contents, and overlay selected file archives without deleting files that are not present in the archive. Update scripts never prune or delete persistent volumes and never overwrite `.env`.

## Updating

Run `update-yimzo.bat` from a clean checkout on `main`. It verifies Git and Docker, rejects tracked/staged/untracked source changes, creates a pre-update PostgreSQL + `/data` + `/media` backup, fast-forwards from origin, validates Compose, builds images before replacing running containers, deploys, and waits for health checks.

## Development

- Node.js 22+
- pnpm 12.21.0
- Python 3.11+
- PostgreSQL 16
- Redis 7
- FFmpeg
- NVIDIA Container Toolkit for CUDA Demucs processing

Install dependencies with `pnpm install`, then use `pnpm build`, `pnpm typecheck` and `pnpm test`. CI also validates the Python audio engine.
