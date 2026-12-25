# Yimzo Client API Boundary Audit

**Audit date:** 25 December 2026  
**Scope:** Yimzo React/TypeScript client, shared contracts, authentication and API request patterns.  
**Status:** Source-level audit complete; the base shared request client is implemented and covered by unit tests. Page migration and DTO reconciliation remain open.

## Findings

### 1. Authentication transport already exists

`apps/client/src/lib/auth.ts` installs a global fetch interceptor for API URLs and defaults API requests to `credentials: 'include'`. User authentication is based on the HttpOnly cookie; `getAuthToken()` returns `null` and `setAuthToken()` deliberately does not persist user JWTs in browser storage.

Guest karaoke requests are different: `getGuestToken(sessionId)` reads the existing `yimly_guest_<sessionId>` session-storage key, and room search can send that value as an explicit Bearer token. The legacy key name is still part of the Yimsta guest flow and must not be renamed as part of removing the Yimly UI.

The global interceptor is an authentication/credentials safeguard, not a complete API client. It does not standardise response parsing, DTO validation, error types, retries or endpoint contracts.

### 2. Shared Zod contracts are now available to the client

`packages/contracts` contains Zod request schemas and inferred TypeScript types for authentication, catalogue, pipelines, rooms, lyrics, outbox and realtime operations, plus selected response DTO schemas.

The client package now declares `@yimsta/contracts` as a workspace dependency. Catalogue DTOs are re-exported from the shared package; other response shapes are still declared inline in individual pages and need gradual migration.

The local duplicate catalogue interfaces have now been replaced with type re-exports from `@yimsta/contracts`. The shared `SongDtoSchema` was tightened to match `CatalogService.toSongDto()`, which always returns a numeric library ID, vocal availability, a known separation status, nullable separation error/timestamps and an attempts count.

The API service implementation was checked before tightening those fields. This avoids making the client stricter than the real response. Auth and room response DTOs have been checked against their controllers and domain return types. Pipeline response DTO schemas are implemented and covered by unit fixtures. The initial full CI run passed; final diff review is in progress.

### 3. Response-contract coverage is uneven

- Authentication responses already have shared `UserSummary` and `UserSessionDto` contracts. The auth service returns `UserSummary`; the sessions controller maps its records to the `UserSessionDto` shape.
- Karaoke room state already has shared `SessionStateDto`, `QueueItemDto` and playback pulse contracts. `SessionCoordinator` returns the shared `SessionStateDto` type.
- Catalogue `SongDto` now uses the shared type in the API and frontend. The client no longer keeps a second local interface; the shared schema now requires the fields that `CatalogService.toSongDto()` always supplies.
- Pipeline response schemas now cover resolver collection pages, download job/list/track records, queue items and state, missing tracks, retry/cancel actions, replacement jobs and separation responses. They are based on controller responses and repository record mappings; client pages still have local view models that will be migrated during their page phases.

### 4. Request helpers are duplicated by page

A shared base `apiRequest` / `apiJson` client now exists, but existing pages have not yet migrated. Current page patterns include:
- Local `getJson<T>` helpers in Discovery, Artist, Album, Songs and Playlists pages.
- A separate `requestJson<T>` helper in Queue.
- Direct `fetch` calls throughout Download, Settings, playback and replacement flows.
- Specialised fetcher injection in listening-history submission and external karaoke search.

Error handling differs by page. Some helpers parse `message` or `error` from JSON; others construct status-only errors; download import has its own detailed recovery and checkpoint errors.

### 5. Specialised operations must remain specialised

A shared client must not flatten these workflows into generic request behaviour:
- Download creation/import uses pagination, idempotency safeguards, checkpoints, cancellation and explicit recovery. Do not automatically retry mutations or create a second job after an ambiguous timeout.
- Karaoke room search and guest actions may require an explicit guest Bearer token and an `AbortSignal`.
- Listening-history submission is deliberately injectable and retryable after failure.
- Media/audio playback uses streaming responses, byte ranges, tickets or long-lived connections and should retain raw `Response` access where required.
- Socket.IO and realtime event contracts remain separate from ordinary JSON requests.

## Base client implemented

`apps/client/src/lib/api-client.ts` now provides:
- `apiRequest()` for raw `Response` access, including streaming/binary workflows.
- `apiJson<T>()` for JSON responses, optional runtime schema parsing and 204 handling.
- `ApiError` with status, code, details, request ID and original payload.
- Cookie credentials by default and explicit caller-supplied guest Authorization headers.
- No automatic retry behaviour.

The client workspace now depends on `@yimsta/contracts`, and unit tests exercise the shared request layer with the real `UserSummarySchema`. Existing pages have not yet been migrated; the global auth fetch interceptor remains in place during the gradual migration.

## Phase 1 implementation design

1. Keep the `@yimsta/contracts` workspace dependency and confirm package build order and lockfile consistency in CI.
2. Extend the base request layer only when real endpoint requirements demand it; it already provides raw `Response`, JSON parsing, structured `ApiError`, cookie credentials, caller headers and `AbortSignal` support.
3. Use shared contract types and Zod response schemas where they accurately describe the API. Resolve nullability and status mismatches before migrating each endpoint.
4. Keep download/import, streaming/media, guest-room and realtime operations on specialised paths where their semantics require it.
5. Migrate each page/subsystem to these contracts one at a time, with contract tests and regression tests; do not perform a risky global search-and-replace.

## Acceptance checks

- User API requests continue to use HttpOnly-cookie authentication.
- Yimsta guest session tokens and room workflows remain unchanged.
- Errors expose consistent status and message information without losing API-specific details.
- Abort signals and caller-provided headers work.
- Mutating operations are never automatically retried by the shared client.
- Streaming/media responses remain accessible as raw responses.
- Catalogue DTOs are shared; auth, pipeline and room contracts are checked against actual payloads. Pipeline response DTO schemas are implemented; migrating page consumers and adding runtime validation at endpoint boundaries remain follow-up work.
