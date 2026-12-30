# Native Yimzo rebuild progress checkpoint

Reference source: Downtify 3.16.1, commit
`6bf6cf4f0fd2090b368431661c80d7fa64c5738b`.

## Application isolation foundations

- [x] Dedicated `apps/yimzo-api` NestJS process and module graph.
- [x] Dedicated `apps/yimzo-web` React/TypeScript/Vite application.
- [x] Separate workspace packages and package scripts.
- [x] Separate development API origin/port (Yimzo API defaults to 3101).
- [x] Yimzo web proxies its API calls to the Yimzo API origin.
- [x] Yimzo runtime does not import Yimsta app packages or modules.
- [ ] Production Docker services, Caddy host routing, secrets, database, worker,
  queues, and realtime isolation are not yet wired.
- [ ] Yimzo native web app is currently a shell scaffold, not a Downtify-parity
  UI. Placeholder views must be replaced by the pinned Downtify view behaviour.
- [ ] Yimzo API currently has only the initial health endpoint. No full Downtify
  business endpoint is claimed complete.

## Source inventory

- [x] 23 canonical routed views captured in
  `downtify-native-implementation-inventory.md`.
- [x] 39 backend route modules and 368 route registrations captured in
  `downtify-route-module-inventory.md`.
- [ ] Complete endpoint-by-endpoint request/response/auth/side-effect contracts.
- [ ] Implement native TypeScript services, persistence, providers, workers,
  streaming and realtime behaviour.

## Validation

GitHub Actions run `52750254349` completed with failure in the pre-existing
frontend browser smoke suite. The logs show 19 failures in legacy monitoring
UI assertions (including missing "Monitoring statistics period" and "New
releases only" controls). This is not a passing build and is not evidence that
the new Yimzo application is validated. The failures must be triaged as part of
replacing the legacy UI; do not weaken or delete those tests merely to get a
green run.

A subsequent workflow for the new web workspace was queued when this checkpoint
was written. Its final result must be recorded separately when available.

## Acceptance rule

Do not merge to main or claim Downtify parity until the native Yimzo application
implements all 23 canonical views and their required APIs, passes unit,
integration, browser, migration and deployment tests, and the protected Yimsta
application passes regression checks without modifications.
