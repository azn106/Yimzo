# Native Downtify API runtime isolation

Reference: Downtify `6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.

## Verified repository constraint

The existing `apps/api` package is not a neutral Yimzo API host. Its package identity is `@yimsta/api`; its entry point calls `createYimstaNestApp`; its dynamic `AppModule` registers Yimsta controllers and the karaoke Socket.IO gateway; and its runtime context imports Yimsta contracts, database, domain, and configuration packages. Its controller set includes Yimsta auth, catalog, discovery, lyrics, pipeline, platform, and rooms.

Therefore, adding Downtify controllers or changing its global guards, CORS, cookies, gateway, or application context in place would risk changing the protected Yimsta experience. This is not an acceptable shortcut.

## Required target

Create a separate native TypeScript/NestJS Downtify API application and runtime boundary. It must have its own:

- Nest application bootstrap, module graph, guards, auth/session semantics and error mapping;
- route controllers for all 39 Downtify backend route modules, including router-level prefixes and the Subsonic surface;
- domain services, provider adapters, repositories and DTO/response contracts;
- BullMQ workers and realtime event gateway where the reference has asynchronous or realtime behaviour;
- database schema/repositories and migrations, with an explicit data migration plan that preserves existing data and Yimsta tables;
- health/readiness checks and independently testable configuration.

The existing Yimsta API process must continue to own its current controllers and Socket.IO karaoke gateway. Do not import the new Downtify module into `AppModule.register()` or otherwise change Yimsta's runtime route table.

## Routing and deployment decision still required

Current Caddy configuration sends `/api/*` and `/socket.io/*` to the single `api:3001` service. Current Compose has one API service and shared PostgreSQL/Redis services. Before production wiring, the architecture must explicitly route the Yimzo host to the new Downtify API while keeping the Yimsta host on the existing API. This must be host-aware at the proxy layer or use separate internal services; do not use an application-mode flag that accidentally loads both product route sets into one process.

The existing hostnames and TLS termination remain unchanged. No production deployment or database migration is authorized by this implementation branch.

## Queue contract extracted

The pinned Downtify queue module defines:

- `GET /api/queue`: caller-visible jobs in source order; admins see all, other users see jobs for which they are a waiter; each row has sorted `user_ids`; `position` is 1-based among visible queued/downloading jobs and null for finished jobs.
- `GET /api/queue/state`: global pause/focus/state/active fields plus monitor pause, global pause capability and caller control permission.
- `GET /api/queue/missing`: merged still-missing songs and total.
- `DELETE /api/queue`: clear caller-visible jobs; running downloads finish.
- `DELETE /api/queue/completed`: remove caller-visible completed jobs and return removed count.
- `DELETE /api/queue/item?song_id=...`: remove one caller-visible job.
- `POST /api/queue/pause` and `POST /api/queue/resume`: admin queue controls; running downloads finish during pause and resume also turns off Focus.

The native TypeScript client and pure queue visibility/position policy are in `packages/downtify-contracts`. They are contracts and tested policy primitives, not a claim that the production queue repository or worker has already been implemented.

## Acceptance gates

1. All Yimzo API requests reach only the Downtify API runtime.
2. Yimsta API and karaoke routes, cookies, Socket.IO events, data and workers remain unchanged.
3. Downtify route parity tests cover request validation, auth classes, response schemas, error statuses, persistence, file/stream semantics, queue side effects and realtime events.
4. Migrations are reversible/recoverable and preserve data; no volume wipe, schema cascade or destructive reset.
5. CI includes Yimzo parity tests and Yimsta regression tests as separate suites.

## Two-application isolation rule

Yimzo and Yimsta are separate deployable applications. Yimzo gets a dedicated API service, Nest bootstrap/module graph, environment and secrets, auth/session implementation, workers, realtime gateway, data schema/repositories, Redis key namespace and media/data paths. Yimsta keeps its current services and behaviour. No shared product modules, app-mode switching, shared route table, cross-app repositories or cross-app worker queues are allowed. PostgreSQL and Redis may remain common infrastructure servers only when the apps use separately scoped databases/schemas, credentials and key namespaces. Caddy must route each hostname to its corresponding frontend and API service. The current single API service routing is therefore a deployment configuration to replace only after the separate Yimzo API is implemented and both apps have independent health checks.
