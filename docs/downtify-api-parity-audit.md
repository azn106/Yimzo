# Downtify API parity audit — Yimzo

Audit baseline: Yimzo `main` at `45f19a2948ebfdacacd38c01a39c6746cd43c977`; reference: Downtify `main`.

## Scope and conclusion

Yimzo already has a substantial, independent NestJS API backed by PostgreSQL/Drizzle, Redis/BullMQ, shared media assets and a worker. It is not a route-count problem. The remaining work is feature parity at the contract, authorization, persistence, worker and test layers. Downtify should remain a reference implementation; Yimzo must not gain a runtime dependency on Downtify.

## Existing Yimzo coverage

- User setup, login/logout, password changes, session listing/revocation and admin user management.
- Local catalogue, artists/albums, metadata/artwork, stream tickets and audio streaming.
- Discovery/search, provider detail lookups, blocked artists, external library entries, match correction and collection download.
- Playlists, imported playlists, M3U export, covers, favourites and sharing.
- LRC/eLRC retrieval, editing, provider configuration and fetch.
- Download resolution/jobs/history/retry/cancel, queue pause/resume, replacement jobs and original/instrumental/vocal separation.
- Karaoke rooms, queue, playback commands, guest controllers and realtime events.
- Listen history/statistics, settings, YouTube cookies, fonts, health and OpenAPI.

## Confirmed gaps or incomplete parity

| Downtify capability | Yimzo baseline | Finding / closure |
| --- | --- | --- |
| Collaborative playlists | Share table already has `view`/`edit`, but API and repositories ignored `edit` | Confirmed implementation gap. This branch wires edit permission through API, PostgreSQL and memory repositories; only playlist item add/remove/reorder are delegated. Owner-only rename, delete, sharing and imported-playlist sync remain owner-only. |
| Artist/playlist monitoring and wanted releases | External library entries and collection download exist; no durable watch definitions, scheduler or monitor job lifecycle | Missing subsystem. Requires per-user watch tables, provider-specific identity, scheduled polling, idempotent matching, worker jobs, retries/progress and APIs. Do not fake this with repeated client polling. |
| Podcasts | No podcast show/episode/subscription persistence or RSS worker | Missing subsystem. Requires per-user subscriptions, RSS parsing/polling, episode retention, download jobs and playback-resume state. |
| Downtify mobile `/api/v1` contract | Existing web API, session auth, stream tickets and catalogue APIs | Not contract-compatible. Requires a separately versioned adapter, stable public track IDs, device/account authorization and signed audio URLs. Implement only against an agreed native-client contract; do not expose filesystem paths. |
| Subsonic/OpenSubsonic | No `/rest` compatibility router or app-password model | Missing optional interoperability surface. Requires protocol-specific auth, XML/JSON responses, browse/search/stream/scrobble and protocol conformance tests. |
| Storage quota | Admin disk usage exists; no per-user admission quota | Missing policy and enforcement, not just a stats route. Requires persisted limits and atomic admission checks before queue insertion. |
| Trash/recovery | Song visibility/soft-hide exists; no distinct trash lifecycle | Not equivalent to Downtify trash. Do not treat `is_hidden` as deletion; it is also used for visibility. A safe trash feature needs explicit deletion metadata and restore semantics. |
| Audio quality/loudness/low-bitrate replacement | Existing replacement pipeline and stream route | Partial. Need loudness analysis metadata, quality policy and explicit replacement eligibility/workflows. |
| Batch metadata edits | Single-song metadata edit and ID3 synchronization | Missing bulk contract. Needs per-item result semantics and bounded batch processing so one bad file does not corrupt the batch. |
| Integrations (ListenBrainz, Navidrome ratings, AcoustID, Spotify companion, Aurral) | No equivalent provider integration routes | Optional integrations; each needs credentials, privacy boundaries, retry policy and tests. |
| Backups, maintenance and diagnostics | Deployment backup/restore scripts and health endpoint exist | Operational parity is partial; a public API must not expose destructive restore/maintenance actions without explicit admin authorization and audit logging. |

## Recommended closure order

1. Complete core library collaboration and batch management contracts.
2. Build persistent artist/playlist monitoring and wanted-release processing on the existing worker and catalogue.
3. Add quality analysis/replacement policy using existing media assets and replacement jobs.
4. Add quota enforcement and explicit trash/recovery semantics.
5. Add podcasts if they are part of the Yimzo product scope.
6. Add mobile and Subsonic adapters only when their client/protocol contracts are required.
7. Add third-party integrations individually; they are not prerequisites for the shared Yimzo/Yimly/Yimsta catalogue.

## Safety invariants

- Keep `songs` and `media_assets` as the authoritative shared catalogue/media model; do not create a parallel `tracks` catalogue.
- Keep PostgreSQL authoritative in production; Redis/BullMQ remains the job transport.
- Preserve existing migrations, media files, download/separation pipelines and Yimly/Yimsta integration.
- No data reset, destructive migration, automatic production memory fallback, public internal API, or Downtify runtime dependency.
- Every new feature must have API contract, repository, worker (when applicable), PostgreSQL and in-memory tests, plus authorization and failure-path coverage.
