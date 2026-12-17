export interface OpenApiDocument {
  openapi: string;
  info: {
    title: string;
    version: string;
    description: string;
  };
  servers: Array<{ url: string; description: string }>;
  components: {
    securitySchemes: Record<string, unknown>;
    schemas: Record<string, unknown>;
    responses: Record<string, unknown>;
  };
  paths: Record<string, unknown>;
}

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

const jsonBody = (schema: unknown, required = true) => ({
  required,
  content: { 'application/json': { schema } },
});

const multipartBody = (fieldName: string, description: string) => ({
  required: true,
  content: {
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: [fieldName],
        properties: {
          [fieldName]: { type: 'string', format: 'binary', description },
        },
      },
    },
  },
});

const jsonResponse = (description: string, schema?: unknown) => ({
  description,
  ...(schema ? { content: { 'application/json': { schema } } } : {}),
});

const intPathParam = (name: string, description: string) => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'integer', minimum: 1 },
});

const strPathParam = (name: string, description: string) => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', minLength: 1 },
});

const USER_AUTH = [{ bearerAuth: [] }];
const USER_OR_GUEST_AUTH = [{ bearerAuth: [] }, { guestJwtAuth: [] }];

export function buildYimstaOpenApiDocument(baseUrl = '/api'): OpenApiDocument {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Yimsta Karaoke & Jukebox API',
      version: '1.0.0',
      description: 'Architecture V1.0 OpenAPI contract for Yimsta NestJS API',
    },
    servers: [{ url: baseUrl, description: 'Yimsta API Server' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        guestJwtAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'GuestJWT' },
      },
      responses: {
        Unauthorized: {
          description: 'Authentication required or session expired',
          content: { 'application/json': { schema: ref('ErrorResponse') } },
        },
        Forbidden: {
          description: 'Insufficient privileges',
          content: { 'application/json': { schema: ref('ErrorResponse') } },
        },
        NotFound: {
          description: 'Requested resource was not found',
          content: { 'application/json': { schema: ref('ErrorResponse') } },
        },
        BadRequest: {
          description: 'Invalid request parameters or payload',
          content: { 'application/json': { schema: ref('ErrorResponse') } },
        },
      },
      schemas: {
        ErrorResponse: {
          type: 'object',
          properties: {
            error: { type: 'string' },
            message: { type: 'string' },
            code: { type: 'string' },
            statusCode: { type: 'integer' },
          },
        },
        OkResponse: {
          type: 'object',
          required: ['ok'],
          properties: { ok: { type: 'boolean' } },
        },
        AppUrls: {
          type: 'object',
          required: ['yimly', 'yimsta', 'yimzo'],
          properties: {
            yimly: { type: 'string', format: 'uri' },
            yimsta: { type: 'string', format: 'uri' },
            yimzo: { type: 'string', format: 'uri' },
          },
        },
        SetupStatusResponse: {
          type: 'object',
          required: ['initialized', 'hasUsers', 'hasLibraries'],
          properties: {
            initialized: { type: 'boolean' },
            hasUsers: { type: 'boolean' },
            hasLibraries: { type: 'boolean' },
          },
        },
        SetupRequest: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', minLength: 2, maxLength: 40 },
            password: { type: 'string', minLength: 6, maxLength: 128 },
            libraryName: { type: 'string', maxLength: 80 },
            libraryPath: { type: 'string', maxLength: 512 },
            appUrls: ref('AppUrls'),
          },
        },
        LoginRequest: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', minLength: 1, maxLength: 80 },
            password: { type: 'string', minLength: 1, maxLength: 128 },
          },
        },
        ChangePasswordRequest: {
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          properties: {
            currentPassword: { type: 'string', minLength: 1, maxLength: 128 },
            newPassword: { type: 'string', minLength: 6, maxLength: 128 },
            revokeOtherSessions: { type: 'boolean', default: true },
          },
        },
        UserSummary: {
          type: 'object',
          required: ['id', 'username', 'role', 'createdAt'],
          properties: {
            id: { type: 'integer' },
            username: { type: 'string' },
            role: { type: 'string', enum: ['admin', 'user'] },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        AuthResponse: {
          type: 'object',
          required: ['token', 'user'],
          properties: {
            token: { type: 'string' },
            user: ref('UserSummary'),
          },
        },
        CreateUserRequest: {
          type: 'object',
          required: ['username', 'password'],
          properties: {
            username: { type: 'string', minLength: 2, maxLength: 40 },
            password: { type: 'string', minLength: 6, maxLength: 128 },
            role: { type: 'string', enum: ['admin', 'user'], default: 'user' },
          },
        },
        UpdateUserRequest: {
          type: 'object',
          properties: {
            role: { type: 'string', enum: ['admin', 'user'] },
            password: { type: 'string', minLength: 6, maxLength: 128 },
          },
        },
        UserSessionDto: {
          type: 'object',
          required: ['id', 'createdAt', 'expiresAt', 'lastUsedAt', 'revokedAt', 'userAgent', 'isCurrent'],
          properties: {
            id: { type: 'string' },
            createdAt: { type: 'string', format: 'date-time' },
            expiresAt: { type: 'string', format: 'date-time' },
            lastUsedAt: { type: 'string', format: 'date-time', nullable: true },
            revokedAt: { type: 'string', format: 'date-time', nullable: true },
            userAgent: { type: 'string', nullable: true },
            isCurrent: { type: 'boolean' },
          },
        },
        CreateLibraryRequest: {
          type: 'object',
          required: ['name', 'path'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            path: { type: 'string', minLength: 1, maxLength: 512 },
          },
        },
        LibraryDto: {
          type: 'object',
          required: ['id', 'name', 'path', 'createdAt'],
          properties: {
            id: { type: 'integer' },
            name: { type: 'string' },
            path: { type: 'string' },
            lastScannedAt: { type: 'string', format: 'date-time', nullable: true },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        SongDto: {
          type: 'object',
          required: ['id', 'libraryId', 'artistId', 'artist', 'artists', 'title', 'duration', 'variant', 'hasOriginal', 'hasInstrumental', 'hasVocal', 'hasLrc', 'hasElrc', 'lrcOffsetMs', 'elrcOffsetMs', 'artworkUrl', 'activeAssetVersion', 'createdAt'],
          properties: {
            id: { type: 'integer' },
            libraryId: { type: 'integer' },
            artistId: { type: 'integer' },
            artist: { type: 'string' },
            artists: {
              type: 'array',
              items: {
                type: 'object',
                required: ['id', 'name'],
                properties: { id: { type: 'integer' }, name: { type: 'string' } },
              },
            },
            albumId: { type: 'integer', nullable: true },
            album: { type: 'string', nullable: true },
            title: { type: 'string' },
            duration: { type: 'integer', minimum: 0 },
            variant: { type: 'string', enum: ['original', 'instrumental', 'vocal'] },
            hasOriginal: { type: 'boolean' },
            hasInstrumental: { type: 'boolean' },
            hasVocal: { type: 'boolean' },
            separationStatus: { type: 'string', enum: ['none', 'pending', 'queued', 'processing', 'ready', 'failed', 'skipped'] },
            hasLrc: { type: 'boolean' },
            hasElrc: { type: 'boolean' },
            lrcOffsetMs: { type: 'integer' },
            elrcOffsetMs: { type: 'integer' },
            artworkUrl: { type: 'string', nullable: true },
            artistArtworkUrl: { type: 'string', nullable: true },
            albumArtworkUrl: { type: 'string', nullable: true },
            year: { type: 'integer', nullable: true },
            trackNumber: { type: 'integer', nullable: true },
            discNumber: { type: 'integer', nullable: true },
            genre: { type: 'string', nullable: true },
            isrc: { type: 'string', nullable: true },
            albumArtist: { type: 'string', nullable: true },
            activeAssetVersion: { type: 'integer', minimum: 1 },
            createdAt: { type: 'string', format: 'date-time' },
          },
        },
        UpdateSongMetadataRequest: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            artist: { type: 'string' },
            artists: { type: 'array', items: { type: 'string' } },
            album: { type: 'string', nullable: true },
            albumArtist: { type: 'string', nullable: true },
            trackNumber: { type: 'integer', nullable: true },
            discNumber: { type: 'integer', nullable: true },
            year: { type: 'integer', nullable: true },
            releaseDate: { type: 'string', nullable: true },
            genre: { type: 'string', nullable: true },
            isrc: { type: 'string', nullable: true },
            writeTags: { type: 'boolean', default: true },
          },
        },
        UpdateSongVisibilityRequest: {
          type: 'object',
          required: ['isHidden'],
          properties: { isHidden: { type: 'boolean' } },
        },
        ArtistDto: {
          type: 'object',
          required: ['id', 'name', 'artworkPath', 'songCount', 'artistArtworkUrl', 'artworkUrl'],
          properties: {
            id: { type: 'integer' },
            name: { type: 'string' },
            artworkPath: { type: 'string', nullable: true },
            artworkSource: { type: 'string', nullable: true },
            artworkVerified: { type: 'boolean' },
            musicbrainzId: { type: 'string', nullable: true },
            songCount: { type: 'integer', minimum: 0 },
            artistArtworkUrl: { type: 'string', nullable: true },
            artworkUrl: { type: 'string', nullable: true },
          },
        },
        AlbumDto: {
          type: 'object',
          required: ['id', 'artistId', 'artistName', 'title', 'year', 'artworkPath', 'songCount', 'artworkUrl'],
          properties: {
            id: { type: 'integer' },
            artistId: { type: 'integer' },
            artistName: { type: 'string' },
            title: { type: 'string' },
            year: { type: 'integer', nullable: true },
            artworkPath: { type: 'string', nullable: true },
            songCount: { type: 'integer', minimum: 0 },
            artworkUrl: { type: 'string', nullable: true },
          },
        },
        ArtworkSourceUrlRequest: {
          type: 'object',
          required: ['url'],
          properties: { url: { type: 'string', format: 'uri', maxLength: 2048 } },
        },
        CreatePlaylistRequest: {
          type: 'object',
          required: ['name'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            description: { type: 'string', maxLength: 500, nullable: true },
            isPublic: { type: 'boolean', default: false },
          },
        },
        ImportPlaylistRequest: {
          type: 'object',
          required: ['sourceType', 'sourceId', 'name'],
          properties: {
            sourceType: { type: 'string', enum: ['spotify', 'youtube'] },
            sourceId: { type: 'string', minLength: 1, maxLength: 200 },
            name: { type: 'string', minLength: 1, maxLength: 100 },
            artworkUrl: { type: 'string', format: 'uri', nullable: true },
          },
        },
        UpdatePlaylistRequest: {
          type: 'object',
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 100 },
            description: { type: 'string', maxLength: 500, nullable: true },
            coverUrl: { type: 'string', nullable: true },
            isPublic: { type: 'boolean' },
          },
        },
        PlaylistDto: {
          type: 'object',
          required: ['id', 'userId', 'name', 'isPublic', 'createdAt', 'updatedAt'],
          properties: {
            id: { type: 'integer' },
            userId: { type: 'integer' },
            name: { type: 'string' },
            description: { type: 'string', nullable: true },
            coverUrl: { type: 'string', nullable: true },
            isPublic: { type: 'boolean' },
            songCount: { type: 'integer', minimum: 0 },
            shared: { type: 'boolean' },
            createdAt: { type: 'string', format: 'date-time' },
            updatedAt: { type: 'string', format: 'date-time' },
          },
        },
        AddPlaylistSongsRequest: {
          type: 'object',
          required: ['songIds'],
          properties: { songIds: { type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1 } },
        },
        AddImportedPlaylistSongsRequest: {
          type: 'object',
          required: ['items'],
          properties: {
            items: {
              type: 'array',
              items: {
                type: 'object',
                required: ['songId', 'sourcePosition'],
                properties: {
                  songId: { type: 'integer', minimum: 1 },
                  sourcePosition: { type: 'integer', minimum: 0 },
                },
              },
            },
          },
        },
        ReorderPlaylistRequest: {
          type: 'object',
          properties: {
            songIds: { type: 'array', items: { type: 'integer', minimum: 1 } },
            orders: {
              type: 'array',
              items: {
                type: 'object',
                required: ['playlistSongId', 'position'],
                properties: {
                  playlistSongId: { type: 'integer', minimum: 1 },
                  position: { type: 'integer', minimum: 0 },
                },
              },
            },
          },
        },
        CopyPlaylistRequest: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, maxLength: 100 } },
        },
        SharePlaylistRequest: {
          type: 'object',
          properties: {
            userIds: { type: 'array', maxItems: 100, items: { type: 'integer', minimum: 1 }, description: 'Legacy view-only sharing format.' },
            shares: {
              type: 'array',
              maxItems: 100,
              items: {
                type: 'object',
                required: ['userId'],
                properties: {
                  userId: { type: 'integer', minimum: 1 },
                  permission: { type: 'string', enum: ['view', 'edit'], default: 'view' },
                },
              },
              description: 'Replace the playlist share list with per-user view or edit permissions.',
            },
          },
          oneOf: [{ required: ['userIds'] }, { required: ['shares'] }],
        },
        BatchFavoritesRequest: {
          type: 'object',
          properties: {
            add: { type: 'array', items: { type: 'integer', minimum: 1 } },
            remove: { type: 'array', items: { type: 'integer', minimum: 1 } },
            songIds: { type: 'array', items: { type: 'integer', minimum: 1 } },
          },
        },
        SaveSongLyricsRequest: {
          type: 'object',
          required: ['format', 'content'],
          properties: {
            format: { type: 'string', enum: ['lrc', 'elrc'] },
            content: { type: 'string', minLength: 1, maxLength: 500000 },
          },
        },
        UpdateLyricsOffsetRequest: {
          type: 'object',
          required: ['format', 'offsetMs'],
          properties: {
            format: { type: 'string', enum: ['lrc', 'elrc'] },
            offsetMs: { type: 'integer', minimum: -30000, maximum: 30000 },
          },
        },
        SearchLyricsRequest: {
          type: 'object',
          required: ['title', 'artist'],
          properties: {
            title: { type: 'string', minLength: 1, maxLength: 300 },
            artist: { type: 'string', minLength: 1, maxLength: 300 },
            album: { type: 'string', maxLength: 300, nullable: true },
            durationSec: { type: 'integer', minimum: 0, maximum: 86400 },
            providers: { type: 'array', items: { type: 'string', enum: ['netease', 'qqmusic', 'kugou', 'musixmatch', 'lrclib'] } },
            leadInMs: { type: 'integer', minimum: 0, maximum: 5000 },
          },
        },
        LyricsProviderSettings: {
          type: 'object',
          required: ['providers'],
          properties: {
            providers: { type: 'array', items: { type: 'string', enum: ['netease', 'qqmusic', 'kugou', 'musixmatch', 'lrclib'] } },
            musixmatchToken: { type: 'string', nullable: true },
            leadInMs: { type: 'integer', minimum: 0, maximum: 5000, default: 500 },
          },
        },
        DiscoveryItemDto: {
          type: 'object',
          required: ['id', 'type', 'provider', 'externalId', 'title', 'subtitle', 'artworkUrl', 'state', 'inLibrary'],
          properties: {
            id: { type: 'string' },
            type: { type: 'string', enum: ['song', 'album', 'artist', 'playlist'] },
            provider: { type: 'string', enum: ['local', 'deezer', 'itunes', 'spotify', 'youtube', 'custom'] },
            externalId: { type: 'string' },
            title: { type: 'string' },
            subtitle: { type: 'string' },
            artist: { type: 'string' },
            album: { type: 'string', nullable: true },
            artworkUrl: { type: 'string', nullable: true },
            duration: { type: 'integer', minimum: 0 },
            state: {
              type: 'string',
              enum: [
                'catalogue_only',
                'added_to_library',
                'download_queued',
                'downloading',
                'download_failed',
                'available_locally',
                'processing',
                'ready_for_playback',
              ],
            },
            inLibrary: { type: 'boolean' },
            localSongId: { type: 'integer', nullable: true },
            downloadJobId: { type: 'string', nullable: true },
          },
        },
        BlockedArtistRequest: {
          type: 'object',
          required: ['artist'],
          properties: { artist: { type: 'string', minLength: 1, maxLength: 200 } },
        },
        BlockedArtistDto: {
          type: 'object',
          required: ['artist', 'normalized', 'blockedAt'],
          properties: {
            artist: { type: 'string' },
            normalized: { type: 'string' },
            blockedAt: { type: 'string', format: 'date-time' },
          },
        },
        CreateLibraryEntryRequest: {
          type: 'object',
          required: ['entryType', 'provider', 'externalId', 'title'],
          properties: {
            entryType: { type: 'string', enum: ['song', 'album', 'artist', 'playlist'] },
            provider: { type: 'string', enum: ['local', 'deezer', 'itunes', 'spotify', 'youtube', 'custom'] },
            externalId: { type: 'string', minLength: 1, maxLength: 255 },
            title: { type: 'string', minLength: 1, maxLength: 300 },
            artist: { type: 'string', maxLength: 300 },
            album: { type: 'string', maxLength: 300, nullable: true },
            artworkUrl: { type: 'string', maxLength: 2048, nullable: true },
            duration: { type: 'integer', minimum: 0, maximum: 86400 },
            isrc: { type: 'string', maxLength: 64, nullable: true },
            versionTag: { type: 'string', maxLength: 120, nullable: true },
            releaseYear: { type: 'integer', nullable: true },
            songId: { type: 'integer', nullable: true },
            downloadJobId: { type: 'string', nullable: true },
            metadataJson: { type: 'object', nullable: true },
          },
        },
        MatchCorrectionRequest: {
          type: 'object',
          required: ['songId'],
          properties: { songId: { type: 'integer', minimum: 1, nullable: true } },
        },
        DownloadCollectionRequest: {
          type: 'object',
          required: ['collectionType', 'provider', 'externalId', 'title', 'tracks'],
          properties: {
            collectionType: { type: 'string', enum: ['album', 'playlist', 'artist', 'song'] },
            provider: { type: 'string', enum: ['local', 'deezer', 'itunes', 'spotify', 'youtube', 'custom'] },
            externalId: { type: 'string', minLength: 1, maxLength: 255 },
            title: { type: 'string', minLength: 1, maxLength: 300 },
            artist: { type: 'string', maxLength: 300 },
            artworkUrl: { type: 'string', nullable: true },
            tracks: {
              type: 'array',
              minItems: 1,
              maxItems: 200,
              items: {
                type: 'object',
                required: ['title', 'artist'],
                properties: {
                  title: { type: 'string' },
                  artist: { type: 'string' },
                  album: { type: 'string', nullable: true },
                  duration: { type: 'integer', minimum: 0 },
                  spotifyUrl: { type: 'string', nullable: true },
                  youtubeUrl: { type: 'string', nullable: true },
                },
              },
            },
            saveCollectionToLibrary: { type: 'boolean', default: true },
            createLocalPlaylist: { type: 'boolean', default: false },
          },
        },
        RecordListenRequest: {
          type: 'object',
          required: ['title', 'artist'],
          properties: {
            playId: { type: 'string', maxLength: 128 },
            songId: { type: 'integer', minimum: 1, nullable: true },
            title: { type: 'string', minLength: 1, maxLength: 300 },
            artist: { type: 'string', minLength: 1, maxLength: 300 },
            album: { type: 'string', maxLength: 300, nullable: true },
            genre: { type: 'string', maxLength: 120, nullable: true },
            durationSeconds: { type: 'integer', minimum: 0, maximum: 86400, default: 0 },
            playedAt: { type: 'string', format: 'date-time' },
          },
        },
        ListenStatsResponse: {
          type: 'object',
          required: ['totalPlays', 'totalListeningSeconds', 'uniqueArtists', 'uniqueTracks', 'activeDays', 'topTracks', 'topArtists', 'topGenres', 'byDay'],
          properties: {
            days: { type: 'integer', nullable: true },
            year: { type: 'integer' },
            totalPlays: { type: 'integer', minimum: 0 },
            totalListeningSeconds: { type: 'integer', minimum: 0 },
            uniqueArtists: { type: 'integer', minimum: 0 },
            uniqueTracks: { type: 'integer', minimum: 0 },
            activeDays: { type: 'integer', minimum: 0 },
            topTracks: { type: 'array', items: { type: 'object' } },
            topArtists: { type: 'array', items: { type: 'object' } },
            topGenres: { type: 'array', items: { type: 'object' } },
            byDay: { type: 'array', items: { type: 'object' } },
            recentListens: { type: 'array', items: { type: 'object' } },
          },
        },
        CreateSessionRequest: {
          type: 'object',
          properties: { name: { type: 'string', minLength: 1, maxLength: 80, default: 'Yimsta Room' } },
        },
        JoinSessionRequest: {
          type: 'object',
          required: ['roomCode'],
          properties: {
            roomCode: { type: 'string', minLength: 4, maxLength: 16 },
            displayName: { type: 'string', minLength: 1, maxLength: 40, default: 'Singer' },
            clientType: { type: 'string', enum: ['singer', 'display'], default: 'singer' },
            audioOutput: { type: 'boolean', default: false },
            controllerId: { type: 'string', minLength: 6, maxLength: 64 },
            guestJwt: { type: 'string', minLength: 10, maxLength: 4096 },
          },
        },
        EnqueueQueueRequest: {
          type: 'object',
          description: 'Enqueue either a local songId or an external download track payload',
          properties: {
            songId: { type: 'integer', minimum: 1 },
            title: { type: 'string' },
            artist: { type: 'string' },
            album: { type: 'string' },
            duration: { type: 'integer', minimum: 0 },
            spotifyUrl: { type: 'string' },
            youtubeUrl: { type: 'string' },
            artworkUrl: { type: 'string' },
            singerName: { type: 'string', minLength: 1, maxLength: 40 },
            controllerId: { type: 'string', minLength: 6, maxLength: 64 },
            libraryId: { type: 'integer', minimum: 1 },
            fenceToken: { type: 'integer', minimum: 0 },
          },
        },
        ReorderQueueRequest: {
          type: 'object',
          required: ['orderedItemIds'],
          properties: {
            orderedItemIds: { type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1 },
            fenceToken: { type: 'integer', minimum: 0 },
          },
        },
        PlaybackCommandRequest: {
          type: 'object',
          required: ['command'],
          properties: {
            command: {
              type: 'string',
              enum: ['PLAY', 'PAUSE', 'SKIP', 'RESTART', 'SEEK', 'SET_VARIANT', 'SET_LYRICS_FORMAT', 'SET_OFFSET', 'SONG_FINISHED'],
            },
            positionSeconds: { type: 'number', minimum: 0 },
            playing: { type: 'boolean' },
            variant: { type: 'string', enum: ['original', 'instrumental'] },
            format: { type: 'string', enum: ['lrc', 'elrc'] },
            offsetMs: { type: 'integer', minimum: -30000, maximum: 30000 },
            songId: { type: 'integer', minimum: 1 },
            queueItemId: { type: 'integer', minimum: 1 },
            fenceToken: { type: 'integer', minimum: 0 },
          },
        },
        SessionStateDto: {
          type: 'object',
          required: ['session', 'playback', 'queue', 'degradedCoordination'],
          properties: {
            session: { type: 'object' },
            playback: { type: 'object' },
            queue: { type: 'array', items: { type: 'object' } },
            degradedCoordination: { type: 'boolean' },
          },
        },
        ResolveQueryRequest: {
          type: 'object',
          required: ['query'],
          properties: {
            query: { type: 'string', minLength: 1, maxLength: 500 },
            limit: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            offset: { type: 'integer', minimum: 0, default: 0 },
          },
        },
        CreateDownloadJobRequest: {
          type: 'object',
          properties: {
            urlOrQuery: { type: 'string', minLength: 1, maxLength: 500 },
            libraryId: { type: 'integer', minimum: 1 },
            tracks: {
              type: 'array',
              maxItems: 100,
              items: {
                type: 'object',
                required: ['title', 'artist'],
                properties: {
                  title: { type: 'string' },
                  artist: { type: 'string' },
                  artists: { type: 'array', items: { type: 'string' } },
                  album: { type: 'string' },
                  duration: { type: 'integer', minimum: 0 },
                  spotifyUrl: { type: 'string' },
                  youtubeUrl: { type: 'string' },
                  artworkUrl: { type: 'string' },
                  sessionId: { type: 'string' },
                  queueItemId: { type: 'integer', minimum: 1 },
                },
              },
            },
          },
        },
        RetryDownloadJobRequest: {
          type: 'object',
          properties: { includeCancelled: { type: 'boolean', default: false } },
        },
        DownloadQueueStateResponse: {
          type: 'object',
          required: ['paused', 'counts'],
          properties: {
            paused: { type: 'boolean' },
            counts: {
              type: 'object',
              properties: {
                queued: { type: 'integer', minimum: 0 },
                downloading: { type: 'integer', minimum: 0 },
                processing: { type: 'integer', minimum: 0 },
                ready: { type: 'integer', minimum: 0 },
                failed: { type: 'integer', minimum: 0 },
                cancelled: { type: 'integer', minimum: 0 },
              },
            },
          },
        },
        ReplaceAudioRequest: {
          type: 'object',
          required: ['youtubeUrl'],
          properties: {
            youtubeUrl: { type: 'string', minLength: 1, maxLength: 500 },
            reSeparateInstrumental: { type: 'boolean', default: true },
            refetchLyrics: { type: 'boolean', default: false },
          },
        },
        ReplaceInstrumentalRequest: {
          type: 'object',
          properties: { refetchLyrics: { type: 'boolean', default: false } },
        },
        YouTubeCookieStatus: {
          type: 'object',
          required: ['configured'],
          properties: {
            configured: { type: 'boolean' },
            path: { type: 'string' },
            cookieCount: { type: 'integer', minimum: 0 },
            hasAuthCookies: { type: 'boolean' },
            expiresAt: { type: 'string', format: 'date-time', nullable: true },
            lastCheckedAt: { type: 'string', format: 'date-time', nullable: true },
            health: { type: 'string' },
          },
        },
        HealthResponse: {
          type: 'object',
          required: ['ok', 'service', 'mode', 'dependencies', 'outbox', 'timestamp'],
          properties: {
            ok: { type: 'boolean' },
            service: { type: 'string' },
            mode: { type: 'string' },
            previewMode: { type: 'boolean' },
            dependencies: { type: 'object' },
            outbox: {
              type: 'object',
              properties: {
                pendingCount: { type: 'integer', minimum: 0 },
                deadLetterCount: { type: 'integer', minimum: 0 },
              },
            },
            timestamp: { type: 'string', format: 'date-time' },
          },
        },
      },
    },
    paths: {
      // Setup & Auth
      '/setup/status': {
        get: {
          summary: 'Check initial setup completion',
          tags: ['Setup'],
          security: [],
          responses: { '200': jsonResponse('Current setup state', ref('SetupStatusResponse')) },
        },
      },
      '/setup/folders': {
        get: {
          summary: 'Browse server directories for initial library path selection',
          tags: ['Setup'],
          security: [],
          parameters: [{ name: 'path', in: 'query', required: false, schema: { type: 'string' } }],
          responses: { '200': jsonResponse('Folder listing') },
        },
      },
      '/setup': {
        post: {
          summary: 'Complete first-time admin and library setup',
          tags: ['Setup'],
          security: [],
          requestBody: jsonBody(ref('SetupRequest')),
          responses: {
            '201': jsonResponse('Setup completed', ref('AuthResponse')),
            '400': { $ref: '#/components/responses/BadRequest' },
          },
        },
      },
      '/auth/login': {
        post: {
          summary: 'Authenticate user and issue JWT/cookie',
          tags: ['Auth'],
          security: [],
          requestBody: jsonBody(ref('LoginRequest')),
          responses: {
            '200': jsonResponse('Authenticated', ref('AuthResponse')),
            '401': { $ref: '#/components/responses/Unauthorized' },
          },
        },
      },
      '/auth/logout': {
        post: {
          summary: 'Clear session auth cookie and revoke current session',
          tags: ['Auth'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Logged out', ref('OkResponse')) },
        },
      },
      '/auth/logout-all': {
        post: {
          summary: 'Revoke all active sessions for current user',
          tags: ['Auth'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('All sessions revoked', ref('OkResponse')) },
        },
      },
      '/auth/me': {
        get: {
          summary: 'Get authenticated user profile',
          tags: ['Auth'],
          security: USER_AUTH,
          responses: {
            '200': jsonResponse('Current user summary', ref('UserSummary')),
            '401': { $ref: '#/components/responses/Unauthorized' },
          },
        },
      },
      '/auth/password': {
        put: {
          summary: 'Change authenticated user password',
          tags: ['Auth'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('ChangePasswordRequest')),
          responses: {
            '200': jsonResponse('Password updated', ref('OkResponse')),
            '400': { $ref: '#/components/responses/BadRequest' },
          },
        },
      },
      '/auth/sessions': {
        get: {
          summary: 'List active and historical sessions for current user',
          tags: ['Auth'],
          security: USER_AUTH,
          responses: {
            '200': jsonResponse('User sessions', { type: 'object', properties: { sessions: { type: 'array', items: ref('UserSessionDto') } } }),
          },
        },
      },
      '/auth/sessions/{id}': {
        delete: {
          summary: 'Revoke a specific session belonging to current user',
          tags: ['Auth'],
          security: USER_AUTH,
          parameters: [strPathParam('id', 'User session ID')],
          responses: {
            '200': jsonResponse('Session revoked', ref('OkResponse')),
            '404': { $ref: '#/components/responses/NotFound' },
          },
        },
      },

      // Users
      '/users': {
        get: {
          summary: 'List users (Admin)',
          tags: ['Users'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Users list', { type: 'object', properties: { users: { type: 'array', items: ref('UserSummary') } } }) },
        },
        post: {
          summary: 'Create user (Admin)',
          tags: ['Users'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('CreateUserRequest')),
          responses: { '201': jsonResponse('Created user', ref('UserSummary')) },
        },
      },
      '/users/{id}': {
        patch: {
          summary: 'Update user role/password (Admin, last-admin guarded)',
          tags: ['Users'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'User ID')],
          requestBody: jsonBody(ref('UpdateUserRequest')),
          responses: { '200': jsonResponse('Updated user', ref('UserSummary')) },
        },
        delete: {
          summary: 'Delete user (Admin, last-admin guarded)',
          tags: ['Users'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'User ID')],
          responses: { '200': jsonResponse('Deleted user', ref('OkResponse')) },
        },
      },
      '/users/lookup': {
        get: {
          summary: 'Lookup users by username for playlist sharing',
          tags: ['Users'],
          security: USER_AUTH,
          parameters: [{ name: 'q', in: 'query', required: false, schema: { type: 'string' } }],
          responses: { '200': jsonResponse('Matching user summaries') },
        },
      },

      // Catalog: Libraries & Search
      '/libraries': {
        get: {
          summary: 'List media libraries',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          responses: { '200': jsonResponse('Libraries', { type: 'object', properties: { libraries: { type: 'array', items: ref('LibraryDto') } } }) },
        },
        post: {
          summary: 'Create media library and trigger scan (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('CreateLibraryRequest')),
          responses: { '201': jsonResponse('Library created', ref('LibraryDto')) },
        },
      },
      '/libraries/{id}': {
        delete: {
          summary: 'Remove media library (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Library ID')],
          responses: { '200': jsonResponse('Library deleted', ref('OkResponse')) },
        },
      },
      '/libraries/{id}/scan': {
        post: {
          summary: 'Trigger library rescan (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Library ID')],
          responses: { '200': jsonResponse('Scan summary') },
        },
      },
      '/library/summary': {
        get: {
          summary: 'Get catalog summary totals and breakdowns',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          responses: { '200': jsonResponse('Catalog summary totals') },
        },
      },
      '/library/usage': {
        get: {
          summary: 'Get per-library storage and cache usage (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Storage usage report') },
        },
      },
      '/search/instant': {
        get: {
          summary: 'Instant search suggestions across songs, artists, albums',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string', minLength: 2, maxLength: 100 } },
            { name: 'limit', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: 8, default: 8 } },
          ],
          responses: { '200': jsonResponse('Instant search suggestions') },
        },
      },

      // Catalog: Songs
      '/songs': {
        get: {
          summary: 'Query paginated songs catalog',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [
            { name: 'query', in: 'query', schema: { type: 'string' } },
            { name: 'sort', in: 'query', schema: { type: 'string', enum: ['title', 'artist', 'album', 'recent', 'duration'] } },
            { name: 'order', in: 'query', schema: { type: 'string', enum: ['asc', 'desc'] } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 500 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
            { name: 'offset', in: 'query', schema: { type: 'integer', minimum: 0 } },
            { name: 'startsWith', in: 'query', schema: { type: 'string' } },
            { name: 'playlistId', in: 'query', schema: { type: 'integer' } },
            { name: 'artistId', in: 'query', schema: { type: 'integer' } },
            { name: 'albumId', in: 'query', schema: { type: 'integer' } },
            { name: 'favoritesOnly', in: 'query', schema: { type: 'boolean' } },
            { name: 'audioMode', in: 'query', schema: { type: 'string', enum: ['original', 'instrumental', 'vocal'] } },
          ],
          responses: {
            '200': jsonResponse('Paginated songs list', {
              type: 'object',
              properties: {
                songs: { type: 'array', items: ref('SongDto') },
                total: { type: 'integer' },
                nextCursor: { type: 'string', nullable: true },
              },
            }),
          },
        },
      },
      '/songs/hidden': {
        get: {
          summary: 'List hidden songs (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Hidden songs list') },
        },
      },
      '/songs/{id}': {
        get: {
          summary: 'Get song details',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Song details', ref('SongDto')), '404': { $ref: '#/components/responses/NotFound' } },
        },
        patch: {
          summary: 'Update song metadata and ID3 tags (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('UpdateSongMetadataRequest')),
          responses: { '200': jsonResponse('Updated song', ref('SongDto')) },
        },
        delete: {
          summary: 'Delete song and media files (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Song deleted', ref('OkResponse')) },
        },
      },
      '/songs/{id}/visibility': {
        patch: {
          summary: 'Hide or unhide song from public catalog (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('UpdateSongVisibilityRequest')),
          responses: { '200': jsonResponse('Visibility updated', ref('SongDto')) },
        },
      },
      '/songs/{id}/versions': {
        get: {
          summary: 'Get song stem variants and media asset version history',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Media asset version history') },
        },
      },
      '/songs/{id}/verified-source': {
        get: {
          summary: 'Get verified YouTube source link recorded for a song',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Verified source record') },
        },
      },
      '/songs/{id}/artwork': {
        get: {
          summary: 'Get cached song cover artwork',
          tags: ['Catalog'],
          security: [],
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': { description: 'Artwork image bytes' }, '404': { $ref: '#/components/responses/NotFound' } },
        },
        post: {
          summary: 'Set song artwork from image upload or URL (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('ArtworkSourceUrlRequest'), false),
          responses: { '200': jsonResponse('Artwork updated') },
        },
      },
      '/songs/{id}/stream-ticket': {
        post: {
          summary: 'Mint short-lived scoped ticket for audio streaming',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Scoped stream ticket token') },
        },
      },
      '/songs/{id}/audio': {
        get: {
          summary: 'Stream audio with RFC-7233 Range / 206 support',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [
            intPathParam('id', 'Song ID'),
            { name: 'variant', in: 'query', schema: { type: 'string', enum: ['original', 'instrumental', 'vocal'] } },
            { name: 'ticket', in: 'query', schema: { type: 'string' } },
          ],
          responses: {
            '200': { description: 'Full audio stream' },
            '206': { description: 'Partial byte-range audio stream' },
          },
        },
        head: {
          summary: 'Inspect audio stream size and Accept-Ranges headers',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [
            intPathParam('id', 'Song ID'),
            { name: 'variant', in: 'query', schema: { type: 'string', enum: ['original', 'instrumental', 'vocal'] } },
            { name: 'ticket', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': { description: 'Audio headers' } },
        },
      },

      // Lyrics
      '/songs/{id}/lyrics': {
        get: {
          summary: 'Fetch LRC/eLRC lyrics for song',
          tags: ['Lyrics'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Lyrics document') },
        },
        put: {
          summary: 'Save custom edited lyrics',
          tags: ['Lyrics'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('SaveSongLyricsRequest')),
          responses: { '200': jsonResponse('Saved lyrics document') },
        },
        delete: {
          summary: 'Delete all or format-specific (?format=lrc|elrc) lyrics (Admin)',
          tags: ['Lyrics'],
          security: USER_AUTH,
          parameters: [
            intPathParam('id', 'Song ID'),
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['lrc', 'elrc'] } },
          ],
          responses: { '200': jsonResponse('Deleted lyrics', ref('OkResponse')) },
        },
      },
      '/songs/{id}/lrc': {
        delete: {
          summary: 'Delete all or format-specific (?format=lrc|elrc) lyrics alias (Admin)',
          tags: ['Lyrics'],
          security: USER_AUTH,
          parameters: [
            intPathParam('id', 'Song ID'),
            { name: 'format', in: 'query', schema: { type: 'string', enum: ['lrc', 'elrc'] } },
          ],
          responses: { '200': jsonResponse('Deleted lyrics', ref('OkResponse')) },
        },
      },
      '/songs/{id}/lyrics/offset': {
        put: {
          summary: 'Update LRC or eLRC timing offset',
          tags: ['Lyrics'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('UpdateLyricsOffsetRequest')),
          responses: { '200': jsonResponse('Offset updated') },
        },
      },
      '/songs/{id}/lyrics/fetch': {
        post: {
          summary: 'Fetch and save lyrics from configured providers (Admin)',
          tags: ['Lyrics'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Fetched lyrics result') },
        },
      },
      '/lyrics/search': {
        post: {
          summary: 'Search candidate lyrics from providers without saving',
          tags: ['Lyrics'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('SearchLyricsRequest')),
          responses: { '200': jsonResponse('Candidate lyric search results') },
        },
      },
      '/lyrics/providers': {
        get: {
          summary: 'Get configured lyric provider order and lead-in offset',
          tags: ['Lyrics'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Lyrics provider settings', ref('LyricsProviderSettings')) },
        },
        put: {
          summary: 'Update lyric provider priority order and Musixmatch token (Admin)',
          tags: ['Lyrics'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('LyricsProviderSettings')),
          responses: { '200': jsonResponse('Updated lyrics provider settings') },
        },
      },

      // Catalog: Artists & Albums
      '/artists': {
        get: {
          summary: 'List paginated artists',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': jsonResponse('Artists page', { type: 'object', properties: { artists: { type: 'array', items: ref('ArtistDto') } } }) },
        },
      },
      '/artists/{id}': {
        get: {
          summary: 'Get artist detail and albums',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Artist ID')],
          responses: { '200': jsonResponse('Artist details') },
        },
      },
      '/artists/{id}/artwork/search': {
        get: {
          summary: 'Search candidate artist artwork portraits (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Artist ID')],
          responses: { '200': jsonResponse('Artwork candidates') },
        },
      },
      '/artists/{id}/artwork': {
        get: {
          summary: 'Get cached artist portrait artwork',
          tags: ['Catalog'],
          security: [],
          parameters: [intPathParam('id', 'Artist ID')],
          responses: { '200': { description: 'Artist portrait image' } },
        },
        post: {
          summary: 'Set artist artwork from upload or URL (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Artist ID')],
          requestBody: jsonBody(ref('ArtworkSourceUrlRequest'), false),
          responses: { '200': jsonResponse('Artist artwork updated') },
        },
        delete: {
          summary: 'Clear artist artwork override (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Artist ID')],
          responses: { '200': jsonResponse('Artist artwork cleared', ref('OkResponse')) },
        },
      },
      '/albums': {
        get: {
          summary: 'List paginated albums',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 100 } },
            { name: 'cursor', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': jsonResponse('Albums page', { type: 'object', properties: { albums: { type: 'array', items: ref('AlbumDto') } } }) },
        },
      },
      '/albums/{id}': {
        get: {
          summary: 'Get album detail',
          tags: ['Catalog'],
          security: USER_OR_GUEST_AUTH,
          parameters: [intPathParam('id', 'Album ID')],
          responses: { '200': jsonResponse('Album details') },
        },
      },
      '/albums/{id}/artwork': {
        get: {
          summary: 'Get cached album cover artwork',
          tags: ['Catalog'],
          security: [],
          parameters: [intPathParam('id', 'Album ID')],
          responses: { '200': { description: 'Album cover image' } },
        },
        post: {
          summary: 'Set album cover artwork from upload or URL (Admin)',
          tags: ['Catalog'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Album ID')],
          requestBody: jsonBody(ref('ArtworkSourceUrlRequest'), false),
          responses: { '200': jsonResponse('Album artwork updated') },
        },
      },

      // Playlists & Favorites
      '/playlists': {
        get: {
          summary: 'List user and shared playlists',
          tags: ['Playlists'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Playlists', { type: 'object', properties: { playlists: { type: 'array', items: ref('PlaylistDto') } } }) },
        },
        post: {
          summary: 'Create playlist',
          tags: ['Playlists'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('CreatePlaylistRequest')),
          responses: { '201': jsonResponse('Created playlist', ref('PlaylistDto')) },
        },
      },
      '/playlists/import': {
        post: {
          summary: 'Import playlist metadata and cover from external provider',
          tags: ['Playlists'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('ImportPlaylistRequest')),
          responses: { '201': jsonResponse('Imported playlist', ref('PlaylistDto')) },
        },
      },
      '/playlists/{id}': {
        get: {
          summary: 'Get playlist details and tracks',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          responses: { '200': jsonResponse('Playlist detail') },
        },
        patch: {
          summary: 'Update playlist metadata',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: jsonBody(ref('UpdatePlaylistRequest')),
          responses: { '200': jsonResponse('Updated playlist', ref('PlaylistDto')) },
        },
        delete: {
          summary: 'Delete playlist',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          responses: { '200': jsonResponse('Deleted playlist', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/cover': {
        get: {
          summary: 'Get playlist cover image',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          responses: { '200': { description: 'Playlist cover image' } },
        },
        post: {
          summary: 'Upload custom playlist cover image',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: multipartBody('cover', 'Playlist cover image file'),
          responses: { '200': jsonResponse('Updated playlist cover') },
        },
        delete: {
          summary: 'Remove playlist cover image',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          responses: { '200': jsonResponse('Cover removed', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/copy': {
        post: {
          summary: 'Clone accessible playlist into user library',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: jsonBody(ref('CopyPlaylistRequest'), false),
          responses: { '201': jsonResponse('Cloned playlist', ref('PlaylistDto')) },
        },
      },
      '/playlists/{id}/m3u': {
        get: {
          summary: 'Export playlist as Extended M3U (.m3u8)',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          responses: { '200': { description: 'Extended M3U8 playlist text' } },
        },
      },
      '/playlists/{id}/songs': {
        post: {
          summary: 'Add songs to playlist',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: jsonBody(ref('AddPlaylistSongsRequest')),
          responses: { '200': jsonResponse('Songs added', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/imported-songs': {
        post: {
          summary: 'Attach imported song occurrences preserving external source order',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: jsonBody(ref('AddImportedPlaylistSongsRequest')),
          responses: { '200': jsonResponse('Imported songs linked', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/songs/reorder': {
        put: {
          summary: 'Reorder playlist tracks or occurrences',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: jsonBody(ref('ReorderPlaylistRequest')),
          responses: { '200': jsonResponse('Playlist reordered', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/songs/{songId}': {
        delete: {
          summary: 'Remove song from playlist',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID'), intPathParam('songId', 'Song ID')],
          responses: { '200': jsonResponse('Song removed', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/occurrences/{occurrenceId}': {
        delete: {
          summary: 'Remove specific playlist song occurrence by ID',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID'), intPathParam('occurrenceId', 'Playlist occurrence ID')],
          responses: { '200': jsonResponse('Occurrence removed', ref('OkResponse')) },
        },
      },
      '/playlists/{id}/share': {
        post: {
          summary: 'Update playlist sharing permissions',
          tags: ['Playlists'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Playlist ID')],
          requestBody: jsonBody(ref('SharePlaylistRequest')),
          responses: { '200': jsonResponse('Sharing updated', ref('OkResponse')) },
        },
      },
      '/favorites': {
        get: {
          summary: 'List favorite song IDs',
          tags: ['Favorites'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Favorite song IDs') },
        },
        put: {
          summary: 'Batch add/remove/replace favorites',
          tags: ['Favorites'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('BatchFavoritesRequest')),
          responses: { '200': jsonResponse('Updated favorites list') },
        },
        delete: {
          summary: 'Clear all favorites for current user',
          tags: ['Favorites'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Favorites cleared') },
        },
      },
      '/favorites/{songId}': {
        post: {
          summary: 'Add song favorite',
          tags: ['Favorites'],
          security: USER_AUTH,
          parameters: [intPathParam('songId', 'Song ID')],
          responses: { '200': jsonResponse('Favorite added', ref('OkResponse')) },
        },
        delete: {
          summary: 'Remove song favorite',
          tags: ['Favorites'],
          security: USER_AUTH,
          parameters: [intPathParam('songId', 'Song ID')],
          responses: { '200': jsonResponse('Favorite removed', ref('OkResponse')) },
        },
      },

      // Discovery & External Library
      '/discovery/home': {
        get: {
          summary: 'Get personalized discovery home shelves',
          tags: ['Discovery'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Discovery shelves') },
        },
      },
      '/discovery/search': {
        get: {
          summary: 'Search discovery providers and annotate local matches',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'type', in: 'query', schema: { type: 'string', enum: ['song', 'album', 'artist', 'playlist'] } },
          ],
          responses: { '200': jsonResponse('Discovery search results') },
        },
      },
      '/discovery/preview': {
        get: {
          summary: 'Resolve 30s audio preview URL for a track',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [
            { name: 'artist', in: 'query', schema: { type: 'string' } },
            { name: 'title', in: 'query', schema: { type: 'string' } },
            { name: 'duration', in: 'query', schema: { type: 'integer' } },
          ],
          responses: { '200': jsonResponse('Track preview metadata') },
        },
      },
      '/discovery/similar': {
        get: {
          summary: 'Get similar/recommended tracks for a seed track',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [
            { name: 'artist', in: 'query', schema: { type: 'string' } },
            { name: 'title', in: 'query', schema: { type: 'string' } },
            { name: 'provider', in: 'query', schema: { type: 'string' } },
            { name: 'externalId', in: 'query', schema: { type: 'string' } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 30 } },
          ],
          responses: { '200': jsonResponse('Similar tracks', { type: 'object', properties: { tracks: { type: 'array', items: ref('DiscoveryItemDto') } } }) },
        },
      },
      '/discovery/blocked': {
        get: {
          summary: 'List blocked discovery artists for current user',
          tags: ['Discovery'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Blocked artists list', { type: 'object', properties: { artists: { type: 'array', items: ref('BlockedArtistDto') } } }) },
        },
        post: {
          summary: 'Block an artist from discovery results',
          tags: ['Discovery'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('BlockedArtistRequest')),
          responses: { '201': jsonResponse('Artist blocked', { type: 'object', properties: { artists: { type: 'array', items: ref('BlockedArtistDto') } } }) },
        },
        delete: {
          summary: 'Unblock an artist from discovery results',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [{ name: 'artist', in: 'query', schema: { type: 'string' } }],
          responses: { '200': jsonResponse('Artist unblocked') },
        },
      },
      '/discovery/artists/{provider}/{externalId}': {
        get: {
          summary: 'Get external artist detail, top tracks, and albums with local match annotations',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [strPathParam('provider', 'Discovery provider'), strPathParam('externalId', 'External artist ID')],
          responses: { '200': jsonResponse('External artist detail') },
        },
      },
      '/discovery/albums/{provider}/{externalId}': {
        get: {
          summary: 'Get external album detail and tracklist with local match annotations',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [strPathParam('provider', 'Discovery provider'), strPathParam('externalId', 'External album ID')],
          responses: { '200': jsonResponse('External album detail') },
        },
      },
      '/discovery/playlists/{provider}/{externalId}': {
        get: {
          summary: 'Get external playlist detail and tracks with local match annotations',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [strPathParam('provider', 'Discovery provider'), strPathParam('externalId', 'External playlist ID')],
          responses: { '200': jsonResponse('External playlist detail') },
        },
      },
      '/discovery/songs/{provider}/{externalId}': {
        get: {
          summary: 'Get external song detail with local match state',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [strPathParam('provider', 'Discovery provider'), strPathParam('externalId', 'External song ID')],
          responses: { '200': jsonResponse('External song detail') },
        },
      },
      '/library/entries': {
        get: {
          summary: 'List Yimly external library entries',
          tags: ['Discovery'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Library entries list') },
        },
        post: {
          summary: 'Add external track/collection to Yimly library',
          tags: ['Discovery'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('CreateLibraryEntryRequest')),
          responses: { '201': jsonResponse('Library entry saved') },
        },
      },
      '/library/entries/{id}/match': {
        patch: {
          summary: 'Manually override library entry local song match',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Library entry ID')],
          requestBody: jsonBody(ref('MatchCorrectionRequest')),
          responses: { '200': jsonResponse('Updated match override') },
        },
      },
      '/library/entries/{id}': {
        delete: {
          summary: 'Remove Yimly library entry',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Library entry ID')],
          responses: { '200': jsonResponse('Entry removed', ref('OkResponse')) },
        },
      },
      '/library/candidates': {
        get: {
          summary: 'Rank candidate local songs for manual match correction',
          tags: ['Discovery'],
          security: USER_AUTH,
          parameters: [
            { name: 'q', in: 'query', schema: { type: 'string' } },
            { name: 'title', in: 'query', schema: { type: 'string' } },
            { name: 'artist', in: 'query', schema: { type: 'string' } },
            { name: 'duration', in: 'query', schema: { type: 'integer' } },
            { name: 'isrc', in: 'query', schema: { type: 'string' } },
          ],
          responses: { '200': jsonResponse('Ranked candidate local songs') },
        },
      },
      '/library/download-collection': {
        post: {
          summary: 'Queue album/playlist/artist tracks for background download and optionally save collection/playlist',
          tags: ['Discovery'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('DownloadCollectionRequest')),
          responses: { '201': jsonResponse('Collection download queued') },
        },
      },

      // Stats
      '/stats': {
        get: {
          summary: 'Get listening history statistics and top items',
          tags: ['Stats'],
          security: USER_AUTH,
          parameters: [
            { name: 'days', in: 'query', schema: { type: 'integer', minimum: 1 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: { '200': jsonResponse('Listening stats', ref('ListenStatsResponse')) },
        },
      },
      '/stats/year': {
        get: {
          summary: 'Get yearly listening summary',
          tags: ['Stats'],
          security: USER_AUTH,
          parameters: [
            { name: 'year', in: 'query', schema: { type: 'integer', minimum: 1970 } },
            { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: { '200': jsonResponse('Year-in-review listening summary', ref('ListenStatsResponse')) },
        },
      },
      '/stats/listens': {
        post: {
          summary: 'Record track listen event (idempotent per playId)',
          tags: ['Stats'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('RecordListenRequest')),
          responses: { '201': jsonResponse('Listen event recorded') },
        },
        delete: {
          summary: 'Clear listening history for current user',
          tags: ['Stats'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Listening history cleared') },
        },
      },

      // Rooms
      '/karaoke/sessions': {
        get: {
          summary: 'List active karaoke sessions',
          tags: ['Rooms'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Active sessions list') },
        },
        post: {
          summary: 'Create hosted karaoke room session',
          tags: ['Rooms'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('CreateSessionRequest')),
          responses: { '201': jsonResponse('Created room session', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/join': {
        post: {
          summary: 'Join room and issue short-lived signed guestJwt',
          tags: ['Rooms'],
          security: [],
          requestBody: jsonBody(ref('JoinSessionRequest')),
          responses: { '200': jsonResponse('Joined room with guestJwt and session state') },
        },
      },
      '/karaoke/sessions/{id}/leave': {
        post: {
          summary: 'Leave room and revoke guest/controller token',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Left room session', ref('OkResponse')) },
        },
      },
      '/karaoke/sessions/{id}/state': {
        get: {
          summary: 'Fetch synchronized room state and queue',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/heartbeat': {
        post: {
          summary: 'Record host or controller heartbeat for room liveness',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Updated room state') },
        },
      },
      '/karaoke/sessions/{id}/queue': {
        post: {
          summary: 'Add song or download track to queue (User or bound guestJwt)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          requestBody: jsonBody(ref('EnqueueQueueRequest')),
          responses: { '201': jsonResponse('Updated queue and state') },
        },
      },
      '/karaoke/sessions/{id}/queue/{itemId}': {
        delete: {
          summary: 'Remove queue item (Host or owning guestJwt)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID'), intPathParam('itemId', 'Queue item ID')],
          responses: { '200': jsonResponse('Queue item removed') },
        },
      },
      '/karaoke/sessions/{id}/queue/reorder': {
        put: {
          summary: 'Reorder karaoke room queue items (Host)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          requestBody: jsonBody(ref('ReorderQueueRequest')),
          responses: { '200': jsonResponse('Reordered queue state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/command': {
        post: {
          summary: 'Dispatch fenced playback command (PLAY, PAUSE, SKIP, SEEK, SET_VARIANT, etc.)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          requestBody: jsonBody(ref('PlaybackCommandRequest')),
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/play': {
        post: {
          summary: 'Play/resume room playback (Host shortcut)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/pause': {
        post: {
          summary: 'Pause room playback (Host shortcut)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/skip': {
        post: {
          summary: 'Skip current room track (Host shortcut)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/restart': {
        post: {
          summary: 'Restart current room track from beginning (Host shortcut)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/variant': {
        post: {
          summary: 'Switch audio stem variant in room playback (Host shortcut)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/lyrics-settings': {
        put: {
          summary: 'Update room-level lyrics format or appearance settings (Host)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          requestBody: jsonBody({ type: 'object' }),
          responses: { '200': jsonResponse('Updated room state', ref('SessionStateDto')) },
        },
      },
      '/karaoke/sessions/{id}/close': {
        post: {
          summary: 'Close active karaoke room session (Host)',
          tags: ['Rooms'],
          security: USER_OR_GUEST_AUTH,
          parameters: [strPathParam('id', 'Karaoke session ID')],
          responses: { '200': jsonResponse('Room closed') },
        },
      },

      // Pipeline / Downloader / Replacements / Separations
      '/downloader/resolve': {
        post: {
          summary: 'Resolve Spotify/YouTube URL or search query',
          tags: ['Pipeline'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('ResolveQueryRequest')),
          responses: { '200': jsonResponse('Resolved collection or track results') },
        },
      },
      '/downloader/jobs': {
        get: {
          summary: 'List download jobs',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Download jobs list') },
        },
        post: {
          summary: 'Create background download job',
          tags: ['Pipeline'],
          security: USER_AUTH,
          requestBody: jsonBody(ref('CreateDownloadJobRequest')),
          responses: { '201': jsonResponse('Created download job') },
        },
      },
      '/downloader/jobs/history': {
        delete: {
          summary: 'Clear terminal download jobs from history',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Cleared terminal jobs count') },
        },
      },
      '/downloader/jobs/{id}': {
        get: {
          summary: 'Inspect download job and track details',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [strPathParam('id', 'Download job ID')],
          responses: { '200': jsonResponse('Download job detail'), '404': { $ref: '#/components/responses/NotFound' } },
        },
        delete: {
          summary: 'Cancel download job',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [strPathParam('id', 'Download job ID')],
          responses: { '200': jsonResponse('Download job cancelled', ref('OkResponse')) },
        },
      },
      '/downloader/jobs/{id}/retry': {
        post: {
          summary: 'Retry failed/cancelled tracks in download job',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [strPathParam('id', 'Download job ID')],
          requestBody: jsonBody(ref('RetryDownloadJobRequest'), false),
          responses: { '200': jsonResponse('Retried tracks summary') },
        },
      },
      '/downloader/tracks/{trackId}/retry': {
        post: {
          summary: 'Retry a failed download track',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [strPathParam('trackId', 'Download track job ID')],
          requestBody: jsonBody(ref('RetryDownloadJobRequest'), false),
          responses: { '200': jsonResponse('Retried track summary') },
        },
      },
      '/downloader/queue/state': {
        get: {
          summary: 'Get download queue pause status and counts',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Queue state', ref('DownloadQueueStateResponse')) },
        },
      },
      '/downloader/queue/pause': {
        post: {
          summary: 'Pause background download queue (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Queue paused state', ref('DownloadQueueStateResponse')) },
        },
      },
      '/downloader/queue/resume': {
        post: {
          summary: 'Resume background download queue (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Queue resumed state', ref('DownloadQueueStateResponse')) },
        },
      },
      '/downloader/queue/missing': {
        get: {
          summary: 'List missing/unfulfilled download tracks',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Missing tracks list') },
        },
      },
      '/songs/{id}/replace-audio': {
        post: {
          summary: 'Replace song audio from YouTube URL (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('ReplaceAudioRequest')),
          responses: { '201': jsonResponse('Replacement job created') },
        },
      },
      '/songs/{id}/replace-instrumental': {
        post: {
          summary: 'Regenerate instrumental stem from existing song audio (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody(ref('ReplaceInstrumentalRequest'), false),
          responses: { '201': jsonResponse('Instrumental replacement job created') },
        },
      },
      '/songs/{id}/replacement-jobs': {
        get: {
          summary: 'List replacement jobs for a song (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          responses: { '200': jsonResponse('Replacement jobs list') },
        },
      },
      '/songs/{id}/replacement-jobs/{jobId}': {
        delete: {
          summary: 'Cancel replacement job for a song (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID'), strPathParam('jobId', 'Replacement job ID')],
          responses: { '200': jsonResponse('Replacement job cancelled', ref('OkResponse')) },
        },
      },
      '/replacement-jobs/active': {
        get: {
          summary: 'List currently active replacement jobs (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Active replacement jobs') },
        },
      },
      '/replacement-jobs/{jobId}': {
        get: {
          summary: 'Inspect a replacement job (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [strPathParam('jobId', 'Replacement job ID')],
          responses: { '200': jsonResponse('Replacement job details') },
        },
        delete: {
          summary: 'Cancel a replacement job (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [strPathParam('jobId', 'Replacement job ID')],
          responses: { '200': jsonResponse('Replacement job cancelled', ref('OkResponse')) },
        },
      },
      '/pipelines/separations': {
        get: {
          summary: 'List recent stem separation jobs (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [{ name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200 } }],
          responses: { '200': jsonResponse('Separation statuses list') },
        },
      },
      '/songs/{id}/separate': {
        post: {
          summary: 'Queue dual-stem separation for a song (Admin)',
          tags: ['Pipeline'],
          security: USER_AUTH,
          parameters: [intPathParam('id', 'Song ID')],
          requestBody: jsonBody({ type: 'object', properties: { force: { type: 'boolean' } } }, false),
          responses: { '202': jsonResponse('Stem separation queued') },
        },
      },

      // Platform, Settings, Fonts & Cookies
      '/app-config': {
        get: {
          summary: 'Get public, non-secret bootstrap config from deployment environment',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('Public app URLs config') },
        },
      },
      '/settings': {
        get: {
          summary: 'Get non-internal platform settings',
          tags: ['Platform'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Settings map') },
        },
        put: {
          summary: 'Update platform settings (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          requestBody: jsonBody({ type: 'object' }),
          responses: { '200': jsonResponse('Updated settings map') },
        },
      },
      '/karaoke/settings/lyrics': {
        get: {
          summary: 'Get karaoke lyrics display settings',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('Lyrics appearance settings') },
        },
        put: {
          summary: 'Update karaoke lyrics display settings (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          requestBody: jsonBody({ type: 'object', required: ['settings'], properties: { settings: { type: 'object' } } }),
          responses: { '200': jsonResponse('Updated lyrics display settings') },
        },
      },
      '/karaoke/settings/background-music': {
        get: {
          summary: 'Get karaoke lobby background music settings',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('Background music settings') },
        },
        put: {
          summary: 'Update karaoke lobby background music settings (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          requestBody: jsonBody({ type: 'object', required: ['settings'], properties: { settings: { type: 'object' } } }),
          responses: { '200': jsonResponse('Updated background music settings') },
        },
      },
      '/karaoke/settings/karaoke-defaults': {
        get: {
          summary: 'Get karaoke default audio and lyrics modes',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('Karaoke default settings') },
        },
        put: {
          summary: 'Update karaoke default audio and lyrics modes (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          requestBody: jsonBody({ type: 'object', required: ['settings'], properties: { settings: { type: 'object' } } }),
          responses: { '200': jsonResponse('Updated karaoke default settings') },
        },
      },
      '/fonts': {
        get: {
          summary: 'List custom uploaded display fonts',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('Installed fonts list') },
        },
        post: {
          summary: 'Upload custom karaoke display font (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          requestBody: multipartBody('font', 'TrueType/OpenType/WOFF/WOFF2 font file'),
          responses: { '201': jsonResponse('Uploaded font metadata') },
        },
      },
      '/fonts/{filename}': {
        get: {
          summary: 'Download/serve a custom uploaded font file',
          tags: ['Platform'],
          security: [],
          parameters: [strPathParam('filename', 'Font filename')],
          responses: { '200': { description: 'Font binary asset' }, '404': { $ref: '#/components/responses/NotFound' } },
        },
        delete: {
          summary: 'Delete a custom uploaded font file (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          parameters: [strPathParam('filename', 'Font filename')],
          responses: { '200': jsonResponse('Font deleted', ref('OkResponse')) },
        },
      },
      '/youtube/cookies': {
        get: {
          summary: 'Get YouTube session cookie file and health status (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Cookie status', ref('YouTubeCookieStatus')) },
        },
        post: {
          summary: 'Upload Netscape YouTube cookies.txt file (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          requestBody: multipartBody('cookies', 'Netscape cookies.txt file'),
          responses: { '201': jsonResponse('Updated cookie status', ref('YouTubeCookieStatus')) },
        },
        delete: {
          summary: 'Delete stored YouTube cookies.txt file (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Cookies removed', ref('OkResponse')) },
        },
      },
      '/youtube/cookies/check': {
        post: {
          summary: 'Trigger immediate YouTube cookie refresh/validation check (Admin)',
          tags: ['Platform'],
          security: USER_AUTH,
          responses: { '200': jsonResponse('Cookie health check result') },
        },
      },
      '/health': {
        get: {
          summary: 'Check PostgreSQL, Redis, Storage & Audio Engine health',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('Platform dependency health', ref('HealthResponse')) },
        },
      },
      '/docs': {
        get: {
          summary: 'Render human-readable API docs landing page',
          tags: ['Platform'],
          security: [],
          responses: { '200': { description: 'HTML documentation page' } },
        },
      },
      '/docs.json': {
        get: {
          summary: 'Fetch OpenAPI 3.0.3 JSON specification document',
          tags: ['Platform'],
          security: [],
          responses: { '200': jsonResponse('OpenAPI specification JSON') },
        },
      },
    },
  };
}
