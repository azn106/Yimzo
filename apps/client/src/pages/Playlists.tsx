import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, RefreshCw, Search, X } from 'lucide-react';
import { CatalogueArtworkCard, CatalogueEmpty, CatalogueSection } from '../components/jukebox/CatalogueUi';
import {
  MediaTile,
  PageHeader,
  UiButton,
  UiChips,
  UiSkeleton,
  type UiChipItem,
} from '../components/downtify';
import type { DiscoveryItemDto } from '../types/catalogue';

type LocalPlaylist = {
  id: number;
  name: string;
  description?: string | null;
  songCount?: number;
  songs?: unknown[];
  ownerName?: string | null;
  coverImageUrl?: string | null;
  coverPath?: string | null;
  isPublic?: boolean;
  [key: string]: unknown;
};
type HomePayload = { curatedPlaylists?: DiscoveryItemDto[]; providerWarnings?: string[] };
type Filter = 'all' | 'mine' | 'discover';

async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: { Accept: 'application/json' },
    signal,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  }
  return payload as T;
}

export default function PlaylistsPage() {
  const navigate = useNavigate();
  const [localPlaylists, setLocalPlaylists] = useState<LocalPlaylist[]>([]);
  const [externalPlaylists, setExternalPlaylists] = useState<DiscoveryItemDto[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    const [localResult, discoveryResult] = await Promise.allSettled([
      getJson<{ playlists?: LocalPlaylist[] }>('/api/playlists', signal),
      getJson<HomePayload>('/api/discovery/home', signal),
    ]);
    if (signal?.aborted) return;
    if (localResult.status === 'fulfilled') {
      setLocalPlaylists(Array.isArray(localResult.value.playlists) ? localResult.value.playlists : []);
    }
    if (discoveryResult.status === 'fulfilled') {
      setExternalPlaylists(
        Array.isArray(discoveryResult.value.curatedPlaylists)
          ? discoveryResult.value.curatedPlaylists.filter((item) => item?.type === 'playlist')
          : [],
      );
      setWarnings(
        Array.isArray(discoveryResult.value.providerWarnings) ? discoveryResult.value.providerWarnings : [],
      );
    }
    const failures = [localResult, discoveryResult].filter(
      (result): result is PromiseRejectedResult => result.status === 'rejected',
    );
    if (failures.length === 2) throw failures[0].reason;
    setError(failures.length ? 'Some playlist sources could not be loaded.' : '');
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void load(controller.signal)
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error ? cause.message : 'Playlists could not be loaded.');
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [load]);

  const refresh = async () => {
    setRefreshing(true);
    try {
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlists could not be refreshed.');
    } finally {
      setRefreshing(false);
    }
  };

  const createPlaylist = async (event: FormEvent) => {
    event.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    setError('');
    try {
      const response = await fetch('/api/playlists', {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName.trim(),
          description: newDescription.trim() || undefined,
          isPublic: false,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload?.message || payload?.error || 'Playlist could not be created.');
      if (!payload?.playlist?.id) throw new Error('The server returned an invalid playlist.');
      setLocalPlaylists((current) => [payload.playlist as LocalPlaylist, ...current]);
      setNewName('');
      setNewDescription('');
      setCreateOpen(false);
      navigate(`/playlist/${payload.playlist.id}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Playlist could not be created.');
    } finally {
      setCreating(false);
    }
  };

  const filteredLocal = useMemo(
    () =>
      localPlaylists.filter((item) => {
        if (filter === 'discover') return false;
        const needle = query.trim().toLowerCase();
        return (
          !needle ||
          [item.name, item.description, item.ownerName].some((value) =>
            String(value || '')
              .toLowerCase()
              .includes(needle),
          )
        );
      }),
    [localPlaylists, filter, query],
  );

  const filteredExternal = useMemo(
    () =>
      externalPlaylists.filter((item) => {
        if (filter === 'mine') return false;
        const needle = query.trim().toLowerCase();
        return (
          !needle ||
          [item.title, item.subtitle, item.artist].some((value) =>
            String(value || '')
              .toLowerCase()
              .includes(needle),
          )
        );
      }),
    [externalPlaylists, filter, query],
  );

  const openExternal = (item: DiscoveryItemDto) => {
    navigate(
      `/discover?type=playlist&provider=${encodeURIComponent(item.provider)}&id=${encodeURIComponent(item.externalId)}`,
    );
  };

  const filterChips: Array<UiChipItem<Filter>> = [
    { id: 'all', label: 'All playlists' },
    { id: 'mine', label: 'Your playlists', count: localPlaylists.length },
    { id: 'discover', label: 'Discover', count: externalPlaylists.length },
  ];

  return (
    <div data-page="playlists" className="flex flex-col gap-6 pb-8">
      <PageHeader
        title="Playlists"
        subtitle="Your playlists on Yimzo, alongside curated playlists from the catalogue."
      >
        <UiButton variant="primary" icon={<Plus size={16} />} onClick={() => setCreateOpen(true)}>
          Create playlist
        </UiButton>
        <UiButton
          variant="ghost"
          icon={<RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} />}
          disabled={refreshing || loading}
          aria-label="Refresh playlists"
          onClick={() => void refresh()}
        >
          <span className="max-sm:hidden">Refresh</span>
        </UiButton>
      </PageHeader>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label className="flex h-10 min-w-0 flex-1 items-center gap-2.5 rounded-[10px] border border-solid border-[var(--c-line-2,#1f2025)] bg-[var(--c-surface,#141518)] px-3 focus-within:border-[var(--yimzo-accent-border)] sm:max-w-sm">
          <Search size={16} className="shrink-0 text-[var(--c-faint,#5d616a)]" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search playlists"
            placeholder="Search playlists…"
            className="min-w-0 flex-1 bg-transparent text-sm text-[var(--c-text,#ecedef)] outline-none placeholder:text-[var(--c-faint,#5d616a)]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear playlist search"
              className="text-zinc-500 hover:text-white"
            >
              <X size={14} />
            </button>
          )}
        </label>
        <UiChips items={filterChips} value={filter} onChange={setFilter} ariaLabel="Filter playlists" />
      </div>

      {error && (
        <p role="alert" className="rounded-[12px] border border-solid border-rose-400/20 bg-rose-400/[0.05] px-4 py-3 text-xs text-rose-200">
          {error}
        </p>
      )}
      {warnings.length > 0 && (
        <p role="status" className="text-xs text-amber-200/80">
          {warnings.join(' ')}
        </p>
      )}

      {loading ? (
        <div
          className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6"
          aria-busy="true"
          aria-label="Loading playlists"
        >
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="space-y-2.5">
              <UiSkeleton className="aspect-square w-full !rounded-[14px]" />
              <UiSkeleton className="h-3.5 w-3/4" />
              <UiSkeleton className="h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {(filter === 'all' || filter === 'mine') && (
            <CatalogueSection
              title="Your playlists"
              subtitle="Playlists saved on your Yimzo server"
              action={
                <span className="text-xs tabular-nums text-[var(--c-faint,#5d616a)]">
                  {filteredLocal.length} playlists
                </span>
              }
            >
              {filteredLocal.length ? (
                <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                  {filteredLocal.map((playlist) => {
                    const cover =
                      playlist.coverImageUrl && /^(https?:|data:)/i.test(playlist.coverImageUrl)
                        ? playlist.coverImageUrl
                        : playlist.coverPath || playlist.coverImageUrl
                          ? `/api/playlists/${playlist.id}/cover`
                          : undefined;
                    const count = playlist.songCount ?? playlist.songs?.length ?? 0;
                    const subtitle = [
                      `${count} ${count === 1 ? 'track' : 'tracks'}`,
                      playlist.isPublic ? 'Public' : 'Private',
                      playlist.ownerName || '',
                    ]
                      .filter(Boolean)
                      .join(' · ');

                    return (
                      <MediaTile
                        key={playlist.id}
                        to={`/playlist/${playlist.id}`}
                        title={playlist.name}
                        subtitle={subtitle}
                        name={playlist.name}
                        cover={cover}
                        kind="playlist"
                      />
                    );
                  })}
                </div>
              ) : (
                <CatalogueEmpty
                  title={query ? 'No matching playlists' : 'No playlists yet'}
                  body={query ? 'Try another search term.' : 'Create a playlist to start building your own collection.'}
                />
              )}
            </CatalogueSection>
          )}

          {(filter === 'all' || filter === 'discover') && (
            <CatalogueSection
              title="Discover playlists"
              subtitle="Curated playlists from the external catalogue"
              action={
                <span className="text-xs tabular-nums text-[var(--c-faint,#5d616a)]">
                  {filteredExternal.length} playlists
                </span>
              }
            >
              {filteredExternal.length ? (
                <div className="grid grid-cols-2 gap-x-5 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 2xl:grid-cols-6">
                  {filteredExternal.map((item) => (
                    <CatalogueArtworkCard
                      key={item.id}
                      item={item}
                      kind="playlist"
                      onOpen={() => openExternal(item)}
                    />
                  ))}
                </div>
              ) : (
                <CatalogueEmpty
                  title={query ? 'No matching playlists' : 'No curated playlists available'}
                  body={
                    query
                      ? 'Try another search term.'
                      : 'The external catalogue has not returned curated playlists yet.'
                  }
                />
              )}
            </CatalogueSection>
          )}
        </>
      )}

      {createOpen && (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-playlist-title"
        >
          <button
            type="button"
            aria-label="Close create playlist dialog"
            onClick={() => setCreateOpen(false)}
            className="absolute inset-0"
          />
          <form
            onSubmit={(event) => void createPlaylist(event)}
            className="relative z-10 w-full max-w-md space-y-4 rounded-[16px] border border-solid border-white/10 bg-[#17191d] p-5 shadow-2xl"
          >
            <header className="flex items-center justify-between">
              <div>
                <h2 id="create-playlist-title" className="text-base font-bold text-white">
                  Create playlist
                </h2>
                <p className="mt-1 text-xs text-zinc-500">Start a new collection on your Yimzo server.</p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close"
                className="rounded-lg p-2 text-zinc-400 hover:bg-white/[0.06]"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Name</span>
              <input
                autoFocus
                required
                maxLength={120}
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
                placeholder="Playlist name"
                className="h-11 w-full rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 text-sm text-white outline-none focus:border-[var(--yimzo-accent-border)]"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Description</span>
              <textarea
                rows={3}
                maxLength={500}
                value={newDescription}
                onChange={(event) => setNewDescription(event.target.value)}
                placeholder="Optional description"
                className="w-full rounded-[10px] border border-solid border-white/10 bg-black/20 px-3 py-2 text-sm text-white outline-none focus:border-[var(--yimzo-accent-border)]"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <UiButton variant="ghost" onClick={() => setCreateOpen(false)}>
                Cancel
              </UiButton>
              <UiButton type="submit" variant="primary" disabled={!newName.trim() || creating} loading={creating}>
                Create playlist
              </UiButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
