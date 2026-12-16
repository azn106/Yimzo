export interface OpenApiDocument {
  openapi: string;
  info: { title: string; version: string; description: string };
  servers: Array<{ url: string; description: string }>;
  components: { securitySchemes: Record<string, unknown> };
  paths: Record<string, unknown>;
}

export function buildYimzoOpenApiDocument(baseUrl = '/api'): OpenApiDocument {
  return {
    openapi: '3.0.3',
    info: {
      title: 'Yimzo Music Platform API',
      version: '1.0.0',
      description: 'Yimzo API v1 contract for the unified music platform',
    },
    servers: [{ url: baseUrl, description: 'Yimzo API Server' }],
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
        guestJwtAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'GuestJWT' },
      },
    },
    paths: {
      '/app-config': {
        get: { summary: 'Get public Yimzo product identity and configured app URLs', tags: ['Platform'] },
      },
      '/health': {
        get: { summary: 'Check PostgreSQL, Redis, Storage & Audio Engine health', tags: ['Platform'] },
      },
      '/docs.json': {
        get: { summary: 'Get the OpenAPI document', tags: ['Platform'] },
      },
      '/docs': {
        get: { summary: 'View interactive API documentation', tags: ['Platform'] },
      },
      '/setup/status': {
        get: { summary: 'Check initial setup completion', tags: ['Setup'] },
      },
      '/setup/folders': {
        get: { summary: 'List available folders for first-run library setup', tags: ['Setup'] },
      },
      '/setup': {
        post: { summary: 'Complete first-time admin and library setup', tags: ['Setup'] },
      },
      '/auth/login': {
        post: { summary: 'Authenticate user and issue JWT/cookie', tags: ['Auth'] },
      },
      '/auth/logout': {
        post: { summary: 'Clear session auth cookie', tags: ['Auth'] },
      },
      '/auth/me': {
        get: { summary: 'Get authenticated user profile', tags: ['Auth'] },
      },
      '/users': {
        get: { summary: 'List users (Admin)', tags: ['Users'] },
        post: { summary: 'Create user (Admin)', tags: ['Users'] },
      },
      '/users/{id}': {
        patch: { summary: 'Update user role/password (Admin, last-admin guarded)', tags: ['Users'] },
        delete: { summary: 'Delete user (Admin, last-admin guarded)', tags: ['Users'] },
      },
      '/users/lookup': {
        get: { summary: 'Look up users for sharing and collaboration', tags: ['Users'] },
      },
      '/libraries': {
        get: { summary: 'List media libraries', tags: ['Catalog'] },
        post: { summary: 'Create media library and trigger scan', tags: ['Catalog'] },
      },
      '/libraries/{id}/scan': {
        post: { summary: 'Start a library scan', tags: ['Catalog'] },
      },
      '/libraries/{id}': {
        delete: { summary: 'Delete a library configuration', tags: ['Catalog'] },
      },
      '/search/instant': {
        get: { summary: 'Search the local catalogue instantly', tags: ['Catalog'] },
      },
      '/songs': {
        get: { summary: 'Query paginated songs catalog', tags: ['Catalog'] },
      },
      '/songs/{id}': {
        get: { summary: 'Get a song and its available media versions', tags: ['Catalog'] },
        delete: { summary: 'Delete a song and its associated catalogue records', tags: ['Catalog'] },
      },
      '/songs/{id}/stream-ticket': {
        post: { summary: 'Mint short-lived scoped ticket for audio streaming', tags: ['Catalog'] },
      },
      '/songs/{id}/audio': {
        get: { summary: 'Stream audio with RFC-7233 Range / 206 support', tags: ['Catalog'] },
        head: { summary: 'Inspect audio stream size and Accept-Ranges headers', tags: ['Catalog'] },
      },
      '/songs/{id}/artwork': {
        get: { summary: 'Get cached song cover artwork', tags: ['Catalog'] },
      },
      '/artists/{id}/artwork': {
        get: { summary: 'Get artist artwork', tags: ['Catalog'] },
      },
      '/albums/{id}/artwork': {
        get: { summary: 'Get album artwork', tags: ['Catalog'] },
      },
      '/songs/{id}/verified-source': {
        get: { summary: 'Get verified source metadata for a song', tags: ['Catalog'] },
      },
      '/artists': {
        get: { summary: 'List artists', tags: ['Catalog'] },
      },
      '/artists/{id}': {
        get: { summary: 'Get artist details and discography', tags: ['Catalog'] },
      },
      '/albums': {
        get: { summary: 'List albums', tags: ['Catalog'] },
      },
      '/albums/{id}': {
        get: { summary: 'Get album details and tracks', tags: ['Catalog'] },
      },
      '/playlists': {
        get: { summary: 'List user and shared playlists', tags: ['Catalog'] },
        post: { summary: 'Create playlist', tags: ['Catalog'] },
      },
      '/playlists/import': {
        post: { summary: 'Import a playlist', tags: ['Catalog'] },
      },
      '/playlists/{id}': {
        get: { summary: 'Get playlist details and ordered songs', tags: ['Catalog'] },
        patch: { summary: 'Update playlist metadata', tags: ['Catalog'] },
        delete: { summary: 'Delete a playlist', tags: ['Catalog'] },
      },
      '/playlists/{id}/cover': {
        get: { summary: 'Get playlist cover artwork', tags: ['Catalog'] },
        delete: { summary: 'Remove playlist cover artwork', tags: ['Catalog'] },
        post: { summary: 'Upload playlist cover artwork', tags: ['Catalog'] },
      },
      '/playlists/{id}/songs': {
        post: { summary: 'Add songs to a playlist', tags: ['Catalog'] },
      },
      '/playlists/{id}/imported-songs': {
        post: { summary: 'Add imported songs to a playlist', tags: ['Catalog'] },
      },
      '/playlists/{id}/songs/reorder': {
        put: { summary: 'Reorder playlist songs', tags: ['Catalog'] },
      },
      '/playlists/{id}/songs/{songId}': {
        delete: { summary: 'Remove a song from a playlist', tags: ['Catalog'] },
      },
      '/playlists/{id}/occurrences/{occurrenceId}': {
        delete: { summary: 'Remove a playlist occurrence', tags: ['Catalog'] },
      },
      '/playlists/{id}/share': {
        post: { summary: 'Create or update a playlist share', tags: ['Catalog'] },
      },
      '/favorites': {
        get: { summary: 'List favorite songs', tags: ['Catalog'] },
      },
      '/favorites/{songId}': {
        post: { summary: 'Add song favorite', tags: ['Catalog'] },
        delete: { summary: 'Remove song favorite', tags: ['Catalog'] },
      },
      '/discovery/home': {
        get: { summary: 'Get discovery home recommendations', tags: ['Discovery'] },
      },
      '/discovery/search': {
        get: { summary: 'Search external music providers', tags: ['Discovery'] },
      },
      '/discovery/artists/{provider}/{externalId}': {
        get: { summary: 'Get an external artist', tags: ['Discovery'] },
      },
      '/discovery/albums/{provider}/{externalId}': {
        get: { summary: 'Get an external album', tags: ['Discovery'] },
      },
      '/discovery/playlists/{provider}/{externalId}': {
        get: { summary: 'Get an external playlist', tags: ['Discovery'] },
      },
      '/discovery/songs/{provider}/{externalId}': {
        get: { summary: 'Get an external song', tags: ['Discovery'] },
      },
      '/library/entries': {
        get: { summary: 'List imported library entries and match status', tags: ['Library'] },
        post: { summary: 'Create a library entry', tags: ['Library'] },
      },
      '/library/entries/{id}': {
        delete: { summary: 'Remove a library entry', tags: ['Library'] },
      },
      '/library/entries/{id}/match': {
        patch: { summary: 'Manually match a library entry to a catalogue song', tags: ['Library'] },
      },
      '/library/candidates': {
        get: { summary: 'Find candidate matches for library entries', tags: ['Library'] },
      },
      '/library/download-collection': {
        post: { summary: 'Download an external collection into the library', tags: ['Library'] },
      },
      '/songs/{id}/lyrics': {
        get: { summary: 'Fetch LRC/eLRC lyrics for song', tags: ['Lyrics'] },
        put: { summary: 'Save custom edited lyrics', tags: ['Lyrics'] },
        delete: { summary: 'Delete saved lyrics', tags: ['Lyrics'] },
      },
      '/songs/{id}/lrc': {
        delete: { summary: 'Delete LRC lyrics', tags: ['Lyrics'] },
      },
      '/songs/{id}/lyrics/offset': {
        put: { summary: 'Update LRC or eLRC offset', tags: ['Lyrics'] },
      },
      '/songs/{id}/lyrics/fetch': {
        post: { summary: 'Fetch and validate lyrics from configured providers', tags: ['Lyrics'] },
      },
      '/lyrics/providers': {
        get: { summary: 'List configured lyrics providers', tags: ['Lyrics'] },
        put: { summary: 'Update lyrics provider configuration', tags: ['Lyrics'] },
      },
      '/karaoke/sessions': {
        get: { summary: 'List active karaoke sessions', tags: ['Rooms'] },
        post: { summary: 'Create hosted karaoke room session', tags: ['Rooms'] },
      },
      '/karaoke/sessions/join': {
        post: { summary: 'Join room and issue short-lived signed guestJwt', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/leave': {
        post: { summary: 'Leave a karaoke session', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/state': {
        get: { summary: 'Fetch synchronized room state and queue', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/heartbeat': {
        post: { summary: 'Renew karaoke participant presence', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/queue': {
        post: { summary: 'Add song or download track to queue (User or bound guestJwt)', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/queue/{itemId}': {
        delete: { summary: 'Remove queue item (Host or owning guestJwt)', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/queue/reorder': {
        put: { summary: 'Reorder karaoke queue', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/command': {
        post: { summary: 'Send a synchronized room command', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/play': {
        post: { summary: 'Start karaoke playback', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/pause': {
        post: { summary: 'Pause karaoke playback', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/skip': {
        post: { summary: 'Skip the current karaoke item', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/restart': {
        post: { summary: 'Restart the current karaoke item', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/variant': {
        post: { summary: 'Select the playback audio variant', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/lyrics-settings': {
        put: { summary: 'Update room lyric display settings', tags: ['Rooms'] },
      },
      '/karaoke/sessions/{id}/close': {
        post: { summary: 'Close a karaoke session', tags: ['Rooms'] },
      },
      '/settings': {
        get: { summary: 'Get platform settings', tags: ['Platform'] },
        put: { summary: 'Update platform settings', tags: ['Platform'] },
      },
      '/karaoke/settings/lyrics': {
        get: { summary: 'Get default karaoke lyric settings', tags: ['Platform'] },
        put: { summary: 'Update default karaoke lyric settings', tags: ['Platform'] },
      },
      '/karaoke/settings/background-music': {
        get: { summary: 'Get karaoke background music settings', tags: ['Platform'] },
        put: { summary: 'Update karaoke background music settings', tags: ['Platform'] },
      },
      '/karaoke/settings/karaoke-defaults': {
        get: { summary: 'Get default karaoke session settings', tags: ['Platform'] },
        put: { summary: 'Update default karaoke session settings', tags: ['Platform'] },
      },
      '/fonts': {
        get: { summary: 'List installed lyric fonts', tags: ['Platform'] },
        post: { summary: 'Upload a lyric font', tags: ['Platform'] },
      },
      '/fonts/{filename}': {
        get: { summary: 'Download an installed lyric font', tags: ['Platform'] },
        delete: { summary: 'Delete an installed lyric font', tags: ['Platform'] },
      },
      '/youtube/cookies': {
        get: { summary: 'Get YouTube cookie configuration status', tags: ['Platform'] },
        post: { summary: 'Upload YouTube cookies', tags: ['Platform'] },
        delete: { summary: 'Remove YouTube cookies', tags: ['Platform'] },
      },
      '/youtube/cookies/check': {
        post: { summary: 'Validate configured YouTube cookies', tags: ['Platform'] },
      },
      '/downloader/resolve': {
        post: { summary: 'Resolve Spotify/YouTube URL or search query', tags: ['Pipeline'] },
      },
      '/downloader/jobs': {
        get: { summary: 'List download jobs', tags: ['Pipeline'] },
        post: { summary: 'Create background download job', tags: ['Pipeline'] },
      },
      '/downloader/jobs/{id}': {
        delete: { summary: 'Cancel one complete download batch', tags: ['Pipeline'] },
      },
      '/downloader/queue': {
        get: { summary: 'Read ordered download queue, track progress, source counts and batch progress', tags: ['Pipeline'] },
        delete: { summary: 'Cancel active/queued work safely and clear terminal queue history', tags: ['Pipeline'] },
      },
      '/downloader/queue/state': {
        get: { summary: 'Read global download queue pause state', tags: ['Pipeline'] },
      },
      '/downloader/queue/pause': {
        post: { summary: 'Pause new download work (Admin)', tags: ['Pipeline'] },
      },
      '/downloader/queue/resume': {
        post: { summary: 'Resume download work (Admin)', tags: ['Pipeline'] },
      },
      '/downloader/queue/completed': {
        delete: { summary: 'Clear completed download tracks while preserving failed siblings', tags: ['Pipeline'] },
      },
      '/downloader/queue/retry-failed': {
        post: { summary: 'Retry all eligible failed download tracks', tags: ['Pipeline'] },
      },
      '/downloader/queue/failed-by-source': {
        get: { summary: 'Group failed tracks by submitted source URL type', tags: ['Pipeline'] },
      },
      '/downloader/queue/missing': {
        get: { summary: 'List unresolved failed queue-origin tracks', tags: ['Pipeline'] },
      },
      '/downloader/tracks/{trackJobId}': {
        delete: { summary: 'Cancel one download track', tags: ['Pipeline'] },
      },
      '/downloader/tracks/{trackJobId}/retry': {
        post: { summary: 'Retry one failed download track', tags: ['Pipeline'] },
      },
      '/downloader/jobs/history': {
        delete: { summary: 'Clear terminal download job history', tags: ['Pipeline'] },
      },
      '/songs/{id}/replace-audio': {
        post: { summary: 'Replace a song\'s source audio', tags: ['Pipeline'] },
      },
      '/songs/{id}/replace-instrumental': {
        post: { summary: 'Replace a song\'s instrumental audio', tags: ['Pipeline'] },
      },
      '/songs/{id}/replacement-jobs': {
        get: { summary: 'List replacement jobs for a song', tags: ['Pipeline'] },
      },
      '/replacement-jobs/active': {
        get: { summary: 'List active replacement jobs', tags: ['Pipeline'] },
      },
      '/replacement-jobs/{jobId}': {
        get: { summary: 'Get replacement job status', tags: ['Pipeline'] },
        delete: { summary: 'Cancel a replacement job', tags: ['Pipeline'] },
      },
      '/songs/{id}/replacement-jobs/{jobId}': {
        delete: { summary: 'Cancel a song replacement job', tags: ['Pipeline'] },
      },
      '/pipelines/separations': {
        get: { summary: 'List audio separation jobs', tags: ['Audio'] },
      },
      '/songs/{id}/separate': {
        post: { summary: 'Create instrumental and vocal stems for a song', tags: ['Audio'] },
      },
    },
  };
}

/** @deprecated Use buildYimzoOpenApiDocument. Kept for internal compatibility during migration. */
export const buildYimstaOpenApiDocument = buildYimzoOpenApiDocument;
