# Yimzo native database boundary

## Decision

The native Downtify runtime must own its database client, migration history,
identity tables, Discover state and provider caches. It must not import
`@yimsta/db`, use Yimsta repositories, or query Yimsta-owned tables.

The existing PostgreSQL server may remain shared infrastructure, but Yimzo
must connect through an explicitly configured Yimzo database/schema boundary
and a separately scoped database role. A shared server is not permission to
share application data.

## Current verified state

- `apps/yimzo-api` is an independent NestJS application on port 3101.
- It now has an independent PostgreSQL client, a dedicated Nest database
  module and an explicit `YIMZO_DATABASE_URL` runtime connection. A separate
  `YIMZO_MIGRATION_DATABASE_URL` is required for schema changes so the runtime
  role need not have DDL privileges.
- Two additive migrations now create the Yimzo identity/session and Discover
  persistence foundation. The API refuses to start until the latest migration
  is present; migrations remain an explicit operator command, never startup work.
- The API database module is wired into the native Nest module graph. Docker
  deployment and dedicated database-role provisioning remain outstanding.
- Authentication/session services and durable user-facing Discover operations
  are not yet implemented; schema tables alone do not satisfy those features.
- `docker-compose.yml` currently defines the legacy `api:3001` service;
  it does not yet define a deployable `yimzo-api:3101` service.
- The legacy `packages/db` package is named `@yimsta/db` and contains
  Yimsta's schema and migration runner. The native API must not depend on it.
- Discover's remaining nine operations require user-scoped persistence or
  identity. They must not be implemented with process-local maps or anonymous
  shared state.

## Native Yimzo persistence scope

The first Yimzo migration set must create only Yimzo-owned objects:

1. A migration ledger with immutable migration checksums.
2. Yimzo users and revocable sessions, with normalized unique usernames,
   password hashes, role constraints and expiry indexes.
3. Per-user Discover listen aggregates and idempotent play-history records.
4. Per-user blocked artists with normalized artist keys.
5. Deezer related-artist cache keyed by normalized seed artist.
6. Spotify artist collection cache keyed by normalized artist.

Every user-owned row must have a foreign key to a Yimzo user and an index
supporting user-scoped access. Cache records must have explicit fetch/expiry
timestamps and must not contain account credentials.

## Migration and deployment safety

- Require a dedicated `YIMZO_DATABASE_URL`; never silently fall back to
  `DATABASE_URL` or Yimsta configuration.
- Use a dedicated database role with privileges limited to Yimzo's schema.
- Migrations must be additive and transactional where PostgreSQL permits.
- Use a Yimzo-specific advisory lock and migration ledger.
- Never rename, drop, truncate, or rewrite existing Yimsta tables.
- Do not auto-create a production database, grant privileges, or migrate
  production on API startup.
- The native API container and reverse-proxy route must be added only after
  its own health/readiness and migration workflow are tested.
- Keep the legacy Yimsta `api:3001`, web routes, database package, workers,
  realtime gateway and deployment behaviour unchanged.

## Acceptance checks

- Native API starts with its own database URL and fails closed when required
  persistence is unavailable.
- A Yimzo migration run changes only Yimzo-owned database objects.
- Migration reruns are idempotent and checksum drift is rejected.
- Yimzo sessions cannot authenticate against Yimsta and vice versa.
- Integration tests prove a user cannot read or mutate another user's
  Discover listens or blocked artists.
- Yimzo API imports contain no `@yimsta/*` package references.
- Deployment tests prove Yimzo traffic reaches the native service while
  Yimsta traffic continues to reach its existing service.
