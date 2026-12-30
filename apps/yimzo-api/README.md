# Yimzo native Downtify API

This is a dedicated NestJS runtime for Yimzo. It must never import Yimsta
controllers, guards, domain packages, repositories, workers, configuration or
realtime gateways.

The initial health endpoint is `GET /api/health`. It proves the application
can start independently; it is not evidence of Downtify API parity or database
readiness. Feature modules are added only against the pinned Downtify contracts
and corresponding tests.

Runtime defaults to port `3101` so it cannot collide with the protected Yimsta
API on port `3001`.
