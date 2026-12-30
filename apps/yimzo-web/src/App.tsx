import { NavLink, Route, Routes } from 'react-router-dom';

const navigation = [
  { to: '/', label: 'Home' },
  { to: '/search', label: 'Search' },
  { to: '/discover', label: 'Discover' },
  { to: '/library', label: 'Library' },
  { to: '/queue', label: 'Queue' },
];

function HomePage() {
  return (
    <section className="page">
      <p className="eyebrow">YOUR MUSIC, YOUR WAY</p>
      <h1>Welcome to Yimzo</h1>
      <p className="muted">The native Downtify rebuild is being assembled here as an independent application.</p>
    </section>
  );
}

function PlaceholderPage({ title }: { title: string }) {
  return <section className="page"><h1>{title}</h1><p className="muted">This view is not yet implemented. It will be built against the pinned Downtify 3.16.1 reference.</p></section>;
}

export function App() {
  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand"><span className="brand-mark">Y</span><span>Yimzo</span></div>
        <nav aria-label="Main navigation">
          {navigation.map(item => (
            <NavLink key={item.to} to={item.to} end={item.to === '/'}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">Yimzo</div>
      </aside>
      <main className="main-content">
        <header className="topbar"><span className="topbar-title">Yimzo</span><span className="status">Downtify native rebuild</span></header>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/search/*" element={<PlaceholderPage title="Search" />} />
          <Route path="/discover/*" element={<PlaceholderPage title="Discover" />} />
          <Route path="/library/*" element={<PlaceholderPage title="Library" />} />
          <Route path="/queue/*" element={<PlaceholderPage title="Queue" />} />
          <Route path="*" element={<PlaceholderPage title="Page not found" />} />
        </Routes>
      </main>
    </div>
  );
}
