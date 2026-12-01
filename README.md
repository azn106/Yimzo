# Yimzo

Yimzo is a unified, self-hosted music entertainment platform with three user-facing experiences:

- **Karaoke** — preserve the Yimly Karaoke experience, including rooms, queues, TV Stage playback, guest controls and synchronised lyrics.
- **Jukebox** — preserve the Yimly Jukebox browsing and playback experience.
- **Management** — administer users, downloads, processing pipelines, library content and platform settings.

The applications share one backend, catalogue, identity system and media library.

## Product principles

1. Preserve Yimly's UI, layout, interaction patterns and established workflows wherever possible. Rebrand and integrate; do not gratuitously redesign.
2. Use Yimsta's backend architecture as the foundation: NestJS API, Socket.IO realtime, PostgreSQL/Drizzle, Redis/BullMQ workers and the Python audio engine.
3. The browser communicates with the platform through the API and realtime gateway only. It must never connect directly to PostgreSQL, Redis or the media filesystem.
4. Keep Karaoke, Jukebox and Management as distinct experiences backed by shared services.
5. TV Stage owns session playback; mobile guests are controllers.
6. Store media in artist folders, with song audio, instrumental audio, artwork and lyric sidecars together; do not create per-song folders. PostgreSQL owns permanent song IDs.
7. Provide one `update-yimzo.bat` entry point for both first installation and subsequent updates.
8. Protect user data. Backups, migrations, updates and recovery must be designed before destructive operations are permitted.

## Repository status

This repository is being established from the approved Yimly + Yimsta audit. The initial architecture and migration plan are documented under `docs/`. Implementation is staged and will be reported task by task.

## Source projects

- [Yimly Karaoke](https://github.com/azn106/Yimly-Karaoke) — reference for the user experience and established workflows.
- [Yimsta](https://github.com/azn106/Yimsta) — reference for backend services, data integrity and processing architecture.

Both source repositories remain independent; Yimzo is the new integrated product.
