import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';

type Track = { song_id: string; name: string; artists: string[]; album_name?: string; cover_url?: string; duration?: number };
type Album = { album_id: string; name: string; artist: string; cover_url?: string };
type Artist = { artist_id: string; name: string; cover_url?: string };
type Playlist = { playlist_id: string; name: string; owner?: string; cover_url?: string };
type Chart = { tracks: Track[]; albums: Album[]; artists: Artist[]; playlists: Playlist[] };
type LoadState = 'loading' | 'ready' | 'error';

function Cover({ src, name, artist = false }: { src?: string; name: string; artist?: boolean }) {
  const className = `home-cover${artist ? ' artist' : ''}`;
  return src ? <img className={className} src={src} alt="" loading="lazy" /> : <div className={`${className} home-cover-fallback`} aria-label={name}>{name.slice(0, 1).toUpperCase()}</div>;
}
function duration(value?: number) {
  if (!value || !Number.isFinite(value) || value < 0) return '';
  return `${Math.floor(value / 60)}:${String(Math.floor(value % 60)).padStart(2, '0')}`;
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'The chart provider request failed.';
}

export function HomePage() {
  const [value, setValue] = useState('');
  const [chart, setChart] = useState<Chart>({ tracks: [], albums: [], artists: [], playlists: [] });
  const [status, setStatus] = useState<LoadState>('loading');
  const [error, setError] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const controller = new AbortController();
    setStatus('loading');
    fetch('/api/discover/chart?limit=12', { credentials: 'include', signal: controller.signal })
      .then(async response => {
        if (!response.ok) {
          let detail = response.statusText || 'Chart request failed';
          try { const body = await response.json(); detail = body.message || body.detail || detail; } catch { /* provider may return plain text */ }
          throw new Error(detail);
        }
        return response.json() as Promise<Chart>;
      })
      .then(data => {
        setChart({
          tracks: Array.isArray(data.tracks) ? data.tracks : [],
          albums: Array.isArray(data.albums) ? data.albums : [],
          artists: Array.isArray(data.artists) ? data.artists : [],
          playlists: Array.isArray(data.playlists) ? data.playlists : [],
        });
        setStatus('ready');
      })
      .catch(reason => {
        if (controller.signal.aborted) return;
        setError(errorMessage(reason));
        setStatus('error');
      });
    return () => controller.abort();
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    if (/^https?:\/\//i.test(query)) navigate(`/link?url=${encodeURIComponent(query)}`);
    else navigate(`/search/${encodeURIComponent(query)}`);
  }

  return <section className="page home-page-native">
    <div className="home-hero-grid">
      <section className="home-panel">
        <p className="eyebrow">YOUR MUSIC</p>
        <h1>Welcome back</h1>
        <p className="muted">Search for music or paste a supported provider link.</p>
        <form className="home-input-row" onSubmit={submit}>
          <input aria-label="Search or paste a link" value={value} onChange={event => setValue(event.target.value)} placeholder="What do you want to listen to?" />
          <button type="submit" disabled={!value.trim()}>Search</button>
        </form>
        <div className="home-provider-hints"><span>Spotify</span><span>YouTube Music</span><span>Deezer</span><span>SoundCloud</span></div>
      </section>
      <section className="home-panel">
        <div className="home-section-title"><h2>Explore what’s trending</h2><span>DEEZER CHART</span></div>
        <p className="muted">Popular music from the current global chart.</p>
        {status === 'loading' && <p className="home-loading" role="status">Loading the latest chart…</p>}
        {status === 'error' && <p className="home-error" role="alert">Trending chart unavailable: {error}</p>}
        {status === 'ready' && chart.tracks.length === 0 && <p className="home-empty">The chart has no tracks right now.</p>}
        {status === 'ready' && chart.tracks.slice(0, 3).map((track, index) => <article className="home-track" key={track.song_id}>
          <span className="home-track-number">{index + 1}</span><Cover src={track.cover_url} name={track.name} />
          <div className="home-track-copy"><strong>{track.name}</strong><span>{track.artists.join(', ')}</span></div><span className="home-track-duration">{duration(track.duration)}</span>
        </article>)}
      </section>
    </div>
    {status === 'loading' && <section className="home-chart-section" aria-busy="true"><p className="home-loading">Loading trending music…</p></section>}
    {status === 'error' && <section className="home-chart-section"><p className="home-error" role="status">Some Home shelves could not be loaded because the chart provider is unavailable.</p></section>}
    {status === 'ready' && <>
      <section className="home-chart-section"><div className="home-section-title"><h2>Trending tracks</h2><span>{chart.tracks.length} tracks</span></div>
        <div className="home-track-list">{chart.tracks.map((track, index) => <article className="home-track" key={track.song_id}><span className="home-track-number">{index + 1}</span><Cover src={track.cover_url} name={track.name} /><div className="home-track-copy"><strong>{track.name}</strong><span>{track.artists.join(', ')}{track.album_name ? ` · ${track.album_name}` : ''}</span></div><span className="home-track-duration">{duration(track.duration)}</span></article>)}</div>
      </section>
      <section className="home-chart-section"><div className="home-section-title"><h2>Trending albums</h2><span>{chart.albums.length} albums</span></div>
        {chart.albums.length ? <div className="home-card-grid">{chart.albums.map(album => <article className="home-card" key={album.album_id}><Cover src={album.cover_url} name={album.name} /><strong>{album.name}</strong><span>{album.artist}</span></article>)}</div> : <p className="home-empty">No trending albums available.</p>}
      </section>
      <section className="home-chart-section"><div className="home-section-title"><h2>Popular artists</h2><span>{chart.artists.length} artists</span></div>
        {chart.artists.length ? <div className="home-card-grid">{chart.artists.map(artist => <article className="home-card artist" key={artist.artist_id}><Cover src={artist.cover_url} name={artist.name} artist /><strong>{artist.name}</strong><span>Artist</span></article>)}</div> : <p className="home-empty">No trending artists available.</p>}
      </section>
      <section className="home-chart-section"><div className="home-section-title"><h2>Trending playlists</h2><span>{chart.playlists.length} playlists</span></div>
        {chart.playlists.length ? <div className="home-card-grid">{chart.playlists.map(playlist => <article className="home-card" key={playlist.playlist_id}><Cover src={playlist.cover_url} name={playlist.name} /><strong>{playlist.name}</strong><span>{playlist.owner || 'Deezer playlist'}</span></article>)}</div> : <p className="home-empty">No trending playlists available.</p>}
      </section>
    </>}
  </section>;
}
