# Greenfield Downtify-to-Yimzo rebuild

## Decision

The Yimzo product UI and Yimzo product API are approved for replacement. Do not continue layering compatibility patches onto the legacy Yimzo implementation. Build a clean Downtify-equivalent application in native TypeScript/TSX and TypeScript/NestJS.

This branch starts from `main`, not the previous Search-parity branch. The previous partial branch remains separate and is not the implementation base for this rebuild.

## Product boundary

- Yimzo is the Downtify application, branded as Yimzo. Downtify is the only source of truth for pages, routes, controls, workflows, API contracts, errors, settings, providers and observable behaviour.
- Rebuild all UI pages and shared shell components. Replace old Yimzo product screens and workflows rather than preserving them for compatibility.
- Rebuild all API contracts used by the Downtify frontend. Implement the backend in TypeScript/NestJS, including provider adapters, persistence, file/media delivery, background jobs, realtime events, authentication/authorization and side effects.
- Do not import Downtify source code and do not run its Python/FastAPI backend as the Yimzo runtime.
- Do not add Yimzo-only karaoke, rooms, song separation, player, download or library behaviour unless it exists in the Downtify reference and is implemented to that reference contract.

## Protected boundary

Yimsta is a separate experience and must remain unchanged:
- Preserve Yimsta routes, screens, styles, components, karaoke workflows, realtime contracts and API behaviour.
- Preserve Yimsta's database tables, data, media and runtime dependencies.
- Shared infrastructure or code changes require an explicit dependency audit and Yimsta regression tests.

Preserve the operational platform: Docker Compose, Caddy, hostnames/TLS, PostgreSQL and Redis persistent volumes, CI, lockfiles, deployment scripts, worker/BullMQ boundaries and Socket.IO. Do not wipe volumes or reset production data.

## Database rule

A clean database schema and data-access redesign is permitted and expected if the current schema cannot correctly support the Downtify contract. Do not make incremental compatibility patches the target architecture. Design a coherent schema, repositories and migrations from the complete Downtify persistence requirements. Migrate existing data with tested, reversible or recoverable steps. Keep Yimsta data and schema compatibility intact. Never use destructive production resets, `DROP SCHEMA CASCADE`, or `TRUNCATE` as a migration strategy.

## Required rebuild sequence

1. Inventory the exact Downtify reference revision: all 24 views/routes, shared shell, components, settings, providers, frontend API calls, backend route handlers, worker jobs, realtime events and persisted entities.
2. Produce a traceable parity matrix linking each reference behaviour and API operation to its new TypeScript implementation and tests.
3. Define the clean Yimzo TypeScript architecture: frontend route tree and design system; API modules and DTOs; provider interfaces; domain services; persistence/repositories; worker contracts; realtime events.
4. Build the complete frontend and backend against those contracts. Remove legacy Yimzo-only UI/API modules only after confirming they are not used by Yimsta or shared infrastructure.
5. Build and test the database migration and data backfill. Test on disposable CI/test databases first; never run production migrations without explicit operational approval.
6. Run contract, unit, integration, browser/E2E, worker, migration, Yimsta regression and deployment tests.
7. Perform a final diff/dependency audit. Confirm complete Downtify coverage, no leftover Yimzo-only product behaviour, unchanged Yimsta behaviour, and no data/volume loss.
8. Merge to `main` only after all acceptance gates pass.

## Acceptance criteria

- Every Downtify route and view is implemented and navigable.
- Every UI-used API operation has a native TypeScript implementation with matching method, path, parameters, request/response shape, auth rules, errors and side effects.
- All provider integrations, media/file operations, worker jobs, realtime updates and persistence required by the UI are covered.
- No UI action is a mock, dead control or placeholder where Downtify has working behaviour.
- Loading, empty, error, permission and responsive states are covered.
- Yimsta regression suite passes and protected Yimsta files/behaviour are verified unchanged.
- Database migrations preserve existing user data and Yimsta data.
- Workspace build, typecheck, tests and deployment validation pass.

## Current status

This file records the approved rebuild direction; it is not a claim that implementation is complete. The greenfield branch was created from `main` as `feature/downtify-native-rebuild`. PR #90 on `feature/downtify-search-parity` remains separate and unmerged. No changes have been merged to `main`.
