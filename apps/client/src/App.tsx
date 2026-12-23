/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { lazy, Suspense, useEffect, useState } from 'react';
import type { AppExperience } from './types/app-experience.ts';
import Layout from './components/Layout.tsx';
import { PlaybackProvider } from './context/PlaybackContext.tsx';
import { ReplacementProvider } from './context/ReplacementContext.tsx';
import {
  APP_IDENTITIES,
  applyDocumentAppIdentity,
  resolveAppExperienceFromInputs,
  resolveInitialBrowserAppExperience,
} from './lib/app-identity.ts';

// Keep the application shell small. Page modules are fetched only when their
// route is visited, matching Downtify's lazy route loading strategy.
const Setup = lazy(() => import('./pages/Setup.tsx'));
const Login = lazy(() => import('./pages/Login.tsx'));
const Home = lazy(() => import('./pages/Home.tsx'));
const DowntifyHome = lazy(() => import('./pages/DowntifyHome.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Users = lazy(() => import('./pages/Users.tsx'));
const Library = lazy(() => import('./pages/Library.tsx'));
const KaraokeLibrary = lazy(() => import('./pages/KaraokeLibrary.tsx'));
const Rooms = lazy(() => import('./pages/Rooms.tsx'));
const RoomSession = lazy(() => import('./pages/RoomSession.tsx'));
const Join = lazy(() => import('./pages/Join.tsx'));
const Download = lazy(() => import('./pages/Download.tsx'));
const ManagementDashboard = lazy(() => import('./pages/ManagementDashboard.tsx'));
const ManagementLibrary = lazy(() => import('./pages/ManagementLibrary.tsx'));
const DiscoveryCatalogue = lazy(() => import('./pages/DiscoveryCatalogue.tsx'));
const ArtistDetailPage = lazy(() => import('./pages/ArtistDetailPage.tsx'));
const AlbumDetailPage = lazy(() => import('./pages/AlbumDetailPage.tsx'));
const SongsPage = lazy(() => import('./pages/Songs.tsx'));
const PlaylistsPage = lazy(() => import('./pages/Playlists.tsx'));
const Charts = lazy(() => import('./pages/Charts.tsx'));
const Pipelines = lazy(() => import('./pages/Pipelines.tsx'));
const Monitor = lazy(() => import('./pages/Monitor.tsx'));
const Podcasts = lazy(() => import('./pages/Podcasts.tsx'));
const PodcastShow = lazy(() => import('./pages/PodcastShow.tsx'));
const MonitorWatch = lazy(() => import('./pages/MonitorWatch.tsx'));
const SearchPage = lazy(() => import('./pages/Search.tsx'));
const LinkPage = lazy(() => import('./pages/Link.tsx'));
const TopSongsUiPage = lazy(() => import('./pages/TopSongs.tsx'));
const StatisticsPage = lazy(() => import('./pages/Statistics.tsx'));
const QueuePage = lazy(() => import('./pages/Queue.tsx'));
const LibraryPage = lazy(() => import('./pages/LibraryPage.tsx'));
const CollectionDetailPage = lazy(() => import('./pages/DowntifyCollectionPages.tsx').then((m) => ({ default: m.CollectionDetailPage })));
const PlaylistDetailPage = lazy(() => import('./pages/PlaylistDetailPage.tsx'));
const FinderBrowsePage = lazy(() => import('./pages/DowntifyCollectionPages.tsx').then((m) => ({ default: m.FinderBrowsePage })));
const TopSongsPage = lazy(() => import('./pages/DowntifyCollectionPages.tsx').then((m) => ({ default: m.TopSongsPage })));
const StoragePage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.StoragePage })));
const TrashPage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.TrashPage })));
const MaintenancePage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.MaintenancePage })));
const SimilarPage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.SimilarPage })));
const UpgradePage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.UpgradePage })));
const LowBitratePage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.LowBitratePage })));
const YoutubeUpgradePage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.YoutubeUpgradePage })));
const YearRecapPage = lazy(() => import('./pages/DowntifyUtilityPages.tsx').then((m) => ({ default: m.YearRecapPage })));

async function resolveAppExperience(): Promise<AppExperience> {
  const initial = resolveInitialBrowserAppExperience();
  try {
    const response = await fetch('/api/app-config', { credentials: 'include' });
    if (!response.ok) return initial;
    const payload = await response.json();
    let stored: string | null = null;
    try {
      stored = window.sessionStorage.getItem('yim_active_app_experience');
    } catch {
      stored = null;
    }
    return resolveAppExperienceFromInputs({
      host: window.location.host,
      hostname: window.location.hostname,
      search: window.location.search,
      appUrls: payload?.appUrls,
      storedExperience: stored,
    });
  } catch {
    return initial;
  }
}

export default function App() {
  const [setupStatus, setSetupStatus] = useState<boolean | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [appExperience, setAppExperience] = useState<AppExperience>(() =>
    resolveInitialBrowserAppExperience(),
  );

  const identity = APP_IDENTITIES[appExperience];

  const checkSetupStatus = async () => {
    setSetupStatus(null);
    setSetupError(null);
    try {
      // Setup status and app identity are independent bootstrap requests.
      // Start both together so app configuration does not add another RTT.
      const [response, resolved] = await Promise.all([
        fetch('/api/setup/status', { credentials: 'include' }),
        resolveAppExperience(),
      ]);
      if (!response.ok) {
        throw new Error(`${identity.name} API returned HTTP ${response.status}`);
      }
      const data = await response.json();
      if (typeof data?.setupCompleted !== 'boolean') {
        throw new Error('The API returned an invalid setup status response');
      }
      setAppExperience(resolved);
      applyDocumentAppIdentity(resolved);
      setSetupStatus(data.setupCompleted);
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : `Unable to contact ${identity.name} service`);
    }
  };

  useEffect(() => {
    applyDocumentAppIdentity(appExperience);
  }, [appExperience]);

  useEffect(() => {
    void checkSetupStatus();
  }, []);

  if (setupError) {
    return (
      <div
        data-app-identity={identity.id}
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0A0B10] px-6 text-center text-white"
      >
        <img
          src={identity.icon192}
          alt={identity.name}
          className="h-14 w-14 rounded-2xl object-cover border border-white/10"
        />
        <h1 className="text-xl font-semibold">Unable to connect to {identity.name}</h1>
        <p className="max-w-lg text-sm text-zinc-400">{setupError}</p>
        <button
          type="button"
          onClick={() => void checkSetupStatus()}
          className="rounded-xl px-5 py-2.5 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          style={{ backgroundColor: identity.accent }}
        >
          Retry connection
        </button>
      </div>
    );
  }

  if (setupStatus === null) {
    return (
      <div
        data-app-identity={identity.id}
        className="flex h-screen flex-col items-center justify-center gap-3 bg-[#0A0B10] text-white"
      >
        <img
          src={identity.icon192}
          alt={identity.name}
          className="h-12 w-12 rounded-2xl object-cover border border-white/10 animate-pulse"
        />
        <span className="text-sm font-medium text-zinc-300">Connecting to {identity.name}...</span>
      </div>
    );
  }

  const rootPage = appExperience === 'yimly'
    ? <Library />
    : appExperience === 'yimsta'
      ? <Home />
      : <DowntifyHome />;

  return (
    <BrowserRouter>
      <PlaybackProvider>
        <ReplacementProvider>
          <Suspense
            fallback={
              <div className="flex min-h-screen items-center justify-center bg-[#0A0B10] text-sm text-zinc-400" role="status" aria-live="polite">
                Loading page...
              </div>
            }
          >
            <Routes>
              {!setupStatus ? (
                <>
                  <Route
                    path="/setup"
                    element={
                      <Setup
                        experience={appExperience}
                        onComplete={() => {
                          setSetupStatus(true);
                          void resolveAppExperience().then((exp) => {
                            setAppExperience(exp);
                            applyDocumentAppIdentity(exp);
                          });
                        }}
                      />
                    }
                  />
                  <Route path="*" element={<Navigate to="/setup" replace />} />
                </>
              ) : (
                <>
                  <Route path="/setup" element={<Navigate to="/login" replace />} />
                  <Route path="/login" element={<Login experience={appExperience} />} />
                  <Route path="/join" element={appExperience === 'yimsta' ? <Join /> : <Navigate to="/" replace />} />
                  <Route path="/rooms/:sessionId" element={appExperience === 'yimsta' ? <RoomSession /> : <Navigate to="/" replace />} />
                  <Route path="/" element={<Layout experience={appExperience} />}>
                    <Route index element={rootPage} />
                    <Route path="discover" element={appExperience === 'yimly' ? <Library /> : appExperience === 'yimzo' ? <DiscoveryCatalogue /> : <Navigate to="/" replace />} />
                    <Route path="artist/:id" element={appExperience === 'yimly' ? <Library /> : appExperience === 'yimzo' ? <ArtistDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="artist/:provider/:externalId" element={appExperience === 'yimly' ? <Library /> : appExperience === 'yimzo' ? <ArtistDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="album/:id" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                    <Route path="album/:provider/:externalId" element={appExperience === 'yimzo' ? <AlbumDetailPage /> : appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                    <Route path="playlist/:id" element={appExperience === 'yimzo' ? <PlaylistDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="playlist/:provider/:externalId" element={appExperience === 'yimzo' ? <PlaylistDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="song/:id" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                    <Route path="song/:provider/:externalId" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                    <Route path="settings/:section?" element={<Settings />} />
                    <Route path="admin/overview" element={appExperience === 'yimzo' ? <ManagementDashboard /> : <Navigate to="/" replace />} />
                    <Route path="catalogue" element={appExperience === 'yimzo' ? <DiscoveryCatalogue /> : <Navigate to="/" replace />} />
                    <Route path="search/:query?" element={appExperience === 'yimzo' ? <SearchPage /> : <Navigate to="/" replace />} />
                    <Route path="songs" element={appExperience === 'yimzo' ? <SongsPage /> : <Navigate to="/" replace />} />
                    <Route path="playlists" element={appExperience === 'yimzo' ? <PlaylistsPage /> : <Navigate to="/" replace />} />
                    <Route path="link" element={appExperience === 'yimzo' ? <LinkPage /> : <Navigate to="/" replace />} />
                    <Route path="link/top-songs" element={appExperience === 'yimzo' ? <TopSongsUiPage /> : <Navigate to="/" replace />} />
                    <Route path="discover/finder/browse" element={appExperience === 'yimzo' ? <FinderBrowsePage /> : <Navigate to="/" replace />} />
                    <Route path="library/album" element={appExperience === 'yimzo' ? <CollectionDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="library/artist" element={appExperience === 'yimzo' ? <CollectionDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="library/playlist" element={appExperience === 'yimzo' ? <PlaylistDetailPage /> : <Navigate to="/" replace />} />
                    <Route path="stats" element={appExperience === 'yimzo' ? <StatisticsPage /> : <Navigate to="/" replace />} />
                    <Route path="stats/year/:year?" element={appExperience === 'yimzo' ? <YearRecapPage /> : <Navigate to="/" replace />} />
                    <Route path="similar" element={appExperience === 'yimzo' ? <SimilarPage /> : <Navigate to="/" replace />} />
                    <Route path="upgrade" element={appExperience === 'yimzo' ? <UpgradePage /> : <Navigate to="/" replace />} />
                    <Route path="low-bitrate" element={appExperience === 'yimzo' ? <LowBitratePage /> : <Navigate to="/" replace />} />
                    <Route path="youtube-upgrade" element={appExperience === 'yimzo' ? <YoutubeUpgradePage /> : <Navigate to="/" replace />} />
                    <Route path="storage" element={appExperience === 'yimzo' ? <StoragePage /> : <Navigate to="/" replace />} />
                    <Route path="trash" element={appExperience === 'yimzo' ? <TrashPage /> : <Navigate to="/" replace />} />
                    <Route path="maintenance" element={appExperience === 'yimzo' ? <MaintenancePage /> : <Navigate to="/" replace />} />
                    <Route path="charts/:tab?" element={appExperience === 'yimzo' ? <Charts /> : <Navigate to="/" replace />} />
                    <Route path="users" element={appExperience === 'yimzo' ? <Users /> : <Navigate to="/" replace />} />
                    
                    <Route path="library/upgrade" element={appExperience === 'yimzo' ? <UpgradePage /> : <Navigate to="/" replace />} />
                    <Route path="library/low-bitrate" element={appExperience === 'yimzo' ? <LowBitratePage /> : <Navigate to="/" replace />} />
                    <Route path="library/youtube-upgrade" element={appExperience === 'yimzo' ? <YoutubeUpgradePage /> : <Navigate to="/" replace />} />
                    <Route path="library/storage" element={appExperience === 'yimzo' ? <StoragePage /> : <Navigate to="/" replace />} />
                    <Route path="library/trash" element={appExperience === 'yimzo' ? <TrashPage /> : <Navigate to="/" replace />} />
                    <Route path="library/:tab?" element={
                      appExperience === 'yimly'
                        ? <Library />
                        : appExperience === 'yimzo'
                          ? <LibraryPage />
                          : <KaraokeLibrary />
                    } />
                    <Route path="library/manage" element={appExperience === 'yimzo' ? <ManagementLibrary /> : <Navigate to="/" replace />} />
                    <Route path="pipelines" element={appExperience === 'yimzo' ? <Pipelines /> : <Navigate to="/" replace />} />
                    <Route path="download" element={appExperience === 'yimzo' ? <Download /> : <Navigate to="/" replace />} />
                    <Route path="queue/:tab?" element={appExperience === 'yimzo' ? <QueuePage /> : <Navigate to="/" replace />} />
                    <Route path="monitor/watch/:id" element={appExperience === 'yimzo' ? <MonitorWatch /> : <Navigate to="/" replace />} />
                    <Route path="monitor/:tab?" element={appExperience === 'yimzo' ? <Monitor /> : <Navigate to="/" replace />} />
                    <Route path="podcasts" element={appExperience === 'yimzo' ? <Podcasts /> : <Navigate to="/" replace />} />
                    <Route path="podcasts/show" element={appExperience === 'yimzo' ? <PodcastShow /> : <Navigate to="/" replace />} />
                    <Route path="rooms" element={appExperience === 'yimsta' ? <Rooms /> : <Navigate to="/" replace />} />
                  </Route>
                  <Route path="*" element={<Navigate to="/" replace />} />
                </>
              )}
            </Routes>
          </Suspense>
        </ReplacementProvider>
      </PlaybackProvider>
    </BrowserRouter>
  );
}
