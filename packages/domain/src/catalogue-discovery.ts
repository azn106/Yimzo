    return {
      id: `youtube:${type}:${externalId}`,
      type,
      provider: 'youtube',
      externalId,
      title: item.title,
      subtitle: artist || item.author || item.type || '',
      artist: artist || undefined,
      artists: artistNames.length ? artistNames : undefined,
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
      duration: number | null; official: boolean;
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