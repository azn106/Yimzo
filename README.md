# Yimzo

Yimzo is a unified, self-hosted music entertainment platform with three user-facing experiences backed by one shared backend.

## Products

- **Yimly — Jukebox:** music browsing, playlists, background music, queue management, and jukebox playback.
- **Yimsta — Karaoke:** karaoke rooms and sessions, synchronised lyrics, TV Stage playback, and mobile guest controllers.
- **Yimzo — Management:** users, library administration, downloads, processing pipelines, settings, and platform administration.

## Yimzo Core

Yimzo Core is the headless backend; it has no separate user-facing UI. It contains the shared NestJS API and Socket.IO gateway, PostgreSQL/Drizzle, Redis/BullMQ coordination, background worker, Python audio engine, media storage, and deployment infrastructure.

There is one modular shared API for all three apps. The browser clients use the API and Socket.IO only; they must never connect directly to PostgreSQL, Redis, or the media filesystem.

## First-run URLs

First-run setup asks for three public app URLs: Yimly, Yimsta, and Yimzo Management. Each accepts a bare hostname or an http:// / https:// URL, but is always normalised and saved as https://. Yimzo Core does not need its own public website or API hostname by default; Caddy routes app and API traffic to the correct internal services.

## Product principles

1. Preserve the established Yimly jukebox and karaoke UI/UX where appropriate. Rebrand and integrate; do not gratuitously redesign.
2. Use Yimsta's backend architecture as the foundation: NestJS API, Socket.IO realtime, PostgreSQL/Drizzle, Redis/BullMQ workers, and the Python audio engine.
3. The browser communicates with the platform through the API and realtime gateway only.
4. Keep Yimly, Yimsta, and Yimzo Management as distinct experiences backed by shared services.
5. TV Stage owns karaoke session playback; mobile guests are controllers.
6. Store media in artist folders, with song audio, instrumental audio, artwork, and lyric sidecars together; do not create per-song folders. PostgreSQL owns permanent song IDs.
7. Provide one `update-yimzo.bat` entry point for first installation and subsequent updates.
8. Protect user data. Backups, migrations, updates, and recovery must be designed before destructive operations are permitted.

## Repository status

This repository is being established from the approved Yimly + Yimsta audit. Implementation is staged and reported task by task. Do not assume a feature is complete until its code, tests, and diff have been verified.

## Source projects

- [Yimly Karaoke](https://github.com/azn106/Yimly-Karaoke) — reference for the user experience and established workflows.
- [Yimsta](https://github.com/azn106/Yimsta) — reference for backend services, data integrity, and processing architecture.

Both source repositories remain independent; Yimzo is the integrated product.
