import {
  AlertTriangle,
  BookmarkCheck,
  BookmarkPlus,
  Download,
  ExternalLink,
  Loader2,
  Play,
} from 'lucide-react';
import type { DiscoveryEntityType, DiscoveryItemDto, SongDto } from '../../types/catalogue';
import SafeArtwork from './SafeArtwork';
import { formatDurationSeconds, getCatalogueStateVisual } from '../../lib/catalogue-state';

export interface DiscoveryHomeData {
  trendingTracks: DiscoveryItemDto[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  recentlyAdded: SongDto[];
  providerWarnings: string[];
  cachedAt: string;
}

export interface DiscoverySearchData {
  localSongs: SongDto[];
  localArtists: any[];
  localAlbums: any[];
  catalogueSongs: DiscoveryItemDto[];
  catalogueAlbums: DiscoveryItemDto[];
  catalogueArtists: DiscoveryItemDto[];
  cataloguePlaylists: DiscoveryItemDto[];
  providerWarnings: string[];
}

interface Props {
  home: DiscoveryHomeData | null;
  loading: boolean;
  searchQuery: string;
  searchData: DiscoverySearchData | null;
  searchLoading: boolean;
  busyKeys: Set<string>;
  onOpenEntity: (type: DiscoveryEntityType, provider: string, externalId: string) => void;
  onPlayLocalSong: (songId: number, queueIds?: number[]) => void;
  onSaveToLibrary: (item: DiscoveryItemDto) => Promise<void>;
  onDownloadItem: (item: DiscoveryItemDto) => Promise<void>;
}

function StateLine({ item }: { item: DiscoveryItemDto }) {
  const vis = getCatalogueStateVisual(item.state);
  return (
    <span className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${vis.textClass}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${vis.dotClass}`} />
      <span>{vis.label}</span>
    </span>
  );
}

export default function YimlyDiscoverySection({
  home,
  loading,
  searchQuery,
  searchData,
  searchLoading,
  busyKeys,
  onOpenEntity,
  onPlayLocalSong,
  onSaveToLibrary,
  onDownloadItem,
}: Props) {
  const trimmedQuery = searchQuery.trim();

  if (trimmedQuery) {
    const warnings = searchData?.providerWarnings ?? [];
    const localSongs = searchData?.localSongs ?? [];
    const localArtists = searchData?.localArtists ?? [];
    const localAlbums = searchData?.localAlbums ?? [];
    const catalogueSongs = searchData?.catalogueSongs ?? [];
    const catalogueAlbums = searchData?.catalogueAlbums ?? [];
    const catalogueArtists = searchData?.catalogueArtists ?? [];
    const cataloguePlaylists = searchData?.cataloguePlaylists ?? [];

    return (
      <div className="space-y-8">
        <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-white">
              Results for &ldquo;{trimmedQuery}&rdquo;
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Matched across your local collection and external music providers.
            </p>
          </div>
          {searchLoading && (
            <span className="inline-flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent)]" />
              Searching catalogue…
            </span>
          )}
        </div>

        {warnings.length > 0 && (
          <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div>{warnings.join(' ')}</div>
          </div>
        )}

        {(localSongs.length > 0 || localArtists.length > 0 || localAlbums.length > 0) && (
          <section className="space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
              In Your Library
            </h3>

            {(localArtists.length > 0 || localAlbums.length > 0) && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
                {localArtists.map((artist) => (
                  <button
                    key={`la-${artist.id}`}
                    type="button"
                    onClick={() => onOpenEntity('artist', 'local', String(artist.id))}
                    className="group flex flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]"
                  >
                    <SafeArtwork
                      src={artist.artistArtworkUrl ?? artist.artworkUrl}
                      kind="artist"
                      className="mb-2.5 aspect-square w-20 rounded-full border border-white/10"
                      iconClassName="h-6 w-6 text-zinc-500"
                    />
                    <span className="w-full truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                      {artist.name}
                    </span>
                    <span className="mt-0.5 text-[11px] text-zinc-400">
                      Artist • {artist.songCount} tracks
                    </span>
                  </button>
                ))}
                {localAlbums.map((album) => (
                  <button
                    key={`lalb-${album.id}`}
                    type="button"
                    onClick={() => onOpenEntity('album', 'local', String(album.id))}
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
                    <span className="w-full truncate text-xs text-zinc-400">{album.artistName}</span>
                  </button>
                ))}
              </div>
            )}

            {localSongs.length > 0 && (
              <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#12131C]">
                {localSongs.map((song) => (
                  <div
                    key={`ls-${song.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onPlayLocalSong(song.id, localSongs.map((s) => s.id))}
                        className="group relative h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-white/10"
                        aria-label={`Play ${song.title}`}
                      >
                        <SafeArtwork src={song.artworkUrl} kind="song" iconClassName="h-4 w-4 text-zinc-500" />
                        <span className="absolute inset-0 flex items-center justify-center bg-black/55 opacity-0 transition group-hover:opacity-100">
                          <Play className="h-4 w-4 fill-current text-white" />
                        </span>
                      </button>
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenEntity('song', 'local', String(song.id))}
                          className="block max-w-full truncate text-left text-sm font-semibold text-white hover:underline"
                        >
                          {song.title}
                        </button>
                        <p className="truncate text-xs text-zinc-400">
                          {song.artist}
                          {song.album ? ` · ${song.album}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-4 text-xs">
                      <span className="hidden text-emerald-400 sm:inline">
                        {song.hasInstrumental ? 'Ready (Stems)' : 'Local'}
                      </span>
                      <span className="font-mono text-zinc-500">{formatDurationSeconds(song.duration)}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {catalogueSongs.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">
              Tracks from Catalogue
            </h3>
            <div className="divide-y divide-white/5 rounded-2xl border border-white/10 bg-[#12131C]">
              {catalogueSongs.map((item) => {
                const key = `${item.provider}:${item.externalId}`;
                const busy = busyKeys.has(key);
                const vis = getCatalogueStateVisual(item.state);
                return (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-white/[0.02]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <SafeArtwork
                        src={item.artworkUrl}
                        kind="song"
                        className="h-11 w-11 shrink-0 rounded-lg border border-white/10"
                        iconClassName="h-5 w-5 text-zinc-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenEntity('song', item.provider, item.externalId)}
                            className="truncate text-left text-sm font-semibold text-white hover:underline"
                          >
                            {item.title}
                          </button>
                          {item.versionTag && item.versionTag !== 'standard' && (
                            <span className="text-[11px] font-medium text-zinc-400">
                              [{item.versionTag}]
                            </span>
                          )}
                        </div>
                        <p className="truncate text-xs text-zinc-400">
                          {item.artist || item.subtitle}
                          {item.album ? ` · ${item.album}` : ''}
                        </p>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <StateLine item={item} />
                      <span className="hidden font-mono text-xs text-zinc-500 sm:inline">
                        {formatDurationSeconds(item.duration)}
                      </span>
                      {item.localSongId && vis.isPlayable ? (
                        <button
                          type="button"
                          onClick={() => onPlayLocalSong(item.localSongId!)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                        >
                          <Play className="h-3.5 w-3.5 fill-current" /> Play
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy || item.inLibrary}
                            onClick={() => void onSaveToLibrary(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-medium text-zinc-200 hover:border-white/25 disabled:opacity-50"
                            title={item.inLibrary ? 'Saved to library' : 'Add to library'}
                          >
                            {item.inLibrary ? (
                              <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                            ) : (
                              <BookmarkPlus className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden sm:inline">{item.inLibrary ? 'Saved' : 'Save'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy || vis.isActive}
                            onClick={() => void onDownloadItem(item)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                          >
                            {busy || vis.isActive ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Download className="h-3.5 w-3.5" />
                            )}
                            <span>{vis.isActive ? vis.label : 'Download'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {catalogueAlbums.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Albums</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {catalogueAlbums.map((album) => (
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
                  <span className="w-full truncate text-xs text-zinc-400">{album.subtitle}</span>
                  <div className="mt-1.5">
                    <StateLine item={album} />
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {catalogueArtists.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Artists</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {catalogueArtists.map((artist) => (
                <button
                  key={artist.id}
                  type="button"
                  onClick={() => onOpenEntity('artist', artist.provider, artist.externalId)}
                  className="group flex flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]"
                >
                  <SafeArtwork
                    src={artist.artworkUrl}
                    kind="artist"
                    className="mb-2.5 aspect-square w-20 rounded-full border border-white/10"
                    iconClassName="h-7 w-7 text-zinc-500"
                  />
                  <span className="w-full truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                    {artist.title}
                  </span>
                  <span className="mt-0.5 text-[11px] text-zinc-400">{artist.subtitle}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {cataloguePlaylists.length > 0 && (
          <section className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400">Playlists</h3>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {cataloguePlaylists.map((playlist) => (
                <button
                  key={playlist.id}
                  type="button"
                  onClick={() => onOpenEntity('playlist', playlist.provider, playlist.externalId)}
                  className="group flex flex-col rounded-xl border border-white/5 bg-[#141622] p-3 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]"
                >
                  <SafeArtwork
                    src={playlist.artworkUrl}
                    kind="playlist"
                    className="mb-2.5 aspect-square w-full rounded-lg border border-white/10"
                    iconClassName="h-8 w-8 text-zinc-500"
                  />
                  <span className="w-full truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                    {playlist.title}
                  </span>
                  <span className="w-full truncate text-xs text-zinc-400">{playlist.subtitle}</span>
                </button>
              ))}
            </div>
          </section>
        )}

        {!searchLoading &&
          localSongs.length === 0 &&
          localArtists.length === 0 &&
          localAlbums.length === 0 &&
          catalogueSongs.length === 0 &&
          catalogueAlbums.length === 0 &&
          catalogueArtists.length === 0 &&
          cataloguePlaylists.length === 0 && (
            <div className="rounded-2xl border border-dashed border-white/10 py-16 text-center text-sm text-zinc-500">
              No matching tracks, albums, artists, or playlists were found.
            </div>
          )}
      </div>
    );
  }

  if (loading && !home) {
    return (
      <div className="py-16 text-center text-sm text-zinc-400">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-[var(--accent)]" />
        Loading charts and discovery catalogue…
      </div>
    );
  }

  if (!home) return null;

  return (
    <div className="space-y-10">
      {home.providerWarnings.length > 0 && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/20 bg-amber-500/10 px-4 py-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>{home.providerWarnings.join(' ')}</div>
        </div>
      )}

      {home.trendingTracks.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white">Trending Tracks</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Global charts matched against your local collection.
            </p>
          </div>
          <div className="grid gap-2 md:grid-cols-2">
            {home.trendingTracks.slice(0, 12).map((track, idx) => {
              const key = `${track.provider}:${track.externalId}`;
              const busy = busyKeys.has(key);
              const vis = getCatalogueStateVisual(track.state);
              return (
                <div
                  key={track.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-white/5 bg-[#12131C] px-3.5 py-2.5 transition hover:border-white/15"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-5 shrink-0 text-center font-mono text-xs text-zinc-500">
                      {idx + 1}
                    </span>
                    <SafeArtwork
                      src={track.artworkUrl}
                      kind="song"
                      className="h-10 w-10 shrink-0 rounded-lg border border-white/10"
                      iconClassName="h-4 w-4 text-zinc-500"
                    />
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => onOpenEntity('song', track.provider, track.externalId)}
                        className="block max-w-full truncate text-left text-sm font-semibold text-white hover:underline"
                      >
                        {track.title}
                      </button>
                      <div className="flex items-center gap-2 text-xs text-zinc-400">
                        <span className="truncate">{track.artist || track.subtitle}</span>
                        <span>·</span>
                        <StateLine item={track} />
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {track.localSongId && vis.isPlayable ? (
                      <button
                        type="button"
                        onClick={() => onPlayLocalSong(track.localSongId!)}
                        className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)]"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" /> Play
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busy || track.inLibrary}
                          onClick={() => void onSaveToLibrary(track)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 text-zinc-300 hover:border-white/25 disabled:opacity-40"
                          title={track.inLibrary ? 'Saved to library' : 'Add to library'}
                        >
                          {track.inLibrary ? (
                            <BookmarkCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
                          ) : (
                            <BookmarkPlus className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busy || vis.isActive}
                          onClick={() => void onDownloadItem(track)}
                          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[var(--accent)] px-2.5 text-xs font-semibold text-white hover:bg-[var(--accent-hover)] disabled:opacity-50"
                        >
                          {busy || vis.isActive ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {home.popularAlbums.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white">Popular Albums</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Inspect full album tracklists and download missing tracks cleanly.
            </p>
          </div>
          <div className="yk-horizontal-rail flex items-stretch gap-3.5 overflow-x-auto pb-2 snap-x snap-mandatory">
            {home.popularAlbums.map((album) => (
              <button
                key={album.id}
                type="button"
                onClick={() => onOpenEntity('album', album.provider, album.externalId)}
                className="group w-40 shrink-0 snap-start rounded-xl border border-white/5 bg-[#141622] p-3 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]"
              >
                <SafeArtwork
                  src={album.artworkUrl}
                  kind="album"
                  className="mb-2.5 aspect-square w-full rounded-lg border border-white/10"
                  iconClassName="h-8 w-8 text-zinc-500"
                />
                <span className="block truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                  {album.title}
                </span>
                <span className="mt-0.5 block truncate text-xs text-zinc-400">{album.subtitle}</span>
                <div className="mt-1.5">
                  <StateLine item={album} />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {home.featuredArtists.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white">Featured Artists</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Browse discographies, top songs, and related artists.
            </p>
          </div>
          <div className="yk-horizontal-rail flex items-stretch gap-3 overflow-x-auto pb-2 snap-x snap-mandatory">
            {home.featuredArtists.map((artist) => (
              <button
                key={artist.id}
                type="button"
                onClick={() => onOpenEntity('artist', artist.provider, artist.externalId)}
                className="group flex w-32 shrink-0 snap-start flex-col items-center rounded-xl border border-white/5 bg-[#141622] p-3 text-center transition hover:border-white/20 hover:bg-[#1A1C2C]"
              >
                <SafeArtwork
                  src={artist.artworkUrl}
                  kind="artist"
                  className="mb-2.5 aspect-square w-20 rounded-full border border-white/10"
                  iconClassName="h-7 w-7 text-zinc-500"
                />
                <span className="w-full truncate text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                  {artist.title}
                </span>
                <span className="mt-0.5 w-full truncate text-[11px] text-zinc-400">
                  {artist.subtitle}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {home.curatedPlaylists.length > 0 && (
        <section className="space-y-4">
          <div>
            <h2 className="text-xl font-bold text-white">Curated Playlists</h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Save collections or queue only the tracks you do not already own.
            </p>
          </div>
          <div className="yk-horizontal-rail flex items-stretch gap-3.5 overflow-x-auto pb-2 snap-x snap-mandatory">
            {home.curatedPlaylists.map((playlist) => (
              <button
                key={playlist.id}
                type="button"
                onClick={() => onOpenEntity('playlist', playlist.provider, playlist.externalId)}
                className="group w-44 shrink-0 snap-start rounded-xl border border-white/5 bg-[#141622] p-3 text-left transition hover:border-white/20 hover:bg-[#1A1C2C]"
              >
                <SafeArtwork
                  src={playlist.artworkUrl}
                  kind="playlist"
                  className="mb-2.5 aspect-square w-full rounded-lg border border-white/10"
                  iconClassName="h-8 w-8 text-zinc-500"
                />
                <span className="flex items-center justify-between gap-1 text-sm font-semibold text-white group-hover:text-[var(--accent)]">
                  <span className="truncate">{playlist.title}</span>
                  <ExternalLink className="h-3 w-3 shrink-0 opacity-60" />
                </span>
                <span className="mt-0.5 block truncate text-xs text-zinc-400">
                  {playlist.subtitle}
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
