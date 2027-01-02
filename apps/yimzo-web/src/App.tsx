import { useState } from 'react';
import { SearchPage } from './SearchPage.js';
import type { FormEvent } from 'react';
import { NavLink, Navigate, Route, Routes, useNavigate, useParams } from 'react-router-dom';

type PageDefinition = { title: string; description: string; section: string };

const pages: Record<string, PageDefinition> = {
  home: { title: 'Home', section: 'Your music', description: 'Your library, recent activity and music discovery.' },
  search: { title: 'Search', section: 'Find music', description: 'Search across the configured music providers.' },
  link: { title: 'Link', section: 'Add music', description: 'Resolve a Spotify, YouTube Music or supported provider link.' },
  'top-songs': { title: 'Top songs', section: 'Add music', description: 'Choose popular tracks for an artist.' },
  queue: { title: 'Queue', section: 'Your music', description: 'View active, queued, completed, failed and missing downloads.' },
  maintenance: { title: 'Maintenance', section: 'Administration', description: 'Diagnostics, maintenance jobs and library tools.' },
  library: { title: 'Library', section: 'Your music', description: 'Browse your tracks, albums, artists, playlists and videos.' },
  storage: { title: 'Storage', section: 'Administration', description: 'Inspect library storage and usage.' },
  trash: { title: 'Trash', section: 'Administration', description: 'Review and restore recently deleted library items.' },
  album: { title: 'Album', section: 'Your music', description: 'Album details and its tracks.' },
  artist: { title: 'Artist', section: 'Your music', description: 'Artist details, releases and tracks.' },
  playlist: { title: 'Playlist', section: 'Your music', description: 'Playlist details and tracks.' },
  'monitor-watch': { title: 'Watch', section: 'Monitoring', description: 'Activity and releases for this monitored artist.' },
  monitor: { title: 'Monitor', section: 'Monitoring', description: 'Monitored playlists, artists and wanted releases.' },
  discover: { title: 'Discover', section: 'Explore', description: 'Discover music and browse the Finder.' },
  'finder-browse': { title: 'Finder', section: 'Explore', description: 'Browse an artist, albums and album tracks.' },
  stats: { title: 'Statistics', section: 'Your music', description: 'Your listening and download statistics.' },
  'stats-year': { title: 'Year in music', section: 'Your music', description: 'Your listening recap for the selected year.' },
  podcasts: { title: 'Podcasts', section: 'Explore', description: 'Browse your podcast subscriptions and episodes.' },
  'podcast-show': { title: 'Podcast show', section: 'Explore', description: 'Podcast show details and episodes.' },
  charts: { title: 'Charts', section: 'Explore', description: 'Browse trending tracks, albums, artists and playlists.' },
  similar: { title: 'Similar tracks', section: 'Explore', description: 'Find tracks related to the current selection.' },
  settings: { title: 'Settings', section: 'Application', description: 'Configure your account and application preferences.' },
};

const navigation = [
  { to: '/', label: 'Home', end: true, icon: '⌂' },
  { to: '/search', label: 'Search', icon: '⌕' },
  { to: '/library', label: 'Library', icon: '▤' },
  { to: '/queue', label: 'Queue', icon: '⇩' },
  { to: '/maintenance', label: 'Maintenance', icon: '◷' },
  { to: '/discover', label: 'Discover', icon: '✧' },
  { to: '/stats', label: 'Stats', icon: '▥' },
  { to: '/monitor', label: 'Monitor', icon: '◎' },
  { to: '/podcasts', label: 'Podcasts', icon: '♫' },
  { to: '/charts', label: 'Charts', icon: '↗' },
  { to: '/similar', label: 'Similar', icon: '◇' },
];

function GlobalSearch() {
  const [value, setValue] = useState('');
  const navigate = useNavigate();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    if (/^(https?:\/\/)/i.test(query)) navigate(`/link?url=${encodeURIComponent(query)}`);
    else navigate(`/search/${encodeURIComponent(query)}`);
  }
  return (
    <form className="global-search" role="search" onSubmit={submit}>
      <span aria-hidden="true">⌕</span>
      <input aria-label="Search music or paste a link" value={value} onChange={event => setValue(event.target.value)} placeholder="Search music or paste a link…" />
      {value && <button type="button" onClick={() => setValue('')} aria-label="Clear search">×</button>}
    </form>
  );
}

function HomePage() {
  const [value, setValue] = useState('');
  const navigate = useNavigate();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = value.trim();
    if (!query) return;
    if (/^(https?:\/\/)/i.test(query)) navigate(`/link?url=${encodeURIComponent(query)}`);
    else navigate(`/search/${encodeURIComponent(query)}`);
  }
  return (
    <section className="page home-page">
      <p className="eyebrow">YOUR MUSIC</p>
      <h1>Welcome back</h1>
      <p className="muted">Search for music or paste a supported provider link.</p>
      <form className="home-search" onSubmit={submit}>
        <input aria-label="Search or paste a link" value={value} onChange={event => setValue(event.target.value)} placeholder="What do you want to listen to?" />
        <button type="submit" disabled={!value.trim()}>Search</button>
      </form>
      <div className="home-shortcuts">
        <a href="/library">Open library</a>
        <a href="/queue">View queue</a>
        <a href="/discover">Discover music</a>
      </div>
    </section>
  );
}

function RoutePage({ page }: { page: PageDefinition }) {
  const params = useParams();
  return (
    <section className="page">
      <p className="eyebrow">{page.section}</p>
      <h1>{page.title}</h1>
      <p className="muted">{page.description}</p>
      {Object.keys(params).length > 0 && (
        <dl className="route-context">
          {Object.entries(params).map(([key, value]) => value ? <div key={key}><dt>{key}</dt><dd>{value}</dd></div> : null)}
        </dl>
      )}
      <p className="implementation-note">This route is registered in the native Downtify route map. Its provider-backed view and API workflow are still being implemented; no placeholder data is presented as real library content.</p>
    </section>
  );
}

function Page({ id }: { id: keyof typeof pages }) {
  if (id === 'search') return <SearchPage />;
  return <RoutePage page={pages[id]} />;
}

export function App() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <NavLink className="brand" to="/" aria-label="Yimzo home"><span className="brand-mark">Y</span><span>Yimzo</span></NavLink>
        <nav aria-label="Main navigation">
          {navigation.map(item => (
            <NavLink key={item.to} to={item.to} end={item.end}><span className="nav-icon" aria-hidden="true">{item.icon}</span><span>{item.label}</span></NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">Yimzo</div>
      </aside>
      <main className="main-content">
        <header className="topbar"><GlobalSearch /></header>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/search/:query?" element={<Page id="search" />} />
          <Route path="/link" element={<Page id="link" />} />
          <Route path="/link/top-songs" element={<Page id="top-songs" />} />
          <Route path="/queue/:tab?" element={<Page id="queue" />} />
          <Route path="/maintenance" element={<Page id="maintenance" />} />
          <Route path="/library/storage" element={<Page id="storage" />} />
          <Route path="/library/trash" element={<Page id="trash" />} />
          <Route path="/library/album" element={<Page id="album" />} />
          <Route path="/library/artist" element={<Page id="artist" />} />
          <Route path="/library/playlist" element={<Page id="playlist" />} />
          <Route path="/library/:tab?" element={<Page id="library" />} />
          <Route path="/monitor/watch/:id" element={<Page id="monitor-watch" />} />
          <Route path="/monitor/:tab?" element={<Page id="monitor" />} />
          <Route path="/discover/finder/browse" element={<Page id="finder-browse" />} />
          <Route path="/discover" element={<Page id="discover" />} />
          <Route path="/stats/year/:year" element={<Page id="stats-year" />} />
          <Route path="/stats" element={<Page id="stats" />} />
          <Route path="/podcasts/show" element={<Page id="podcast-show" />} />
          <Route path="/podcasts" element={<Page id="podcasts" />} />
          <Route path="/charts/:tab?" element={<Page id="charts" />} />
          <Route path="/similar" element={<Page id="similar" />} />
          <Route path="/settings/doctor" element={<Navigate to="/maintenance#doctor" replace />} />
          <Route path="/settings/:section?" element={<Page id="settings" />} />
          <Route path="/library/upgrade" element={<Navigate to="/maintenance#library-upgrade" replace />} />
          <Route path="/library/low-bitrate" element={<Navigate to="/maintenance#low-bitrate" replace />} />
          <Route path="/library/youtube-upgrade" element={<Navigate to="/maintenance#youtube-upgrade" replace />} />
          <Route path="/download" element={<Navigate to="/queue" replace />} />
          <Route path="/player" element={<Navigate to="/?np=1" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
