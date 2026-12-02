# Yimzo Client

The unified React/Vite client hosts three distinct experiences over the shared Yimzo Core API and Socket.IO gateway:

- **Yimly — Jukebox:** catalogue browsing, playlists, artwork and playback UI.
- **Yimsta — Karaoke:** Start Session, karaoke library, room host/guest controls, TV Stage and lyrics.
- **Yimzo — Management:** dashboard, library, pipelines and user-management screens.

## Integration rules

- Each hostname selects its configured app experience; all experiences use the same client build.
- Browser clients communicate with Core through the API and Socket.IO. They do not connect directly to PostgreSQL, Redis or the media filesystem.
- Authentication uses the shared server-managed cookie/session contract.
- Existing Yimly layouts, navigation, player, room, queue, lyrics and responsive behaviour are the preservation baseline. Intentional changes must be documented.

## Verification status

The client is integrated and its workspace build/type-check are covered by CI. Phase 3 is not accepted until browser-level interaction and visual audits are completed for desktop, mobile and TV Stage against a running stack. See [the project roadmap](../../docs/roadmap.md) for the current acceptance checklist.
