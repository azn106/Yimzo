# Yimzo Audio Engine

Python service for FFmpeg and Demucs audio processing. GPU separation concurrency is limited to one active job. Cancellation must terminate the actual child process/process group and report an authoritative outcome to the API/worker.
