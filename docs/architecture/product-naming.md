# Yimzo product and experience naming

Yimzo is the umbrella platform. It provides the shared identity, catalogue, PostgreSQL data model, media library, API, realtime services, processing workers, and deployment infrastructure.

The platform presents distinct user experiences:

- **Yimly** — the jukebox experience. Use the Yimly name and brand for browsing music, playlists, background music, and jukebox playback.
- **Yimsta** — the karaoke experience. Use the Yimsta name and brand for karaoke sessions, rooms, queueing, lyrics, TV Stage, and guest controllers.
- **Yimzo** — the overall platform name. Use it for platform-level administration, installation, infrastructure, and shared services where a single umbrella name is needed.

## Shared platform rules

- Yimly and Yimsta are experiences within one Yimzo platform, not separate installations or isolated products.
- Both experiences use the same authoritative catalogue, users, PostgreSQL database, media library, API, and supporting services.
- The browser clients communicate with the backend through the Yimzo API and Socket.IO. They do not connect directly to PostgreSQL, Redis, or the host filesystem.
- Preserve the established Yimly jukebox and Yimly Karaoke UI/UX where appropriate; apply the experience name and brand consistently without redesigning the workflows.
- Management and infrastructure are platform-level capabilities. Do not mislabel the jukebox experience as Yimzo or the karaoke experience as Yimly.

## Naming in code and deployment

Use explicit names in user-facing navigation, page titles, manifests, documentation, and service descriptions. Internal package, container, and service identifiers may use stable technical names, but should make the role clear (for example, jukebox and karaoke) and must not create duplicate databases or media stores.
