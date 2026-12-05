/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useEffect, useState } from 'react';

import Setup from './pages/Setup.tsx';
import Login from './pages/Login.tsx';
import Home from './pages/Home.tsx';
import Layout from './components/Layout.tsx';
import Settings from './pages/Settings.tsx';
import Users from './pages/Users.tsx';
import Library from './pages/Library.tsx';
import KaraokeLibrary from './pages/KaraokeLibrary.tsx';
import Rooms from './pages/Rooms.tsx';
import RoomSession from './pages/RoomSession.tsx';
import Join from './pages/Join.tsx';
import Download from './pages/Download.tsx';
import ManagementDashboard from './pages/ManagementDashboard.tsx';
import ManagementLibrary from './pages/ManagementLibrary.tsx';
import Pipelines from './pages/Pipelines.tsx';
import type { AppExperience } from './types/app-experience.ts';

import { PlaybackProvider } from './context/PlaybackContext.tsx';
import { ReplacementProvider } from './context/ReplacementContext.tsx';

async function resolveAppExperience(): Promise<AppExperience> {
  try {
    const response = await fetch('/api/app-config', { credentials: 'include' });
    if (!response.ok) return 'yimzo';
    const payload = await response.json();
    const currentHost = window.location.host.toLowerCase();
    const appUrls = payload?.appUrls || {};

    for (const experience of ['yimly', 'yimsta', 'yimzo'] as const) {
      const configuredUrl = appUrls[experience];
      if (typeof configuredUrl !== 'string' || !configuredUrl.trim()) continue;
      try {
        if (new URL(configuredUrl).host.toLowerCase() === currentHost) return experience;
      } catch {
        // Ignore malformed stored values; the API setup schema validates these on write.
      }
    }

    const hostname = window.location.hostname.toLowerCase();
    if (hostname.includes('yimly') || hostname.includes('jukebox')) return 'yimly';
    if (hostname.includes('yimsta') || hostname.includes('karaoke')) return 'yimsta';
    return 'yimzo';
  } catch {
    return 'yimzo';
  }
}

export default function App() {
  const [setupStatus, setSetupStatus] = useState<boolean | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [appExperience, setAppExperience] = useState<AppExperience>('yimzo');

  const checkSetupStatus = async () => {
    setSetupStatus(null);
    setSetupError(null);
    try {
      const response = await fetch('/api/setup/status', { credentials: 'include' });
      if (!response.ok) {
        throw new Error(`Yimzo Core API returned HTTP ${response.status}`);
      }
      const data = await response.json();
      if (typeof data?.setupCompleted !== 'boolean') {
        throw new Error('The API returned an invalid setup status response');
      }
      if (data.setupCompleted) setAppExperience(await resolveAppExperience());
      setSetupStatus(data.setupCompleted);
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : 'Unable to contact Yimzo Core API');
    }
  };

  useEffect(() => {
    if (setupStatus !== true) return;

    const titles: Record<AppExperience, string> = {
      yimly: 'Yimly',
      yimsta: 'Yimsta',
      yimzo: 'Yimzo',
    };
    document.title = titles[appExperience];
  }, [appExperience, setupStatus]);

  useEffect(() => {
    void checkSetupStatus();
  }, []);

  if (setupError) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-zinc-950 px-6 text-center text-white">
        <h1 className="text-xl font-semibold">Unable to connect to Yimzo Core</h1>
        <p className="max-w-lg text-sm text-zinc-400">{setupError}</p>
        <button
          type="button"
          onClick={() => void checkSetupStatus()}
          className="rounded-xl bg-pink-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-pink-600"
        >
          Retry connection
        </button>
      </div>
    );
  }

  if (setupStatus === null) {
    return <div className="flex h-screen items-center justify-center bg-zinc-950 text-white">Connecting to Yimzo Core...</div>;
  }

  const rootPage = appExperience === 'yimly'
    ? <Library />
    : appExperience === 'yimsta'
      ? <Home />
      : <ManagementDashboard />;

  return (
    <BrowserRouter>
      <PlaybackProvider>
        <ReplacementProvider>
          <Routes>
            {!setupStatus ? (
              <>
                <Route path="/setup" element={<Setup onComplete={() => {
                  setSetupStatus(true);
                  void resolveAppExperience().then(setAppExperience);
                }} />} />
                <Route path="*" element={<Navigate to="/setup" replace />} />
              </>
            ) : (
              <>
                <Route path="/setup" element={<Navigate to="/login" replace />} />
                <Route path="/login" element={<Login />} />
                <Route path="/join" element={appExperience === 'yimsta' ? <Join /> : <Navigate to="/" replace />} />
                <Route path="/rooms/:sessionId" element={appExperience === 'yimsta' ? <RoomSession /> : <Navigate to="/" replace />} />
                <Route path="/" element={<Layout experience={appExperience} />}>
                  <Route index element={rootPage} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="users" element={appExperience === 'yimzo' ? <Users /> : <Navigate to="/" replace />} />
                  <Route path="library" element={
                    appExperience === 'yimly'
                      ? <Library />
                      : appExperience === 'yimzo'
                        ? <ManagementLibrary />
                        : <KaraokeLibrary />
                  } />
                  <Route path="pipelines" element={appExperience === 'yimzo' ? <Pipelines /> : <Navigate to="/" replace />} />
                  <Route path="download" element={appExperience === 'yimzo' ? <Download /> : <Navigate to="/" replace />} />
                  <Route path="rooms" element={appExperience === 'yimsta' ? <Rooms /> : <Navigate to="/" replace />} />
                </Route>
                <Route path="*" element={<Navigate to="/" replace />} />
              </>
            )}
          </Routes>
        </ReplacementProvider>
      </PlaybackProvider>
    </BrowserRouter>
  );
}
