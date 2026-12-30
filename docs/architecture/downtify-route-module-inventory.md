# Downtify backend route-module inventory

Reference: `henriquesebastiao/downtify` at `6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.

## Verified source inventory

The pinned source tree contains **39 Python route modules** under
`downtify/web/routes/`. A source-level pass over their FastAPI router
decorators found **368 route registrations**. This is a handler inventory,
not a claim that 368 frontend API calls exist: some routes are mobile,
Subsonic, admin, provider callback, or external-client surfaces; router
prefixes can also be applied outside the decorator path.

| Route module | Decorator registrations |
|---|---:|
| accounts | 23 |
| acoustid | 2 |
| artists | 22 |
| aurral | 7 |
| auth | 21 |
| backups | 4 |
| covers | 3 |
| diagnostics | 1 |
| discover | 10 |
| doctor | 24 |
| doctor_ai | 6 |
| download_policy | 3 |
| downloads | 12 |
| files | 11 |
| library | 13 |
| library_tools | 21 |
| likes | 3 |
| listenbrainz | 5 |
| low_bitrate | 3 |
| maintenance | 5 |
| mobile | 24 |
| monitor | 22 |
| navidrome_ratings | 2 |
| notifications | 1 |
| playlists | 27 |
| podcasts | 11 |
| queue | 8 |
| search | 14 |
| settings | 13 |
| spotify_companion | 8 |
| stats | 4 |
| storage_quota | 5 |
| stream | 3 |
| subsonic | 1 |
| system | 3 |
| trash | 8 |
| wanted | 4 |
| youtube_upgrade | 7 |
| ytdlp | 4 |
| **Total** | **368** |

## Native implementation implications

- Every module must be classified as UI-facing, external-client, admin,
  provider callback, background-job control, or compatibility surface.
- For each registration, capture the effective mounted path, HTTP method(s),
  request DTO/query/path parameters, auth/role policy, response schema,
  error mapping, persistence effects, queue effects, file/stream behaviour,
  and realtime side effects.
- A decorator count alone is not an API parity test. The implementation
  matrix must trace each operation to a TypeScript controller/service and
  contract/integration test.
- The Subsonic module uses a catch-all route registration and must be audited
  for its method dispatch and protocol-specific semantics, not treated as
  one ordinary REST endpoint.
- Keep the pinned revision immutable during the rebuild. Any upstream update
  requires a deliberate reference-version change and a new inventory pass.

## Progress

The source-module inventory is complete. The first endpoint-contract passes
and queue contract are documented separately. Handler-by-handler schemas,
auth rules, side effects, persistence mappings, provider adapters, workers,
and realtime behaviour remain implementation work; this inventory does not
mark those items complete.
