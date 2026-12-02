# Yimzo API

NestJS HTTP API and Socket.IO realtime gateway. PostgreSQL/Drizzle is the authoritative application data store.

The API is the only application boundary for client access to persistent data. The browser must not connect directly to PostgreSQL, Redis, worker queues or host media paths.
