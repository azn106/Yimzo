# Yimzo Worker

BullMQ background processing for acquisition/download, metadata, media replacement, lyrics/artwork enrichment and other asynchronous jobs.

The worker must use PostgreSQL as the durable source of truth for job/entity state. Redis is coordination and queue infrastructure, not a replacement state machine.
