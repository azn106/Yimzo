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
import Rooms from './pages/Rooms.tsx';
import RoomSession from './pages/RoomSession.tsx';
import Join from './pages/Join.tsx';
import Download from './pages/Download.tsx';

import { PlaybackProvider } from './context/PlaybackContext.tsx';
import { ReplacementProvider } from './context/ReplacementContext.tsx';

export default function App() {
  const [setupStatus, setSetupStatus] = useState<boolean | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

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
      setSetupStatus(data.setupCompleted);
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : 'Unable to contact Yimzo Core API');
    }
  };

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

  return (
    <BrowserRouter>
      <PlaybackProvider>
        <ReplacementProvider>
          <Routes>
            {!setupStatus ? (
              <>
                <Route path="/setup" element={<Setup onComplete={() => setSetupStatus(true)} />} />
                <Route path="*" element={<Navigate to="/setup" replace />} />
              </>
            ) : (
              <>
                <Route path="/setup" element={<Navigate to="/login" replace />} />
                <Route path="/login" element={<Login />} />
                <Route path="/join" element={<Join />} />
                <Route path="/rooms/:sessionId" element={<RoomSession />} />
                <Route path="/" element={<Layout />}>
                  <Route index element={<Home />} />
                  <Route path="settings" element={<Settings />} />
                  <Route path="users" element={<Users />} />
                  <Route path="library" element={<Library />} />
                  <Route path="download" element={<Download />} />
                  <Route path="rooms" element={<Rooms />} />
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
