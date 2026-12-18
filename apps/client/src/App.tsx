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
import {
  APP_IDENTITIES,
  applyDocumentAppIdentity,
  getAppExperienceBasePath,
  resolveAppExperienceFromInputs,
  resolveInitialBrowserAppExperience,
} from './lib/app-identity.ts';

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
      pathname: window.location.pathname,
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
      const response = await fetch('/api/setup/status', { credentials: 'include' });
      if (!response.ok) {
        throw new Error(`${identity.name} API returned HTTP ${response.status}`);
      }
      const data = await response.json();
      if (typeof data?.setupCompleted !== 'boolean') {
        throw new Error('The API returned an invalid setup status response');
      }
      const resolved = await resolveAppExperience();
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
      : <ManagementDashboard />;

  return (
    <BrowserRouter basename={getAppExperienceBasePath(window.location.pathname)}>
      <PlaybackProvider>
        <ReplacementProvider>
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
                  <Route path="discover" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="artist/:id" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="artist/:provider/:externalId" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="album/:id" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="album/:provider/:externalId" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="playlist/:id" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="playlist/:provider/:externalId" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="song/:id" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
                  <Route path="song/:provider/:externalId" element={appExperience === 'yimly' ? <Library /> : <Navigate to="/" replace />} />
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
