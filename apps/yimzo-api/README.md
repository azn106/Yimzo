# Yimzo native Downtify API

This is a dedicated NestJS runtime for Yimzo. It must never import Yimsta
controllers, guards, domain packages, repositories, workers, configuration or
realtime gateways.

The API defaults to port `3101` and serves routes beneath `/api`. It is
independent of the protected Yimsta API on port `3001`.

## Database configuration

Set `YIMZO_DATABASE_URL` to a least-privilege PostgreSQL connection for the
Yimzo native schema. Set `YIMZO_DATABASE_SCHEMA` to the schema name if the
default `yimzo_native` is not suitable.

Database migrations are deliberately not run during API startup. Run the
dedicated Yimzo migration command with `YIMZO_MIGRATION_DATABASE_URL`, a
separate connection with the required DDL permissions:

```sh
YIMZO_MIGRATION_DATABASE_URL='postgres://...' pnpm --filter @yimzo/downtify-api db:migrate
```

The API checks that the latest migration is present before it starts. It does
not silently fall back to the legacy `DATABASE_URL`, and it does not migrate
or alter Yimsta's schema. Review each migration before applying it to a
persistent environment; migrations must be backed up and applied through the
normal deployment approval process.

## First administrator

Create the initial administrator only after migrations have been applied.
Provide `YIMZO_BOOTSTRAP_ADMIN_USERNAME` and
`YIMZO_BOOTSTRAP_ADMIN_PASSWORD` explicitly, then run:

```sh
pnpm --filter @yimzo/downtify-api auth:bootstrap-admin
```

The command refuses to create a bootstrap administrator if a user already
exists. There is no default password.

## Implemented API surface

The current native modules include health, session authentication, Finder,
global Search, Discover chart/state/recommendations, Deezer collections and
Spotify collections. Spotify collection matching uses exact artist + normalized
album-title equality before replacing a Spotify item with its Deezer equivalent.
Unmatched albums remain Spotify items; provider failures are reported through
the response's `partial` flag. Spotify search and album-match caches are
Yimzo-owned tables in the native schema.

This is an incremental implementation, not a declaration of full Downtify API
parity. Remaining endpoints, provider behaviour, persistence, workers, queue,
playback, realtime and frontend integration are tracked in the architecture
inventory and progress checkpoint.
