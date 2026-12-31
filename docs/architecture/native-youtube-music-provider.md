# Native YouTube Music search provider

The native Yimzo API uses `youtubei.js` for the four Downtify global Search
provider operations. The package is a maintained, MIT-licensed TypeScript/
JavaScript InnerTube client. It is used only in the Yimzo API runtime; it is
not shared with Yimsta.

The adapter keeps the Downtify HTTP contracts separate:
- `GET /api/songs/search` — YouTube Music song results (20)
- `GET /api/albums/search` — album results (25 by default, max 50)
- `GET /api/artists/search` — artist results (10)
- `GET /api/music-video/search` — music video results (20)

Finder remains a separate Deezer-powered discovery feature. The native search
adapter does not call the Finder service.

Search result parsing is isolated in `YouTubeMusicSearchService`, with unit
tests for mapping and empty queries. YouTube Music is an unofficial provider
surface and can change independently; provider failures are surfaced as HTTP
503 responses rather than being represented as successful empty results.
