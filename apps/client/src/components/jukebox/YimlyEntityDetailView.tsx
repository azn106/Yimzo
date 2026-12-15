import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  Download,
  Link2,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { DiscoveryEntityType, DiscoveryItemDto, SongDto } from '../../types/catalogue';
import SafeArtwork from './SafeArtwork';
import { formatDurationSeconds, getCatalogueStateVisual } from '../../lib/catalogue-state';

export interface DiscoveryDetailData {
  entity: DiscoveryItemDto;
  bio?: string | null;
  fans?: number | null;
  tracks: Array<DiscoveryItemDto & { trackNumber?: number | null; discNumber?: number | null }>;
  albums?: DiscoveryItemDto[];
  relatedArtists?: DiscoveryItemDto[];
  candidateMatches?: Array<{ song: SongDto; confidence: number; reason: string }>;
  providerWarnings: string[];
}

interface Props {
  type: DiscoveryEntityType;
  provider: string;
  externalId: string;
  onBack: () => void;
  onOpenEntity: (type: DiscoveryEntityType, provider: string, externalId: string) => void;
  onPlayLocalSong: (songId: number, queueIds?: number[]) => void;
  onLibraryChanged?: () => void;
  onReplaceAudio?: (songId: number, title: string, artist: string) => void;
}

export default function YimlyEntityDetailView({
  type,
  provider,
  externalId,
  onBack,
  onOpenEntity,
  onPlayLocalSong,
  onLibraryChanged,
  onReplaceAudio,
}: Props) {
  const [detail, setDetail] = useState<DiscoveryDetailData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [candidatesOpen, setCandidatesOpen] = useState(false);

  const loadDetail = async () => {
    setLoading(true);
    setError(null);
    try {
      const endpointSegment =
        type === 'artist'
          ? 'artists'
          : type === 'album'
            ? 'albums'
            : type === 'playlist'
              ? 'playlists'
              : 'songs';
      const response = await fetch(
        `/api/discovery/${endpointSegment}/${encodeURIComponent(provider)}/${encodeURIComponent(externalId)}`,
        { credentials: 'same-origin' },
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload?.entity) {
        throw new Error(payload?.message || payload?.error || `Failed to load ${type} details`);
      }
      setDetail(payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to load ${type} details`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail();
  }, [type, provider, externalId]);

  const handleSaveEntry = async (item: DiscoveryItemDto) => {
    const key = `save:${item.provider}:${item.externalId}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/library/entries', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entryType: item.type,
          provider: item.provider,
          externalId: item.externalId,
          title: item.title,
          artist: item.artist ?? item.subtitle ?? '',
          album: item.album ?? null,
          artworkUrl: item.artworkUrl ?? null,
          duration: item.duration ?? 0,
          isrc: item.isrc ?? null,
          versionTag: item.versionTag ?? null,
          releaseYear: item.releaseYear ?? null,
          externalUrl: item.externalUrl ?? null,
          songId: item.localSongId ?? null,
        }),
      });
      if (!response.ok) {
        const errPayload = await response.json().catch(() => ({}));
        throw new Error(errPayload?.message || 'Unable to save to library');
      }
      setNotice(`Saved "${item.title}" to your library.`);
      await loadDetail();
      onLibraryChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save to library');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDownloadCollection = async (
    collectionType: DiscoveryEntityType,
    tracks: DiscoveryItemDto[],
    titleOverride?: string,
  ) => {
    if (!detail || tracks.length === 0) return;
    const key = `dl:${collectionType}:${detail.entity.externalId}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/library/download-collection', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          collectionType,
          provider: detail.entity.provider,
          externalId: detail.entity.externalId,
          title: titleOverride ?? detail.entity.title,
          artist: detail.entity.artist ?? detail.entity.subtitle ?? '',
          artworkUrl: detail.entity.artworkUrl ?? null,
          saveCollectionToLibrary: true,
          createLocalPlaylist: collectionType === 'playlist',
          tracks: tracks.map((t) => ({
            provider: t.provider,
            externalId: t.externalId,
            title: t.title,
            artist: t.artist ?? t.subtitle ?? detail.entity.title,
            artists: t.artists,
            album: t.album ?? (collectionType === 'album' ? detail.entity.title : null),
            artworkUrl: t.artworkUrl ?? detail.entity.artworkUrl ?? null,
            duration: t.duration ?? 0,
            releaseYear: t.releaseYear ?? null,
            isrc: t.isrc ?? null,
            versionTag: t.versionTag ?? null,
          })),
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.message || payload?.error || 'Download request failed');
      }
      const reused = Array.isArray(payload.reusedLocalSongIds)
        ? payload.reusedLocalSongIds.length
        : 0;
      const queued = Number(payload.queuedCount ?? 0);
      if (queued === 0 && reused > 0) {
        setNotice(`All ${reused} tracks already exist locally — linked with zero duplicate downloads.`);
      } else {
        setNotice(
          `Queued ${queued} missing track${queued === 1 ? '' : 's'} for download${
            reused > 0 ? ` (${reused} already local, reused cleanly)` : ''
          }.`,
        );
      }
      await loadDetail();
      onLibraryChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download request failed');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAssignMatchOverride = async (songId: number | null) => {
    if (!detail) return;
    setBusyKey(`override:${songId ?? 'clear'}`);
    setError(null);
    setNotice(null);
    try {
      let entryId = detail.entity.libraryEntryId ?? null;
      if (!entryId) {
        const createRes = await fetch('/api/library/entries', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            entryType: 'song',
            provider: detail.entity.provider,
            externalId: detail.entity.externalId,
            title: detail.entity.title,
            artist: detail.entity.artist ?? detail.entity.subtitle ?? '',
            album: detail.entity.album ?? null,
            artworkUrl: detail.entity.artworkUrl ?? null,
            duration: detail.entity.duration ?? 0,
            isrc: detail.entity.isrc ?? null,
            versionTag: detail.entity.versionTag ?? null,
            songId,
          }),
        });
        const created = await createRes.json().catch(() => ({}));
        if (!createRes.ok || !created?.entry?.id) {
          throw new Error(created?.message || 'Unable to create library entry for override');
        }
        entryId = created.entry.id;
      }

      const patchRes = await fetch(`/api/library/entries/${entryId}/match`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ songId }),
      });
      if (!patchRes.ok) {
        const errPayload = await patchRes.json().catch(() => ({}));
        throw new Error(errPayload?.message || 'Unable to update song match');
      }
      setNotice(
        songId === null
          ? 'Manual match override cleared; using automatic canonical matching.'
          : 'Linked external catalogue track to selected local file.',
      );
      setCandidatesOpen(false);
      await loadDetail();
      onLibraryChanged?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update song match');
    } finally {
      setBusyKey(null);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl p-6 py-20 text-center text-sm text-zinc-400">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[var(--accent)]" />
        Loading {type} details…
      </div>
    );
  }

  if (error && !detail) {
    return (
      <div className="mx-auto max-w-4xl space-y-4 p-6 md:p-10">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 text-sm text-zinc-400 hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Back
        </button>
        <div className="rounded-2xl border border-red-500/20 bg-red-500/10 p-5 text-sm text-red-200">
          {error}
        </div>
      </div>
    );
  }

  if (!detail) return null;

  const { entity, tracks, albums = [], relatedArtists = [], candidateMatches = [] } = detail;
  const entityVisual = getCatalogueStateVisual(entity.state);
  const playableTrackIds = tracks
    .map((t) => t.localSongId)
    .filter((id): id is number => typeof id === 'number' && id > 0);
  const missingTracksCount = tracks.filter((t) => !t.localSongId).length;

  return (
    <div className="mx-auto max-w-6xl space-y-8 p-5 md:p-10">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-2 text-sm text-zinc-400 transition hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" /> Back
      </button>

      {error && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-xs text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
          <Check className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>{notice}</span>
        </div>
      )}
      {detail.providerWarnings.length > 0 && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>{detail.providerWarnings.join(' ')}</span>
        </div>
      )}

      {/* Hero */}
      <div className="flex flex-col items-center gap-6 rounded-3xl border border-white/10 bg-[#141622] p-6 sm:flex-row sm:items-start sm:p-8">
        <SafeArtwork
          src={entity.artworkUrl}
          kind={type}
          className={`h-32 w-32 shrink-0 border border-white/10 ${
            type === 'artist' ? 'rounded-full' : 'rounded-2xl'
          }`}
          iconClassName="h-12 w-12 text-zinc-500"
        />
        <div className="min-w-0 flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span className="text-xs font-bold uppercase tracking-widest text-[var(--accent)]">
              {type} · {entity.provider}
            </span>
            <span className={`text-xs font-medium ${entityVisual.textClass}`}>
              · {entityVisual.label}
            </span>
            {entity.versionTag && entity.versionTag !== 'standard' && (
              <span className="text-xs text-zinc-400">· {entity.versionTag}</span>
            )}
          </div>

          <h1 className="mt-1.5 text-2xl font-extrabold text-white sm:text-4xl">{entity.title}</h1>
          <p className="mt-1 text-sm text-zinc-300">
            {entity.artist || entity.subtitle}
            {entity.releaseYear ? ` · ${entity.releaseYear}` : ''}
            {entity.isrc ? ` · ISRC ${entity.isrc}` : ''}
          </p>

          {type === 'song' && (
            <p className="mt-2 text-xs text-zinc-400">
              Stems:{' '}
              <span className={entity.hasOriginal ? 'text-emerald-400' : 'text-zinc-500'}>
                Original
              </span>{' '}
              ·{' '}
              <span className={entity.hasInstrumental ? 'text-emerald-400' : 'text-zinc-500'}>
                Instrumental
              </span>{' '}
              ·{' '}
              <span className={entity.hasVocal ? 'text-emerald-400' : 'text-zinc-500'}>
                Vocals
              </span>
            </p>
          )}

          {detail.bio && <p className="mt-2 line-clamp-2 text-xs text-zinc-400">{detail.bio}</p>}

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5 sm:justify-start">
            {playableTrackIds.length > 0 && (
              <button
                type="button"
                onClick={() => onPlayLocalSong(playableTrackIds[0], playableTrackIds)}
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-bold text-white hover:bg-[var(--accent-hover)]"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>{type === 'song' ? 'Play Track' : 'Play Available'}</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyKey !== null || entity.inLibrary}
              onClick={() => void handleSaveEntry(entity)}
              className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-white hover:bg-white/10 disabled:opacity-50"
            >
              {entity.inLibrary ? (
                <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
              ) : (
                <BookmarkPlus className="h-3.5 w-3.5" />
              )}
              <span>{entity.inLibrary ? 'Saved in Library' : 'Add to Library'}</span>
            </button>

            {(type === 'song' ? !entity.localSongId : tracks.length > 0 && missingTracksCount > 0) && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() =>
                  void handleDownloadCollection(
                    type,
                    type === 'song' ? [entity] : tracks,
                  )
                }
                className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white hover:bg-white/15 disabled:opacity-50"
              >
                {busyKey?.startsWith('dl:') ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>
                  {type === 'song'
                    ? 'Download Track'
                    : `Download Missing (${missingTracksCount})`}
                </span>
              </button>
            )}

            {type === 'song' && (
              <button
                type="button"
                onClick={() => setCandidatesOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:border-white/25 hover:text-white"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Fix Local Match</span>
              </button>
            )}

            {type === 'song' && entity.localSongId && onReplaceAudio && (
              <button
                type="button"
                onClick={() =>
                  onReplaceAudio(entity.localSongId!, entity.title, entity.artist || entity.subtitle)
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 px-3.5 py-2 text-xs font-medium text-zinc-300 hover:border-white/25 hover:text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Replace Audio</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Song Match Correction Panel */}
      {type === 'song' && candidatesOpen && (
        <section className="space-y-3 rounded-2xl border border-white/10 bg-[#141622] p-5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-white">Manual Match Correction</h2>
              <p className="text-xs text-zinc-400">
                Link this catalogue track to the exact local recording, or clear an incorrect match.
              </p>
            </div>
            {entity.libraryEntryId && (
              <button
                type="button"
                disabled={busyKey !== null}
                onClick={() => void handleAssignMatchOverride(null)}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-zinc-300 hover:border-white/25"
              >
                Clear Override
              </button>
            )}
          </div>

          {candidateMatches.length === 0 ? (
            <p className="text-xs text-zinc-500">No close local library candidates were found.</p>
          ) : (
            <div className="divide-y divide-white/5 rounded-xl border border-white/10 bg-[#0F1018]">
              {candidateMatches.map(({ song, confidence, reason }) => {
                const isSelected = entity.localSongId === song.id;
                return (
                  <div
                    key={song.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {song.title} · <span className="text-zinc-400">{song.artist}</span>
                      </p>
                      <p className="truncate text-[11px] text-zinc-500">
                        {song.album || 'Single'} · {formatDurationSeconds(song.duration)} · {confidence}% ({reason})
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={busyKey !== null || isSelected}
                      onClick={() => void handleAssignMatchOverride(song.id)}
                      className={`shrink-0 rounded-lg px-3 py-1.5 font-semibold ${
                        isSelected
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-[var(--accent)] text-white hover:bg-[var(--accent-hover)]'
                      }`}
                    >
                      {isSelected ? 'Matched' : 'Link Track'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Tracklist for Artist / Album / Playlist */}
      {type !== 'song' && tracks.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">Tracks</h2>
          <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#12131C]">
            {tracks.map((track, idx) => {
              const vis = getCatalogueStateVisual(track.state);
              return (
                <div
                  key={`${track.id}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <span className="w-6 shrink-0 text-center font-mono text-xs text-zinc-500">
                      {track.trackNumber ?? idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onOpenEntity('song', track.provider, track.externalId)}
                        className="block max-w-full truncate text-left text-sm font-semibold text-white hover:underline"
                      >
                        {track.title}
                      </button>
                      <p className="truncate text-xs text-zinc-400">
                        {track.artist || track.subtitle}
                        {track.album && type !== 'album' ? ` · ${track.album}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <span className={`text-xs font-medium ${vis.textClass}`}>{vis.label}</span>
                    <span className="font-mono text-xs text-zinc-500">
                      {formatDurationSeconds(track.duration)}
                    </span>
                    {track.localSongId && vis.isPlayable ? (
                      <button
                        type="button"
                        onClick={() => onPlayLocalSong(track.localSongId!, playableTrackIds)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 py-1 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <Play className="h-3 w-3 fill-current" /> Play
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyKey !== null || vis.isActive}
                        onClick={() => void handleDownloadCollection('song', [track], track.title)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-40"
                      >
                        <Download className="h-3 w-3" />
                        <span>{vis.isActive ? vis.label : 'Download'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Discography for Artist */}
      {albums.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">Albums</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {albums.map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onOpenEntity('album', album.provider, album.externalId)}
                className="group flex flex-col rounded-xl border border-white/5 bg-[#141622] p-3 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]"
              >
                <SafeArtwork
                  src={album.artworkUrl}
                  kind="album"
                  className="mb-2.5 aspect-square w-full rounded-lg border border-white/10"
                  iconClassName="h-8 w-8 text-zinc-500"
                />
                <span className="w-full truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                  {album.title}
                </span>
                <span className="mt-0.5 text-xs text-zinc-400">
                  {album.releaseYear || 'Album'}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Related Artists */}
      {relatedArtists.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-bold text-white">Related Artists</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
            {relatedArtists.map((rel) => (
              <button
                key={rel.id}
                type="button"
                onClick={() => onOpenEntity('artist', rel.provider, rel.externalId)}
                className="group flex flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]"
              >
                <SafeArtwork
                  src={rel.artworkUrl}
                  kind="artist"
                  className="mb-2 aspect-square w-16 rounded-full border border-white/10"
                  iconClassName="h-6 w-6 text-zinc-500"
                />
                <span className="w-full truncate text-xs font-semibold text-white group-hover:text-[var(--accent)]">
                  {rel.title}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
