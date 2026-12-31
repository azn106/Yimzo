import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';

type Song = {
  song_id?: string; name?: string; title?: string; artist?: string;
  artists?: string[]; album_name?: string; cover_url?: string;
  duration?: number; explicit?: boolean; source?: string; url?: string;
  download_by_metadata?: boolean;
};
type Release = {
  album_id?: string; artist_id?: string; name?: string; artist?: string;
  year?: number | string; release_type?: string; cover_url?: string; url?: string;
};
type MusicVideo = {
  video_id: string; title: string; song_title?: string; artists?: string[];
  song_artists?: string[]; duration?: string; thumbnail_url?: string;
  official?: boolean; views?: number; url?: string;
};
type Results = { songs: Song[]; albums: Release[]; artists: Release[]; videos: MusicVideo[] };
type SectionState<T> = { status: 'loading' | 'ready' | 'error'; items: T[]; error?: string };

const empty = <T,>(): SectionState<T> => ({ status: 'loading', items: [] });
async function get<T>(path: string, query: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${path}?query=${encodeURIComponent(query)}`, { credentials: 'include', signal });
  if (!response.ok) {
    let message = response.statusText || 'Request failed';
    try { const body = await response.json(); message = body.detail || body.message || message; } catch { /* non-JSON error */ }
    throw new Error(message);
  }
  return response.json() as Promise<T>;
}
function message(error: unknown): string {
  return error instanceof Error ? error.message : 'The provider request failed.';
}
function duration(value?: number): string {
  if (!Number.isFinite(value) || !value || value < 0) return '';
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}
function Artwork({ src, name }: { src?: string; name: string }) {
  return src ? <img className="search-artwork" src={src} alt="" loading="lazy" /> : <div className="search-artwork search-artwork-empty" aria-label={name}>{name.slice(0, 1).toUpperCase()}</div>;
}
function SongRow({ song, index }: { song: Song; index: number }) {
  const artists = song.artists?.filter(Boolean).join(', ') || song.artist || 'Unknown artist';
  return <article className="search-song-row">
    <span className="search-index">{index + 1}</span>
    <Artwork src={song.cover_url} name={song.name || song.title || 'Track'} />
    <div className="search-item-copy"><strong>{song.name || song.title || 'Untitled track'}</strong><span>{artists}{song.album_name ? ` · ${song.album_name}` : ''}</span></div>
    <span className="search-item-meta">{duration(song.duration)}</span>
    {song.explicit && <span className="search-explicit" aria-label="Explicit">E</span>}
  </article>;
}
function ReleaseCard({ item, kind }: { item: Release; kind: 'album' | 'artist' }) {
  return <article className="search-release-card">
    <Artwork src={item.cover_url} name={item.name || kind} />
    <strong>{item.name || 'Untitled'}</strong>
    <span>{kind === 'artist' ? 'Artist' : [item.artist, item.year, item.release_type].filter(Boolean).join(' · ') || 'Album'}</span>
  </article>;
}
function VideoCard({ video }: { video: MusicVideo }) {
  return <article className="search-video-card">
    <Artwork src={video.thumbnail_url} name={video.title} />
    <strong>{video.song_title || video.title}</strong>
    <span>{(video.song_artists || video.artists || []).join(', ') || video.title}</span>
    <small>{video.official ? 'Official' : 'Music video'}{video.duration ? ` · ${video.duration}` : ''}</small>
  </article>;
}
function SectionError({ text }: { text: string }) {
  return <p className="search-section-error" role="status">{text}</p>;
}

export function SearchPage() {
  const { query: routeQuery = '' } = useParams();
  // React Router already decodes path parameters. Decoding again breaks
  // literal percent characters (for example, a search for `50%`).
  const query = routeQuery;
  const [songs, setSongs] = useState<SectionState<Song>>(empty);
  const [albums, setAlbums] = useState<SectionState<Release>>(empty);
  const [artists, setArtists] = useState<SectionState<Release>>(empty);
  const [videos, setVideos] = useState<SectionState<MusicVideo>>(empty);
  const [tab, setTab] = useState<'all' | 'songs' | 'albums' | 'artists' | 'videos'>('all');

  useEffect(() => {
    if (!query.trim()) {
      setSongs({ status: 'ready', items: [] }); setAlbums({ status: 'ready', items: [] });
      setArtists({ status: 'ready', items: [] }); setVideos({ status: 'ready', items: [] });
      return;
    }
    const controller = new AbortController();
    setSongs(empty()); setAlbums(empty()); setArtists(empty()); setVideos(empty());
    get<Song[]>('/api/songs/search', query, controller.signal)
      .then(items => setSongs({ status: 'ready', items })).catch(error => { if (!controller.signal.aborted) setSongs({ status: 'error', items: [], error: message(error) }); });
    get<Release[]>('/api/albums/search', query, controller.signal)
      .then(items => setAlbums({ status: 'ready', items })).catch(error => { if (!controller.signal.aborted) setAlbums({ status: 'error', items: [], error: message(error) }); });
    get<Release[]>('/api/artists/search', query, controller.signal)
      .then(items => setArtists({ status: 'ready', items })).catch(error => { if (!controller.signal.aborted) setArtists({ status: 'error', items: [], error: message(error) }); });
    get<MusicVideo[]>('/api/music-video/search', query, controller.signal)
      .then(items => setVideos({ status: 'ready', items })).catch(error => { if (!controller.signal.aborted) setVideos({ status: 'error', items: [], error: message(error) }); });
    return () => controller.abort();
  }, [query]);

  const total = useMemo(() => songs.items.length + albums.items.length + artists.items.length + videos.items.length, [songs.items, albums.items, artists.items, videos.items]);
  if (!query.trim()) return <section className="page search-page"><p className="eyebrow">FIND MUSIC</p><h1>Search</h1><p className="muted">Use the global search field above to find songs, albums, artists and music videos.</p></section>;

  const show = (kind: typeof tab) => tab === 'all' || tab === kind;
  return <section className="page search-page">
    <p className="eyebrow">SEARCH RESULTS</p>
    <h1>{query}</h1>
    <div className="search-tabs" role="tablist" aria-label="Search result types">
      {(['all', 'songs', 'albums', 'artists', 'videos'] as const).map(value => <button key={value} type="button" role="tab" aria-selected={tab === value} className={tab === value ? 'selected' : ''} onClick={() => setTab(value)}>{value === 'all' ? 'All' : value === 'videos' ? 'Music videos' : value[0].toUpperCase() + value.slice(1)}</button>)}
    </div>
    {show('songs') && <section className="search-section"><div className="search-section-heading"><h2>Songs</h2>{songs.status === 'ready' && <span>{songs.items.length}</span>}</div>
      {songs.status === 'loading' && <p className="muted">Searching songs…</p>}
      {songs.status === 'error' && <SectionError text={`Song search unavailable: ${songs.error}`} />}
      {songs.status === 'ready' && songs.items.length === 0 && <p className="muted">No songs found.</p>}
      {songs.items.map((song, index) => <SongRow key={song.song_id || `${song.name}-${index}`} song={song} index={index} />)}
    </section>}
    {show('albums') && <section className="search-section"><div className="search-section-heading"><h2>Albums</h2>{albums.status === 'ready' && <span>{albums.items.length}</span>}</div>
      {albums.status === 'loading' && <p className="muted">Searching albums…</p>}
      {albums.status === 'error' && <SectionError text={`Album search unavailable: ${albums.error}`} />}
      {albums.status === 'ready' && albums.items.length === 0 && <p className="muted">No albums found.</p>}
      <div className="search-release-grid">{albums.items.map((item, index) => <ReleaseCard key={item.album_id || `${item.name}-${index}`} item={item} kind="album" />)}</div>
    </section>}
    {show('artists') && <section className="search-section"><div className="search-section-heading"><h2>Artists</h2>{artists.status === 'ready' && <span>{artists.items.length}</span>}</div>
      {artists.status === 'loading' && <p className="muted">Searching artists…</p>}
      {artists.status === 'error' && <SectionError text={`Artist search unavailable: ${artists.error}`} />}
      {artists.status === 'ready' && artists.items.length === 0 && <p className="muted">No artists found.</p>}
      <div className="search-release-grid search-artist-grid">{artists.items.map((item, index) => <ReleaseCard key={item.artist_id || `${item.name}-${index}`} item={item} kind="artist" />)}</div>
    </section>}
    {show('videos') && <section className="search-section"><div className="search-section-heading"><h2>Music videos</h2>{videos.status === 'ready' && <span>{videos.items.length}</span>}</div>
      {videos.status === 'loading' && <p className="muted">Searching music videos…</p>}
      {videos.status === 'error' && <SectionError text={`Music-video search unavailable: ${videos.error}`} />}
      {videos.status === 'ready' && videos.items.length === 0 && <p className="muted">No music videos found.</p>}
      <div className="search-video-grid">{videos.items.map(video => <VideoCard key={video.video_id} video={video} />)}</div>
    </section>}
    {total === 0 && [songs, albums, artists, videos].every(section => section.status === 'ready') && <p className="muted">No results found for “{query}”.</p>}
  </section>;
}
