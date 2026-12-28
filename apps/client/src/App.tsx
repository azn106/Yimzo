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

  const rootPage = appExperience === 'yimsta' ? <Home /> : <DowntifyHome />;

  return (
    <BrowserRouter>
      <PlaybackProvider>
        <ReplacementProvider enabled={setupStatus === true}>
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
                    {/* Downtify canonical routes. Keep these independent of the former Yimzo/Yimsta feature gates. */}
                    <Route path="search/:query?" element={<SearchPage />} />
                    <Route path="link" element={<LinkPage />} />
                    <Route path="link/top-songs" element={<TopSongsUiPage />} />
                    <Route path="queue/:tab?" element={<QueuePage />} />
                    <Route path="maintenance" element={<MaintenancePage />} />
                    <Route path="library/upgrade" element={<Navigate to="/maintenance#library-upgrade" replace />} />
                    <Route path="library/low-bitrate" element={<Navigate to="/maintenance#low-bitrate" replace />} />
                    <Route path="library/youtube-upgrade" element={<Navigate to="/maintenance#youtube-upgrade" replace />} />
                    <Route path="library/storage" element={<StoragePage />} />
                    <Route path="library/trash" element={<TrashPage />} />
                    <Route path="library/album" element={<CollectionDetailPage />} />
                    <Route path="library/artist" element={<CollectionDetailPage />} />
                    <Route path="library/playlist" element={<PlaylistDetailPage />} />
                    <Route path="library/:tab?" element={<LibraryPage />} />
                    <Route path="monitor/watch/:id" element={<MonitorWatch />} />
                    <Route path="monitor/:tab?" element={<Monitor />} />
                    <Route path="discover" element={<DiscoveryCatalogue />} />
                    <Route path="discover/finder/browse" element={<FinderBrowsePage />} />
                    <Route path="stats" element={<StatisticsPage />} />
                    <Route path="stats/year/:year" element={<YearRecapPage />} />
                    <Route path="podcasts" element={<Podcasts />} />
                    <Route path="podcasts/show" element={<PodcastShow />} />
                    <Route path="charts/:tab?" element={<Charts />} />
                    <Route path="similar" element={<SimilarPage />} />
                    <Route path="settings/doctor" element={<Navigate to="/maintenance#doctor" replace />} />
                    <Route path="settings/:section?" element={<Settings />} />

                    {/* Legacy URL aliases retained for bookmarks and PWA entry points. */}
                    <Route path="download" element={<Navigate to="/queue" replace />} />
                    <Route path="player" element={<Navigate to="/?np=1" replace />} />

                    {/* Existing administration surfaces remain reachable until their
                        Downtify settings/account contracts are migrated. */}
                    <Route path="admin/overview" element={<ManagementDashboard />} />
                    <Route path="users" element={<Users />} />
                    <Route path="catalogue" element={<Navigate to="/discover" replace />} />
                    <Route path="songs" element={<Navigate to="/library/tracks" replace />} />
                    <Route path="playlists" element={<Navigate to="/library/playlists" replace />} />
                    <Route path="library/manage" element={<ManagementLibrary />} />
                    <Route path="pipelines" element={<Navigate to="/maintenance" replace />} />
                    <Route path="upgrade" element={<Navigate to="/maintenance#library-upgrade" replace />} />
                    <Route path="low-bitrate" element={<Navigate to="/maintenance#low-bitrate" replace />} />
                    <Route path="youtube-upgrade" element={<Navigate to="/maintenance#youtube-upgrade" replace />} />
                    <Route path="storage" element={<Navigate to="/library/storage" replace />} />
                    <Route path="trash" element={<Navigate to="/library/trash" replace />} />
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
