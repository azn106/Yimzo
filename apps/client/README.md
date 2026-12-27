# Yimzo Client

The unified React/Vite client hosts two active experiences over the shared Yimzo Core API and Socket.IO gateway:

- **Yimzo — Music Platform:** discovery, search, catalogue browsing, playlists, library, player, downloads, audio studio and management screens.
- **Yimsta — Karaoke:** Start Session, karaoke library, room host/guest controls, TV Stage and lyrics.

The former Yimly UI has been removed. Legacy Yimly hostnames and `?app=yimly` query aliases resolve to Yimzo for compatibility.

## Integration rules

- Each hostname selects its configured app experience; both experiences use the same client build.
- Browser clients communicate with Core through the API and Socket.IO. They do not connect directly to PostgreSQL, Redis or the media filesystem.
- Authentication uses the shared server-managed cookie/session contract.
- Yimsta layouts, navigation, player, room, queue, lyrics and responsive behaviour remain untouched unless explicitly approved.

## Verification status

The client is integrated and its workspace build/type-check are covered by CI. See [the project roadmap](../../docs/roadmap.md) for the current Downtify parity acceptance checklist.
