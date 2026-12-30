import { YouTubeMusicClient } from './youtube-music-client.js';
import { resolveSpotifyEntity } from './resolver.js';
import { parseYouTubeMusicAlbumBrowseResponse, parseYouTubeMusicArtistAlbumsBrowseResponse, parseYouTubeMusicArtistBrowseResponse, parseYouTubeMusicRadioResponse, parseYouTubeMusicSearchResponse } from './youtube-music-search-parser.js';
import type {
  CatalogueItemState,
  DiscoveryEntityType,
  DiscoveryItemDto,
  DiscoveryProvider,
  DownloadCollectionRequest,
  LibraryEntryDto,
  SongDto,
} from '@yimsta/contracts';
import type {
  DownloadTrackJobRecord,
  LibraryEntryRecord,
  ListenEventRecord,
} from '@yimsta/db';
import { isValidArtworkUrl, normalizeSearchText } from '@yimsta/shared';
import type { CatalogService, CatalogRepositoryPort } from './catalog-service.js';
import type { PipelineRepositoryPort, PipelineService } from './pipeline-service.js';
import {
  extractVersionSignature,
  findBestCanonicalSongMatch,
  normalizeIsrc,
  rankLocalSongCandidates,
  resolveCatalogueItemState,
  type MatchCandidateInput,
} from './canonical-matcher.js';

type CacheEntry<T> = {
  value: T;
  expiresAt: number;
};

type LocalCatalogueData = {
  localSongs: SongDto[];
  localArtists: Awaited<ReturnType<CatalogRepositoryPort['listArtists']>>;
  localAlbums: Awaited<ReturnType<CatalogRepositoryPort['listAlbums']>>;
};

type UserOverlayData = LocalCatalogueData & {
  entries: LibraryEntryRecord[];
  latestTrackJobs: DownloadTrackJobRecord[];
  entriesByIdentity: Map<string, LibraryEntryRecord>;
  localSongsById: Map<number, SongDto>;
  localArtistsByName: Map<string, Awaited<ReturnType<CatalogRepositoryPort['listArtists']>>[number]>;
  localAlbumsByIdentity: Map<string, Awaited<ReturnType<CatalogRepositoryPort['listAlbums']>>[number]>;
  localAlbumsByTitle: Map<string, Awaited<ReturnType<CatalogRepositoryPort['listAlbums']>>[number]>;
  downloadJobsByIdentity: Map<string, DownloadTrackJobRecord>;
  downloadJobsByTitle: Map<string, DownloadTrackJobRecord[]>;
};

// Cache only the shared catalogue scan. User-owned library entries and download
// jobs are deliberately reloaded on every request so manual relinks and worker
// status transitions are visible immediately.
const LOCAL_CATALOGUE_CACHE_TTL_MS = 2_000;

function identityKey(...parts: Array<string | number | null | undefined>): string {
  return parts.map((part) => String(part ?? '')).join('\u0000');
}

export interface DiscoveryTrackRow extends DiscoveryItemDto {
  trackNumber?: number | null;
  discNumber?: number | null;
  spotifyUrl?: string | null;
  youtubeUrl?: string | null;
}

export interface DiscoveryHomePayload {
  trendingTracks: DiscoveryItemDto[];
  popularAlbums: DiscoveryItemDto[];
  featuredArtists: DiscoveryItemDto[];
  curatedPlaylists: DiscoveryItemDto[];
  recentlyAdded: SongDto[];
  providerWarnings: string[];
  cachedAt: string;
}

export interface DiscoveryDetailPayload {
  entity: DiscoveryItemDto;
  bio?: string | null;
  fans?: number | null;
  tracks: DiscoveryTrackRow[];
  albums?: DiscoveryItemDto[];
  relatedArtists?: DiscoveryItemDto[];
  candidateMatches?: Array<{ song: SongDto; confidence: number; reason: string }>;
  providerWarnings: string[];
}

const DEFAULT_CACHE_TTL_MS = 8 * 60 * 1000;
const SEARCH_CACHE_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 250;

function sanitizeHttpsArtworkUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim().replace(/^http:\/\//i, 'https://');
  if (!isValidArtworkUrl(trimmed)) return null;
  return trimmed.startsWith('https://') ? trimmed : null;
}

function upgradeItunesArtwork(url?: string | null): string | null {
  if (!url) return null;
  const upgraded = url.replace(/\/\d+x\d+bb\./i, '/600x600bb.');
  return sanitizeHttpsArtworkUrl(upgraded);
}

function parseReleaseYear(raw?: string | number | null): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 1900 && raw <= 2100) {
    return Math.round(raw);
  }
  if (typeof raw === 'string') {
    const m = raw.match(/\b(19\d{2}|20\d{2})\b/);
    if (m) return Number.parseInt(m[1], 10);
  }
  return null;
}

async function fetchProviderJson(url: string, timeoutMs = 4500): Promise<any> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: {
      'User-Agent': 'Yimly/1.0 (+https://yimly.robinhort.link)',
      Accept: 'application/json',
    },
  });
  if (!response.ok) {
    throw new Error(`Provider returned HTTP ${response.status} for ${new URL(url).hostname}`);
  }
  return response.json();
}

export interface ProviderResponseCachePort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
}

export interface CatalogueDiscoveryOptions {
  cacheTtlMs?: number;
  providerResponseCacheTtlMs?: number;
  providerResponseStaleTtlMs?: number;
  providerCache?: ProviderResponseCachePort;
  fetcher?: (url: string) => Promise<any>;
  youtubeMusicFetcher?: typeof fetch;
}

type ProviderResponseCacheEntry = {
  value: any;
  expiresAt: number;
  staleUntil: number;
};

const PROVIDER_RESPONSE_CACHE_TTL_MS = 2 * 60 * 1000;
const PROVIDER_RESPONSE_STALE_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PROVIDER_RESPONSE_CACHE_ENTRIES = 250;

export class CatalogueDiscoveryService {
  private readonly cache = new Map<string, CacheEntry<unknown>>();
  private readonly providerResponseCache = new Map<string, ProviderResponseCacheEntry>();
  private readonly inFlightProviderRequests = new Map<string, Promise<any>>();
  private localCatalogueCache: { expiresAt: number; value: Promise<LocalCatalogueData> } | null = null;
  private readonly cacheTtlMs: number;
  private readonly providerResponseCacheTtlMs: number;
  private readonly providerResponseStaleTtlMs: number;
  private readonly providerCache?: ProviderResponseCachePort;
  private readonly fetchJson: (url: string) => Promise<any>;
  private readonly youtubeMusic: YouTubeMusicClient;

  constructor(
    private readonly catalogRepo: CatalogRepositoryPort,
    private readonly catalogService: CatalogService,
    private readonly pipelineRepo: PipelineRepositoryPort,
    private readonly pipelineService: PipelineService,
    options: CatalogueDiscoveryOptions = {},
  ) {
    this.cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.providerResponseCacheTtlMs = options.providerResponseCacheTtlMs ?? PROVIDER_RESPONSE_CACHE_TTL_MS;
    this.providerResponseStaleTtlMs = options.providerResponseStaleTtlMs ?? PROVIDER_RESPONSE_STALE_TTL_MS;
    this.providerCache = options.providerCache;
    this.youtubeMusic = new YouTubeMusicClient({ fetcher: options.youtubeMusicFetcher });
    const fetcher = options.fetcher ?? ((url: string) => fetchProviderJson(url));
    this.fetchJson = (url: string) => this.fetchProviderJsonCached(url, fetcher);
  }

  // Refresh a provider response once in the background. Stale values remain
  // available to callers while this promise is in flight.
  private startBackgroundProviderRefresh(
    url: string,
    fetcher: (url: string) => Promise<any>,
    replacingRequest?: Promise<any>,
  ): void {
    const existing = this.inFlightProviderRequests.get(url);
    if (existing && existing !== replacingRequest) return;

    const refresh = this.fetchAndCacheProviderJson(url, fetcher).finally(() => {
      if (this.inFlightProviderRequests.get(url) === refresh) {
        this.inFlightProviderRequests.delete(url);
      }
    });
    this.inFlightProviderRequests.set(url, refresh);
    void refresh.catch(() => {
      // Keep the stale entry available; a later request can retry the refresh.
    });
  }

  private async fetchAndCacheProviderJson(
    url: string,
    fetcher: (url: string) => Promise<any>,
  ): Promise<any> {
    const value = await fetcher(url);
    if (value?.error) throw new Error('External catalogue provider returned an error');

    if (this.providerResponseCache.size >= MAX_PROVIDER_RESPONSE_CACHE_ENTRIES) {
      const oldestKey = this.providerResponseCache.keys().next().value;
      if (oldestKey) this.providerResponseCache.delete(oldestKey);
    }

    const storedAt = Date.now();
    const entry: ProviderResponseCacheEntry = {
      value,
      expiresAt: storedAt + this.providerResponseCacheTtlMs,
      staleUntil: storedAt + this.providerResponseCacheTtlMs + this.providerResponseStaleTtlMs,
    };
    this.providerResponseCache.set(url, entry);

    if (this.providerCache) {
      const ttlSeconds = Math.max(1, Math.ceil((entry.staleUntil - storedAt) / 1000));
      await this.providerCache.set(url, JSON.stringify(entry), ttlSeconds).catch(() => {});
    }
    return value;
  }

  // Fresh values return immediately. Stale-but-usable values also return
  // immediately while one deduplicated refresh updates memory and Redis.
  private fetchProviderJsonCached(url: string, fetcher: (url: string) => Promise<any>): Promise<any> {
    const now = Date.now();
    const memoryCached = this.providerResponseCache.get(url);

    if (memoryCached && memoryCached.expiresAt > now) {
      return Promise.resolve(memoryCached.value);
    }

    if (memoryCached && memoryCached.staleUntil > now) {
      this.startBackgroundProviderRefresh(url, fetcher);
      return Promise.resolve(memoryCached.value);
    }

    const inFlight = this.inFlightProviderRequests.get(url);
    if (inFlight) return inFlight;

    let request!: Promise<any>;
    request = (async () => {
      let cached = memoryCached;

      if (!cached && this.providerCache) {
        try {
          const serialized = await this.providerCache.get(url);
          if (serialized) {
            const parsed = JSON.parse(serialized) as ProviderResponseCacheEntry;
            if (
              parsed &&
              typeof parsed.expiresAt === 'number' &&
              typeof parsed.staleUntil === 'number' &&
              parsed.staleUntil > Date.now() &&
              Object.prototype.hasOwnProperty.call(parsed, 'value')
            ) {
              cached = parsed;
              this.providerResponseCache.set(url, parsed);
            }
          }
        } catch {
          // Redis is an acceleration layer, never a hard dependency for discovery.
        }
      }

      if (cached && cached.expiresAt > Date.now()) return cached.value;

      if (cached && cached.staleUntil > Date.now()) {
        this.startBackgroundProviderRefresh(url, fetcher, request);
        return cached.value;
      }

      return this.fetchAndCacheProviderJson(url, fetcher);
    })().finally(() => {
      if (this.inFlightProviderRequests.get(url) === request) {
        this.inFlightProviderRequests.delete(url);
      }
    });

    this.inFlightProviderRequests.set(url, request);
    return request;
  }

  private getCached<T>(key: string): T | null {
    const entry = this.cache.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      this.cache.delete(key);
      return null;
    }
    return entry.value as T;
  }

  private setCached<T>(key: string, value: T, ttlMs = this.cacheTtlMs): T {
    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey) this.cache.delete(oldestKey);
    }
    this.cache.set(key, { value, expiresAt: Date.now() + ttlMs });
    return value;
  }

  private getLocalCatalogueData(): Promise<LocalCatalogueData> {
    const cached = this.localCatalogueCache;
    if (cached && cached.expiresAt > Date.now()) return cached.value;

    const value = this.loadLocalCatalogueData();
    const entry = { expiresAt: Number.POSITIVE_INFINITY, value };
    this.localCatalogueCache = entry;
    void value.then(
      () => {
        if (this.localCatalogueCache?.value === value) {
          entry.expiresAt = Date.now() + LOCAL_CATALOGUE_CACHE_TTL_MS;
        }
      },
      () => {
        if (this.localCatalogueCache?.value === value) this.localCatalogueCache = null;
      },
    );
    return value;
  }

  private async getUserOverlayData(userId: number): Promise<UserOverlayData> {
    const [catalogue, entries, jobBundles] = await Promise.all([
      this.getLocalCatalogueData(),
      this.catalogRepo.listLibraryEntries
        ? this.catalogRepo.listLibraryEntries(userId)
        : Promise.resolve([]),
      this.pipelineRepo.listDownloadJobsForUser
        ? this.pipelineRepo.listDownloadJobsForUser(userId)
        : this.pipelineRepo.listDownloadJobs(),
    ]);

    const latestTrackJobs: DownloadTrackJobRecord[] = [];
    for (const bundle of jobBundles) {
      for (const track of bundle.tracks) latestTrackJobs.push(track);
    }
    latestTrackJobs.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());

    // Build request-local indexes once. Discovery annotates several provider
    // shelves against the same user overlay; repeated Array.find() calls made
    // that work grow with every song, artist, album, entry and queued job.
    const entriesByIdentity = new Map<string, LibraryEntryRecord>();
    for (const entry of entries) {
      const key = identityKey(entry.entryType, entry.provider, entry.externalId);
      if (!entriesByIdentity.has(key)) entriesByIdentity.set(key, entry);
    }

    const localSongsById = new Map<number, SongDto>();
    for (const song of catalogue.localSongs) localSongsById.set(song.id, song);
    const localArtistsByName = new Map<string, (typeof catalogue.localArtists)[number]>();
    for (const artist of catalogue.localArtists) {
      const key = normalizeSearchText(artist.name);
      if (key && !localArtistsByName.has(key)) localArtistsByName.set(key, artist);
    }

    const localAlbumsByIdentity = new Map<string, (typeof catalogue.localAlbums)[number]>();
    const localAlbumsByTitle = new Map<string, (typeof catalogue.localAlbums)[number]>();
    for (const album of catalogue.localAlbums) {
      const titleKey = normalizeSearchText(album.title);
      const artistKey = normalizeSearchText(album.artistName);
      if (!titleKey) continue;
      if (!localAlbumsByTitle.has(titleKey)) localAlbumsByTitle.set(titleKey, album);
      const key = identityKey(titleKey, artistKey);
      if (!localAlbumsByIdentity.has(key)) localAlbumsByIdentity.set(key, album);
    }

    const downloadJobsByIdentity = new Map<string, DownloadTrackJobRecord>();
    const downloadJobsByTitle = new Map<string, DownloadTrackJobRecord[]>();
    for (const track of latestTrackJobs) {
      const meta = (track.metadata ?? {}) as Record<string, unknown>;
      if (meta.provider && meta.externalId) {
        const key = identityKey(meta.provider as string, meta.externalId as string);
        if (!downloadJobsByIdentity.has(key)) downloadJobsByIdentity.set(key, track);
      }
      if (meta.spotifyId) {
        const key = identityKey('spotify', meta.spotifyId as string);
        if (!downloadJobsByIdentity.has(key)) downloadJobsByIdentity.set(key, track);
      }
      const titleKey = normalizeSearchText(track.title);
      if (titleKey) {
        const matchingTitleJobs = downloadJobsByTitle.get(titleKey);
        if (matchingTitleJobs) matchingTitleJobs.push(track);
        else downloadJobsByTitle.set(titleKey, [track]);
      }
    }

    return {
      ...catalogue,
      entries,
      latestTrackJobs,
      entriesByIdentity,
      localSongsById,
      localArtistsByName,
      localAlbumsByIdentity,
      localAlbumsByTitle,
      downloadJobsByIdentity,
      downloadJobsByTitle,
    };
  }

  private async loadLocalCatalogueData(): Promise<LocalCatalogueData> {
    const [rawSongs, localArtists, localAlbums] = await Promise.all([
      this.catalogRepo.listSongs(),
      this.catalogRepo.listArtists(),
      this.catalogRepo.listAlbums(),
    ]);
    const availableSongs = rawSongs.filter((song) => !song.isHidden);
    const localSongs = await this.catalogService.toSongDtos(availableSongs);
    return { localSongs, localArtists, localAlbums };
  }

  private findMatchingDownloadTrack(
    candidate: MatchCandidateInput,
    provider: DiscoveryProvider,
    externalId: string,
    trackJobs: DownloadTrackJobRecord[],
    trackJobsByIdentity: Map<string, DownloadTrackJobRecord>,
    trackJobsByTitle: Map<string, DownloadTrackJobRecord[]>,
  ): DownloadTrackJobRecord | null {
    const byExternal =
      trackJobsByIdentity.get(identityKey(provider, externalId)) ??
      (provider === 'youtube'
        ? trackJobs.find((track) => track.youtubeUrl?.includes(externalId))
        : null);
    if (byExternal) return byExternal;

    const targetTitle = normalizeSearchText(candidate.title);
    const targetArtist = normalizeSearchText(candidate.artist);
    if (!targetTitle || !targetArtist) return null;
    // Keep the old first-match behavior for partial artist matches while
    // narrowing the scan to jobs with the same normalized title.
    return (
      trackJobsByTitle.get(targetTitle)?.find((track) => {
        const artist = normalizeSearchText(track.artist);
        return artist === targetArtist || artist.includes(targetArtist) || targetArtist.includes(artist);
      }) ?? null
    );
  }

  private annotateSongItem(
    raw: DiscoveryTrackRow,
    overlay: Awaited<ReturnType<CatalogueDiscoveryService['getUserOverlayData']>>,
  ): DiscoveryTrackRow {
    const entry =
      overlay.entriesByIdentity.get(identityKey('song', raw.provider, raw.externalId)) ?? null;

    const matchInput: MatchCandidateInput = {
      title: raw.title,
      artist: raw.artist ?? raw.subtitle,
      artists: raw.artists,
      album: raw.album,
      duration: raw.duration,
      isrc: raw.isrc,
      versionTag: raw.versionTag,
    };

    const match = findBestCanonicalSongMatch(
      matchInput,
      overlay.localSongs,
      entry?.manualOverrideSongId ?? entry?.songId ?? raw.localSongId ?? null,
    );
    const localSong = match ? overlay.localSongsById.get(match.songId) ?? null : null;

    const downloadTrack = this.findMatchingDownloadTrack(
      matchInput,
      raw.provider,
      raw.externalId,
      overlay.latestTrackJobs,
      overlay.downloadJobsByIdentity,
      overlay.downloadJobsByTitle,
    );

    const state = resolveCatalogueItemState({
      localSong,
      downloadTrack,
      libraryEntry: entry,
    });

    return {
      ...raw,
      state,
      inLibrary: Boolean(entry || localSong),
      libraryEntryId: entry?.id ?? null,
      localSongId: localSong?.id ?? null,
      localArtistId: localSong?.artistId ?? null,
      localAlbumId: localSong?.albumId ?? null,
      matchConfidence: match?.confidence ?? entry?.matchConfidence ?? null,
      matchReason: match?.reason ?? null,
      downloadJobId: downloadTrack?.downloadJobId ?? entry?.downloadJobId ?? null,
      downloadError: downloadTrack?.error ?? null,
      hasOriginal: localSong?.hasOriginal,
      hasInstrumental: localSong?.hasInstrumental,
      hasVocal: localSong?.hasVocal,
    };
  }

  private annotateEntityItem(
    raw: DiscoveryItemDto,
    overlay: Awaited<ReturnType<CatalogueDiscoveryService['getUserOverlayData']>>,
  ): DiscoveryItemDto {
    if (raw.type === 'song') {
      return this.annotateSongItem(raw, overlay);
    }
    const entry =
      overlay.entriesByIdentity.get(identityKey(raw.type, raw.provider, raw.externalId)) ?? null;

    let localArtistId: number | null = raw.localArtistId ?? null;
    let localAlbumId: number | null = raw.localAlbumId ?? null;
    let state: CatalogueItemState = entry ? 'added_to_library' : 'catalogue_only';

    if (raw.type === 'artist') {
      const needle = normalizeSearchText(raw.title);
      const local = overlay.localArtistsByName.get(needle);
      if (local) {
        localArtistId = local.id;
        state = local.songCount > 0 ? 'ready_for_playback' : 'available_locally';
      }
    } else if (raw.type === 'album') {
      const albNeedle = normalizeSearchText(raw.title);
      const artistNeedle = normalizeSearchText(raw.artist ?? raw.subtitle);
      const local = artistNeedle
        ? overlay.localAlbumsByIdentity.get(identityKey(albNeedle, artistNeedle))
        : overlay.localAlbumsByTitle.get(albNeedle);
      if (local) {
        localAlbumId = local.id;
        state = local.songCount > 0 ? 'ready_for_playback' : 'available_locally';
      }
    }

    return {
      ...raw,
      state,
      inLibrary: Boolean(entry || localArtistId || localAlbumId),
      libraryEntryId: entry?.id ?? null,
      localArtistId,
      localAlbumId,
    };
  }

  private mapDeezerTrack(track: any): DiscoveryTrackRow | null {
    const id = track?.id;
    const title = String(track?.title ?? track?.title_short ?? '').trim();
    const artistName = String(track?.artist?.name ?? '').trim();
    if (!id || !title || !artistName) return null;
    const ver = extractVersionSignature(title);
    const artwork =
      sanitizeHttpsArtworkUrl(track?.album?.cover_xl) ||
      sanitizeHttpsArtworkUrl(track?.album?.cover_big) ||
      sanitizeHttpsArtworkUrl(track?.album?.cover_medium) ||
      sanitizeHttpsArtworkUrl(track?.artist?.picture_big) ||
      null;
    const preview = typeof track?.preview === 'string' && track.preview.startsWith('https://')
      ? track.preview
      : null;

    return {
      id: `deezer:song:${id}`,
      type: 'song',
      provider: 'deezer',
      externalId: String(id),
      title,
      subtitle: artistName,
      artist: artistName,
      artists: Array.isArray(track?.contributors)
        ? track.contributors.map((c: any) => String(c?.name ?? '').trim()).filter(Boolean)
        : [artistName],
      album: track?.album?.title ? String(track.album.title).trim() : null,
      artworkUrl: artwork,
      duration: typeof track?.duration === 'number' && track.duration > 0 ? Math.round(track.duration) : 0,
      releaseYear: parseReleaseYear(track?.release_date ?? track?.album?.release_date),
      isrc: normalizeIsrc(track?.isrc),
      versionTag: ver.tag,
      externalUrl: typeof track?.link === 'string' ? track.link : `https://www.deezer.com/track/${id}`,
      previewUrl: preview,
      trackNumber: typeof track?.track_position === 'number' ? track.track_position : null,
      discNumber: typeof track?.disk_number === 'number' ? track.disk_number : null,
      state: 'catalogue_only',
      inLibrary: false,
    };
  }

  private mapDeezerAlbum(album: any, fallbackArtist?: string): DiscoveryItemDto | null {
    const id = album?.id;
    const title = String(album?.title ?? '').trim();
    const artistName = String(album?.artist?.name ?? fallbackArtist ?? '').trim() || 'Various Artists';
    if (!id || !title) return null;
    const artwork =
      sanitizeHttpsArtworkUrl(album?.cover_xl) ||
      sanitizeHttpsArtworkUrl(album?.cover_big) ||
      sanitizeHttpsArtworkUrl(album?.cover_medium) ||
      null;
    return {
      id: `deezer:album:${id}`,
      type: 'album',
      provider: 'deezer',
      externalId: String(id),
      title,
      subtitle: artistName,
      artist: artistName,
      artworkUrl: artwork,
      releaseYear: parseReleaseYear(album?.release_date),
      trackCount: typeof album?.nb_tracks === 'number' ? album.nb_tracks : undefined,
      externalUrl: typeof album?.link === 'string' ? album.link : `https://www.deezer.com/album/${id}`,
      state: 'catalogue_only',
      inLibrary: false,
    };
  }

  private mapDeezerArtist(artist: any): DiscoveryItemDto | null {
    const id = artist?.id;
    const name = String(artist?.name ?? '').trim();
    if (!id || !name) return null;
    const artwork =
      sanitizeHttpsArtworkUrl(artist?.picture_xl) ||
      sanitizeHttpsArtworkUrl(artist?.picture_big) ||
      sanitizeHttpsArtworkUrl(artist?.picture_medium) ||
      null;
    return {
      id: `deezer:artist:${id}`,
      type: 'artist',
      provider: 'deezer',
      externalId: String(id),
      title: name,
      subtitle: typeof artist?.nb_fan === 'number' && artist.nb_fan > 0
        ? `${artist.nb_fan.toLocaleString()} fans`
        : 'Artist',
      artist: name,
      artworkUrl: artwork,
      trackCount: typeof artist?.nb_album === 'number' ? artist.nb_album : undefined,
      externalUrl: typeof artist?.link === 'string' ? artist.link : `https://www.deezer.com/artist/${id}`,
      state: 'catalogue_only',
      inLibrary: false,
    };
  }

  private mapDeezerPlaylist(pl: any): DiscoveryItemDto | null {
    const id = pl?.id;
    const title = String(pl?.title ?? '').trim();
    if (!id || !title) return null;
    const owner = String(pl?.user?.name ?? 'Curated Playlist').trim();
    const artwork =
      sanitizeHttpsArtworkUrl(pl?.picture_xl) ||
      sanitizeHttpsArtworkUrl(pl?.picture_big) ||
      sanitizeHttpsArtworkUrl(pl?.picture_medium) ||
      null;
    return {
      id: `deezer:playlist:${id}`,
      type: 'playlist',
      provider: 'deezer',
      externalId: String(id),
      title,
      subtitle: owner,
      artist: owner,
      artworkUrl: artwork,
      trackCount: typeof pl?.nb_tracks === 'number' ? pl.nb_tracks : undefined,
      externalUrl: typeof pl?.link === 'string' ? pl.link : `https://www.deezer.com/playlist/${id}`,
      state: 'catalogue_only',
      inLibrary: false,
    };
  }

  private isArtistBlocked(name: string | undefined | null, blockedArtists?: Set<string>): boolean {
    if (!blockedArtists || blockedArtists.size === 0 || !name) return false;
    return blockedArtists.has(normalizeSearchText(name));
  }

  private filterBlockedSongs(
    items: DiscoveryTrackRow[],
    blockedArtists?: Set<string>,
  ): DiscoveryTrackRow[] {
    if (!blockedArtists || blockedArtists.size === 0) return items;
    return items.filter(
      (item) =>
        !this.isArtistBlocked(item.artist ?? item.subtitle, blockedArtists) &&
        !(item.artists ?? []).some((a) => this.isArtistBlocked(a, blockedArtists)),
    );
  }

  private filterBlockedEntities(
    items: DiscoveryItemDto[],
    blockedArtists?: Set<string>,
  ): DiscoveryItemDto[] {
    if (!blockedArtists || blockedArtists.size === 0) return items;
    return items.filter((item) => {
      if (item.type === 'artist') {
        return !this.isArtistBlocked(item.title, blockedArtists);
      }
      return !this.isArtistBlocked(item.artist ?? item.subtitle, blockedArtists);
    });
  }

  // Warm only shared, provider-owned catalogue responses. User overlays and
  // personalized recommendations are deliberately excluded from this cache.
  async warmSharedCatalogueCache(): Promise<{ attempted: number; unavailable: number }> {
    const urls = [
      'https://api.deezer.com/editorial/0/releases?limit=48',
      'https://api.deezer.com/chart/0/albums?limit=48',
      'https://api.deezer.com/chart/0/tracks?limit=24',
      'https://api.deezer.com/chart/0/albums?limit=18',
      'https://api.deezer.com/chart/0/artists?limit=18',
      'https://api.deezer.com/chart/0/playlists?limit=14',
    ];
    const results = await Promise.allSettled(urls.map((url) => this.fetchJson(url)));
    return {
      attempted: urls.length,
      unavailable: results.filter((result) => result.status === 'rejected').length,
    };
  }

  async getLatestAlbums(
    userId: number,
    options?: { blockedArtists?: Set<string>; limit?: number },
  ): Promise<{ albums: DiscoveryItemDto[]; providerWarnings: string[]; cachedAt: string }> {
    const limit = Math.max(1, Math.min(options?.limit ?? 48, 60));
    const overlayPromise = this.getUserOverlayData(userId);
    const cacheKey = 'discovery:latest-albums:v1';
    let cached = this.getCached<{ albums: DiscoveryItemDto[]; providerWarnings: string[]; cachedAt: string }>(cacheKey);
    if (!cached) {
      const providerWarnings: string[] = [];
      let rawAlbums: DiscoveryItemDto[] = [];
      try {
        const releases = await this.fetchJson('https://api.deezer.com/editorial/0/releases?limit=' + limit);
        if (releases?.error) throw new Error('Deezer refused the latest releases request');
        rawAlbums = (Array.isArray(releases?.data) ? releases.data : [])
          .map((row: any) => this.mapDeezerAlbum(row))
          .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
      } catch {
        providerWarnings.push('Deezer latest releases are temporarily unavailable.');
      }
      if (rawAlbums.length === 0) {
        try {
          const chart = await this.fetchJson('https://api.deezer.com/chart/0/albums?limit=' + limit);
          if (chart?.error) throw new Error('Deezer refused the album chart request');
          rawAlbums = (Array.isArray(chart?.data) ? chart.data : [])
            .map((row: any) => this.mapDeezerAlbum(row))
            .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
          if (rawAlbums.length > 0) providerWarnings.push('Showing popular albums while latest releases are unavailable.');
        } catch {
          providerWarnings.push('No external album catalogue is available right now.');
        }
      }
      cached = { albums: rawAlbums, providerWarnings, cachedAt: new Date().toISOString() };
      if (rawAlbums.length > 0) this.setCached(cacheKey, cached, 60 * 60 * 1000);
    }
    const overlay = await overlayPromise;
    return {
      albums: this.filterBlockedEntities(cached.albums, options?.blockedArtists)
        .slice(0, limit)
        .map((item) => this.annotateEntityItem(item, overlay)),
      providerWarnings: cached.providerWarnings,
      cachedAt: cached.cachedAt,
    };
  }


  async getRecommendedAlbums(
    userId: number,
    options?: { blockedArtists?: Set<string>; limit?: number },
  ): Promise<{ albums: DiscoveryItemDto[]; basedOn: number; cachedAt: string }> {
    const limit = Math.max(1, Math.min(options?.limit ?? 24, 48));
    const listens: ListenEventRecord[] = this.catalogRepo.listListenEvents
      ? await this.catalogRepo.listListenEvents(userId)
      : [];
    const recent = [...listens].sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime()).slice(0, 50);
    const seeds = new Map<string, { name: string; score: number; playedAt: number }>();
    const excludedAlbums = new Set<string>();
    const now = Date.now();
    for (const listen of recent) {
      const artist = String(listen.artist ?? '').trim();
      const key = normalizeSearchText(artist);
      const albumKey = normalizeSearchText(String(listen.album ?? '') + ' ' + artist);
      if (albumKey) excludedAlbums.add(albumKey);
      if (!key) continue;
      const playedAt = listen.playedAt.getTime();
      const weight = Math.pow(0.5, Math.max(0, (now - playedAt) / 86_400_000) / 45);
      const current = seeds.get(key);
      if (current) {
        current.score += weight;
        current.playedAt = Math.max(current.playedAt, playedAt);
      } else {
        seeds.set(key, { name: artist, score: weight, playedAt });
      }
    }
    const ranked = new Map<string, { item: DiscoveryItemDto; score: number }>();
    const orderedSeeds = [...seeds.entries()]
      .sort((a, b) => b[1].score - a[1].score || b[1].playedAt - a[1].playedAt)
      .slice(0, 10);
    for (let offset = 0; offset < orderedSeeds.length; offset += 4) {
      const batch = orderedSeeds.slice(offset, offset + 4);
      const results = await Promise.allSettled(batch.map(async ([seedKey, seed]) => {
        const search = await this.fetchJson('https://api.deezer.com/search/artist?q=' + encodeURIComponent(seed.name) + '&limit=8');
        if (search?.error) throw new Error('Deezer refused the artist search request');
        const exact = (Array.isArray(search?.data) ? search.data : []).find(
          (row: any) => normalizeSearchText(String(row?.name ?? '')) === seedKey,
        );
        if (!exact?.id) return [];
        const response = await this.fetchJson('https://api.deezer.com/artist/' + encodeURIComponent(String(exact.id)) + '/albums?limit=50');
        if (response?.error) throw new Error('Deezer refused the artist albums request');
        return (Array.isArray(response?.data) ? response.data : [])
          .map((row: any) => this.mapDeezerAlbum(row, seed.name))
          .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item))
          .map((item: DiscoveryItemDto) => ({ item, score: seed.score }));
      }));
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const candidate of result.value) {
          const albumKey = normalizeSearchText(candidate.item.title + ' ' + (candidate.item.artist ?? ''));
          if (excludedAlbums.has(albumKey) || this.isArtistBlocked(candidate.item.artist, options?.blockedArtists)) continue;
          const existing = ranked.get(candidate.item.externalId);
          if (existing) existing.score += candidate.score;
          else ranked.set(candidate.item.externalId, candidate);
        }
      }
    }
    const overlay = await this.getUserOverlayData(userId);
    const albums = [...ranked.values()]
      .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
      .slice(0, limit)
      .map(({ item }) => this.annotateEntityItem(item, overlay));
    return { albums, basedOn: recent.length, cachedAt: new Date().toISOString() };
  }

  async getRecommendedSongs(
    userId: number,
    options?: { blockedArtists?: Set<string>; limit?: number },
  ): Promise<{ songs: DiscoveryTrackRow[]; basedOn: number; cachedAt: string }> {
    const limit = Math.max(1, Math.min(options?.limit ?? 30, 60));
    const listens: ListenEventRecord[] = this.catalogRepo.listListenEvents
      ? await this.catalogRepo.listListenEvents(userId)
      : [];
    const recent = [...listens].sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime()).slice(0, 50);
    const seeds = new Map<string, { name: string; score: number; playedAt: number }>();
    const excludedTracks = new Set(recent.map((listen) =>
      normalizeSearchText(String(listen.title ?? '') + ' ' + String(listen.artist ?? '')),
    ).filter(Boolean));
    const now = Date.now();
    for (const listen of recent) {
      const artist = String(listen.artist ?? '').trim();
      const key = normalizeSearchText(artist);
      if (!key) continue;
      const playedAt = listen.playedAt.getTime();
      const weight = Math.pow(0.5, Math.max(0, (now - playedAt) / 86_400_000) / 45);
      const current = seeds.get(key);
      if (current) {
        current.score += weight;
        current.playedAt = Math.max(current.playedAt, playedAt);
      } else {
        seeds.set(key, { name: artist, score: weight, playedAt });
      }
    }
    const ranked = new Map<string, { item: DiscoveryTrackRow; score: number }>();
    const orderedSeeds = [...seeds.entries()]
      .sort((a, b) => b[1].score - a[1].score || b[1].playedAt - a[1].playedAt)
      .slice(0, 10);
    for (let offset = 0; offset < orderedSeeds.length; offset += 4) {
      const batch = orderedSeeds.slice(offset, offset + 4);
      const results = await Promise.allSettled(batch.map(async ([seedKey, seed]) => {
        const search = await this.fetchJson('https://api.deezer.com/search/artist?q=' + encodeURIComponent(seed.name) + '&limit=8');
        if (search?.error) throw new Error('Deezer refused the artist search request');
        const exact = (Array.isArray(search?.data) ? search.data : []).find(
          (row: any) => normalizeSearchText(String(row?.name ?? '')) === seedKey,
        );
        if (!exact?.id) return [];
        const response = await this.fetchJson('https://api.deezer.com/artist/' + encodeURIComponent(String(exact.id)) + '/top?limit=50');
        if (response?.error) throw new Error('Deezer refused the artist top tracks request');
        return (Array.isArray(response?.data) ? response.data : [])
          .map((row: any) => this.mapDeezerTrack(row))
          .filter((item: DiscoveryTrackRow | null): item is DiscoveryTrackRow => Boolean(item))
          .map((item: DiscoveryTrackRow) => ({ item, score: seed.score }));
      }));
      for (const result of results) {
        if (result.status !== 'fulfilled') continue;
        for (const candidate of result.value) {
          const trackKey = normalizeSearchText(candidate.item.title + ' ' + (candidate.item.artist ?? ''));
          if (excludedTracks.has(trackKey) || this.isArtistBlocked(candidate.item.artist, options?.blockedArtists)) continue;
          const existing = ranked.get(candidate.item.externalId);
          if (existing) existing.score += candidate.score;
          else ranked.set(candidate.item.externalId, candidate);
        }
      }
    }
    const overlay = await this.getUserOverlayData(userId);
    const songs = [...ranked.values()]
      .sort((a, b) => b.score - a.score || a.item.title.localeCompare(b.item.title))
      .slice(0, limit)
      .map(({ item }) => this.annotateSongItem(item, overlay));
    return { songs, basedOn: recent.length, cachedAt: new Date().toISOString() };
  }

  async getRecommendedArtists(
    userId: number,
    options?: { blockedArtists?: Set<string>; limit?: number },
  ): Promise<{ artists: DiscoveryItemDto[]; basedOn: number; cachedAt: string }> {
    const limit = Math.max(1, Math.min(options?.limit ?? 36, 48));
    const listens: ListenEventRecord[] = this.catalogRepo.listListenEvents
      ? await this.catalogRepo.listListenEvents(userId)
      : [];
    const recent = [...listens]
      .sort((a, b) => b.playedAt.getTime() - a.playedAt.getTime())
      .slice(0, 50);
    if (recent.length === 0) {
      return { artists: [], basedOn: 0, cachedAt: new Date().toISOString() };
    }

    const now = Date.now();
    const seedScores = new Map<string, { name: string; score: number; playedAt: number }>();
    for (const listen of recent) {
      const name = String(listen.artist ?? '').trim();
      const key = normalizeSearchText(name);
      if (!key) continue;
      const playedAt = listen.playedAt.getTime();
      const ageDays = Math.max(0, (now - playedAt) / 86_400_000);
      const weight = Math.pow(0.5, ageDays / 45);
      const previous = seedScores.get(key);
      if (previous) {
        previous.score += weight;
        previous.playedAt = Math.max(previous.playedAt, playedAt);
      } else {
        seedScores.set(key, { name, score: weight, playedAt });
      }
    }

    const seeds = [...seedScores.entries()]
      .sort((a, b) => b[1].score - a[1].score || b[1].playedAt - a[1].playedAt)
      .slice(0, 15);
    const excluded = new Set(seedScores.keys());
    const relatedBySeed: Array<{ seedKey: string; weight: number; items: DiscoveryItemDto[] }> = [];

    // Keep provider traffic bounded while allowing several listening-history seeds.
    for (let offset = 0; offset < seeds.length; offset += 4) {
      const batch = seeds.slice(offset, offset + 4);
      const results = await Promise.allSettled(batch.map(async ([seedKey, seed]) => {
        const cacheKey = 'discovery:related-artists:' + seedKey;
        const cachedItems = this.getCached<DiscoveryItemDto[]>(cacheKey);
        let items: DiscoveryItemDto[];
        if (cachedItems) {
          items = cachedItems;
        } else {
          const search = await this.fetchJson(
            'https://api.deezer.com/search/artist?q=' + encodeURIComponent(seed.name) + '&limit=8',
          );
          if (search?.error) throw new Error('Deezer refused the artist search request');
          const exact = (Array.isArray(search?.data) ? search.data : []).find(
            (row: any) => normalizeSearchText(String(row?.name ?? '')) === seedKey,
          );
          if (!exact?.id) return { seedKey, weight: seed.score, items: [] as DiscoveryItemDto[] };
          const related = await this.fetchJson(
            'https://api.deezer.com/artist/' + encodeURIComponent(String(exact.id)) + '/related?limit=20',
          );
          if (related?.error) throw new Error('Deezer refused the related artists request');
          items = (Array.isArray(related?.data) ? related.data : [])
            .map((row: any) => this.mapDeezerArtist(row))
            .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
          this.setCached(cacheKey, items, 7 * 24 * 60 * 60 * 1000);
        }
        return { seedKey, weight: seed.score, items };
      }));
      for (const result of results) {
        if (result.status === 'fulfilled') relatedBySeed.push(result.value);
      }
    }

    const ranked = new Map<string, { item: DiscoveryItemDto; score: number; appearances: number; popularity: number }>();
    for (const group of relatedBySeed) {
      for (const item of group.items) {
        const key = normalizeSearchText(item.title);
        if (!key || excluded.has(key) || this.isArtistBlocked(item.title, options?.blockedArtists)) continue;
        const popularity = Number(String(item.subtitle ?? '').replace(/[^0-9]/g, '')) || 0;
        const current = ranked.get(item.externalId);
        if (current) {
          current.score += group.weight;
          current.appearances += 1;
          current.popularity = Math.max(current.popularity, popularity);
        } else {
          ranked.set(item.externalId, { item, score: group.weight, appearances: 1, popularity });
        }
      }
    }

    const artists = [...ranked.values()]
      .sort((a, b) => b.score - a.score || b.appearances - a.appearances || b.popularity - a.popularity || a.item.title.localeCompare(b.item.title))
      .slice(0, limit)
      .map(({ item }) => item);
    return { artists, basedOn: recent.length, cachedAt: new Date().toISOString() };
  }

  async getDiscoveryHome(
    userId: number,
    options?: { blockedArtists?: Set<string> },
  ): Promise<DiscoveryHomePayload> {
    const overlayPromise = this.getUserOverlayData(userId);
    const cacheKey = 'discovery:home:v1';
    let rawHome = this.getCached<{
      trendingTracks: DiscoveryTrackRow[];
      popularAlbums: DiscoveryItemDto[];
      featuredArtists: DiscoveryItemDto[];
      curatedPlaylists: DiscoveryItemDto[];
      providerWarnings: string[];
      cachedAt: string;
    }>(cacheKey);

    if (!rawHome) {
      const providerWarnings: string[] = [];
      let trendingTracks: DiscoveryTrackRow[] = [];
      let popularAlbums: DiscoveryItemDto[] = [];
      let featuredArtists: DiscoveryItemDto[] = [];
      let curatedPlaylists: DiscoveryItemDto[] = [];

      const [tracksRes, albumsRes, artistsRes, playlistsRes] = await Promise.allSettled([
        this.fetchJson('https://api.deezer.com/chart/0/tracks?limit=24'),
        this.fetchJson('https://api.deezer.com/chart/0/albums?limit=18'),
        this.fetchJson('https://api.deezer.com/chart/0/artists?limit=18'),
        this.fetchJson('https://api.deezer.com/chart/0/playlists?limit=14'),
      ]);

      if (tracksRes.status === 'fulfilled' && Array.isArray(tracksRes.value?.data)) {
        trendingTracks = tracksRes.value.data
          .map((item: any) => this.mapDeezerTrack(item))
          .filter((item: DiscoveryTrackRow | null): item is DiscoveryTrackRow => Boolean(item));
      } else {
        providerWarnings.push('Primary chart tracks endpoint unavailable; trying Apple/iTunes fallback.');
      }

      if (albumsRes.status === 'fulfilled' && Array.isArray(albumsRes.value?.data)) {
        popularAlbums = albumsRes.value.data
          .map((item: any) => this.mapDeezerAlbum(item))
          .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
      }

      if (artistsRes.status === 'fulfilled' && Array.isArray(artistsRes.value?.data)) {
        featuredArtists = artistsRes.value.data
          .map((item: any) => this.mapDeezerArtist(item))
          .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
      }

      if (playlistsRes.status === 'fulfilled' && Array.isArray(playlistsRes.value?.data)) {
        curatedPlaylists = playlistsRes.value.data
          .map((item: any) => this.mapDeezerPlaylist(item))
          .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
      }

      // iTunes fallback if Deezer chart returned empty
      if (trendingTracks.length === 0) {
        try {
          const itunesData = await this.fetchJson(
            'https://itunes.apple.com/search?term=top+hits&entity=song&limit=20',
          );
          if (Array.isArray(itunesData?.results)) {
            trendingTracks = itunesData.results
              .filter((r: any) => r?.trackId && r?.trackName && r?.artistName)
              .map((r: any): DiscoveryTrackRow => {
                const ver = extractVersionSignature(String(r.trackName));
                return {
                  id: `itunes:song:${r.trackId}`,
                  type: 'song',
                  provider: 'itunes',
                  externalId: String(r.trackId),
                  title: String(r.trackName),
                  subtitle: String(r.artistName),
                  artist: String(r.artistName),
                  album: r.collectionName ? String(r.collectionName) : null,
                  artworkUrl: upgradeItunesArtwork(r.artworkUrl100),
                  duration: typeof r.trackTimeMillis === 'number' ? Math.round(r.trackTimeMillis / 1000) : 0,
                  releaseYear: parseReleaseYear(r.releaseDate),
                  versionTag: ver.tag,
                  externalUrl: typeof r.trackViewUrl === 'string' ? r.trackViewUrl : null,
                  previewUrl: typeof r.previewUrl === 'string' && r.previewUrl.startsWith('https://') ? r.previewUrl : null,
                  state: 'catalogue_only',
                  inLibrary: false,
                };
              });
          }
        } catch {
          providerWarnings.push('External discovery providers could not be reached right now; showing local catalogue only.');
        }
      }

      rawHome = {
        trendingTracks,
        popularAlbums,
        featuredArtists,
        curatedPlaylists,
        providerWarnings,
        cachedAt: new Date().toISOString(),
      };
      if (trendingTracks.length > 0 || popularAlbums.length > 0 || featuredArtists.length > 0) {
        this.setCached(cacheKey, rawHome);
      }
    }

    const overlay = await overlayPromise;
    const recentlyAdded = [...overlay.localSongs]
      .filter((song) => !this.isArtistBlocked(song.artist, options?.blockedArtists))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)
      .slice(0, 12);

    return {
      trendingTracks: this.filterBlockedSongs(rawHome.trendingTracks, options?.blockedArtists).map((item) =>
        this.annotateSongItem(item, overlay),
      ),
      popularAlbums: this.filterBlockedEntities(rawHome.popularAlbums, options?.blockedArtists).map((item) =>
        this.annotateEntityItem(item, overlay),
      ),
      featuredArtists: this.filterBlockedEntities(rawHome.featuredArtists, options?.blockedArtists).map((item) =>
        this.annotateEntityItem(item, overlay),
      ),
      curatedPlaylists: this.filterBlockedEntities(rawHome.curatedPlaylists, options?.blockedArtists).map((item) =>
        this.annotateEntityItem(item, overlay),
      ),
      recentlyAdded,
      providerWarnings: rawHome.providerWarnings,
      cachedAt: rawHome.cachedAt,
    };
  }

  private mapYouTubeMusicItem(item: ReturnType<typeof parseYouTubeMusicSearchResponse>[number]): DiscoveryItemDto | null {
    const resultType = item.resultType;
    const externalId = resultType === 'song' || resultType === 'video'
      ? item.videoId
      : item.browseId;
    if (!externalId || !item.title) return null;

    const artistNames = (item.artists ?? []).map((artist) => artist.name).filter(Boolean);
    const artist = artistNames.join(', ');
    const artworkUrl = sanitizeHttpsArtworkUrl(item.thumbnails[item.thumbnails.length - 1]?.url);
    const type: DiscoveryEntityType = resultType === 'artist'
      ? 'artist'
      : resultType === 'album'
        ? 'album'
        : resultType === 'playlist'
          ? 'playlist'
          : 'song';
    const externalUrl = resultType === 'artist'
      ? `https://music.youtube.com/channel/${externalId}`
      : resultType === 'album'
        ? `https://music.youtube.com/browse/${externalId}`
        : resultType === 'playlist'
          ? `https://music.youtube.com/browse/${externalId}`
          : `https://music.youtube.com/watch?v=${externalId}`;

    return {
      id: `youtube:${type}:${externalId}`,
      type,
      provider: 'youtube',
      externalId,
      title: item.title,
      subtitle: artist || item.author || item.type || '',
      artist: artist || undefined,
      artists: artistNames.length ? artistNames : undefined,
      isExplicit: item.isExplicit ?? false,
      isAvailable: item.isAvailable ?? true,
      artistUrls: Object.fromEntries((item.artists ?? [])
        .filter((artist) => artist.id)
        .map((artist) => [artist.name, `https://music.youtube.com/channel/${artist.id}`])),
      album: item.album?.name ?? null,
      albumUrl: item.album?.id ? `https://music.youtube.com/browse/${item.album.id}` : null,
      releaseType: resultType === 'album' ? item.type ?? null : null,
      artworkUrl,
      duration: item.durationSeconds ?? 0,
      releaseYear: parseReleaseYear(item.year),
      isrc: null,
      versionTag: null,
      externalUrl,
      previewUrl: null,
      trackCount: item.itemCount ?? undefined,
      state: 'catalogue_only',
      inLibrary: false,
    };
  }

  private mapYouTubeMusicVideo(item: ReturnType<typeof parseYouTubeMusicSearchResponse>[number]): {
    id: string;
    title: string;
    artist: string | null;
    artists: string[];
    artworkUrl: string | null;
    previewUrl: null;
    externalUrl: string;
    duration: number | null;
    official: boolean;
    views: string | null;
  } | null {
    if (!item.videoId || !item.title) return null;
    const artists = (item.artists ?? []).map((artist) => artist.name).filter(Boolean);
    return {
      id: `youtube:video:${item.videoId}`,
      title: item.title,
      artist: artists.join(', ') || null,
      artists,
      artworkUrl: sanitizeHttpsArtworkUrl(item.thumbnails.at(-1)?.url),
      previewUrl: null,
      externalUrl: `https://music.youtube.com/watch?v=${item.videoId}`,
      duration: item.durationSeconds ?? null,
      official: item.videoType === 'MUSIC_VIDEO_TYPE_OMV',
      views: item.views ?? null,
    };
  }

  /**
   * Downtify Finder search: Deezer-only free-text search returning the
   * provider's song, album and artist result groups. Kept separate from the
   * YouTube Music catalogue search used by the legacy discovery experience.
   */
  async searchFinder(query: string, limit = 25): Promise<{
    songs: Array<DiscoveryTrackRow & { deezer_artist_id: number | null; deezer_album_id: number | null }>;
    albums: Array<DiscoveryItemDto & { fans: number | null }>;
    artists: Array<DiscoveryItemDto & { fans: number | null; album_count: number | null }>;
  }> {
    const trimmed = query.trim();
    const boundedLimit = Math.max(1, Math.min(Math.trunc(limit) || 25, 50));
    if (!trimmed) return { songs: [], albums: [], artists: [] };

    const encoded = encodeURIComponent(trimmed);
    const [trackResponse, albumResponse, artistResponse] = await Promise.all([
      this.fetchJson(`https://api.deezer.com/search/track?q=${encoded}&limit=${boundedLimit}`),
      this.fetchJson(`https://api.deezer.com/search/album?q=${encoded}&limit=${boundedLimit}`),
      this.fetchJson(`https://api.deezer.com/search/artist?q=${encoded}&limit=${boundedLimit}`),
    ]);

    const songs = (Array.isArray(trackResponse?.data) ? trackResponse.data : [])
      .map((raw: any) => {
        const mapped = this.mapDeezerTrack(raw);
        if (!mapped) return null;
        return {
          ...mapped,
          deezer_artist_id: Number.isFinite(Number(raw?.artist?.id)) ? Number(raw.artist.id) : null,
          deezer_album_id: Number.isFinite(Number(raw?.album?.id)) ? Number(raw.album.id) : null,
        };
      })
      .filter((row: any): row is NonNullable<typeof row> => row !== null);

    const albums = (Array.isArray(albumResponse?.data) ? albumResponse.data : [])
      .map((raw: any) => {
        const mapped = this.mapDeezerAlbum(raw);
        if (!mapped) return null;
        return {
          ...mapped,
          fans: Number.isFinite(Number(raw?.fans)) ? Number(raw.fans) : null,
        };
      })
      .filter((row: any): row is NonNullable<typeof row> => row !== null);

    const artists = (Array.isArray(artistResponse?.data) ? artistResponse.data : [])
      .map((raw: any) => {
        const mapped = this.mapDeezerArtist(raw);
        if (!mapped) return null;
        return {
          ...mapped,
          fans: Number.isFinite(Number(raw?.nb_fan)) ? Number(raw.nb_fan) : null,
          album_count: Number.isFinite(Number(raw?.nb_album)) ? Number(raw.nb_album) : null,
        };
      })
      .filter((row: any): row is NonNullable<typeof row> => row !== null);

    return { songs, albums, artists };
  }

  /** Deezer Finder artist profile, including releases and related artists. */
  async finderArtist(artistId: string, lang = 'en'): Promise<Record<string, unknown>> {
    const id = artistId.trim();
    if (!/^\\d+$/.test(id)) throw new Error('Invalid Deezer artist id');
    const [artistRaw, albumsRaw, relatedRaw] = await Promise.all([
      this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}`),
      this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}/albums?limit=100`),
      this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}/related?limit=10`),
    ]);
    if (!artistRaw || artistRaw.error || !artistRaw.id) throw new Error('Deezer artist was not found');
    const entity = this.mapDeezerArtist(artistRaw);
    if (!entity) throw new Error('Deezer returned an invalid artist');
    const albums = (Array.isArray(albumsRaw?.data) ? albumsRaw.data : [])
      .map((row: any) => this.mapDeezerAlbum(row, entity.title))
      .filter((row: DiscoveryItemDto | null): row is DiscoveryItemDto => Boolean(row));
    const relatedArtists = (Array.isArray(relatedRaw?.data) ? relatedRaw.data : [])
      .map((row: any) => this.mapDeezerArtist(row))
      .filter((row: DiscoveryItemDto | null): row is DiscoveryItemDto => Boolean(row));
    return {
      ...entity,
      deezer_id: Number(id),
      fans: Number.isFinite(Number(artistRaw.nb_fan)) ? Number(artistRaw.nb_fan) : 0,
      album_count: Number.isFinite(Number(artistRaw.nb_album)) ? Number(artistRaw.nb_album) : albums.length,
      bio: '',
      social: { twitter: '', facebook: '', website: '', instagram: '' },
      related_artists: relatedArtists,
      albums,
      lang,
    };
  }

  async finderArtistSongs(artistId: string, name: string): Promise<{ songs: DiscoveryTrackRow[]; albums: []; artists: [] }> {
    const id = artistId.trim();
    if (!/^\\d+$/.test(id)) throw new Error('Invalid Deezer artist id');
    const query = new URLSearchParams({ q: `artist:"${name.trim().replace(/"/g, '')}"`, limit: '100' });
    const response = await this.fetchJson(`https://api.deezer.com/search/track?${query.toString()}`);
    const songs = (Array.isArray(response?.data) ? response.data : [])
      .filter((row: any) => String(row?.artist?.id ?? '') === id)
      .map((row: any) => this.mapDeezerTrack(row))
      .filter((row: DiscoveryTrackRow | null): row is DiscoveryTrackRow => Boolean(row));
    return { songs, albums: [], artists: [] };
  }

  async finderArtistAlbums(artistId: string): Promise<Array<DiscoveryItemDto & { track_count: number | null }>> {
    const id = artistId.trim();
    if (!/^\\d+$/.test(id)) throw new Error('Invalid Deezer artist id');
    const response = await this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(id)}/albums?limit=100`);
    return (Array.isArray(response?.data) ? response.data : [])
      .map((row: any) => {
        const album = this.mapDeezerAlbum(row);
        return album ? { ...album, track_count: Number.isFinite(Number(row?.nb_tracks)) ? Number(row.nb_tracks) : null } : null;
      })
      .filter((row: (DiscoveryItemDto & { track_count: number | null }) | null): row is DiscoveryItemDto & { track_count: number | null } => Boolean(row));
  }

  async finderAlbumTrackCounts(ids: string[]): Promise<Record<string, number>> {
    const unique = [...new Set(ids.map((id) => id.trim()).filter((id) => /^\\d+$/.test(id)))].slice(0, 50);
    const rows = await Promise.all(unique.map(async (id) => {
      try {
        const album = await this.fetchJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`);
        return album && !album.error && Number.isFinite(Number(album.nb_tracks))
          ? [id, Number(album.nb_tracks)] as const : null;
      } catch { return null; }
    }));
    return Object.fromEntries(rows.filter((row): row is readonly [string, number] => row !== null));
  }

  private parseDeezerUrl(url: string): { kind: 'track' | 'album' | 'artist' | 'playlist'; id: string } | null {
    let parsed: URL;
    try { parsed = new URL(url); } catch { return null; }
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!['deezer.com', 'deezer.page.link', 'link.deezer.com'].includes(host)) return null;
    const match = parsed.pathname.match(/^\/(track|album|artist|playlist)\/(\d+)/i);
    return match ? { kind: match[1].toLowerCase() as 'track' | 'album' | 'artist' | 'playlist', id: match[2] } : null;
  }

  private finderTrackDetails(track: DiscoveryTrackRow | null): Record<string, unknown> {
    if (!track) throw new Error('Provider track was not found');
    return {
      kind: 'track',
      name: track.title,
      subtitle: track.artist ?? track.subtitle ?? '',
      cover_url: track.artworkUrl ?? '',
      year: track.releaseYear ? String(track.releaseYear) : '',
      tracks: [track],
      albums: [],
    };
  }

  private finderCollectionDetails(
    kind: 'album' | 'playlist',
    tracks: DiscoveryTrackRow[],
    name = '',
    cover = '',
  ): Record<string, unknown> {
    const first = tracks[0];
    const artists = Array.isArray(first?.artists) ? first.artists.join(', ') : String(first?.artist ?? '');
    return {
      kind,
      name: name || String(first?.album ?? ''),
      subtitle: kind === 'album' ? artists : '',
      cover_url: cover || (kind === 'album' ? first?.artworkUrl ?? '' : ''),
      year: kind === 'album' && first?.releaseYear ? String(first.releaseYear) : '',
      tracks,
      albums: [],
    };
  }

  async resolveFinderUrl(rawUrl: string): Promise<unknown> {
    let parsed: URL;
    try { parsed = new URL(rawUrl); } catch { throw new Error('Invalid URL'); }
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Invalid URL');

    if (/^(?:open\.)?spotify\.com$/i.test(parsed.hostname) || parsed.hostname.toLowerCase() === 'spotify.link') {
      const entity = await resolveSpotifyEntity(rawUrl);
      const tracks: DiscoveryTrackRow[] = entity.tracks.map((track, index) => ({
        id: `spotify:song:${track.spotifyId ?? index}`,
        type: 'song',
        provider: 'spotify',
        externalId: String(track.spotifyId ?? index),
        title: track.title,
        subtitle: track.artist,
        artist: track.artist,
        artists: track.artists ?? [track.artist],
        album: track.album || null,
        artworkUrl: track.artworkUrl ?? null,
        duration: track.duration ?? 0,
        releaseYear: track.releaseYear ?? null,
        externalUrl: track.sourceUrl ?? (track.spotifyId ? `https://open.spotify.com/track/${track.spotifyId}` : rawUrl),
        state: 'catalogue_only',
        inLibrary: false,
      }));
      if (entity.type === 'track') return this.finderTrackDetails(tracks[0] ?? null);
      if (entity.type === 'album' || entity.type === 'playlist') {
        return this.finderCollectionDetails(entity.type, tracks, entity.title, entity.artworkUrl ?? '');
      }
      throw new Error('Unsupported Spotify entity type');
    }

    const deezer = this.parseDeezerUrl(rawUrl);
    if (deezer) {
      if (deezer.kind === 'track') {
        const raw = await this.fetchJson(`https://api.deezer.com/track/${deezer.id}`);
        return this.finderTrackDetails(this.mapDeezerTrack(raw));
      }
      if (deezer.kind === 'album') {
        const album = await this.finderAlbum(deezer.id) as any;
        const tracks = Array.isArray(album.tracks) ? album.tracks as DiscoveryTrackRow[] : [];
        return this.finderCollectionDetails('album', tracks, String(album.title ?? ''), String(album.artworkUrl ?? ''));
      }
      if (deezer.kind === 'artist') {
        const artist = await this.finderArtist(deezer.id) as any;
        return {
          kind: 'artist',
          name: String(artist.title ?? ''),
          subtitle: '',
          cover_url: String(artist.artworkUrl ?? ''),
          year: '',
          tracks: [],
          albums: Array.isArray(artist.albums) ? artist.albums : [],
        };
      }
      const raw = await this.fetchJson(`https://api.deezer.com/playlist/${deezer.id}`);
      const tracks = (Array.isArray(raw?.tracks?.data) ? raw.tracks.data : [])
        .map((row: any) => this.mapDeezerTrack(row))
        .filter((row: DiscoveryTrackRow | null): row is DiscoveryTrackRow => Boolean(row));
      return this.finderCollectionDetails('playlist', tracks, String(raw?.title ?? ''), sanitizeHttpsArtworkUrl(raw?.picture_big) ?? '');
    }

    if (/^(?:music\.)?youtube\.com$/i.test(parsed.hostname) || parsed.hostname.toLowerCase() === 'youtu.be') {
      const response = await this.youtubeMusic.resolveUrl(rawUrl);
      return response;
    }
    throw new Error('Invalid URL');
  }

  async findFinderBuyLinks(artist: string, title = '', album = '', country = 'US'): Promise<Record<string, unknown>> {
    const cleanArtist = artist.trim();
    const cleanTitle = title.trim();
    const cleanAlbum = album.trim();
    const countryCode = /^[a-z]{2}$/i.test(country.trim()) ? country.trim().toUpperCase() : 'US';
    if (!cleanArtist) throw new Error('artist is required');

    const kind = cleanTitle ? 'track' : cleanAlbum ? 'album' : 'artist';
    const item = cleanTitle || cleanAlbum;
    const query = [cleanArtist, item].filter(Boolean).join(' ');
    const term = encodeURIComponent(query).replace(/%20/g, '+');
    const entity = kind === 'track' ? 'song' : kind === 'album' ? 'album' : 'musicArtist';
    let itunesLink = `https://music.apple.com/${countryCode.toLowerCase()}/search?term=${term}`;
    let price: number | null = null;
    let currency = '';
    let matched = false;

    try {
      const result = await this.fetchJson(
        `https://itunes.apple.com/search?term=${term}&entity=${entity}&limit=25&country=${countryCode}`,
      );
      const rows = Array.isArray(result?.results) ? result.results : [];
      const wantedArtist = normalizeSearchText(cleanArtist);
      const wantedItem = normalizeSearchText(item);
      const match = rows.find((row: any) => {
        const rowArtist = normalizeSearchText(String(row?.artistName ?? ''));
        const rowItem = normalizeSearchText(String(kind === 'track' ? row?.trackName ?? '' : kind === 'album' ? row?.collectionName ?? '' : row?.artistName ?? ''));
        // Downtify only links a concrete store item when both names match;
        // substring matches can send users to a different song or namesake.
        const itemMatches = !wantedItem || rowItem === wantedItem;
        const artistMatches = rowArtist === wantedArtist;
        const correctEntity = kind === 'track'
          ? row?.wrapperType === 'track' && row?.kind === 'song'
          : kind === 'album'
            ? row?.wrapperType === 'collection'
            : row?.wrapperType === 'artist';
        return correctEntity && itemMatches && artistMatches;
      });
      const storeUrl = kind === 'track' ? match?.trackViewUrl : kind === 'album' ? match?.collectionViewUrl : match?.artistLinkUrl;
      if (typeof storeUrl === 'string' && storeUrl.startsWith('https://')) {
        itunesLink = storeUrl;
        matched = true;
        const rawPrice = kind === 'track' ? match?.trackPrice : match?.collectionPrice;
        price = typeof rawPrice === 'number' && Number.isFinite(rawPrice) ? rawPrice : null;
        currency = typeof match?.currency === 'string' ? match.currency : '';
      }
    } catch {
      // A failed store lookup falls back to an honest Apple Music search URL.
    }

    const bandcampType = kind === 'track' ? 't' : kind === 'album' ? 'a' : 'b';
    const qobuzType = kind === 'track' ? 'tracks' : kind === 'album' ? 'albums' : 'artists';
    const encoded = encodeURIComponent(query);
    const links = [
      { store: 'itunes', label: 'iTunes Store', url: itunesLink, match: matched, price, currency },
      { store: 'bandcamp', label: 'Bandcamp', url: `https://bandcamp.com/search?q=${term}&item_type=${bandcampType}`, match: false, price: null, currency: '' },
      { store: 'qobuz', label: 'Qobuz', url: `https://www.qobuz.com/us-en/search/${qobuzType}/${encoded}`, match: false, price: null, currency: '' },
    ];
    return { kind, query, links };
  }

  async findFinderPreview(artist: string, title: string, duration?: number): Promise<string> {
    const wantedArtist = normalizeSearchText(artist);
    const wantedTitle = normalizeSearchText(title);
    if (!wantedArtist || !wantedTitle) return '';
    const params = new URLSearchParams({ q: `${artist} ${title}`, limit: '25' });
    const response = await this.fetchJson(`https://api.deezer.com/search/track?${params.toString()}`);
    const matches = (Array.isArray(response?.data) ? response.data : []).filter((row: any) => {
      const rowArtist = normalizeSearchText(String(row?.artist?.name ?? ''));
      const rowTitles = [row?.title, row?.title_short].map((value) => normalizeSearchText(String(value ?? '')));
      const preview = typeof row?.preview === 'string' && row.preview.startsWith('https://');
      return preview && rowArtist === wantedArtist && rowTitles.includes(wantedTitle);
    });
    if (!matches.length) return '';
    if (typeof duration === 'number' && Number.isFinite(duration) && duration > 0) {
      matches.sort((a: any, b: any) =>
        Math.abs(Number(a?.duration ?? 0) - duration) - Math.abs(Number(b?.duration ?? 0) - duration));
    }
    return String(matches[0].preview);
  }

  async finderAlbum(albumId: string): Promise<Record<string, unknown>> {
    const id = albumId.trim();
    if (!/^\d+$/.test(id)) throw new Error('Invalid Deezer album id');
    const raw = await this.fetchJson(`https://api.deezer.com/album/${encodeURIComponent(id)}`);
    if (!raw || raw.error || !raw.id) throw new Error('Deezer album was not found');
    const album = this.mapDeezerAlbum(raw);
    if (!album) throw new Error('Deezer returned an invalid album');
    const songs = (Array.isArray(raw?.tracks?.data) ? raw.tracks.data : [])
      .map((row: any) => this.mapDeezerTrack({ ...row, album: raw.album ?? raw, artist: row.artist ?? raw.artist }))
      .filter((row: DiscoveryTrackRow | null): row is DiscoveryTrackRow => Boolean(row));
    return {
      ...album,
      deezer_id: Number(id),
      fans: Number.isFinite(Number(raw.fans)) ? Number(raw.fans) : null,
      upc: raw.upc ?? null,
      genres: Array.isArray(raw.genres?.data) ? raw.genres.data.map((genre: any) => genre.name).filter(Boolean) : [],
      label: raw.label ?? '',
      duration: Number.isFinite(Number(raw.duration)) ? Number(raw.duration) : null,
      contributors: Array.isArray(raw.contributors) ? raw.contributors : [],
      tracks: songs,
    };
  }

  async searchCatalogue(
    userId: number,
    query: string,
    typeFilter?: DiscoveryEntityType | 'video',
    options?: { blockedArtists?: Set<string> },
  ): Promise<{
    localSongs: SongDto[];
    localArtists: ReturnType<CatalogService['toArtistDto']>[];
    localAlbums: ReturnType<CatalogService['toAlbumDto']>[];
    catalogueSongs: DiscoveryTrackRow[];
    catalogueAlbums: DiscoveryItemDto[];
    catalogueArtists: DiscoveryItemDto[];
    cataloguePlaylists: DiscoveryItemDto[];
    catalogueVideos: Array<{
      id: string; title: string; artist: string | null; artists: string[];
      artworkUrl: string | null; previewUrl: null; externalUrl: string;
      duration: number | null; official: boolean; views: string | null;
    }>;
    providerWarnings: string[];
  }> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        localSongs: [],
        localArtists: [],
        localAlbums: [],
        catalogueSongs: [],
        catalogueAlbums: [],
        catalogueArtists: [],
        cataloguePlaylists: [],
        catalogueVideos: [],
        providerWarnings: [],
      };
    }

    const overlayPromise = this.getUserOverlayData(userId);
    const cacheKey = `discovery:search:v2:${typeFilter ?? 'all'}:${trimmed.toLowerCase()}`;
    let cachedExt = this.getCached<{
      songs: DiscoveryTrackRow[];
      albums: DiscoveryItemDto[];
      artists: DiscoveryItemDto[];
      playlists: DiscoveryItemDto[];
      videos: Array<{
        id: string; title: string; artist: string | null; artists: string[];
        artworkUrl: string | null; previewUrl: null; externalUrl: string;
        duration: number | null; official: boolean; views: string | null;
      }>;
      providerWarnings: string[];
    }>(cacheKey);

    if (!cachedExt) {
      const providerWarnings: string[] = [];
      const shouldFetch = (kind: DiscoveryEntityType) => !typeFilter || typeFilter === kind;
      const shouldFetchVideos = !typeFilter || typeFilter === 'video';
      const [songRes, albumRes, artistRes, videoRes, playlistRes] = await Promise.allSettled([
        shouldFetch('song') ? this.youtubeMusic.search(trimmed, { filter: 'songs', limit: 20 }) : Promise.resolve(null),
        shouldFetch('album') ? this.youtubeMusic.search(trimmed, { filter: 'albums', limit: 10 }) : Promise.resolve(null),
        shouldFetch('artist') ? this.youtubeMusic.search(trimmed, { filter: 'artists', limit: 10 }) : Promise.resolve(null),
        shouldFetchVideos ? this.youtubeMusic.search(trimmed, { filter: 'videos', limit: 20 }) : Promise.resolve(null),
        shouldFetch('playlist')
          ? this.fetchJson(`https://api.deezer.com/search/playlist?q=${encodeURIComponent(trimmed)}&limit=10`)
          : Promise.resolve(null),
      ]);

      const mapYtm = (
        response: PromiseSettledResult<any>,
        filter: 'songs' | 'albums' | 'artists',
        label: string,
      ): DiscoveryItemDto[] => {
        if (response.status !== 'fulfilled' || !response.value) {
          if (response.status === 'rejected') providerWarnings.push(`YouTube Music ${label} search unavailable.`);
          return [];
        }
        return parseYouTubeMusicSearchResponse(response.value, filter)
          .map((item) => this.mapYouTubeMusicItem(item))
          .filter((item): item is DiscoveryItemDto => Boolean(item));
      };

      const songs = mapYtm(songRes, 'songs', 'song');
      const albums = mapYtm(albumRes, 'albums', 'album');
      const artists = mapYtm(artistRes, 'artists', 'artist');
      const videos = videoRes.status === 'fulfilled' && videoRes.value
        ? parseYouTubeMusicSearchResponse(videoRes.value, 'videos')
            .map((item) => this.mapYouTubeMusicVideo(item))
            .filter((item): item is NonNullable<ReturnType<CatalogueDiscoveryService['mapYouTubeMusicVideo']>> => Boolean(item))
        : [];
      if (videoRes.status === 'rejected') providerWarnings.push('YouTube Music video search unavailable.');

      let playlists: DiscoveryItemDto[] = [];
      if (playlistRes.status === 'fulfilled' && Array.isArray(playlistRes.value?.data)) {
        playlists = playlistRes.value.data
          .map((item: any) => this.mapDeezerPlaylist(item))
          .filter((item: DiscoveryItemDto | null): item is DiscoveryItemDto => Boolean(item));
      } else if (playlistRes.status === 'rejected') {
        providerWarnings.push('Playlist search unavailable.');
      }

      cachedExt = { songs: songs as DiscoveryTrackRow[], albums, artists, playlists, videos, providerWarnings };
      this.setCached(cacheKey, cachedExt, SEARCH_CACHE_TTL_MS);
    }

    const overlay = await overlayPromise;
    const videos = cachedExt.videos ?? [];
    return {
      // Search remains an external catalogue experience; the local library is managed separately.
      localSongs: [],
      localArtists: [],
      localAlbums: [],
      catalogueSongs: this.filterBlockedSongs(cachedExt.songs, options?.blockedArtists).map((item) =>
        this.annotateSongItem(item, overlay),
      ),
      catalogueAlbums: this.filterBlockedEntities(cachedExt.albums, options?.blockedArtists).map((item) =>
        this.annotateEntityItem(item, overlay),
      ),
      catalogueArtists: this.filterBlockedEntities(cachedExt.artists, options?.blockedArtists).map((item) =>
        this.annotateEntityItem(item, overlay),
      ),
      cataloguePlaylists: this.filterBlockedEntities(cachedExt.playlists, options?.blockedArtists).map((item) =>
        this.annotateEntityItem(item, overlay),
      ),
      catalogueVideos: videos.filter((video) =>
        !video.artists.some((artist) => options?.blockedArtists?.has(normalizeSearchText(artist))),
      ),
      providerWarnings: cachedExt.providerWarnings,
    };
  }

  async getTrackPreview(params: {
    artist: string;
    title: string;
    duration?: number;
  }): Promise<{
    previewUrl: string | null;
    provider: 'deezer' | 'itunes' | null;
    matchedTitle: string | null;
    matchedArtist: string | null;
    artworkUrl: string | null;
  }> {
    const q = `${params.artist.trim()} ${params.title.trim()}`.trim();
    if (!q) {
      return { previewUrl: null, provider: null, matchedTitle: null, matchedArtist: null, artworkUrl: null };
    }
    const cacheKey = `discovery:preview:${normalizeSearchText(params.artist)}:${normalizeSearchText(params.title)}`;
    const cached = this.getCached<{
      previewUrl: string | null;
      provider: 'deezer' | 'itunes' | null;
      matchedTitle: string | null;
      matchedArtist: string | null;
      artworkUrl: string | null;
    }>(cacheKey);
    if (cached) return cached;

    try {
      const deezer = await this.fetchJson(`https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=8`);
      const items = Array.isArray(deezer?.data) ? deezer.data : [];
      for (const raw of items) {
        const mapped = this.mapDeezerTrack(raw);
        if (mapped?.previewUrl) {
          const result = {
            previewUrl: mapped.previewUrl,
            provider: 'deezer' as const,
            matchedTitle: mapped.title,
            matchedArtist: mapped.artist ?? mapped.subtitle,
            artworkUrl: mapped.artworkUrl,
          };
          return this.setCached(cacheKey, result, SEARCH_CACHE_TTL_MS);
        }
      }
    } catch {
      // Fall back to iTunes
    }

    try {
      const itunes = await this.fetchJson(
        `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=6`,
      );
      const rows = Array.isArray(itunes?.results) ? itunes.results : [];
      for (const r of rows) {
        if (typeof r?.previewUrl === 'string' && r.previewUrl.startsWith('https://')) {
          const result = {
            previewUrl: r.previewUrl,
            provider: 'itunes' as const,
            matchedTitle: r.trackName ? String(r.trackName) : null,
            matchedArtist: r.artistName ? String(r.artistName) : null,
            artworkUrl: upgradeItunesArtwork(r.artworkUrl100),
          };
          return this.setCached(cacheKey, result, SEARCH_CACHE_TTL_MS);
        }
      }
    } catch {
      // No preview available
    }

    return { previewUrl: null, provider: null, matchedTitle: null, matchedArtist: null, artworkUrl: null };
  }


  /** Downtify radio-based Similar tracks, implemented natively in TypeScript. */
  async getDowntifySimilarTracks(artist: string, track: string, limit = 20): Promise<{
    artist: string; track: string; source: 'youtube'; tracks: ReturnType<typeof parseYouTubeMusicRadioResponse>;
  }> {
    const normalizedArtist = artist.trim();
    const normalizedTrack = track.trim();
    if (!normalizedArtist && !normalizedTrack) throw new Error('artist or track is required');
    const safeLimit = Math.max(1, Math.min(50, Math.floor(limit || 20)));
    const hitsResponse = await this.youtubeMusic.search([normalizedArtist, normalizedTrack].filter(Boolean).join(' '), { filter: 'songs', limit: 5 });
    const hits = parseYouTubeMusicSearchResponse(hitsResponse, 'songs');
    if (!hits.length) throw new Error('No match on YouTube Music for ' + [normalizedArtist, normalizedTrack].filter(Boolean).join(' - '));
    let seed = hits[0];
    if (normalizedArtist && normalizedTrack) {
      const wanted = normalizeSearchText(normalizedArtist);
      seed = hits.find((hit) => (hit.artists ?? []).some((candidate) => {
        const name = normalizeSearchText(candidate.name);
        return name === wanted || name.includes(wanted) || wanted.includes(name);
      })) ?? seed;
    }
    if (!seed.videoId) throw new Error('No YouTube Music video match found');
    const radio = await this.youtubeMusic.getWatchPlaylist(seed.videoId, { limit: safeLimit + 1, radio: true });
    return {
      artist: normalizedArtist || seed.artists?.[0]?.name || '',
      track: normalizedTrack || seed.title,
      source: 'youtube',
      tracks: parseYouTubeMusicRadioResponse(radio, seed.videoId, safeLimit),
    };
  }

  async getSimilarTracks(
    userId: number,
    params: { artist: string; title: string; provider?: DiscoveryProvider; externalId?: string; limit?: number },
    options?: { blockedArtists?: Set<string> },
  ): Promise<{
    seed: { artist: string; title: string };
    tracks: DiscoveryTrackRow[];
    providerWarnings: string[];
  }> {
    const limit = Math.max(1, Math.min(params.limit ?? 15, 30));
    const overlayPromise = this.getUserOverlayData(userId);
    const providerWarnings: string[] = [];
    const seenKeys = new Set<string>();
    const rawTracks: DiscoveryTrackRow[] = [];
    const seedTitleNorm = normalizeSearchText(params.title);
    const seedArtistNorm = normalizeSearchText(params.artist);

    const pushUnique = (track: DiscoveryTrackRow | null) => {
      if (!track) return;
      const tNorm = normalizeSearchText(track.title);
      const aNorm = normalizeSearchText(track.artist ?? track.subtitle);
      if (tNorm === seedTitleNorm && aNorm === seedArtistNorm) return;
      const dedupeKey = `${tNorm}::${aNorm}`;
      if (seenKeys.has(dedupeKey)) return;
      seenKeys.add(dedupeKey);
      rawTracks.push(track);
    };

    try {
      let artistId: string | null = params.provider === 'deezer' ? null : null;
      if (!artistId && params.artist.trim()) {
        const artistSearch = await this.fetchJson(
          `https://api.deezer.com/search/artist?q=${encodeURIComponent(params.artist.trim())}&limit=3`,
        );
        if (artistSearch?.data?.[0]?.id) {
          artistId = String(artistSearch.data[0].id);
        }
      }

      if (artistId) {
        const [relatedRes, topRes] = await Promise.allSettled([
          this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(artistId)}/related?limit=6`),
          this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(artistId)}/top?limit=10`),
        ]);
        if (relatedRes.status === 'fulfilled' && Array.isArray(relatedRes.value?.data)) {
          const relArtists = relatedRes.value.data.slice(0, 4);
          const relTops = await Promise.allSettled(
            relArtists.map((a: any) =>
              this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(String(a.id))}/top?limit=5`),
            ),
          );
          for (const res of relTops) {
            if (res.status === 'fulfilled' && Array.isArray(res.value?.data)) {
              for (const t of res.value.data) pushUnique(this.mapDeezerTrack(t));
            }
          }
        }
        if (topRes.status === 'fulfilled' && Array.isArray(topRes.value?.data)) {
          for (const t of topRes.value.data) pushUnique(this.mapDeezerTrack(t));
        }
      }
    } catch {
      providerWarnings.push('External similar-tracks provider unavailable; falling back to local library.');
    }

    const overlay = await overlayPromise;
    if (rawTracks.length < limit) {
      for (const song of overlay.localSongs) {
        if (rawTracks.length >= limit) break;
        if (
          normalizeSearchText(song.title) === seedTitleNorm &&
          normalizeSearchText(song.artist) === seedArtistNorm
        ) {
          continue;
        }
        pushUnique({
          id: `local:song:${song.id}`,
          type: 'song',
          provider: 'local',
          externalId: String(song.id),
          title: song.title,
          subtitle: song.artist,
          artist: song.artist,
          artists: song.artists.map((a) => a.name),
          album: song.album,
          artworkUrl: song.artworkUrl,
          duration: song.duration,
          releaseYear: song.year ?? null,
          isrc: song.isrc ?? null,
          versionTag: extractVersionSignature(song.title).tag,
          state: resolveCatalogueItemState({ localSong: song }),
          inLibrary: true,
          localSongId: song.id,
          localArtistId: song.artistId,
          localAlbumId: song.albumId,
          hasOriginal: song.hasOriginal,
          hasInstrumental: song.hasInstrumental,
          hasVocal: song.hasVocal,
        });
      }
    }

    const filtered = this.filterBlockedSongs(rawTracks, options?.blockedArtists)
      .slice(0, limit)
      .map((item) => this.annotateSongItem(item, overlay));

    return {
      seed: { artist: params.artist, title: params.title },
      tracks: filtered,
      providerWarnings,
    };
  }


  async getExternalArtistDetail(
    userId: number,
    provider: DiscoveryProvider,
    externalId: string,
  ): Promise<DiscoveryDetailPayload | null> {
    const overlayPromise = this.getUserOverlayData(userId);
    const cacheKey = `discovery:artist:${provider}:${externalId}`;
    let cached = this.getCached<DiscoveryDetailPayload>(cacheKey);

    if (!cached) {
      if (provider === 'deezer') {
        const [artistRaw, topRaw, albumsRaw, relatedRaw] = await Promise.all([
          this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(externalId)}`),
          this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(externalId)}/top?limit=25`).catch(() => null),
          this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(externalId)}/albums?limit=25`).catch(() => null),
          this.fetchJson(`https://api.deezer.com/artist/${encodeURIComponent(externalId)}/related?limit=12`).catch(() => null),
        ]);
        const entity = this.mapDeezerArtist(artistRaw);
        if (!entity) return null;
        const tracks: DiscoveryTrackRow[] = Array.isArray(topRaw?.data)
          ? topRaw.data
              .map((t: any) => this.mapDeezerTrack(t))
              .filter((t: DiscoveryTrackRow | null): t is DiscoveryTrackRow => Boolean(t))
          : [];
        const albums: DiscoveryItemDto[] = Array.isArray(albumsRaw?.data)
          ? albumsRaw.data
              .map((a: any) => this.mapDeezerAlbum(a, entity.title))
              .filter((a: DiscoveryItemDto | null): a is DiscoveryItemDto => Boolean(a))
          : [];
        const relatedArtists: DiscoveryItemDto[] = Array.isArray(relatedRaw?.data)
          ? relatedRaw.data
              .map((r: any) => this.mapDeezerArtist(r))
              .filter((r: DiscoveryItemDto | null): r is DiscoveryItemDto => Boolean(r))
          : [];

        cached = {
          entity,
          fans: typeof artistRaw?.nb_fan === 'number' ? artistRaw.nb_fan : null,
          tracks,
          albums,
          relatedArtists,
          providerWarnings: [],
        };
        this.setCached(cacheKey, cached);
      } else if (provider === 'itunes') {
        const lookup = await this.fetchJson(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(externalId)}&entity=album,song&limit=25`,
        );
        const rows = Array.isArray(lookup?.results) ? lookup.results : [];
        const artistRow = rows.find((r: any) => r.wrapperType === 'artist');
        if (!artistRow) return null;
        const tracks: DiscoveryTrackRow[] = rows
          .filter((r: any) => r.wrapperType === 'track')
          .map((r: any): DiscoveryTrackRow => ({
            id: `itunes:song:${r.trackId}`,
            type: 'song',
            provider: 'itunes',
            externalId: String(r.trackId),
            title: String(r.trackName),
            subtitle: String(r.artistName),
            artist: String(r.artistName),
            album: r.collectionName ? String(r.collectionName) : null,
            artworkUrl: upgradeItunesArtwork(r.artworkUrl100),
            duration: typeof r.trackTimeMillis === 'number' ? Math.round(r.trackTimeMillis / 1000) : 0,
            releaseYear: parseReleaseYear(r.releaseDate),
            versionTag: extractVersionSignature(String(r.trackName)).tag,
            externalUrl: r.trackViewUrl ?? null,
            previewUrl: typeof r.previewUrl === 'string' && r.previewUrl.startsWith('https://') ? r.previewUrl : null,
            state: 'catalogue_only',
            inLibrary: false,
          }));
        const albums: DiscoveryItemDto[] = rows
          .filter((r: any) => r.wrapperType === 'collection')
          .map((r: any): DiscoveryItemDto => ({
            id: `itunes:album:${r.collectionId}`,
            type: 'album',
            provider: 'itunes',
            externalId: String(r.collectionId),
            title: String(r.collectionName),
            subtitle: String(r.artistName),
            artist: String(r.artistName),
            artworkUrl: upgradeItunesArtwork(r.artworkUrl100),
            releaseYear: parseReleaseYear(r.releaseDate),
            trackCount: typeof r.trackCount === 'number' ? r.trackCount : undefined,
            externalUrl: r.collectionViewUrl ?? null,
            state: 'catalogue_only',
            inLibrary: false,
          }));
        cached = {
          entity: {
            id: `itunes:artist:${externalId}`,
            type: 'artist',
            provider: 'itunes',
            externalId,
            title: String(artistRow.artistName),
            subtitle: String(artistRow.primaryGenreName ?? 'Artist'),
            artist: String(artistRow.artistName),
            artworkUrl: tracks[0]?.artworkUrl ?? albums[0]?.artworkUrl ?? null,
            externalUrl: artistRow.artistLinkUrl ?? null,
            state: 'catalogue_only',
            inLibrary: false,
          },
          tracks,
          albums,
          relatedArtists: [],
          providerWarnings: ['Apple/iTunes provides album & track artwork rather than standalone artist portraits.'],
        };
        this.setCached(cacheKey, cached);
      } else if (provider === 'youtube') {
        let channelId = externalId;
        if (channelId.startsWith('@')) {
          const resolved = await this.youtubeMusic.resolveUrl(`https://music.youtube.com/${channelId}`);
          channelId = String((resolved as any)?.endpoint?.browseEndpoint?.browseId ?? '');
        }
        if (!channelId.startsWith('UC')) return null;
        const browse = await this.youtubeMusic.browse(channelId);
        const parsed = parseYouTubeMusicArtistBrowseResponse(browse);
        if (!parsed) return null;
        let artistAlbumRows = parsed.albums;
        let discographyUnavailable = false;
        if (parsed.albumParams) {
          try {
            const albumBrowse = await this.youtubeMusic.browseWithContinuations(channelId, {
              params: parsed.albumParams,
              limit: 100,
            });
            const completeAlbums = parseYouTubeMusicArtistAlbumsBrowseResponse(albumBrowse, parsed.name);
            if (completeAlbums.length) {
              const singlesAndEps = parsed.albums.filter((album) => /single|ep/i.test(album.releaseType ?? ''));
              artistAlbumRows = [...new Map([...completeAlbums, ...singlesAndEps].map((album) => [album.id, album])).values()];
            } else discographyUnavailable = true;
          } catch {
            discographyUnavailable = true;
          }
        }
        const artistUrl = `https://music.youtube.com/channel/${parsed.channelId || channelId}`;
        const artistArtwork = sanitizeHttpsArtworkUrl(parsed.thumbnails.at(-1)?.url);
        const entity: DiscoveryItemDto = {
          id: `youtube:artist:${channelId}`,
          type: 'artist',
          provider: 'youtube',
          externalId: channelId,
          title: parsed.name,
          subtitle: 'Artist',
          artist: parsed.name,
          artworkUrl: artistArtwork,
          externalUrl: artistUrl,
          state: 'catalogue_only',
          inLibrary: false,
        };
        const tracks: DiscoveryTrackRow[] = parsed.tracks
          .map((item) => this.mapYouTubeMusicItem(item) as DiscoveryTrackRow | null)
          .filter((item): item is DiscoveryTrackRow => Boolean(item))
          .map((track) => ({
            ...track,
            artworkUrl: track.artworkUrl ?? artistArtwork,
          }));
        const albums: DiscoveryItemDto[] = artistAlbumRows.map((album) => ({
          id: `youtube:album:${album.id}`,
          type: 'album',
          provider: 'youtube',
          externalId: album.id,
          title: album.title,
          subtitle: parsed.name,
          artist: parsed.name,
          artists: [parsed.name],
          artworkUrl: sanitizeHttpsArtworkUrl(album.thumbnails.at(-1)?.url),
          externalUrl: `https://music.youtube.com/browse/${album.id}`,
          releaseYear: parseReleaseYear(album.year),
          releaseType: album.releaseType,
          state: 'catalogue_only',
          inLibrary: false,
        }));
        const relatedArtists: DiscoveryItemDto[] = parsed.relatedArtists.map((artist) => ({
          id: `youtube:artist:${artist.id}`,
          type: 'artist',
          provider: 'youtube',
          externalId: artist.id,
          title: artist.title,
          subtitle: 'Artist',
          artist: artist.title,
          artworkUrl: sanitizeHttpsArtworkUrl(artist.thumbnails.at(-1)?.url),
          externalUrl: `https://music.youtube.com/channel/${artist.id}`,
          state: 'catalogue_only',
          inLibrary: false,
        }));
        const subscriberMatch = parsed.subscribers?.replace(/,/g, '').match(/([\d.]+)\s*([KMB])?/i);
        const subscriberSuffix = String(subscriberMatch?.[2] ?? '').toUpperCase();
        const subscriberMultiplier = subscriberSuffix === 'K' ? 1_000
          : subscriberSuffix === 'M' ? 1_000_000
            : subscriberSuffix === 'B' ? 1_000_000_000 : 1;
        const fans = subscriberMatch
          ? Math.round(Number(subscriberMatch[1]) * subscriberMultiplier)
          : null;
        cached = {
          entity,
          bio: parsed.description,
          fans,
          tracks,
          albums,
          relatedArtists,
          providerWarnings: discographyUnavailable ? ['YouTube Music artist discography could not be loaded.'] : [],
        };
        this.setCached(cacheKey, cached);
        this.setCached(`discovery:artist:youtube:${channelId}`, cached);
      } else {
        return null;
      }
    }

    const overlay = await overlayPromise;
    return {
      ...cached,
      entity: this.annotateEntityItem(cached.entity, overlay),
      tracks: cached.tracks.map((track) => this.annotateSongItem(track, overlay)),
      albums: (cached.albums ?? []).map((album) => this.annotateEntityItem(album, overlay)),
      relatedArtists: (cached.relatedArtists ?? []).map((artist) => this.annotateEntityItem(artist, overlay)),
    };
  }

  async getExternalAlbumDetail(
    userId: number,
    provider: DiscoveryProvider,
    externalId: string,
  ): Promise<DiscoveryDetailPayload | null> {
    const overlayPromise = this.getUserOverlayData(userId);
    const cacheKey = `discovery:album:${provider}:${externalId}`;
    let cached = this.getCached<DiscoveryDetailPayload>(cacheKey);

    if (!cached) {
      if (provider === 'deezer') {
        const albumRaw = await this.fetchJson(`https://api.deezer.com/album/${encodeURIComponent(externalId)}`);
        const entity = this.mapDeezerAlbum(albumRaw);
        if (!entity) return null;
        const tracks: DiscoveryTrackRow[] = Array.isArray(albumRaw?.tracks?.data)
          ? albumRaw.tracks.data
              .map((t: any, idx: number) =>
                this.mapDeezerTrack({
                  ...t,
                  album: t.album ?? {
                    id: albumRaw.id,
                    title: albumRaw.title,
                    cover_xl: albumRaw.cover_xl,
                    cover_big: albumRaw.cover_big,
                    cover_medium: albumRaw.cover_medium,
                    release_date: albumRaw.release_date,
                  },
                  track_position: t.track_position ?? idx + 1,
                }),
              )
              .filter((t: DiscoveryTrackRow | null): t is DiscoveryTrackRow => Boolean(t))
          : [];
        cached = {
          entity: {
            ...entity,
            trackCount: tracks.length || entity.trackCount,
          },
          tracks,
          providerWarnings: [],
        };
        this.setCached(cacheKey, cached);
      } else if (provider === 'itunes') {
        const lookup = await this.fetchJson(
          `https://itunes.apple.com/lookup?id=${encodeURIComponent(externalId)}&entity=song`,
        );
        const rows = Array.isArray(lookup?.results) ? lookup.results : [];
        const collection = rows.find((r: any) => r.wrapperType === 'collection');
        if (!collection) return null;
        const tracks: DiscoveryTrackRow[] = rows
          .filter((r: any) => r.wrapperType === 'track')
          .map((r: any): DiscoveryTrackRow => ({
            id: `itunes:song:${r.trackId}`,
            type: 'song',
            provider: 'itunes',
            externalId: String(r.trackId),
            title: String(r.trackName),
            subtitle: String(r.artistName),
            artist: String(r.artistName),
            album: String(collection.collectionName),
            artworkUrl: upgradeItunesArtwork(r.artworkUrl100 ?? collection.artworkUrl100),
            duration: typeof r.trackTimeMillis === 'number' ? Math.round(r.trackTimeMillis / 1000) : 0,
            releaseYear: parseReleaseYear(r.releaseDate ?? collection.releaseDate),
            trackNumber: typeof r.trackNumber === 'number' ? r.trackNumber : null,
            discNumber: typeof r.discNumber === 'number' ? r.discNumber : null,
            versionTag: extractVersionSignature(String(r.trackName)).tag,
            externalUrl: r.trackViewUrl ?? null,
            previewUrl: typeof r.previewUrl === 'string' && r.previewUrl.startsWith('https://') ? r.previewUrl : null,
            state: 'catalogue_only',
            inLibrary: false,
          }));
        cached = {
          entity: {
            id: `itunes:album:${externalId}`,
            type: 'album',
            provider: 'itunes',
            externalId,
            title: String(collection.collectionName),
            subtitle: String(collection.artistName),
            artist: String(collection.artistName),
            artworkUrl: upgradeItunesArtwork(collection.artworkUrl100),
            releaseYear: parseReleaseYear(collection.releaseDate),
            trackCount: tracks.length,
            externalUrl: collection.collectionViewUrl ?? null,
            state: 'catalogue_only',
            inLibrary: false,
          },
          tracks,
          providerWarnings: [],
        };
        this.setCached(cacheKey, cached);
      } else if (provider === 'youtube') {
        let browseId = externalId;
        if (browseId.startsWith('OLAK5uy_')) {
          const resolved = await this.youtubeMusic.resolveUrl(`https://music.youtube.com/playlist?list=${encodeURIComponent(browseId)}`);
          browseId = String((resolved as any)?.endpoint?.browseEndpoint?.browseId ?? '');
        }
        if (!browseId.startsWith('MPRE')) return null;
        const browse = await this.youtubeMusic.browse(browseId);
        const parsed = parseYouTubeMusicAlbumBrowseResponse(browse);
        if (!parsed) return null;
        const artworkUrl = sanitizeHttpsArtworkUrl(parsed.thumbnails.at(-1)?.url);
        const artistNames = parsed.artists.map((artist) => artist.name).filter(Boolean);
        const artistUrls = Object.fromEntries(parsed.artists
          .filter((artist) => artist.id)
          .map((artist) => [artist.name, `https://music.youtube.com/channel/${artist.id}`]));
        const albumUrl = `https://music.youtube.com/browse/${browseId}`;
        const entity: DiscoveryItemDto = {
          id: `youtube:album:${browseId}`,
          type: 'album',
          provider: 'youtube',
          externalId: browseId,
          title: parsed.title,
          subtitle: parsed.artist || artistNames.join(', '),
          artist: parsed.artist || artistNames.join(', '),
          artists: artistNames,
          artistUrls,
          artworkUrl,
          externalUrl: albumUrl,
          releaseYear: parseReleaseYear(parsed.year),
          releaseType: parsed.releaseType,
          trackCount: parsed.trackCount ?? undefined,
          isExplicit: parsed.isExplicit,
          state: 'catalogue_only',
          inLibrary: false,
        };
        const tracks: DiscoveryTrackRow[] = parsed.tracks
          .map((item) => this.mapYouTubeMusicItem(item) as DiscoveryTrackRow | null)
          .filter((item): item is DiscoveryTrackRow => Boolean(item))
          .map((track, index) => ({
            ...track,
            artist: track.artist || parsed.artist,
            subtitle: track.subtitle || parsed.artist,
            album: parsed.title,
            albumUrl,
            artworkUrl: track.artworkUrl ?? artworkUrl,
            releaseYear: track.releaseYear ?? parseReleaseYear(parsed.year),
            trackNumber: track.trackNumber ?? index + 1,
          }));
        cached = {
          entity,
          tracks,
          providerWarnings: [],
        };
        this.setCached(cacheKey, cached);
        if (browseId !== externalId) this.setCached(`discovery:album:youtube:${browseId}`, cached);
      } else {
        return null;
      }
    }

    const overlay = await overlayPromise;
    return {
      ...cached,
      entity: this.annotateEntityItem(cached.entity, overlay),
      tracks: cached.tracks.map((track) => this.annotateSongItem(track, overlay)),
    };
  }

  async getExternalPlaylistDetail(
    userId: number,
    provider: DiscoveryProvider,
    externalId: string,
  ): Promise<DiscoveryDetailPayload | null> {
    const overlayPromise = this.getUserOverlayData(userId);
    const cacheKey = `discovery:playlist:${provider}:${externalId}`;
    let cached = this.getCached<DiscoveryDetailPayload>(cacheKey);

    if (!cached) {
      if (provider === 'deezer') {
        const plRaw = await this.fetchJson(`https://api.deezer.com/playlist/${encodeURIComponent(externalId)}`);
        const entity = this.mapDeezerPlaylist(plRaw);
        if (!entity) return null;
        const tracks: DiscoveryTrackRow[] = Array.isArray(plRaw?.tracks?.data)
          ? plRaw.tracks.data
              .map((t: any, idx: number) =>
                this.mapDeezerTrack({ ...t, track_position: idx + 1 }),
              )
              .filter((t: DiscoveryTrackRow | null): t is DiscoveryTrackRow => Boolean(t))
          : [];
        cached = {
          entity: {
            ...entity,
            trackCount: tracks.length || entity.trackCount,
          },
          bio: typeof plRaw?.description === 'string' ? plRaw.description : null,
          fans: typeof plRaw?.fans === 'number' ? plRaw.fans : null,
          tracks,
          providerWarnings: [],
        };
        this.setCached(cacheKey, cached);
      } else {
        return null;
      }
    }

    const overlay = await overlayPromise;
    return {
      ...cached,
      entity: this.annotateEntityItem(cached.entity, overlay),
      tracks: cached.tracks.map((track) => this.annotateSongItem(track, overlay)),
    };
  }

  async getExternalSongDetail(
    userId: number,
    provider: DiscoveryProvider,
    externalId: string,
  ): Promise<DiscoveryDetailPayload | null> {
    const overlayPromise = this.getUserOverlayData(userId);
    let overlay: UserOverlayData | null = null;
    let track: DiscoveryTrackRow | null = null;

    if (provider === 'deezer') {
      const cacheKey = `discovery:song:deezer:${externalId}`;
      track = this.getCached<DiscoveryTrackRow>(cacheKey);
      if (!track) {
        const raw = await this.fetchJson(`https://api.deezer.com/track/${encodeURIComponent(externalId)}`);
        track = this.mapDeezerTrack(raw);
        if (track) this.setCached(cacheKey, track);
      }
    } else if (provider === 'itunes') {
      const cacheKey = `discovery:song:itunes:${externalId}`;
      track = this.getCached<DiscoveryTrackRow>(cacheKey);
      if (!track) {
        const lookup = await this.fetchJson(`https://itunes.apple.com/lookup?id=${encodeURIComponent(externalId)}`);
        const r = Array.isArray(lookup?.results) ? lookup.results[0] : null;
        if (r?.trackId && r?.trackName) {
          track = {
            id: `itunes:song:${r.trackId}`,
            type: 'song',
            provider: 'itunes',
            externalId: String(r.trackId),
            title: String(r.trackName),
            subtitle: String(r.artistName),
            artist: String(r.artistName),
            album: r.collectionName ? String(r.collectionName) : null,
            artworkUrl: upgradeItunesArtwork(r.artworkUrl100),
            duration: typeof r.trackTimeMillis === 'number' ? Math.round(r.trackTimeMillis / 1000) : 0,
            releaseYear: parseReleaseYear(r.releaseDate),
            versionTag: extractVersionSignature(String(r.trackName)).tag,
            externalUrl: r.trackViewUrl ?? null,
            previewUrl: typeof r.previewUrl === 'string' && r.previewUrl.startsWith('https://') ? r.previewUrl : null,
            state: 'catalogue_only',
            inLibrary: false,
          };
          this.setCached(cacheKey, track);
        }
      }
    } else if (provider === 'local') {
      overlay = await overlayPromise;
      const songId = Number.parseInt(externalId, 10);
      const song = Number.isInteger(songId) ? overlay.localSongs.find((s) => s.id === songId) : null;
      if (!song) return null;
      track = {
        id: `local:song:${song.id}`,
        type: 'song',
        provider: 'local',
        externalId: String(song.id),
        title: song.title,
        subtitle: song.artist,
        artist: song.artist,
        artists: song.artists.map((a) => a.name),
        album: song.album,
        artworkUrl: song.artworkUrl,
        duration: song.duration,
        releaseYear: song.year ?? null,
        isrc: song.isrc ?? null,
        versionTag: extractVersionSignature(song.title).tag,
        state: resolveCatalogueItemState({ localSong: song }),
        inLibrary: true,
        localSongId: song.id,
        localArtistId: song.artistId,
        localAlbumId: song.albumId,
        hasOriginal: song.hasOriginal,
        hasInstrumental: song.hasInstrumental,
        hasVocal: song.hasVocal,
      };
    }

    if (!track) return null;
    const resolvedOverlay = overlay ?? await overlayPromise;
    const annotated = this.annotateSongItem(track, resolvedOverlay);
    const candidateMatches = rankLocalSongCandidates(
      {
        title: annotated.title,
        artist: annotated.artist ?? annotated.subtitle,
        artists: annotated.artists,
        album: annotated.album,
        duration: annotated.duration,
        isrc: annotated.isrc,
        versionTag: annotated.versionTag,
      },
      resolvedOverlay.localSongs,
      12,
    );

    return {
      entity: annotated,
      tracks: [annotated],
      candidateMatches,
      providerWarnings: [],
    };
  }

  async listLibraryEntriesWithState(userId: number): Promise<LibraryEntryDto[]> {
    if (!this.catalogRepo.listLibraryEntries) return [];
    const overlay = await this.getUserOverlayData(userId);
    const songById = new Map(overlay.localSongs.map((s) => [s.id, s]));

    return overlay.entries.map((entry) => {
      let localSong: SongDto | null = null;
      if (entry.manualOverrideSongId) {
        localSong = songById.get(entry.manualOverrideSongId) ?? null;
      } else if (entry.songId) {
        localSong = songById.get(entry.songId) ?? null;
      } else if (entry.entryType === 'song') {
        const match = findBestCanonicalSongMatch(
          {
            title: entry.title,
            artist: entry.artist,
            album: entry.album,
            duration: entry.duration,
            isrc: entry.isrc,
            versionTag: entry.versionTag,
          },
          overlay.localSongs,
        );
        if (match) localSong = songById.get(match.songId) ?? null;
      }

      const downloadTrack = this.findMatchingDownloadTrack(
        {
          title: entry.title,
          artist: entry.artist,
          album: entry.album,
          duration: entry.duration,
          isrc: entry.isrc,
          versionTag: entry.versionTag,
        },
        entry.provider as DiscoveryProvider,
        entry.externalId,
        overlay.latestTrackJobs,
        overlay.downloadJobsByIdentity,
        overlay.downloadJobsByTitle,
      );

      let state = resolveCatalogueItemState({
        localSong,
        downloadTrack,
        libraryEntry: entry,
      });

      if (entry.entryType === 'artist' && !localSong) {
        const localArtist = overlay.localArtists.find(
          (a) => normalizeSearchText(a.name) === normalizeSearchText(entry.title),
        );
        if (localArtist && localArtist.songCount > 0) state = 'ready_for_playback';
      } else if (entry.entryType === 'album' && !localSong) {
        const localAlbum = overlay.localAlbums.find(
          (alb) =>
            normalizeSearchText(alb.title) === normalizeSearchText(entry.title) &&
            normalizeSearchText(alb.artistName) === normalizeSearchText(entry.artist),
        );
        if (localAlbum && localAlbum.songCount > 0) state = 'ready_for_playback';
      }

      return {
        id: entry.id,
        userId: entry.userId,
        entryType: entry.entryType,
        provider: entry.provider as DiscoveryProvider,
        externalId: entry.externalId,
        songId: localSong?.id ?? entry.songId,
        manualOverrideSongId: entry.manualOverrideSongId,
        downloadJobId: downloadTrack?.downloadJobId ?? entry.downloadJobId,
        title: entry.title,
        artist: entry.artist,
        album: entry.album,
        artworkUrl: entry.artworkUrl,
        duration: entry.duration,
        isrc: entry.isrc,
        versionTag: entry.versionTag,
        releaseYear: entry.releaseYear,
        matchConfidence: entry.matchConfidence,
        state,
        localSong,
        createdAt: entry.createdAt.toISOString(),
        updatedAt: entry.updatedAt.toISOString(),
      };
    });
  }

  async downloadMissingCollectionTracks(params: {
    userId: number;
    defaultLibraryId: number;
    input: DownloadCollectionRequest;
  }): Promise<{
    queuedCount: number;
    reusedLocalSongIds: number[];
    jobId: string | null;
    localPlaylistId: number | null;
    tracks: Array<{
      title: string;
      artist: string;
      action: 'reused_local' | 'already_queued' | 'queued';
      localSongId?: number;
    }>;
  }> {
    const overlay = await this.getUserOverlayData(params.userId);
    const { input } = params;

    if (input.targetPlaylistId) {
      const target = await this.catalogRepo.getPlaylistWithSongs(input.targetPlaylistId, params.userId);
      if (!target) throw new Error('Target playlist not found or access denied');
    }

    if (input.saveCollectionToLibrary && this.catalogRepo.upsertLibraryEntry) {
      await this.catalogRepo.upsertLibraryEntry({
        userId: params.userId,
        entryType: input.collectionType,
        provider: input.provider,
        externalId: input.externalId,
        title: input.title,
        artist: input.artist,
        artworkUrl: sanitizeHttpsArtworkUrl(input.artworkUrl),
        metadataJson: { totalTracks: input.tracks.length },
      });
    }

    const reusedLocalSongIds: number[] = [];
    const trackActions: Array<{
      title: string;
      artist: string;
      action: 'reused_local' | 'already_queued' | 'queued';
      localSongId?: number;
    }> = [];
    const tracksToQueue: Array<{
      title: string;
      artist: string;
      artists?: string[];
      album?: string;
      duration?: number;
      artworkUrl?: string;
      trackNumber?: number;
      discNumber?: number;
      releaseYear?: number;
      isrc?: string;
      spotifyUrl?: string;
      youtubeUrl?: string;
      provenance?: string;
      metadata?: Record<string, unknown>;
    }> = [];

    for (const track of input.tracks) {
      const candidate: MatchCandidateInput = {
        title: track.title,
        artist: track.artist,
        artists: track.artists,
        album: track.album ?? (input.collectionType === 'album' ? input.title : undefined),
        duration: track.duration,
        isrc: track.isrc,
        versionTag: track.versionTag,
      };
      const match = findBestCanonicalSongMatch(candidate, overlay.localSongs);
      if (match) {
        const localSong = overlay.localSongs.find((s) => s.id === match.songId);
        if (localSong && (localSong.hasOriginal || localSong.hasInstrumental || localSong.hasVocal)) {
          reusedLocalSongIds.push(localSong.id);
          trackActions.push({
            title: track.title,
            artist: track.artist,
            action: 'reused_local',
            localSongId: localSong.id,
          });
          if (track.externalId && this.catalogRepo.upsertLibraryEntry) {
            await this.catalogRepo.upsertLibraryEntry({
              userId: params.userId,
              entryType: 'song',
              provider: track.provider ?? input.provider,
              externalId: track.externalId,
              songId: localSong.id,
              title: track.title,
              artist: track.artist,
              album: track.album ?? null,
              artworkUrl: sanitizeHttpsArtworkUrl(track.artworkUrl ?? input.artworkUrl),
              duration: track.duration ?? 0,
              isrc: track.isrc ?? null,
              versionTag: track.versionTag ?? extractVersionSignature(track.title).tag,
              releaseYear: track.releaseYear ?? null,
              matchConfidence: match.confidence,
            });
          }
          continue;
        }
      }

      const activeDownload = this.findMatchingDownloadTrack(
        candidate,
        track.provider ?? input.provider,
        track.externalId ?? `${track.title}:${track.artist}`,
        overlay.latestTrackJobs,
        overlay.downloadJobsByIdentity,
        overlay.downloadJobsByTitle,
      );
      if (activeDownload && ['queued', 'downloading', 'processing'].includes(activeDownload.status)) {
        if (input.targetPlaylistId && this.pipelineRepo.updateDownloadTrackMetadata) {
          const updatedTrack = await this.pipelineRepo.updateDownloadTrackMetadata(activeDownload.id, {
            targetPlaylistId: input.targetPlaylistId,
            externalProvider: track.provider ?? input.provider,
            externalId: track.externalId ?? null,
          });
          // If completion raced with this request, the persisted song can be
          // attached immediately; otherwise the worker attaches it at ready.
          if (updatedTrack?.status === 'ready' && updatedTrack.songId) {
            await this.catalogRepo.addSongsToPlaylist(input.targetPlaylistId, params.userId, [updatedTrack.songId]);
          }
        }
        trackActions.push({
          title: track.title,
          artist: track.artist,
          action: 'already_queued',
        });
        continue;
      }

      tracksToQueue.push({
        title: track.title,
        artist: track.artist,
        artists: track.artists,
        album: track.album ?? (input.collectionType === 'album' ? input.title : undefined),
        duration: track.duration,
        artworkUrl: sanitizeHttpsArtworkUrl(track.artworkUrl ?? input.artworkUrl) ?? undefined,
        trackNumber: track.trackNumber ?? undefined,
        discNumber: track.discNumber ?? undefined,
        releaseYear: track.releaseYear ?? undefined,
        isrc: track.isrc ?? undefined,
        spotifyUrl: track.spotifyUrl ?? undefined,
        youtubeUrl: track.youtubeUrl ?? undefined,
        provenance: track.provider ?? input.provider,
        metadata: input.targetPlaylistId || input.sourceApp
          ? {
              ...(input.sourceApp ? { sourceApp: input.sourceApp } : {}),
              ...(input.targetPlaylistId
                ? {
                    targetPlaylistId: input.targetPlaylistId,
                    externalProvider: track.provider ?? input.provider,
                    externalId: track.externalId ?? null,
                  }
                : {}),
            }
          : undefined,
      });
      trackActions.push({
        title: track.title,
        artist: track.artist,
        action: 'queued',
      });
    }

    if (input.targetPlaylistId && reusedLocalSongIds.length > 0) {
      await this.catalogRepo.addSongsToPlaylist(
        input.targetPlaylistId,
        params.userId,
        [...new Set(reusedLocalSongIds)],
      );
    }

    let localPlaylistId: number | null = null;
    if (input.createLocalPlaylist) {
      const playlist = await this.catalogRepo.createPlaylist(
        params.userId,
        input.title,
        input.artist ? `By ${input.artist}` : null,
        false,
      );
      localPlaylistId = playlist.id;
      if (reusedLocalSongIds.length > 0) {
        await this.catalogRepo.addSongsToPlaylist(playlist.id, params.userId, [...new Set(reusedLocalSongIds)]);
      }
    }

    let jobId: string | null = null;
    if (tracksToQueue.length > 0) {
      const created = await this.pipelineService.createDownloadJob({
        userId: params.userId,
        defaultLibraryId: params.defaultLibraryId,
        request: {
          urlOrQuery: `${input.title}${input.artist ? ` - ${input.artist}` : ''}`,
          libraryId: params.defaultLibraryId,
          tracks: tracksToQueue,
        },
      });
      jobId = created.job.id;

      if (input.saveCollectionToLibrary && this.catalogRepo.upsertLibraryEntry) {
        await this.catalogRepo.upsertLibraryEntry({
          userId: params.userId,
          entryType: input.collectionType,
          provider: input.provider,
          externalId: input.externalId,
          downloadJobId: jobId,
          title: input.title,
          artist: input.artist,
          artworkUrl: sanitizeHttpsArtworkUrl(input.artworkUrl),
        });
      }
    }

    return {
      queuedCount: tracksToQueue.length,
      reusedLocalSongIds: [...new Set(reusedLocalSongIds)],
      jobId,
      localPlaylistId,
      tracks: trackActions,
    };
  }
}
