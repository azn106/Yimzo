import { useState, useEffect, FormEvent } from 'react';
import { apiJson, apiRequest } from '../lib/api-client.js';
import {
  CreateDownloadJobResponseSchema,
  DownloadJobsResponseSchema,
  ResolvedCollectionPageResponseSchema,
  type DownloadJobsResponse,
  type ResolvedTrack as PipelineResolvedTrack,
} from '@yimsta/contracts';
import { Link, useOutletContext } from 'react-router-dom';
import {
  clearPlaylistImportCheckpoint,
  getUnresolvedPlaylistTrackPositions,
  loadPlaylistImportCheckpoint,
  savePlaylistImportCheckpoint,
  splitPlaylistTracks,
  type PlaylistImportCheckpoint,
  type PersistedPlaylistTrack,
} from '../lib/playlist-import.js';
import { 
  Download, Search, Sparkles, Music, Disc, RefreshCw, CheckCircle2, 
  XCircle, AlertCircle, Settings as SettingsIcon, Play, HardDrive, 
  ListMusic, Radio, ArrowRight, ShieldCheck, Check, Layers, Shield
} from 'lucide-react';

interface ResolvedTrack {
  title: string;
  artist: string;
  album: string;
  trackNumber?: number;
  totalTracks?: number;
  discNumber?: number;
  releaseYear?: number;
  releaseDate?: string;
  artworkUrl?: string;
  duration?: number;
  sourceUrl?: string;
  youtubeUrl?: string;
  spotifyUrl?: string;
  artists?: string[];
  albumArtist?: string;
  genre?: string;
  isrc?: string;
  spotifyId?: string;
  provenance?: string;
}

function fromPipelineTrack(track: PipelineResolvedTrack): ResolvedTrack {
  return {
    title: track.title,
    artist: track.artist,
    album: track.album ?? '',
    trackNumber: track.trackNumber ?? undefined,
    totalTracks: track.totalTracks ?? undefined,
    discNumber: track.discNumber ?? undefined,
    releaseYear: track.releaseYear ?? undefined,
    releaseDate: track.releaseDate ?? undefined,
    artworkUrl: track.artworkUrl ?? undefined,
    duration: track.duration,
    youtubeUrl: track.youtubeUrl,
    spotifyUrl: track.spotifyUrl,
    artists: track.artists,
    albumArtist: track.albumArtist ?? undefined,
    genre: track.genre ?? undefined,
    isrc: track.isrc ?? undefined,
    spotifyId: track.spotifyId ?? undefined,
    provenance: track.provenance ?? undefined,
  };
}

interface ResolvedResult {
  type: 'track' | 'album' | 'playlist' | 'search';
  sourceType?: 'spotify' | 'youtube';
  id?: string;
  spotifyId?: string;
  title?: string;
  artist?: string;
  artworkUrl?: string;
  query?: string;
  tracks: ResolvedTrack[];
  message?: string;
  hasMore?: boolean;
  nextOffset?: number;
  totalTracks?: number;
}

interface ActiveTrackJob {
  id: string;
  title: string;
  artist: string;
  album: string;
  trackNumber?: number;
  position?: number;
  songId?: number | null;
  duration?: number;
  spotifyUrl?: string | null;
  youtubeUrl?: string | null;
  artworkUrl?: string | null;
  status: 'queued' | 'searching' | 'downloading' | 'tagging' | 'completed' | 'failed' | 'cancelled';
  progress: number;
  error?: string;
}

interface ActiveJob {
  id: string;
  status: 'queued' | 'downloading' | 'completed' | 'failed' | 'cancelled';
  tracks: ActiveTrackJob[];
  libraryId: number;
  libraryPath: string;
  format: string;
  quality: string;
  completedCount: number;
  totalCount: number;
  errorMessage?: string | null;
  raw?: any;
}

function toPersistedPlaylistTrack(
  track: ResolvedTrack & { sourcePosition: number },
): PersistedPlaylistTrack {
  return {
    title: track.title,
    artist: track.artist,
    artists: track.artists,
    album: track.album || '',
    albumArtist: track.albumArtist,
    duration: track.duration,
    trackNumber: track.trackNumber,
    totalTracks: track.totalTracks,
    discNumber: track.discNumber,
    releaseYear: track.releaseYear,
    releaseDate: track.releaseDate,
    genre: track.genre,
    isrc: track.isrc,
    spotifyId: track.spotifyId,
    provenance: track.provenance,
    spotifyUrl: track.spotifyUrl,
    youtubeUrl: track.youtubeUrl,
    artworkUrl: track.artworkUrl,
    sourcePosition: track.sourcePosition,
  };
}

export default function DownloadMusic() {
  const { user } = useOutletContext<{ user: any }>() || {};
  const [inputVal, setInputVal] = useState('');
  const [resolving, setResolving] = useState(false);
  const [loadingMoreResults, setLoadingMoreResults] = useState(false);
  const [resolveError, setResolveError] = useState('');
  const [result, setResult] = useState<ResolvedResult | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(new Set());

  // Settings & Libraries
  const [libraries, setLibraries] = useState<any[]>([]);
  const [selectedLibraryId, setSelectedLibraryId] = useState<number | string>('');

  // Active Job state
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<ActiveJob | null>(null);
  const [startingDownload, setStartingDownload] = useState(false);
  const [playlistImportStatus, setPlaylistImportStatus] = useState<string | null>(null);
  const [playlistImportErrors, setPlaylistImportErrors] = useState<string[]>([]);
  const [pendingPlaylistImport, setPendingPlaylistImport] = useState<PlaylistImportCheckpoint | null>(null);
  const [playlistCheckpointWarning, setPlaylistCheckpointWarning] = useState<string | null>(null);

  // Fetch libraries & default settings on mount
  useEffect(() => {
    if (user?.role === 'admin') {
      fetchLibraries();
    }
  }, [user]);

  useEffect(() => {
    const checkpoint = loadPlaylistImportCheckpoint();
    if (checkpoint) {
      setPendingPlaylistImport(checkpoint);
      const remaining = Math.max(0, checkpoint.tracks.length - checkpoint.nextBatchOffset);
      setPlaylistImportStatus(
        `An interrupted import of "${checkpoint.title}" can be resumed (${remaining} track(s) remain).`,
      );
    }
  }, []);

  // Poll active job status if present
  useEffect(() => {
    if (!activeJobId) return;

    const interval = setInterval(async () => {
      try {
        const data = await fetchDownloadJob(activeJobId);
        if (data) {
          setActiveJob(data);
          if (data.status === 'completed' || data.status === 'failed' || data.status === 'cancelled') {
            clearInterval(interval);
          }
        }
      } catch (e) {
        console.error('Failed to poll job status', e);
      }
    }, 1500);

    return () => clearInterval(interval);
  }, [activeJobId]);

  const fetchLibraries = async () => {
    try {
      const payload = await apiJson<{ libraries: Array<{ id: number; path?: string }> }>('/api/libraries');
      const libs = Array.isArray(payload?.libraries) ? payload.libraries : [];
      setLibraries(libs);
      if (libs.length > 0 && !selectedLibraryId) setSelectedLibraryId(libs[0].id);
    } catch (error) {
      console.error('Error fetching libraries', error);
    }
  };

  const fetchDownloadJob = async (jobId: string): Promise<ActiveJob | null> => {
    const payload = await apiJson<DownloadJobsResponse>('/api/downloader/jobs', {}, DownloadJobsResponseSchema);
    const entry = payload.jobs.find((job) => job.id === jobId);
    if (!entry) return null;
    const rawJob = entry.job;
    const status: ActiveJob['status'] =
      entry.status === 'completed' || entry.status === 'ready' ? 'completed' :
      entry.status === 'processing' || entry.status === 'cancelling' ? 'downloading' : entry.status;
    const tracks: ActiveTrackJob[] = entry.tracks.map((track) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album ?? '',
      trackNumber: track.position,
      position: track.position,
      songId: track.songId,
      duration: track.duration,
      spotifyUrl: track.spotifyUrl,
      youtubeUrl: track.youtubeUrl,
      artworkUrl: track.artworkUrl,
      status: track.status === 'ready' ? 'completed' :
        track.status === 'processing' || track.status === 'cancelling' || track.status === 'downloading'
          ? 'downloading' : track.status,
      progress: track.status === 'ready' ? 100 : Number(track.progress) || 0,
      error: track.error || undefined,
    }));
    return {
      id: entry.id,
      status,
      tracks,
      libraryId: rawJob.libraryId || Number(selectedLibraryId) || 0,
      libraryPath: libraries.find((library) => library.id === rawJob.libraryId)?.path || '',
      format: 'flac',
      quality: '320k',
      completedCount: rawJob.completedTracks || tracks.filter((track) => track.status === 'completed').length,
      totalCount: rawJob.totalTracks || tracks.length,
      errorMessage: entry.errorMessage || rawJob.error || null,
      raw: entry,
    };
  };

  const handleResolve = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    if (!inputVal.trim()) return;

    setResolving(true);
    setResolveError('');
    setResult(null);

    try {
      const query = inputVal.trim();
      const pageSize = 50;
      const resolvedPage = await apiJson('/api/downloader/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, limit: pageSize, offset: 0 }),
      }, ResolvedCollectionPageResponseSchema);
      let data = { ...resolvedPage, tracks: resolvedPage.tracks.map(fromPipelineTrack) };

      // Collections are imports, not search results. Resolve every page before
      // presenting them so Select All genuinely means all tracks.
      if (data.type === 'playlist' || data.type === 'album') {
        const allTracks: ResolvedTrack[] = Array.isArray(data.tracks) ? [...data.tracks] : [];
        let nextOffset = Number(data.nextOffset) || allTracks.length;
        let pages = 1;
        while (data.hasMore) {
          if (pages >= 200 || allTracks.length >= 10000) {
            throw new Error('This collection exceeds the safe limit of 10,000 tracks. No partial import was started.');
          }
          const requestedOffset = nextOffset;
          const pageResponse = await apiJson('/api/downloader/resolve', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query, limit: pageSize, offset: requestedOffset }),
          }, ResolvedCollectionPageResponseSchema);
          const pageData = { ...pageResponse, tracks: pageResponse.tracks.map(fromPipelineTrack) };
          if (pageData.type !== data.type || pageData.id !== data.id) {
            throw new Error('Collection identity changed while loading pages; refusing a partial import.');
          }
          const pageTracks: ResolvedTrack[] = Array.isArray(pageData.tracks) ? pageData.tracks : [];
          if (pageTracks.length === 0 && pageData.hasMore) {
            throw new Error('Collection pagination stopped before all tracks were returned.');
          }
          const reportedNextOffset = Number(pageData.nextOffset);
          if (pageData.hasMore && Number.isSafeInteger(reportedNextOffset) &&
              reportedNextOffset !== requestedOffset + pageTracks.length) {
            throw new Error('Collection pagination returned a non-contiguous page; refusing to skip or duplicate playlist tracks.');
          }
          allTracks.push(...pageTracks);
          nextOffset = Number.isSafeInteger(reportedNextOffset) && reportedNextOffset > requestedOffset
            ? reportedNextOffset
            : requestedOffset + pageTracks.length;
          data = { ...data, ...pageData, tracks: allTracks };
          pages += 1;
        }
        data = { ...data, tracks: allTracks, hasMore: false, nextOffset: allTracks.length };
      }

      setResult({ ...data, type: data.type || 'search', query, title: data.title || query });
      if (data.tracks && data.tracks.length > 0) {
        // Select every resolved playlist track by default.
        const indices = new Set<number>(data.tracks.map((_: any, i: number) => i));
        setSelectedIndices(indices);
      }
    } catch (err: any) {
      console.error('Resolve error:', err);
      setResolveError(err.message || 'Failed to resolve input. Please check the URL or search term.');
    } finally {
      setResolving(false);
    }
  };

  const handleLoadMoreResults = async () => {
    if (!result || result.type !== 'search' || !result.hasMore || loadingMoreResults) return;

    setLoadingMoreResults(true);
    setResolveError('');
    try {
      const pageResponse = await apiJson('/api/downloader/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: result.query || inputVal.trim(), limit: 10, offset: result.nextOffset ?? result.tracks.length }),
      }, ResolvedCollectionPageResponseSchema);
      const data = { ...pageResponse, tracks: pageResponse.tracks.map(fromPipelineTrack) };

      const existingKeys = new Set(result.tracks.map((track) => `${track.title.trim().toLowerCase()}|${track.artist.trim().toLowerCase()}`));
      const newTracks: ResolvedTrack[] = (Array.isArray(data.tracks) ? data.tracks : []).filter((track: ResolvedTrack) => {
        const key = `${(track.title || '').trim().toLowerCase()}|${(track.artist || '').trim().toLowerCase()}`;
        if (existingKeys.has(key)) return false;
        existingKeys.add(key);
        return true;
      });

      setSelectedIndices((previous) => {
        const next = new Set(previous);
        newTracks.forEach((_, index) => next.add(result.tracks.length + index));
        return next;
      });
      setResult((previous) => previous ? {
        ...previous,
        tracks: [...previous.tracks, ...newTracks],
        hasMore: Boolean(data.hasMore),
        nextOffset: typeof data.nextOffset === 'number' ? data.nextOffset : (previous.nextOffset ?? previous.tracks.length) + 20,
      } : previous);
    } catch (err: any) {
      setResolveError(err.message || 'Failed to load more search results');
    } finally {
      setLoadingMoreResults(false);
    }
  };

  const toggleSelectAll = () => {
    if (!result || !result.tracks) return;
    if (selectedIndices.size === result.tracks.length) {
      setSelectedIndices(new Set());
    } else {
      setSelectedIndices(new Set(result.tracks.map((_, i) => i)));
    }
  };

  const toggleSelectIndex = (idx: number) => {
    const next = new Set(selectedIndices);
    if (next.has(idx)) {
      next.delete(idx);
    } else {
      next.add(idx);
    }
    setSelectedIndices(next);
  };

  const handleStartDownload = async (resumeCheckpoint?: PlaylistImportCheckpoint) => {
    const activeResult: ResolvedResult | null = resumeCheckpoint
      ? {
          type: 'playlist',
          sourceType: resumeCheckpoint.sourceType,
          id: resumeCheckpoint.sourceId,
          title: resumeCheckpoint.title,
          artworkUrl: resumeCheckpoint.artworkUrl || undefined,
          query: resumeCheckpoint.query,
          tracks: resumeCheckpoint.tracks as ResolvedTrack[],
        }
      : result;
    if (!activeResult || (!resumeCheckpoint && selectedIndices.size === 0)) return;
    if (!resumeCheckpoint && pendingPlaylistImport) {
      setPlaylistImportStatus('Resume or discard the interrupted playlist import before starting another one.');
      return;
    }

    const chosenTracks = resumeCheckpoint
      ? resumeCheckpoint.tracks as (ResolvedTrack & { sourcePosition: number })[]
      : Array.from(selectedIndices)
          .sort((a, b) => a - b)
          .map((idx) => ({ ...activeResult.tracks[idx], sourcePosition: idx }))
          .filter((track) => Boolean(track.title));
    if (chosenTracks.length === 0) return;

    setStartingDownload(true);
    setPlaylistImportStatus(resumeCheckpoint ? `Resuming "${resumeCheckpoint.title}"...` : null);
    setPlaylistImportErrors(
      resumeCheckpoint && !(resumeCheckpoint.retryingFailedTracks && resumeCheckpoint.nextBatchOffset === 0 && !resumeCheckpoint.activeJobId)
        ? [...resumeCheckpoint.failures]
        : [],
    );
    setPlaylistCheckpointWarning(null);

    const batchSize = 20;
    const retryingFailedTracks = Boolean(resumeCheckpoint?.retryingFailedTracks);
    const isFreshRetry = Boolean(
      retryingFailedTracks &&
      resumeCheckpoint?.nextBatchOffset === 0 &&
      !resumeCheckpoint.activeJobId,
    );
    const failures: string[] = resumeCheckpoint
      ? (isFreshRetry ? [] : [...resumeCheckpoint.failures])
      : [];
    const failedTrackEntries = new Map<number, PersistedPlaylistTrack>(
      (isFreshRetry ? [] : (resumeCheckpoint?.failedTracks ?? []))
        .map((track) => [track.sourcePosition, track]),
    );
    let playlistId: number | null = resumeCheckpoint?.playlistId ?? null;
    let completedSongs = resumeCheckpoint?.completedSongs ?? 0;
    let lastJobCreatedAt = resumeCheckpoint?.lastJobCreatedAt ?? 0;
    let checkpoint: PlaylistImportCheckpoint | null = resumeCheckpoint ? { ...resumeCheckpoint } : null;
    const libraryId = resumeCheckpoint?.libraryId ?? (Number(selectedLibraryId) || libraries[0]?.id || 1);

    const persistCheckpoint = (next: PlaylistImportCheckpoint) => {
      checkpoint = next;
      if (savePlaylistImportCheckpoint(next)) {
        setPendingPlaylistImport(next);
      } else {
        setPendingPlaylistImport(null);
        setPlaylistCheckpointWarning(
          'Browser storage could not save the import checkpoint. Keep this page open until the playlist finishes.',
        );
      }
    };

    if (isFreshRetry && checkpoint) {
      persistCheckpoint({ ...checkpoint, failures: [], failedTracks: [] });
    }

    const createJob = async (tracks: ResolvedTrack[]) => {
      const payload = await apiJson('/api/downloader/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          urlOrQuery: activeResult.query || inputVal.trim(),
          libraryId,
          tracks: tracks.map((track) => ({
            title: track.title,
            artist: track.artist,
            artists: track.artists,
            album: track.album || undefined,
            albumArtist: track.albumArtist ?? undefined,
            duration: Number.isFinite(Number(track.duration)) ? Math.max(0, Math.round(Number(track.duration))) : undefined,
            trackNumber: track.trackNumber ?? undefined,
            totalTracks: track.totalTracks ?? undefined,
            discNumber: track.discNumber ?? undefined,
            releaseYear: track.releaseYear ?? undefined,
            releaseDate: track.releaseDate ?? undefined,
            genre: track.genre ?? undefined,
            isrc: track.isrc ?? undefined,
            spotifyId: track.spotifyId ?? undefined,
            provenance: track.provenance ?? undefined,
            spotifyUrl: track.spotifyUrl,
            youtubeUrl: track.youtubeUrl,
            artworkUrl: track.artworkUrl || undefined,
          })),
        }),
      }, CreateDownloadJobResponseSchema);
      return payload.job.id;
    };

    const waitForJob = async (jobId: string, batchNumber: number): Promise<ActiveJob> => {
      const startedAt = Date.now();
      let missingPolls = 0;
      while (Date.now() - startedAt < 3 * 60 * 60 * 1000) {
        const latest = await fetchDownloadJob(jobId);
        if (latest) {
          missingPolls = 0;
          setActiveJobId(jobId);
          setActiveJob(latest);
          const terminal = ['completed', 'failed', 'cancelled'].includes(latest.status)
            || (latest.tracks.length > 0 && latest.tracks.every((track) =>
              ['completed', 'failed', 'cancelled'].includes(track.status),
            ));
          if (terminal) return latest;
        } else {
          missingPolls += 1;
          if (missingPolls >= 20) {
            // Keep the original job ID in the checkpoint. Clearing it here
            // would make Resume create a second job for a batch that may still
            // exist or be processing but is temporarily absent from the list.
            throw new Error('The saved batch job could not be found. Its job ID and batch checkpoint were kept; resume will check the same job again rather than create a duplicate.');
          }
        }
        setPlaylistImportStatus(
          activeResult.type === 'playlist'
            ? `Downloading batch ${batchNumber} of ${Math.ceil(chosenTracks.length / batchSize)} — ${completedSongs} songs added to Yimzo playlist`
            : `Downloading batch ${batchNumber} of ${Math.ceil(chosenTracks.length / batchSize)}`,
        );
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
      throw new Error(`Download batch ${batchNumber} timed out while waiting for worker completion`);
    };

    try {
      if (activeResult.type === 'playlist') {
        if (playlistId === null) {
          const sourceType = activeResult.sourceType;
          const sourceId = activeResult.id;
          if (!sourceType || !sourceId) {
            throw new Error('The resolved playlist is missing its provider identity; refusing to create a duplicate or incorrectly named playlist.');
          }
          const importPayload = await apiJson<{ playlist?: { id: number }; artworkWarning?: string | null }>('/api/playlists/import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sourceType,
              sourceId,
              name: activeResult.title || 'Imported Playlist',
              artworkUrl: activeResult.artworkUrl || null,
            }),
          });
          if (!importPayload.playlist?.id) throw new Error('Could not create or reuse the Yimzo playlist');
          playlistId = Number(importPayload.playlist.id);
          setPlaylistImportStatus(
            importPayload.artworkWarning
              ? `Yimzo playlist created, but its cover could not be saved: ${importPayload.artworkWarning}`
              : `Yimzo playlist ready: ${activeResult.title || 'Imported Playlist'}`,
          );

          const checkpointTracks = chosenTracks.map(toPersistedPlaylistTrack);
          persistCheckpoint({
            version: 1,
            playlistId,
            sourceType,
            sourceId,
            title: activeResult.title || 'Imported Playlist',
            artworkUrl: activeResult.artworkUrl || null,
            query: activeResult.query || inputVal.trim(),
            libraryId,
            tracks: checkpointTracks,
            failedTracks: [],
            retryingFailedTracks: false,
            nextBatchOffset: 0,
            activeJobId: null,
            activeBatchOffset: null,
            completedSongs: 0,
            lastJobCreatedAt: 0,
            failures: [],
          });
        } else {
          setPlaylistImportStatus(`Resuming playlist "${activeResult.title}" from its saved batch checkpoint.`);
        }
      }

      const batches = splitPlaylistTracks(chosenTracks, batchSize);
      const startOffset = checkpoint?.nextBatchOffset ?? 0;
      for (const { offset, batchNumber, tracks: batch } of batches.filter((item) => item.offset >= startOffset)) {
        let jobId: string | null = null;
        if (checkpoint?.activeJobId) {
          if (checkpoint.activeBatchOffset !== offset) {
            throw new Error('The saved playlist batch checkpoint does not match the next batch. No duplicate job was started.');
          }
          jobId = checkpoint.activeJobId;
        } else {
          if (lastJobCreatedAt > 0) {
            const waitMs = Math.max(0, 6100 - (Date.now() - lastJobCreatedAt));
            if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
          }
          jobId = await createJob(batch);
          lastJobCreatedAt = Date.now();
          if (checkpoint) {
            persistCheckpoint({
              ...checkpoint,
              activeJobId: jobId,
              activeBatchOffset: offset,
              lastJobCreatedAt,
            });
          }
        }

        setActiveJobId(jobId);
        const finished = await waitForJob(jobId, batchNumber);
        if (finished.status === 'cancelled') {
          if (checkpoint) {
            persistCheckpoint({
              ...checkpoint,
              activeJobId: null,
              activeBatchOffset: null,
            });
          }
          throw new Error(`Batch ${batchNumber} was cancelled; remaining batches were not started. Resume will retry this batch.`);
        }

        const unresolvedPositions = new Set(getUnresolvedPlaylistTrackPositions(
          batch.length,
          finished.tracks.map((track: any) => track.position),
        ));
        const successful = finished.tracks
          .filter((track: any) =>
            track.status === 'completed' &&
            Number(track.songId) > 0 &&
            typeof track.position === 'number' &&
            Number.isSafeInteger(track.position) &&
            track.position >= 0 &&
            track.position < batch.length &&
            !unresolvedPositions.has(Number(track.position)),
          )
          .sort((a: any, b: any) => Number(a.position ?? 0) - Number(b.position ?? 0));
        if (playlistId !== null && successful.length > 0) {
          const items = successful.map((track: any) => {
            const batchTrack = batch[Number(track.position)] as ResolvedTrack & { sourcePosition: number };
            return {
              songId: Number(track.songId),
              sourcePosition: Number(batchTrack?.sourcePosition ?? offset + Number(track.position)),
            };
          });
          await apiJson<{ ok: boolean; importedOccurrences: number }>(`/api/playlists/${playlistId}/imported-songs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items }),
          });
          completedSongs += items.length;
        }

        for (const missingPosition of unresolvedPositions) {
          const missingTrack = batch[missingPosition] as ResolvedTrack & { sourcePosition: number };
          const failure = `${missingTrack.title} — ${missingTrack.artist}: Worker did not return exactly one result for this playlist position`;
          if (!failures.includes(failure)) failures.push(failure);
          failedTrackEntries.set(missingTrack.sourcePosition, toPersistedPlaylistTrack(missingTrack));
        }

        for (const track of finished.tracks) {
          const hasLinkedSong = track.status === 'completed' && Number((track as any).songId) > 0;
          const failure = track.status === 'failed'
            ? `${track.title} — ${track.artist}: ${track.error || 'Download failed'}`
            : track.status !== 'completed'
              ? `${track.title} — ${track.artist}: Batch ended before this track completed (${track.status})`
              : !hasLinkedSong
                ? `${track.title} — ${track.artist}: Download completed but no song record was linked`
                : null;
          if (failure) {
            if (!failures.includes(failure)) failures.push(failure);
            const failedPosition = (track as any).position;
            const failedTrack = typeof failedPosition === 'number' && Number.isSafeInteger(failedPosition)
              ? batch[failedPosition]
              : undefined;
            if (failedTrack) {
              failedTrackEntries.set(
                failedTrack.sourcePosition,
                toPersistedPlaylistTrack(failedTrack),
              );
            }
          }
        }
        setPlaylistImportErrors([...failures]);

        if (checkpoint) {
          persistCheckpoint({
            ...checkpoint,
            nextBatchOffset: offset + batch.length,
            activeJobId: null,
            activeBatchOffset: null,
            completedSongs,
            lastJobCreatedAt,
            failures: [...failures],
            failedTracks: [...failedTrackEntries.values()],
            retryingFailedTracks,
          });
        }
      }

      if (activeResult.type === 'playlist') {
        const remainingFailedTracks = [...failedTrackEntries.values()];
        if (checkpoint && remainingFailedTracks.length > 0) {
          persistCheckpoint({
            ...checkpoint,
            tracks: remainingFailedTracks,
            failedTracks: [],
            retryingFailedTracks: true,
            nextBatchOffset: 0,
            activeJobId: null,
            activeBatchOffset: null,
            failures: [...failures],
          });
          setPlaylistImportStatus(
            `Finished with ${remainingFailedTracks.length} failed track(s); ${completedSongs} successful songs linked. Use Retry Failed Tracks to try the remaining songs again.`,
          );
        } else {
          setPlaylistImportStatus(
            failures.length === 0
              ? `Finished: all selected tracks processed; ${completedSongs} songs linked to the Yimzo playlist.`
              : `Finished with ${failures.length} failed track(s); ${completedSongs} successful songs linked to the Yimzo playlist.`,
          );
          clearPlaylistImportCheckpoint();
          setPendingPlaylistImport(null);
        }
      } else if (failures.length > 0) {
        setPlaylistImportStatus(`Finished with ${failures.length} failed track(s).`);
      }
    } catch (err: any) {
      console.error('Download/import error:', err);
      setPlaylistImportStatus(err.message || 'Download/import stopped before completion.');
      alert(err.message || 'Error starting download.');
    } finally {
      setStartingDownload(false);
    }
  };

  const handleCancelJob = async () => {
    if (!activeJobId) return;
    try {
      await apiRequest(`/api/downloader/jobs/${encodeURIComponent(activeJobId)}`, { method: 'DELETE' });
    } catch (e) {
      console.error('Cancel error', e);
    }
  };

  const handleRetryFailed = async () => {
    if (!activeJobId) return;
    try {
      const latest = await fetchDownloadJob(activeJobId);
      const failedTracks = latest?.tracks.filter((track: any) => track.status === 'failed') || [];
      if (failedTracks.length === 0) return;
      const payload = await apiJson('/api/downloader/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          libraryId: latest.libraryId,
          urlOrQuery: latest.raw?.query || inputVal.trim(),
          tracks: failedTracks.map((track: any) => ({
            title: track.title,
            artist: track.artist,
            album: track.album || undefined,
            duration: track.duration,
            spotifyUrl: track.spotifyUrl || undefined,
            youtubeUrl: track.youtubeUrl || undefined,
            artworkUrl: track.artworkUrl || undefined,
          })),
        }),
      }, CreateDownloadJobResponseSchema);
      const nextJobId = payload.job.id;
      setActiveJobId(nextJobId);
      const nextJob = await fetchDownloadJob(nextJobId);
      if (nextJob) setActiveJob(nextJob);
    } catch (e) {
      console.error('Retry error', e);
    }
  };

  if (user?.role !== 'admin') {
    return (
      <div className="p-10 flex flex-col items-center justify-center min-h-[50vh] text-center">
        <Shield className="w-12 h-12 text-rose-500 mb-3" />
        <h2 className="text-xl font-bold text-white mb-1">Access Restricted</h2>
        <p className="text-sm text-zinc-400">Only system administrators can access the music downloader and server import tools.</p>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-10 max-w-6xl mx-auto space-y-8 font-sans select-none">
      {/* Page Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-white/5 pb-6">
        <div>
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#F472B6]/15 border border-[#F472B6]/30 text-[#F472B6] text-xs font-semibold uppercase tracking-wider mb-2">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Integrated Music Downloader</span>
          </div>
          <h1 className="text-3xl md:text-4xl font-black text-white tracking-tight">Download Music</h1>
          <p className="text-xs md:text-sm text-zinc-400 mt-1">
            Search or paste Spotify, YouTube, or YouTube Music URLs to download songs directly into your Yimly library.
          </p>
        </div>

        <Link
          to="/settings"
          className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white text-xs font-semibold rounded-xl border border-white/10 transition-colors flex items-center gap-2 shrink-0 self-start md:self-auto"
        >
          <SettingsIcon className="w-4 h-4 text-[#F472B6]" />
          <span>Downloader Settings</span>
        </Link>
      </div>

      {pendingPlaylistImport && (
        <div className="p-4 bg-amber-950/30 border border-amber-500/30 rounded-2xl flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-bold text-amber-200">Interrupted playlist import</p>
            <p className="text-xs text-amber-100/80 mt-1">
              "{pendingPlaylistImport.title}" — {pendingPlaylistImport.retryingFailedTracks
                ? `${pendingPlaylistImport.tracks.length} failed track(s) are ready to retry in their original playlist positions.`
                : `${Math.max(0, pendingPlaylistImport.tracks.length - pendingPlaylistImport.nextBatchOffset)} track(s) remain. The saved batch job will be checked before another batch is created.`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleStartDownload(pendingPlaylistImport)}
              disabled={startingDownload}
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-black text-xs font-bold rounded-xl disabled:opacity-50"
            >
              {startingDownload ? 'Resuming...' : pendingPlaylistImport.retryingFailedTracks ? 'Retry Failed Tracks' : 'Resume Import'}
            </button>
            <button
              type="button"
              onClick={() => {
                clearPlaylistImportCheckpoint();
                setPendingPlaylistImport(null);
                setPlaylistCheckpointWarning(null);
                setPlaylistImportStatus('Resume data discarded. Any already queued batch will continue, but remaining batches will not start.');
              }}
              disabled={startingDownload}
              className="px-3 py-2 bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-semibold rounded-xl border border-white/10 disabled:opacity-50"
            >
              Discard
            </button>
          </div>
        </div>
      )}
      {playlistCheckpointWarning && (
        <div className="p-3 bg-amber-950/30 border border-amber-500/30 rounded-xl text-amber-200 text-xs">
          {playlistCheckpointWarning}
        </div>
      )}

      {/* Input / Search Bar Card */}
      <div className="bg-[#141622] border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl space-y-4">
        <form onSubmit={handleResolve} className="space-y-4">
          <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider">
            Spotify / YouTube URL or Song Search
          </label>

          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-5 h-5 text-zinc-500 absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={inputVal}
                onChange={(e) => setInputVal(e.target.value)}
                placeholder="Paste Spotify track/album/playlist URL, YouTube URL, or type song name..."
                className="w-full bg-[#08090E] border border-white/10 focus:border-[#F472B6] focus:ring-1 focus:ring-[#F472B6] rounded-2xl pl-12 pr-4 py-3.5 text-sm text-white placeholder-zinc-600 focus:outline-none transition-all font-mono"
              />
            </div>

            <button
              type="submit"
              disabled={resolving || !inputVal.trim()}
              className="px-6 py-3.5 bg-[#F472B6] hover:bg-[#DB2777] text-white text-sm font-bold rounded-2xl transition-all shadow-lg shadow-[#F472B6]/25 flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
            >
              {resolving ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Fetching Metadata...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Fetch Music</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Quick Example Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/5">
          <span className="text-[11px] font-semibold text-zinc-500 uppercase tracking-wider mr-1">Supported:</span>
          <button
            type="button"
            onClick={() => setInputVal('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT')}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white text-xs border border-white/5 transition-colors font-mono"
          >
            Spotify Track
          </button>
          <button
            type="button"
            onClick={() => setInputVal('https://www.youtube.com/watch?v=dQw4w9WgXcQ')}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white text-xs border border-white/5 transition-colors font-mono"
          >
            YouTube Video
          </button>
          <button
            type="button"
            onClick={() => setInputVal('Ed Sheeran Shape of You')}
            className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 text-zinc-400 hover:text-white text-xs border border-white/5 transition-colors"
          >
            Direct Search
          </button>
        </div>

        {/* Error message if resolve failed */}
        {resolveError && (
          <div className="p-4 bg-red-950/60 border border-red-500/30 rounded-2xl text-red-300 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{resolveError}</span>
          </div>
        )}
      </div>

      {/* Resolved Results & Track List */}
      {result && (
        <div className="bg-[#141622] border border-white/10 rounded-3xl p-6 md:p-8 shadow-2xl space-y-6 animate-in fade-in zoom-in-98 duration-200">
          {/* Collection / Metadata Banner */}
          <div className="flex items-start gap-4 p-4 bg-[#0A0B10] border border-white/5 rounded-2xl">
            <div className="w-20 h-20 md:w-24 md:h-24 rounded-xl bg-[#1C1E2D] border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
              {result.artworkUrl ? (
                <img src={result.artworkUrl} alt={result.title || 'Cover'} className="w-full h-full object-cover" />
              ) : (
                <Disc className="w-10 h-10 text-[#F472B6]" />
              )}
            </div>

            <div className="flex-1 min-w-0">
              <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-[#F472B6]/20 text-[#F472B6] border border-[#F472B6]/30 inline-block mb-1.5">
                {result.type}
              </span>
              <h2 className="text-xl font-bold text-white truncate">{result.title || result.query || 'Music Result'}</h2>
              {result.artist && <p className="text-xs text-zinc-400 mt-0.5">{result.artist}</p>}
              <p className="text-xs text-zinc-500 mt-2">
                {result.tracks?.length || 0} track{(result.tracks?.length || 0) === 1 ? '' : 's'} ready for processing
              </p>
            </div>
          </div>

          {result.message && (
            <div className="p-3 bg-amber-950/40 border border-amber-500/30 rounded-xl text-amber-300 text-xs">
              {result.message}
            </div>
          )}

          {playlistImportStatus && (
            <div className="p-3 bg-[#0A0B10] border border-white/10 rounded-xl text-xs text-zinc-200">
              <div className="font-semibold">{playlistImportStatus}</div>
              {playlistImportErrors.length > 0 && (
                <div className="mt-2 space-y-1 text-rose-300">
                  {playlistImportErrors.map((failure, index) => (
                    <div key={index}>{failure}</div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Controls & Options Bar */}
          <div className="p-4 bg-[#0A0B10] border border-white/5 rounded-2xl flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4 text-xs">
              {/* Library Destination */}
              <div>
                <label className="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">
                  Target Library
                </label>
                <select
                  value={selectedLibraryId}
                  onChange={(e) => setSelectedLibraryId(e.target.value)}
                  className="bg-[#141622] border border-white/10 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#F472B6]"
                >
                  {libraries.map((lib) => (
                    <option key={lib.id} value={lib.id}>
                      {lib.name} ({lib.path})
                    </option>
                  ))}
                  {libraries.length === 0 && <option value="">No library configured</option>}
                </select>
              </div>

              <div className="max-w-xs">
                <label className="block text-[10px] font-bold text-zinc-400 uppercase tracking-wider mb-1">Processing defaults</label>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  Instrumental separation, lyrics retrieval and audio processing quality use the server settings configured in Management Settings.
                </p>
              </div>
            </div>

            {/* Action Download Button */}
            <button
              type="button"
              onClick={() => handleStartDownload()}
              disabled={selectedIndices.size === 0 || startingDownload || libraries.length === 0 || Boolean(pendingPlaylistImport)}
              className="px-6 py-3 bg-[#F472B6] hover:bg-[#DB2777] text-white text-xs font-bold rounded-xl transition-all shadow-lg shadow-[#F472B6]/25 flex items-center gap-2 disabled:opacity-50"
            >
              {startingDownload ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>Starting Download...</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>Download Selected ({selectedIndices.size})</span>
                </>
              )}
            </button>
          </div>

          {/* Tracks Selection Table */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs px-2">
              <button
                type="button"
                onClick={toggleSelectAll}
                className="text-[#F472B6] font-bold hover:underline flex items-center gap-1.5"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {selectedIndices.size === result.tracks.length ? 'Deselect All' : 'Select All Tracks'}
                </span>
              </button>
              <span className="text-zinc-500">
                {selectedIndices.size} of {result.tracks.length} selected
              </span>
            </div>

            <div className="bg-[#08090E] border border-white/5 rounded-2xl overflow-hidden divide-y divide-white/5">
              {result.tracks.map((track, idx) => {
                const isSelected = selectedIndices.has(idx);
                return (
                  <div
                    key={idx}
                    onClick={() => toggleSelectIndex(idx)}
                    className={`p-3.5 flex items-center gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#F472B6]/10 hover:bg-[#F472B6]/15' : 'hover:bg-white/5 opacity-60'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => toggleSelectIndex(idx)}
                      onClick={(e) => e.stopPropagation()}
                      className="w-4 h-4 rounded bg-[#141622] border-white/20 text-[#F472B6] focus:ring-[#F472B6] accent-[#F472B6]"
                    />

                    <span className="w-6 text-center text-xs font-mono text-zinc-500">{idx + 1}</span>

                    <div className="w-10 h-10 rounded-lg bg-[#141622] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                      {track.artworkUrl ? (
                        <img src={track.artworkUrl} alt={track.title} className="w-full h-full object-cover" />
                      ) : (
                        <Music className="w-5 h-5 text-zinc-600" />
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{track.title}</div>
                      <div className="text-xs text-zinc-400 truncate">
                        {track.artist} {track.album ? `• ${track.album}` : ''}
                      </div>
                    </div>

                    {track.duration && (
                      <span className="text-xs font-mono text-zinc-500">
                        {Math.floor(track.duration / 60)}:{String(track.duration % 60).padStart(2, '0')}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            {result.type === 'search' && result.hasMore && (
              <div className="flex justify-center pt-3">
                <button
                  type="button"
                  onClick={handleLoadMoreResults}
                  disabled={loadingMoreResults || resolving}
                  className="px-5 py-3 rounded-xl border border-[#F472B6]/40 bg-[#F472B6]/10 hover:bg-[#F472B6]/20 text-[#F472B6] text-sm font-bold transition-colors flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {loadingMoreResults ? (
                    <><RefreshCw className="w-4 h-4 animate-spin" /><span>Loading More Results...</span></>
                  ) : (
                    <><ArrowRight className="w-4 h-4" /><span>More Results</span></>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Active Download Progress Monitor */}
      {activeJob && (
        <div className="bg-[#141622] border border-[#F472B6]/30 rounded-3xl p-6 md:p-8 shadow-2xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div>
              <div className="flex items-center gap-2">
                <Radio className="w-4 h-4 text-[#F472B6] animate-pulse" />
                <h3 className="text-lg font-extrabold text-white">Active Download Progress</h3>
              </div>
              <p className="text-xs text-zinc-400 mt-1 font-mono">
                Job ID: {activeJob.id} • Library Path: {activeJob.libraryPath}
              </p>
            </div>

            <div className="flex items-center gap-3">
              {!pendingPlaylistImport && activeJob.tracks.some(t => t.status === 'failed') && (
                <button
                  type="button"
                  onClick={handleRetryFailed}
                  className="px-3 py-1.5 bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-xs font-semibold rounded-xl border border-amber-500/30 transition-colors flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Retry Failed ({activeJob.tracks.filter(t => t.status === 'failed').length})</span>
                </button>
              )}

              {activeJob.status === 'downloading' || activeJob.status === 'queued' ? (
                <button
                  type="button"
                  onClick={handleCancelJob}
                  className="px-3 py-1.5 bg-red-950/60 hover:bg-red-900 text-red-300 text-xs font-semibold rounded-xl border border-red-500/30 transition-colors"
                >
                  Cancel Job
                </button>
              ) : (
                <span className="px-3 py-1 rounded-full text-xs font-bold uppercase tracking-wider bg-[#F472B6]/20 text-[#F472B6] border border-[#F472B6]/30">
                  {activeJob.status}
                </span>
              )}
            </div>
          </div>

          {/* Stats Badges */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-[#08090E] border border-white/5 rounded-xl p-2.5 text-center">
              <span className="text-[10px] uppercase font-bold text-zinc-500 block">Total</span>
              <span className="text-base font-extrabold text-white font-mono">{activeJob.totalCount}</span>
            </div>
            <div className="bg-[#08090E] border border-emerald-500/10 rounded-xl p-2.5 text-center">
              <span className="text-[10px] uppercase font-bold text-emerald-400 block">Completed</span>
              <span className="text-base font-extrabold text-emerald-400 font-mono">{activeJob.completedCount}</span>
            </div>
            <div className="bg-[#08090E] border border-[#F472B6]/10 rounded-xl p-2.5 text-center">
              <span className="text-[10px] uppercase font-bold text-[#F472B6] block">In Progress / Queued</span>
              <span className="text-base font-extrabold text-[#F472B6] font-mono">
                {activeJob.tracks.filter(t => t.status === 'queued' || t.status === 'searching' || t.status === 'downloading' || t.status === 'tagging').length}
              </span>
            </div>
            <div className="bg-[#08090E] border border-red-500/10 rounded-xl p-2.5 text-center">
              <span className="text-[10px] uppercase font-bold text-red-400 block">Failed</span>
              <span className="text-base font-extrabold text-red-400 font-mono">
                {activeJob.tracks.filter(t => t.status === 'failed').length}
              </span>
            </div>
          </div>

          {/* Summary Progress Bar */}
          <div className="space-y-2">
            <div className="flex justify-between items-center text-xs">
              <span className="font-bold text-white">Overall Completion</span>
              <span className="font-mono text-[#F472B6] font-bold">
                {activeJob.completedCount} of {activeJob.totalCount} tracks finished (
                {Math.round((activeJob.completedCount / (activeJob.totalCount || 1)) * 100)}%)
              </span>
            </div>

            <div className="w-full h-3 bg-[#08090E] rounded-full overflow-hidden p-0.5 border border-white/10">
              <div
                style={{ width: `${(activeJob.completedCount / (activeJob.totalCount || 1)) * 100}%` }}
                className="h-full bg-gradient-to-r from-[#F472B6] to-[#ff7ebd] rounded-full transition-all duration-300 shadow-md shadow-[#F472B6]/30"
              />
            </div>
          </div>

          {/* Individual Tracks Processing List */}
          <div className="space-y-2">
            <h4 className="text-xs font-bold text-zinc-400 uppercase tracking-wider">Tracks Processing</h4>

            <div className="bg-[#08090E] border border-white/5 rounded-2xl divide-y divide-white/5">
              {activeJob.tracks.map((tr) => (
                <div key={tr.id} className="p-3.5 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <StatusIcon status={tr.status} />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">{tr.title}</div>
                      <div className="text-[11px] text-zinc-400 truncate">{tr.artist}</div>
                      {tr.error && <div className="text-[10px] text-red-400 mt-0.5">{tr.error}</div>}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-[11px] font-mono capitalize text-zinc-400">{tr.status}</span>
                    <div className="w-16 h-1.5 bg-white/10 rounded-full overflow-hidden">
                      <div
                        style={{ width: `${tr.progress}%` }}
                        className={`h-full transition-all ${
                          tr.status === 'completed'
                            ? 'bg-emerald-400'
                            : tr.status === 'failed'
                            ? 'bg-red-500'
                            : 'bg-[#F472B6]'
                        }`}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {activeJob.status === 'completed' && (
            <div className="p-4 bg-emerald-950/40 border border-emerald-500/30 rounded-2xl text-emerald-300 text-xs flex items-center justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                <div>
                  <div className="font-bold">Music Download Complete!</div>
                  <p className="text-[11px] text-emerald-400/80 mt-0.5">
                    Newly downloaded tracks have been saved to your Yimly media directory and auto-rescanned into your music catalog.
                  </p>
                </div>
              </div>

              <Link
                to="/library"
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-xs rounded-xl transition-colors shrink-0"
              >
                View in Library
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function StatusIcon({ status }: { status: ActiveTrackJob['status'] }) {
  switch (status) {
    case 'completed':
      return <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />;
    case 'failed':
      return <XCircle className="w-4 h-4 text-red-400 shrink-0" />;
    case 'downloading':
    case 'searching':
    case 'tagging':
      return <RefreshCw className="w-4 h-4 text-[#F472B6] animate-spin shrink-0" />;
    default:
      return <Music className="w-4 h-4 text-zinc-500 shrink-0" />;
  }
}
