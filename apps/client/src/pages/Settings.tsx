import { useState, useEffect, useRef, FormEvent } from 'react';
import type { DownloadSourcesSettings } from '@yimsta/contracts';
import { useOutletContext } from 'react-router-dom';
import { 
  Plus, Folder, RefreshCw, Trash2, AlertCircle, HardDrive, Search, 
  ShieldCheck, Type, AlignLeft, AlignCenter, AlignRight, RotateCcw, Sparkles, Download, Save, Check,
  Layers, Zap, Sliders, Eye, Shield, Music, Volume2, Shuffle, ListMusic, ChevronUp, ChevronDown
} from 'lucide-react';
import { AutoResponsiveLyrics } from '../components/AutoResponsiveLyrics';
import { 
  getLyricsSettings, 
  saveLyricsSettings, 
  fetchServerLyricsSettings,
  resolveLyricsSettings,
  DEFAULT_LYRICS_SETTINGS, 
  LyricsAppearanceSettings, 
  applyTextCase, 
  getFontFamilyClass, 
  getFontFamilyStyle,
  getAlignmentClass,
  LYRICS_FONT_OPTIONS
} from '../utils/lyricsSettings';
import {
  getBackgroundMusicSettings,
  saveBackgroundMusicSettings,
  fetchServerBackgroundMusicSettings,
  BackgroundMusicSettings,
  BackgroundMusicAudioMode,
  DEFAULT_BACKGROUND_MUSIC_SETTINGS,
} from '../utils/backgroundMusicSettings';
import {
  getKaraokeDefaultsSettings,
  saveKaraokeDefaultsSettings,
  fetchServerKaraokeDefaultsSettings,
  KaraokeDefaultsSettings,
  DEFAULT_KARAOKE_DEFAULTS_SETTINGS,
  AudioMode,
  LyricsMode,
} from '../utils/karaokeDefaultsSettings';

function DownloadSourcesSettingsCard() {
  const [settings, setSettings] = useState<DownloadSourcesSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/settings/download-sources', {
        credentials: 'include',
        cache: 'no-store',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || payload.error || 'Unable to load source settings');
      setSettings(payload.settings);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load source settings');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  const save = async () => {
    if (!settings) return;
    setSaving(true);
    setMessage('');
    setError('');
    try {
      const response = await fetch('/api/settings/download-sources', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || payload.error || 'Unable to save source settings');
      setSettings(payload.settings);
      setMessage('Download source preferences saved.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to save source settings');
    } finally {
      setSaving(false);
    }
  };

  const updateProvider = (index: number, patch: Partial<DownloadSourcesSettings['providers'][number]>) => {
    setSettings((current) => current ? ({
      ...current,
      providers: current.providers.map((provider, i) => i === index ? { ...provider, ...patch } : provider),
    }) : current);
  };

  const moveProvider = (index: number, direction: -1 | 1) => {
    setSettings((current) => {
      if (!current) return current;
      const next = [...current.providers];
      const target = index + direction;
      if (target < 0 || target >= next.length) return current;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...current, providers: next };
    });
  };

  const providerNames: Record<string, string> = {
    youtube_music: 'YouTube Music',
    youtube: 'YouTube',
    soundcloud: 'SoundCloud',
    soulseek: 'Soulseek / slskd',
    deemix: 'Deemix',
  };
  const implemented = new Set(['youtube_music', 'youtube']);

  return (
    <section className="space-y-4 rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-black text-white">Download sources</h3>
          <p className="mt-1 text-xs text-zinc-400">Choose active providers, set their priority and configure fallback, timeouts and attempts.</p>
        </div>
        <span className="rounded-full border border-pink-400/20 bg-pink-400/10 px-3 py-1 text-xs font-semibold text-pink-300">Provider preferences</span>
      </div>
      {loading && <p className="text-sm text-zinc-400">Loading source preferences…</p>}
      {error && <p role="alert" className="rounded-xl border border-rose-400/20 bg-rose-400/10 p-3 text-xs text-rose-300">{error}</p>}
      {settings && <>
        <label className="flex items-center justify-between gap-4 rounded-xl border border-white/5 bg-[#08090E] p-4">
          <span><span className="block text-sm font-semibold text-white">Try the next provider if a source fails</span><span className="mt-1 block text-xs text-zinc-500">Continue through enabled, implemented providers in priority order.</span></span>
          <input type="checkbox" checked={settings.fallbackEnabled} onChange={(event) => setSettings({ ...settings, fallbackEnabled: event.target.checked })} className="h-4 w-4 accent-[#EC4899]" />
        </label>
        <div className="space-y-2">
          {settings.providers.map((provider, index) => {
            const ready = implemented.has(provider.id);
            return (
              <div key={provider.id} className="rounded-xl border border-white/10 bg-[#08090E] p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <div className="flex flex-col gap-1">
                      <button type="button" aria-label={`Move ${providerNames[provider.id]} up`} disabled={index === 0 || saving} onClick={() => moveProvider(index, -1)} className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25"><ChevronUp className="h-4 w-4" /></button>
                      <button type="button" aria-label={`Move ${providerNames[provider.id]} down`} disabled={index === settings.providers.length - 1 || saving} onClick={() => moveProvider(index, 1)} className="rounded p-1 text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-25"><ChevronDown className="h-4 w-4" /></button>
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white">{providerNames[provider.id] || provider.id}</p>
                      <p className="mt-0.5 text-xs text-zinc-500">{ready ? 'Available provider' : 'Adapter not implemented yet — kept disabled'}</p>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-zinc-300">
                    <input type="checkbox" checked={provider.enabled && ready} disabled={!ready || saving} onChange={(event) => updateProvider(index, { enabled: event.target.checked })} className="h-4 w-4 accent-[#EC4899]" />
                    Enabled
                  </label>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <label className="space-y-1 text-xs text-zinc-400">Timeout (seconds)
                    <input type="number" min={1} max={120} step={1} value={Math.round(provider.timeoutMs / 1000)} disabled={saving} onChange={(event) => updateProvider(index, { timeoutMs: Math.max(1000, Math.min(120000, Number(event.target.value || 1) * 1000)) })} className="w-full rounded-lg border border-white/10 bg-[#141622] px-3 py-2 text-sm text-white disabled:opacity-50" />
                  </label>
                  <label className="space-y-1 text-xs text-zinc-400">Maximum attempts
                    <select value={provider.maxAttempts} disabled={saving} onChange={(event) => updateProvider(index, { maxAttempts: Number(event.target.value) })} className="w-full rounded-lg border border-white/10 bg-[#141622] px-3 py-2 text-sm text-white disabled:opacity-50">
                      {[1, 2, 3, 4, 5].map((attempt) => <option key={attempt} value={attempt}>{attempt}</option>)}
                    </select>
                  </label>
                </div>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/5 pt-4">
          <div className="min-w-0 flex-1">
            {message && <p role="status" className="text-xs font-semibold text-emerald-300">{message}</p>}
            {!message && !error && <p className="text-xs text-zinc-500">Changes are applied when saved. New providers remain unavailable until their adapters are implemented.</p>}
          </div>
          <button type="button" disabled={saving || loading} onClick={() => void save()} className="inline-flex items-center gap-2 rounded-xl bg-[#EC4899] px-5 py-2.5 text-xs font-bold text-white transition hover:bg-[#DB2777] disabled:opacity-50">
            <Save className="h-4 w-4" />{saving ? 'Saving…' : 'Save source preferences'}
          </button>
        </div>
      </>}
    </section>
  );
}

const LYRIC_FONT_WEIGHTS: Record<string, Array<{ value: string; label: string }>> = {
  ltkaraoke: [
    { value: '300', label: 'Light (300)' },
    { value: '400', label: 'Regular (400)' },
    { value: '500', label: 'Medium (500)' },
    { value: '600', label: 'Semi Bold (600)' },
    { value: '700', label: 'Bold (700)' },
  ],
  dongle: [
    { value: '300', label: 'Light (300)' },
    { value: '400', label: 'Regular (400)' },
    { value: '700', label: 'Bold (700)' },
  ],
  lobster: [{ value: '400', label: 'Regular (400)' }],
  'super-sale': [{ value: '400', label: 'Regular (400)' }],
  custom: [
    { value: '100', label: 'Thin (100)' },
    { value: '300', label: 'Light (300)' },
    { value: '400', label: 'Regular (400)' },
    { value: '500', label: 'Medium (500)' },
    { value: '600', label: 'Semi Bold (600)' },
    { value: '700', label: 'Bold (700)' },
    { value: '800', label: 'Extra Bold (800)' },
    { value: '900', label: 'Black (900)' },
  ],
};


function YouTubeCookiesCard() {
  const [configured, setConfigured] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [healthState, setHealthState] = useState('unknown');
  const [healthMessage, setHealthMessage] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [refreshedAt, setRefreshedAt] = useState<string | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const refresh = async () => {
    const response = await fetch('/api/youtube/cookies', { credentials: 'include' });
    if (!response.ok) throw new Error('Unable to read YouTube cookie status');
    const status = await response.json();
    setConfigured(Boolean(status.configured));
    setUpdatedAt(status.updatedAt ?? null);
    setHealthState(status.health?.state ?? 'unknown');
    setHealthMessage(status.health?.message ?? null);
    setCheckedAt(status.health?.checkedAt ?? null);
    setRefreshedAt(status.health?.refreshedAt ?? null);
  };

  useEffect(() => { void refresh().catch(() => setMessage('Cookie status is unavailable.')); }, []);

  const renewCookies = async () => {
    setBusy(true);
    setMessage('Renewing YouTube session…');
    try {
      const response = await fetch('/api/youtube/cookies/check', { method: 'POST', credentials: 'include' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || payload.message || 'Cookie renewal failed');
      setHealthState(payload.health?.state ?? 'unknown');
      setHealthMessage(payload.health?.message ?? null);
      setCheckedAt(payload.health?.checkedAt ?? null);
      setRefreshedAt(payload.health?.refreshedAt ?? null);
      setMessage('YouTube cookie renewal completed.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Cookie renewal failed.');
    } finally {
      setBusy(false);
    }
  };
  const upload = async () => {
    if (!selectedFile) return;
    setBusy(true);
    setMessage('');
    try {
      const body = new FormData();
      body.append('cookies', selectedFile, selectedFile.name);
      const response = await fetch('/api/youtube/cookies', { method: 'POST', credentials: 'include', body });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || payload.message || 'Cookie upload failed');
      setSelectedFile(null);
      setMessage('YouTube cookies uploaded.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Cookie upload failed.');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm('Remove the stored YouTube cookies? Active downloads may finish with their private copy.')) return;
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('/api/youtube/cookies', { method: 'DELETE', credentials: 'include' });
      if (!response.ok) throw new Error('Cookie removal failed');
      setMessage('Stored YouTube cookies removed.');
      await refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Cookie removal failed.');
    } finally {
      setBusy(false);
    }
  };

  const nextScheduled = checkedAt ? new Date(new Date(checkedAt).getTime() + 15 * 60 * 1000).toLocaleTimeString() : 'In 15 minutes';

  return (
    <section className="space-y-4 rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6">
      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-pink-400/25 bg-pink-400/10 p-2 text-pink-300"><ShieldCheck className="h-5 w-5" /></div>
        <div><h2 className="text-lg font-black text-white">YouTube Cookies</h2><p className="text-xs text-zinc-400">Manage the signed-in YouTube session and automatic scheduled renewal.</p></div>
      </div>
      <div className="grid grid-cols-1 gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3 bg-white/5 rounded-xl p-3 border border-white/5">
        <div><span className="text-zinc-500 block">Status</span><span className={configured ? 'text-emerald-400 font-bold' : 'text-amber-400 font-bold'}>{configured ? 'Cookie file configured' : 'No cookie file uploaded'}</span></div>
        <div><span className="text-zinc-500 block">Session Validation</span><span className="text-zinc-200 capitalize font-medium">{healthState.replace('_', ' ')}</span></div>
        <div><span className="text-zinc-500 block">Last Renewal Attempt</span><span className="text-zinc-300">{checkedAt ? new Date(checkedAt).toLocaleString() : 'Never'}</span></div>
        <div><span className="text-zinc-500 block">Last Successful Renewal</span><span className="text-zinc-300">{refreshedAt ? new Date(refreshedAt).toLocaleString() : 'Never'}</span></div>
        <div><span className="text-zinc-500 block">Next Scheduled Renewal</span><span className="text-zinc-300">{nextScheduled}</span></div>
        <div><span className="text-zinc-500 block">File Updated</span><span className="text-zinc-300">{updatedAt ? new Date(updatedAt).toLocaleString() : 'N/A'}</span></div>
      </div>
      <p className="text-xs leading-relaxed text-zinc-400">Export cookies from a browser where you are signed in to YouTube, using Netscape cookies.txt format. The cookie contents are stored privately and never displayed here. Sessions are automatically rotated and validated every 15 minutes.</p>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input type="file" accept=".txt,text/plain" onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)} className="min-w-0 flex-1 text-xs text-zinc-300 file:mr-3 file:rounded-lg file:border-0 file:bg-white/10 file:px-3 file:py-2 file:text-xs file:font-semibold file:text-white" />
        <button type="button" disabled={!selectedFile || busy} onClick={() => void upload()} className="rounded-xl bg-[#EC4899] px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-[#DB2777] disabled:opacity-40">{busy ? 'Working…' : configured ? 'Replace cookies' : 'Upload cookies'}</button>
        {configured && <button type="button" disabled={busy} onClick={() => void renewCookies()} className="rounded-xl bg-[#EC4899] hover:bg-[#DB2777] px-4 py-2 text-xs font-bold text-[#07130B] disabled:opacity-40">Renew Cookies</button>}
        {configured && <button type="button" disabled={busy} onClick={() => void remove()} className="rounded-xl border border-rose-400/20 px-4 py-2 text-xs font-bold text-rose-300 disabled:opacity-40">Remove</button>}
      </div>
      {healthMessage && <p className="text-xs text-amber-300 bg-amber-400/10 p-2.5 rounded-lg border border-amber-400/20">{healthMessage}</p>}
      {message && <p role="status" className="text-xs text-zinc-300">{message}</p>}
    </section>
  );
}
function YtDlpDiagnosticsCard() {
  const [diagnostics, setDiagnostics] = useState<{ state: string; version: string | null; checkedAt: string | null; error: string | null } | null>(null);
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch('/api/youtube/yt-dlp', { credentials: 'include', cache: 'no-store' });
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.error || 'Unable to read yt-dlp diagnostics');
        if (active) {
          setDiagnostics(payload);
          setMessage('');
        }
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : 'yt-dlp diagnostics unavailable');
      }
    };
    void refresh();
    const interval = window.setInterval(() => { void refresh(); }, 60_000);
    return () => {
      active = false;
      window.clearInterval(interval);
    };
  }, []);

  const available = diagnostics?.state === 'available';
  return (
    <section className="space-y-3 rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6">
      <div className="flex items-center gap-3">
        <div className="rounded-xl border border-pink-400/25 bg-pink-400/10 p-2 text-pink-300"><ShieldCheck className="h-5 w-5" /></div>
        <div><h2 className="text-lg font-black text-white">yt-dlp Runtime</h2><p className="text-xs text-zinc-400">Read-only diagnostics reported by the download worker.</p></div>
      </div>
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-white/5 bg-white/5 p-3 sm:grid-cols-2">
        <div><span className="block text-xs text-zinc-500">Executable status</span><span className={available ? 'font-bold text-emerald-400' : 'font-bold text-amber-400'}>{available ? 'Available' : diagnostics?.state === 'unavailable' ? 'Unavailable' : 'Waiting for worker'}</span></div>
        <div><span className="block text-xs text-zinc-500">Installed version</span><span className="font-medium text-zinc-200">{diagnostics?.version ?? 'Not reported'}</span></div>
        <div className="sm:col-span-2"><span className="block text-xs text-zinc-500">Last checked</span><span className="text-sm text-zinc-300">{diagnostics?.checkedAt ? new Date(diagnostics.checkedAt).toLocaleString() : 'Not checked yet'}</span></div>
      </div>
      {(diagnostics?.error || message) && <p role="status" className="rounded-lg border border-amber-400/20 bg-amber-400/10 p-2.5 text-xs text-amber-300">{diagnostics?.error || message}</p>}
      <p className="text-xs text-zinc-500">This panel does not modify or update the worker binary. Updates remain controlled through checksum-verified worker image releases.</p>
    </section>
  );
}

function SystemDoctorPanel() {
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = async () => {
    setLoading(true);
    setError('');
    try {
      const response = await fetch('/api/health', { credentials: 'include', cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Health check failed (' + response.status + ')');
      setHealth(payload);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to load system health.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);
  const checks = [
    { label: 'Database', value: health?.dependencies?.database },
    { label: 'Redis', value: health?.dependencies?.redis },
    { label: 'Storage', value: health?.dependencies?.storage },
    { label: 'Audio engine', value: health?.dependencies?.audioEngine },
  ];

  return (
    <section className="space-y-5">
      <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#12131D] p-5 sm:flex-row sm:items-center sm:justify-between">
        <div><h3 className="text-base font-bold text-white">System health</h3><p className="mt-1 text-sm text-zinc-400">Live checks from Yimzo's API for its database, Redis, storage and audio engine.</p></div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-50"><RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} /> Refresh checks</button>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-4 text-sm text-rose-300">{error}</p>}
      {loading && !health && <p className="rounded-xl border border-white/10 bg-[#12131D] p-5 text-sm text-zinc-400">Checking Yimzo services…</p>}
      {health && <>
        <div className="grid gap-3 sm:grid-cols-2">
          {checks.map(({ label, value }) => {
            const ok = Boolean(value?.ok);
            return <div key={label} className="rounded-2xl border border-white/10 bg-[#12131D] p-4">
              <div className="flex items-center justify-between gap-3"><span className="text-sm font-semibold text-white">{label}</span><span className={'rounded-full px-2.5 py-1 text-xs font-bold ' + (ok ? 'bg-emerald-400/10 text-emerald-300' : 'bg-rose-400/10 text-rose-300')}>{ok ? 'Healthy' : 'Unavailable'}</span></div>
              {value?.error && <p className="mt-2 break-words text-xs text-rose-300">{value.error}</p>}
              {value?.status && <p className="mt-2 text-xs text-zinc-500">Status: {value.status}</p>}
              {value?.dataDir && <p className="mt-2 break-all font-mono text-xs text-zinc-500">{value.dataDir}</p>}
            </div>;
          })}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-4"><p className="text-xs text-zinc-500">API status</p><p className={'mt-1 text-lg font-bold ' + (health.ok ? 'text-emerald-300' : 'text-rose-300')}>{health.ok ? 'Operational' : 'Degraded'}</p></div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-4"><p className="text-xs text-zinc-500">Pending outbox events</p><p className="mt-1 text-lg font-bold text-white tabular-nums">{health.outbox?.pendingCount ?? '—'}</p></div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-4"><p className="text-xs text-zinc-500">Dead-letter events</p><p className="mt-1 text-lg font-bold text-white tabular-nums">{health.outbox?.deadLetterCount ?? '—'}</p></div>
        </div>
        <p className="text-xs text-zinc-500">Last checked: {health.timestamp ? new Date(health.timestamp).toLocaleString() : 'Unknown'} · Runtime mode: {health.mode ?? 'Unknown'}</p>
      </>}
    </section>
  );
}

function ListeningActivityPanel() {
  const [stats, setStats] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refresh = async () => {
    setLoading(true); setError('');
    try {
      const response = await fetch('/api/stats?limit=12', { credentials: 'include', cache: 'no-store' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error || 'Unable to load listening activity.');
      setStats(payload);
    } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to load listening activity.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void refresh(); }, []);
  const duration = (seconds: number) => {
    const total = Math.max(0, Number(seconds) || 0);
    const hours = Math.floor(total / 3600); const minutes = Math.floor((total % 3600) / 60);
    return hours ? hours + 'h ' + minutes + 'm' : minutes + 'm';
  };
  return <section className="space-y-5">
    <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#12131D] p-5 sm:flex-row sm:items-center sm:justify-between">
      <div><h3 className="text-base font-bold text-white">Listening activity</h3><p className="mt-1 text-sm text-zinc-400">Recent plays and listening totals recorded for your Yimzo account.</p></div>
      <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10 disabled:opacity-50"><RefreshCw className={'h-4 w-4 ' + (loading ? 'animate-spin' : '')} /> Refresh activity</button>
    </div>
    {error && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/10 p-4 text-sm text-rose-300">{error}</p>}
    {loading && !stats && <p className="rounded-xl border border-white/10 bg-[#12131D] p-5 text-sm text-zinc-400">Loading listening activity…</p>}
    {stats && <>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-white/10 bg-[#12131D] p-4"><p className="text-xs text-zinc-500">Total plays</p><p className="mt-1 text-xl font-bold text-white tabular-nums">{stats.totalPlays ?? 0}</p></div>
        <div className="rounded-2xl border border-white/10 bg-[#12131D] p-4"><p className="text-xs text-zinc-500">Listening time</p><p className="mt-1 text-xl font-bold text-white">{duration(stats.totalListeningSeconds)}</p></div>
        <div className="rounded-2xl border border-white/10 bg-[#12131D] p-4"><p className="text-xs text-zinc-500">Unique tracks</p><p className="mt-1 text-xl font-bold text-white tabular-nums">{stats.uniqueTracks ?? 0}</p></div>
      </div>
      <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#12131D]">
        <div className="border-b border-white/10 px-5 py-4"><h4 className="text-sm font-bold text-white">Recently played</h4></div>
        {(stats.recentListens ?? []).length ? <div className="divide-y divide-white/5">{stats.recentListens.map((item: any) => <div key={`${item.id}-${item.kind}-${item.label}`} className="flex items-center justify-between gap-4 px-5 py-3"><div className="min-w-0"><p className="truncate text-sm font-semibold text-white">{item.title}</p><p className="truncate text-xs text-zinc-400">{item.artist}{item.album ? ' · ' + item.album : ''}</p></div><time className="shrink-0 text-right text-xs text-zinc-500">{item.playedAt ? new Date(item.playedAt).toLocaleString() : 'Unknown'}</time></div>)}</div> : <p className="px-5 py-8 text-center text-sm text-zinc-500">No listening activity has been recorded yet.</p>}
      </div>
    </>}
  </section>;
}

function UsersSettingsPanel() {
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    fetch('/api/users', { credentials: 'include', cache: 'no-store' })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.error || 'Unable to read user accounts.');
        if (active) setCount(Array.isArray(payload.users) ? payload.users.length : 0);
      })
      .catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : 'Unable to read user accounts.'); });
    return () => { active = false; };
  }, []);
  return <section className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6">
    <div className="flex items-start gap-3"><div className="rounded-xl border border-[#EC4899]/20 bg-[#EC4899]/10 p-2 text-[#EC4899]"><ShieldCheck className="h-5 w-5" /></div><div className="min-w-0 flex-1"><h3 className="text-base font-bold text-white">User accounts</h3><p className="mt-1 text-sm text-zinc-400">Manage Yimzo accounts, roles, passwords and access from the existing user-management screen.</p></div></div>
    <div className="mt-5 flex flex-col gap-3 rounded-xl border border-white/5 bg-white/[0.03] p-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-xs text-zinc-500">Registered accounts</p><p className="mt-1 text-xl font-bold text-white">{count === null ? (error ? 'Unavailable' : 'Loading…') : count}</p>{error && <p className="mt-1 text-xs text-rose-300">{error}</p>}</div><a href="/users" className="inline-flex items-center justify-center rounded-xl bg-[#EC4899] px-4 py-2.5 text-sm font-bold text-[#07130B] transition hover:bg-[#DB2777]">Open user management</a></div>
  </section>;
}

export default function Settings() {
  const context = useOutletContext<{ user: any }>();
  const user = context?.user;
  const [activeSection, setActiveSection] = useState('general');
  const [settingsSearch, setSettingsSearch] = useState('');
  const [settingsSearchOpen, setSettingsSearchOpen] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(0);
  const [pendingSearchTarget, setPendingSearchTarget] = useState<{ id: string; label: string } | null>(null);
  const settingsSections = [
    { id: 'general', label: 'General', description: 'YouTube session cookies upload renew playback preferences account theme language.' },
    { id: 'sources', label: 'Sources', description: 'Download processing bitrate audio separation instrumental vocal lyrics automatic fetch.' },
    { id: 'files', label: 'Files', description: 'Media library directories folders paths scanning storage files.' },
    { id: 'tags', label: 'Tags', description: 'Lyrics appearance font typography colour color weight alignment layout text.' },
    { id: 'navidrome', label: 'Navidrome', description: 'External Navidrome integration settings and sync.' },
    { id: 'library', label: 'Library', description: 'Library indexing catalogue preferences metadata artists albums songs.' },
    { id: 'users', label: 'Users', description: 'User and account administration roles access permissions.' },
    { id: 'activity', label: 'Activity', description: 'Recent listening history plays statistics tracks.' },
    { id: 'doctor', label: 'Doctor', description: 'System diagnostics health database Redis storage audio engine checks.' },
    { id: 'notifications', label: 'Notifications', description: 'Notification delivery preferences alerts.' },
    { id: 'server', label: 'Server', description: 'Server configuration maintenance runtime.' },
    { id: 'apps', label: 'Apps', description: 'Yimzo karaoke background music startup defaults audio mode lyrics mode.' },
    { id: 'about', label: 'About', description: 'Yimzo version and project information release.' },
  ];
  // UI-only search catalogue: each result points to an existing Yimzo section.
  // Keep this index descriptive; selecting a row never changes a setting or calls an API.
  const settingsSearchEntries = [
    ...settingsSections.map((item) => ({ ...item, kind: 'section', where: 'Settings section' })),
    { id: 'general', label: 'YouTube Cookies', description: 'Signed-in session status, cookie file upload, renewal and removal', kind: 'group', where: 'General' },
    { id: 'sources', label: 'Automatic instrumental separation', description: 'Automatically generate instrumental and vocal audio after downloads', kind: 'row', where: 'Sources' },
    { id: 'sources', label: 'Automatic lyrics fetching', description: 'Fetch synchronized lyrics automatically for downloaded songs', kind: 'row', where: 'Sources' },
    { id: 'sources', label: 'Audio bitrate', description: 'Choose the audio quality and bitrate used for downloads', kind: 'row', where: 'Sources' },
    { id: 'files', label: 'Media libraries', description: 'Library display name, host folder path, scan and remove library', kind: 'group', where: 'Files' },
    { id: 'tags', label: 'Lyrics appearance', description: 'Highlight colour, font family, size, weight and alignment', kind: 'group', where: 'Tags' },
    { id: 'tags', label: 'Live lyrics preview', description: 'Preview highlighted and unhighlighted lyric styles and layout', kind: 'row', where: 'Tags' },
    { id: 'users', label: 'User accounts', description: 'Registered accounts, roles, passwords and access management', kind: 'group', where: 'Users' },
    { id: 'activity', label: 'Listening activity', description: 'Recent plays, listening time and unique tracks', kind: 'group', where: 'Activity' },
    { id: 'doctor', label: 'System health', description: 'Database, Redis, storage and audio engine checks', kind: 'group', where: 'Doctor' },
    { id: 'apps', label: 'Background music', description: 'Playlist, crossfade duration and audio mode', kind: 'group', where: 'Apps' },
    { id: 'apps', label: 'Karaoke startup defaults', description: 'Default audio mode and lyrics mode for new karaoke rooms', kind: 'group', where: 'Apps' },
    { id: 'navidrome', label: 'Navidrome connection', description: 'Integration status, server URL, username and administrator credentials', kind: 'group', where: 'Navidrome' },
    { id: 'navidrome', label: 'Navidrome synchronisation', description: 'Library sync, public playlists, M3U import and idle scanning', kind: 'row', where: 'Navidrome' },
    { id: 'navidrome', label: 'Ratings and playback rules', description: 'Repeat behaviour, skip rated tracks and rating display', kind: 'row', where: 'Navidrome' },
    { id: 'library', label: 'Library cache and covers', description: 'Artwork cache, metadata refresh and cover storage', kind: 'row', where: 'Library' },
    { id: 'library', label: 'Library sharing', description: 'Playlist sharing, per-user libraries and user folders', kind: 'row', where: 'Library' },
    { id: 'library', label: 'Library reconciliation', description: 'Compare indexed files and reconcile catalogue records', kind: 'row', where: 'Library' },
    { id: 'notifications', label: 'Notification delivery', description: 'Global alerts, progress updates, Discord, ntfy, Gotify and webhooks', kind: 'group', where: 'Notifications' },
    { id: 'notifications', label: 'Notification events', description: 'Choose which task, phase and server events send notifications', kind: 'row', where: 'Notifications' },
    { id: 'server', label: 'Network and server port', description: 'Listening port, proxy and Docker network configuration', kind: 'group', where: 'Server' },
    { id: 'server', label: 'Backups and restore', description: 'Backup schedule, saved backups, export and restore options', kind: 'row', where: 'Server' },
    { id: 'about', label: 'Version and updates', description: 'Installed Yimzo version, update status and release information', kind: 'group', where: 'About' },
    { id: 'about', label: 'Project links and diagnostics', description: 'Source repository, documentation and diagnostic information', kind: 'row', where: 'About' },
  ];
  const normalizedSettingsQuery = settingsSearch.trim().toLowerCase();
  const filteredSettingsSections = normalizedSettingsQuery
    ? settingsSearchEntries.filter((item) => `${item.label} ${item.description} ${item.where}`.toLowerCase().includes(normalizedSettingsQuery))
    : settingsSections.map((item) => ({ ...item, kind: 'section', where: 'Settings section' }));

  const selectSettingsSearchResult = (item: { id: string; label: string; kind: string }) => {
    setSettingsSearchOpen(false);
    setSettingsSearch('');
    setActiveSuggestionIndex(0);
    setPendingSearchTarget(item.kind === 'section' ? null : { id: item.id, label: item.label });
    setActiveSection(item.id);
  };

  useEffect(() => {
    if (!pendingSearchTarget || pendingSearchTarget.id !== activeSection) return;
    let cancelled = false;
    let highlighted: HTMLElement | null = null;
    const normalize = (value: string) => value.normalize('NFD').replace(/[\\u0300-\\u036f]/g, '').toLowerCase().replace(/\\s+/g, ' ').trim();
    const startedAt = Date.now();

    const findAndHighlight = () => {
      if (cancelled) return;
      const root = document.querySelector<HTMLElement>(`main[data-settings-section="${pendingSearchTarget.id}"]`);
      if (root) {
        const wanted = normalize(pendingSearchTarget.label);
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node = walker.nextNode();
        while (node) {
          const element = node.parentElement;
          if (element && normalize(node.textContent || '') === wanted && element.getClientRects().length) {
            highlighted = (element.closest('[data-setting-row], section, article') as HTMLElement | null) || element;
            break;
          }
          node = walker.nextNode();
        }
      }
      if (highlighted) {
        highlighted.scrollIntoView({ behavior: 'smooth', block: 'center' });
        highlighted.classList.add('outline', 'outline-2', 'outline-[#EC4899]', 'outline-offset-4');
        window.setTimeout(() => highlighted?.classList.remove('outline', 'outline-2', 'outline-[#EC4899]', 'outline-offset-4'), 1800);
        setPendingSearchTarget(null);
      } else if (Date.now() - startedAt < 3000) {
        window.setTimeout(findAndHighlight, 80);
      } else {
        setPendingSearchTarget(null);
      }
    };

    const timer = window.setTimeout(findAndHighlight, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      highlighted?.classList.remove('outline', 'outline-2', 'outline-[#EC4899]', 'outline-offset-4');
    };
  }, [pendingSearchTarget, activeSection]);

  // Media Libraries State
  const [libraries, setLibraries] = useState<any[]>([]);
  const [librariesLoading, setLibrariesLoading] = useState(false);
  const [librariesError, setLibrariesError] = useState('');
  const [libraryMessage, setLibraryMessage] = useState('');
  const [newLibName, setNewLibName] = useState('');
  const [newLibPath, setNewLibPath] = useState('');
  const [libToRemove, setLibToRemove] = useState<any>(null);
  const [scanningId, setScanningId] = useState<number | null>(null);

  // Lyrics Appearance State
  const [lyricsSettings, setLyricsSettings] = useState<LyricsAppearanceSettings>(getLyricsSettings);
  const [activeTab, setActiveTab] = useState<'highlighted' | 'unhighlighted' | 'layout'>('highlighted');

  // Downloader Settings State
  const [dlSettings, setDlSettings] = useState({
    autoSeparateInstrumental: true,
    autoFetchLyrics: true,
    audioBitrateKbps: 320,
  });
  const [savingDlSettings, setSavingDlSettings] = useState(false);
  const [dlSavedMessage, setDlSavedMessage] = useState('');

  // Background Music Settings State
  const [bgmSettings, setBgmSettings] = useState<BackgroundMusicSettings>(getBackgroundMusicSettings);
  const [savingBgmSettings, setSavingBgmSettings] = useState(false);
  const [bgmSavedMessage, setBgmSavedMessage] = useState('');
  const [playlists, setPlaylists] = useState<Array<{ id: number; name: string; songCount?: number }>>([]);

  // Karaoke Startup Defaults State
  const [karaokeDefaults, setKaraokeDefaults] = useState<KaraokeDefaultsSettings>(getKaraokeDefaultsSettings);
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [defaultsSavedMessage, setDefaultsSavedMessage] = useState('');

  const fetchPlaylists = async () => {
    try {
      const res = await fetch('/api/playlists', { credentials: 'include' });
      if (res.ok) {
        const payload = await res.json();
        const data = Array.isArray(payload?.playlists) ? payload.playlists : [];
        setPlaylists(data);
        // If the currently saved playlistId is no longer in the playlist list, fall back to All Local Music
        const currentBgm = getBackgroundMusicSettings();
        if (currentBgm.playlistId) {
          const exists = data.some((p: any) => String(p.id) === String(currentBgm.playlistId));
          if (!exists) {
            const fallback = { ...currentBgm, playlistId: null };
            setBgmSettings(fallback);
            saveBgm(fallback);
          }
        }
      }
    } catch (e) {
      console.warn('[Settings] Failed to fetch playlists for background music:', e);
    }
  };

  useEffect(() => {
    fetchLibraries();
    fetchDlSettings();
    fetchPlaylists();
    fetchServerLyricsSettings().then((srv) => {
      if (srv) {
        setLyricsSettings(srv);
      }
    });
    fetchServerBackgroundMusicSettings().then((srv) => {
      if (srv) {
        setBgmSettings(srv);
      }
    });
    fetchServerKaraokeDefaultsSettings().then((srv) => {
      if (srv) {
        setKaraokeDefaults(srv);
      }
    });
  }, []);

  const saveKaraokeDefaults = async (newSettings: KaraokeDefaultsSettings) => {
    setKaraokeDefaults(newSettings);
    setSavingDefaults(true);
    setDefaultsSavedMessage('');
    try {
      const saved = await saveKaraokeDefaultsSettings(newSettings);
      setKaraokeDefaults(saved);
      setDefaultsSavedMessage('Karaoke defaults saved!');
      setTimeout(() => setDefaultsSavedMessage(''), 3000);
    } catch (e) {
      console.error('[Settings] Failed to save karaoke defaults:', e);
      setDefaultsSavedMessage('Saved on this device only — server sync failed. Retry to sync.');
      setTimeout(() => setDefaultsSavedMessage(''), 5000);
    } finally {
      setSavingDefaults(false);
    }
  };

  const saveBgm = async (newSettings: BackgroundMusicSettings) => {
    setBgmSettings(newSettings);
    setSavingBgmSettings(true);
    setBgmSavedMessage('');
    try {
      const saved = await saveBackgroundMusicSettings(newSettings);
      setBgmSettings(saved);
      setBgmSavedMessage('Background music settings saved!');
      setTimeout(() => setBgmSavedMessage(''), 3000);
    } catch (e) {
      console.error('Failed to save background music settings:', e);
      // The helper keeps the user's choice locally, but the server copy may be stale.
      setBgmSavedMessage('Saved on this device only — server sync failed. Retry to sync.');
    } finally {
      setSavingBgmSettings(false);
    }
  };

  const fetchDlSettings = async () => {
    try {
      const res = await fetch('/api/settings', { credentials: 'include' });
      if (res.ok && res.headers.get('content-type')?.includes('application/json')) {
        const allSettings = await res.json();
        setDlSettings({
          autoSeparateInstrumental: allSettings.downloader?.autoSeparateInstrumental ?? true,
          autoFetchLyrics: allSettings.downloader?.autoFetchLyrics ?? true,
          audioBitrateKbps: allSettings.downloader?.audioBitrateKbps ?? 320,
        });
      }
    } catch (e) {
      console.error('Failed to fetch downloader settings:', e);
    }
  };

  const saveDlSettings = async (e: FormEvent) => {
    e.preventDefault();
    setSavingDlSettings(true);
    setDlSavedMessage('');
    try {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ downloader: dlSettings }),
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload.error || 'Failed to save downloader settings');
      }
      setDlSavedMessage('Downloader settings saved successfully!');
      setTimeout(() => setDlSavedMessage(''), 3000);
    } catch (err) {
      setDlSavedMessage(err instanceof Error ? err.message : 'Error saving downloader settings.');
    } finally {
      setSavingDlSettings(false);
    }
  };

  const fetchLibraries = async () => {
    setLibrariesLoading(true);
    setLibrariesError('');
    try {
      const res = await fetch('/api/libraries', { credentials: 'include', cache: 'no-store' });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || payload.message || `Unable to load media libraries (HTTP ${res.status}).`);
      setLibraries(Array.isArray(payload?.libraries) ? payload.libraries : []);
    } catch (error) {
      setLibrariesError(error instanceof Error ? error.message : 'Unable to load media libraries.');
    } finally {
      setLibrariesLoading(false);
    }
  };

  const addLibrary = async (e: FormEvent) => {
    e.preventDefault();
    const name = newLibName.trim();
    const path = newLibPath.trim();
    if (!name || !path) return;
    setLibraryMessage('');
    setLibrariesError('');
    try {
      const res = await fetch('/api/libraries', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ name, path }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || payload.message || `Unable to add media library (HTTP ${res.status}).`);
      setNewLibName('');
      setNewLibPath('');
      setLibraryMessage(payload.scan?.queued || payload.scan?.queued === true ? 'Library added and scan queued.' : 'Library added successfully.');
      await fetchLibraries();
    } catch (error) {
      setLibrariesError(error instanceof Error ? error.message : 'Unable to add media library.');
    }
  };

  const removeLibrary = async () => {
    if (!libToRemove) return;
    setLibraryMessage('');
    setLibrariesError('');
    try {
      const res = await fetch(`/api/libraries/${encodeURIComponent(String(libToRemove.id))}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || payload.message || `Unable to remove media library (HTTP ${res.status}).`);
      setLibToRemove(null);
      setLibraryMessage('Media library removed.');
      await fetchLibraries();
    } catch (error) {
      setLibrariesError(error instanceof Error ? error.message : 'Unable to remove media library.');
    }
  };

  const scanLibrary = async (id: number) => {
    setScanningId(id);
    setLibraryMessage('');
    setLibrariesError('');
    try {
      const res = await fetch(`/api/libraries/${encodeURIComponent(String(id))}/scan`, {
        method: 'POST',
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(payload.error || payload.message || `Unable to scan media library (HTTP ${res.status}).`);
      setLibraryMessage(payload.queued ? 'Library scan queued.' : 'Library scan completed.');
      await fetchLibraries();
    } catch (error) {
      setLibrariesError(error instanceof Error ? error.message : 'Unable to scan media library.');
    } finally {
      setScanningId(null);
    }
  };

  // Update & Persist Lyrics Appearance Settings
  const updateSetting = (updater: (prev: LyricsAppearanceSettings) => LyricsAppearanceSettings) => {
    setLyricsSettings((prev) => {
      const canonicalPrev = resolveLyricsSettings(prev);
      const updated = resolveLyricsSettings(updater(canonicalPrev));
      saveLyricsSettings(updated);
      return updated;
    });
  };

  const resetLyricsToDefault = () => {
    setLyricsSettings(DEFAULT_LYRICS_SETTINGS);
    saveLyricsSettings(DEFAULT_LYRICS_SETTINGS);
  };

  if (user?.role !== 'admin') {
    return (
      <div className="p-10 flex flex-col items-center justify-center min-h-[50vh] text-center">
        <Shield className="w-12 h-12 text-rose-500 mb-3" />
        <h2 className="text-xl font-bold text-white mb-1">Access Restricted</h2>
        <p className="text-sm text-zinc-400">Only system administrators can access system and media library settings.</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 pb-12 pt-6 font-sans sm:px-6 md:pt-8 lg:px-10">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div><h1 className="text-3xl font-bold tracking-tight text-white">Settings</h1><p className="text-sm text-zinc-400">Manage your Yimzo experience, audio processing, karaoke and media libraries.</p></div>
        <div className="relative w-full sm:max-w-xs">
          <label htmlFor="settings-search" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Search settings</label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
            <input
              id="settings-search"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={settingsSearchOpen && Boolean(settingsSearch.trim())}
              aria-controls="settings-search-results"
              aria-activedescendant={settingsSearchOpen && filteredSettingsSections.length ? `settings-search-option-${activeSuggestionIndex}` : undefined}
              value={settingsSearch}
              onFocus={() => setSettingsSearchOpen(true)}
              onChange={(event) => { setSettingsSearch(event.target.value); setActiveSuggestionIndex(0); setSettingsSearchOpen(true); }}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setSettingsSearchOpen(false);
                  event.currentTarget.blur();
                } else if (event.key === 'ArrowDown' && filteredSettingsSections.length) {
                  event.preventDefault();
                  setSettingsSearchOpen(true);
                  setActiveSuggestionIndex((index) => (index + 1) % filteredSettingsSections.length);
                } else if (event.key === 'ArrowUp' && filteredSettingsSections.length) {
                  event.preventDefault();
                  setSettingsSearchOpen(true);
                  setActiveSuggestionIndex((index) => (index - 1 + filteredSettingsSections.length) % filteredSettingsSections.length);
                } else if (event.key === 'Enter' && filteredSettingsSections.length) {
                  event.preventDefault();
                  selectSettingsSearchResult(filteredSettingsSections[activeSuggestionIndex] || filteredSettingsSections[0]);
                }
              }}
              placeholder="Search settings…"
              className="w-full rounded-xl border border-white/10 bg-[#12131D] py-2.5 pl-9 pr-9 text-sm text-white placeholder-zinc-500 outline-none transition focus:border-[#EC4899]"
            />
            {settingsSearch && (
              <button type="button" aria-label="Clear settings search" onClick={() => { setSettingsSearch(''); setActiveSuggestionIndex(0); setSettingsSearchOpen(true); document.getElementById('settings-search')?.focus(); }} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 transition hover:text-white">
                <span aria-hidden="true">×</span>
              </button>
            )}
          </div>
          {settingsSearchOpen && settingsSearch.trim() && (
            <div
              id="settings-search-results"
              role="listbox"
              aria-label="Matching settings"
              onMouseDown={(event) => event.preventDefault()}
              className="absolute right-0 top-full z-40 mt-2 max-h-[min(60vh,480px)] w-full overflow-y-auto rounded-xl border border-white/10 bg-[#171821] p-1.5 shadow-2xl sm:w-[420px]"
            >
              {filteredSettingsSections.length ? filteredSettingsSections.map((item, index) => (
                <button
                  id={`settings-search-option-${index}`}
                  key={`${item.id}-${item.kind}-${item.label}`}
                  type="button"
                  role="option"
                  aria-selected={activeSuggestionIndex === index}
                  onMouseEnter={() => setActiveSuggestionIndex(index)}
                  onClick={() => selectSettingsSearchResult(item)}
                  className={`flex w-full flex-col rounded-lg px-3 py-2 text-left transition ${activeSuggestionIndex === index ? 'bg-white/10' : 'hover:bg-white/5'}`}
                >
                  <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-white">
                    <span className="shrink-0 rounded-md border border-white/10 bg-white/5 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-zinc-400">{item.kind}</span>
                    <span className="truncate">{item.label}</span>
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-xs text-zinc-400">{item.description}</span>
                  {item.kind !== 'section' && <span className="text-[11px] text-zinc-500">{item.where}</span>}
                </button>
              )) : (
                <p role="status" className="px-3 py-3 text-xs text-zinc-400">No matching settings.</p>
              )}
            </div>
          )}
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-6 lg:grid-cols-[220px_minmax(0,1fr)] lg:gap-8">
        <nav aria-label="Settings sections" className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 [scrollbar-width:none] lg:sticky lg:top-24 lg:mx-0 lg:flex-col lg:overflow-visible lg:px-0">
          {settingsSections.map((item) => {
            const sectionIcons = {
              general: Sliders,
              sources: Download,
              files: Folder,
              tags: Type,
              navidrome: Music,
              library: Layers,
              users: Shield,
              activity: Volume2,
              doctor: ShieldCheck,
              notifications: AlertCircle,
              server: HardDrive,
              apps: ListMusic,
              about: Sparkles,
            };
            const SectionIcon = sectionIcons[item.id as keyof typeof sectionIcons] || Sliders;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex h-10 shrink-0 items-center gap-2.5 rounded-xl px-3 text-sm whitespace-nowrap transition-colors lg:w-full lg:text-left ${active ? 'bg-white/10 font-semibold text-white' : 'font-medium text-zinc-400 hover:bg-white/5 hover:text-white'}`}
              >
                <SectionIcon className={`h-[17px] w-[17px] shrink-0 ${active ? 'text-[var(--yimzo-accent)]' : 'text-zinc-500'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <main data-settings-section={activeSection} className="flex min-w-0 flex-col gap-8">
          <div className="flex flex-col gap-1"><h2 className="text-xl font-bold text-white">{settingsSections.find((item) => item.id === activeSection)?.label}</h2><p className="text-sm text-zinc-400">{settingsSections.find((item) => item.id === activeSection)?.description}</p></div>
          {activeSection === 'general' && <><YouTubeCookiesCard /><YtDlpDiagnosticsCard /></>}

      {/* ========================================================= */}
      {/* SECTION: LYRICS APPEARANCE SETTINGS                       */}
      {/* ========================================================= */}
      {activeSection === 'tags' && (<section className="space-y-6">
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#EC4899]/15 border border-[#EC4899]/30 text-[#EC4899] rounded-xl">
              <Type className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">Lyrics Appearance</h2>
              <p className="text-xs text-zinc-400">Control font, size, weight, alignment, and spacing for host lyrics</p>
            </div>
          </div>

          <button
            onClick={resetLyricsToDefault}
            className="px-3 py-1.5 bg-white/5 hover:bg-white/10 text-zinc-300 hover:text-white rounded-xl text-xs font-semibold border border-white/10 flex items-center gap-1.5 transition-colors"
            title="Reset to default appearance"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Reset Defaults</span>
          </button>
        </div>

        {/* Live Preview Box */}
        <div className="bg-[#08090E] border border-white/10 rounded-2xl p-6 flex flex-col items-center justify-center min-h-[220px] shadow-2xl relative overflow-hidden">
          <div className="absolute top-3 left-4 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-widest text-[#EC4899]">
            <Sparkles className="w-3 h-3" />
            <span>LIVE PREVIEW</span>
          </div>

          <div className="w-full h-48 flex items-center justify-center mt-4">
            <AutoResponsiveLyrics
              lyrics={[
                { time: 1, text: 'First lyric line' },
                { time: 2, text: 'Second lyric line' },
                {
                  time: 3,
                  text: 'CURRENT ACTIVE LYRIC',
                  words: [
                    { text: 'CURRENT', start: 3.0 },
                    { text: 'ACTIVE', start: 3.5 },
                    { text: 'LYRIC', start: 4.0 }
                  ]
                },
                { time: 4, text: 'Fourth upcoming lyric' },
                { time: 5, text: 'Fifth lyric line' },
                { time: 6, text: 'Sixth lyric line' },
                { time: 7, text: 'Seventh lyric line' },
                { time: 8, text: 'Eighth lyric line' },
                { time: 9, text: 'Ninth lyric line' },
              ]}
              focusIndex={2}
              lyricsSettings={lyricsSettings}
              isHighlighted={true}
              sectionsCount={lyricsSettings.elrcVisibleLines ?? lyricsSettings.visibleLines ?? 2}
              lyricsFormat="elrc"
              applyTextCase={applyTextCase}
              getFontFamilyStyle={getFontFamilyStyle}
              getAlignmentClass={getAlignmentClass}
              isPreview={true}
            />
          </div>
        </div>

        {/* Tab Selection Navigation */}
        <div className="flex items-center gap-2 border-b border-white/10 pb-2 overflow-x-auto">
          <button
            onClick={() => setActiveTab('highlighted')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition-all whitespace-nowrap ${
              activeTab === 'highlighted'
                ? 'bg-[#EC4899] text-white shadow-lg shadow-[#EC4899]/25'
                : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            CURRENT / HIGHLIGHTED
          </button>
          <button
            onClick={() => setActiveTab('unhighlighted')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition-all whitespace-nowrap ${
              activeTab === 'unhighlighted'
                ? 'bg-[#EC4899] text-white shadow-lg shadow-[#EC4899]/25'
                : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            OTHER / UNHIGHLIGHTED
          </button>
          <button
            onClick={() => setActiveTab('layout')}
            className={`px-4 py-2 rounded-xl text-xs font-extrabold uppercase tracking-wider transition-all whitespace-nowrap ${
              activeTab === 'layout'
                ? 'bg-[#EC4899] text-white shadow-lg shadow-[#EC4899]/25'
                : 'bg-white/5 text-zinc-400 hover:text-white hover:bg-white/10'
            }`}
          >
            LAYOUT & ALIGNMENT
          </button>
        </div>

        {/* Controls Body */}
        <div className="bg-[#12131D] border border-white/10 rounded-2xl p-5 md:p-6 shadow-xl">
          {/* TAB 1: CURRENT / HIGHLIGHTED SETTINGS */}
          {activeTab === 'highlighted' && (
            <div className="space-y-6">

                {/* Highlight Color Preset Picker */}
                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                    Highlight Color
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {[
                      { name: 'Neon Pink', hex: '#EC4899' },
                      { name: 'Cyber Cyan', hex: '#00F5D4' },
                      { name: 'Gold Yellow', hex: '#FFD166' },
                      { name: 'Electric Purple', hex: '#A78BFA' },
                      { name: 'Emerald', hex: '#10B981' },
                      { name: 'Pure White', hex: '#FFFFFF' }
                    ].map((col) => (
                      <button
                        key={col.hex}
                        type="button"
                        onClick={() =>
                          updateSetting((prev) => ({
                            ...prev,
                            highlighted: { ...prev.highlighted, color: col.hex }
                          }))
                        }
                        className={`w-7 h-7 rounded-full border-2 transition-transform ${
                          (lyricsSettings.highlighted.color || '#EC4899').toLowerCase() === col.hex.toLowerCase()
                            ? 'border-white scale-110 shadow-lg shadow-white/20'
                            : 'border-transparent hover:scale-105 opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: col.hex }}
                        title={col.name}
                      />
                    ))}
                    <input
                      type="color"
                      value={lyricsSettings.highlighted.color || '#EC4899'}
                      onChange={(e) =>
                        updateSetting((prev) => ({
                          ...prev,
                          highlighted: { ...prev.highlighted, color: e.target.value }
                        }))
                      }
                      className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0"
                      title="Custom Color"
                    />
                  </div>
                </div>


              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Font */}
                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                    Font Family
                  </label>
                  <select
                    value={lyricsSettings.highlighted.font}
                    onChange={(e) => {
                      const val = e.target.value;
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: { ...prev.highlighted, font: val },
                        unhighlighted: { ...prev.unhighlighted, font: val }
                      }));
                    }}
                    className="w-full bg-[#08090E] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#EC4899]"
                  >
                    {LYRICS_FONT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>

                  {lyricsSettings.highlighted.font === 'custom' && (
                    <div className="mt-3 p-3 bg-white/5 border border-white/10 rounded-xl">
                      <div className="flex items-center justify-between mb-2">
                        <span className="text-xs text-zinc-300 font-medium">
                          {lyricsSettings.customFontFileName ? `Loaded: ${lyricsSettings.customFontFileName}` : 'No custom font uploaded'}
                        </span>
                        {lyricsSettings.customFontName && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const filename = lyricsSettings.customFontFileName;
                                const res = filename
                                  ? await fetch(`/api/fonts/${encodeURIComponent(filename)}`, { method: 'DELETE', credentials: 'include' })
                                  : null;
                                if (res && !res.ok) {
                                  throw new Error('Server rejected custom font deletion');
                                }
                              } catch (e) {
                                console.error('Failed to delete custom font:', e);
                                alert('Could not remove the custom font from the server. Your saved font settings were kept.');
                                return;
                              }
                              updateSetting((prev) => ({
                                ...prev,
                                customFontName: null,
                                customFontFileName: null,
                                customFontId: null,
                                customFontUrl: null,
                                customFontMime: null,
                                customFontUpdatedAt: null,
                                highlighted: { ...prev.highlighted, font: 'ltkaraoke' },
                                unhighlighted: { ...prev.unhighlighted, font: 'ltkaraoke' }
                              }));
                            }}
                            className="text-xs text-rose-400 hover:text-rose-300 underline"
                          >
                            Remove Font
                          </button>
                        )}
                      </div>
                      <input
                        type="file"
                        accept=".ttf,.otf,.woff,.woff2"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          try {
                            const formData = new FormData();
                            formData.append('font', file, file.name);
                            const res = await fetch('/api/fonts', {
                              method: 'POST',
                              credentials: 'include',
                              body: formData
                            });
                            
                            if (!res.ok) {
                              const errorData = await res.json().catch(() => ({}));
                              throw new Error(errorData.error || 'Failed to upload custom font to server');
                            }
                            
                            const data = await res.json();
                            if (!data?.font?.filename || !data?.font?.url) {
                              throw new Error('The API did not return the uploaded font details');
                            }
                            updateSetting((prev) => ({
                              ...prev,
                              customFontName: data.font.family,
                              customFontFileName: data.font.filename,
                              customFontId: data.font.filename,
                              customFontUrl: data.font.url,
                              customFontMime: file.type || null,
                              customFontUpdatedAt: Date.now(),
                              highlighted: { ...prev.highlighted, font: 'custom' },
                              unhighlighted: { ...prev.unhighlighted, font: 'custom' }
                            }));
                          } catch (err: any) {
                            console.error('Failed to upload custom font:', err);
                            alert(err.message || 'Failed to upload custom font file. Please ensure it is a valid TTF, OTF, WOFF, or WOFF2 file.');
                          }
                        }}
                        className="block w-full text-xs text-zinc-400 file:mr-4 file:py-2 file:px-4 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-[#EC4899] file:text-white hover:file:bg-[#e03d90] cursor-pointer"
                      />
                    </div>
                  )}
                </div>

                {/* Weight */}
                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                    Font Weight
                  </label>
                  <select
                    value={lyricsSettings.highlighted.weight}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: { ...prev.highlighted, weight: e.target.value }
                      }))
                    }
                    className="w-full bg-[#08090E] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#EC4899]"
                  >
                    {(LYRIC_FONT_WEIGHTS[lyricsSettings.highlighted.font] || LYRIC_FONT_WEIGHTS.ltkaraoke).map((weight) => (
                      <option key={weight.value} value={weight.value}>{weight.label}</option>
                    ))}
                  </select>
                </div>

                {/* Size */}
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                      Font Size
                    </label>
                    <span className="text-xs font-mono text-[#EC4899] font-bold">
                      {lyricsSettings.highlighted.size}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="24"
                    max="80"
                    value={lyricsSettings.highlighted.size}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: { ...prev.highlighted, size: Number(e.target.value) }
                      }))
                    }
                    className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899]"
                  />
                </div>

                {/* Opacity */}
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                      Opacity
                    </label>
                    <span className="text-xs font-mono text-[#EC4899] font-bold">
                      {Math.round((lyricsSettings.highlighted.opacity ?? 1.0) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.2"
                    max="1.0"
                    step="0.05"
                    value={lyricsSettings.highlighted.opacity ?? 1.0}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: { ...prev.highlighted, opacity: Number(e.target.value) }
                      }))
                    }
                    className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899]"
                  />
                </div>

                {/* Text Case */}
                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                    Text Case
                  </label>
                  <select
                    value={lyricsSettings.highlighted.textCase}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: {
                          ...prev.highlighted,
                          textCase: e.target.value as any
                        }
                      }))
                    }
                    className="w-full bg-[#08090E] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#EC4899]"
                  >
                    <option value="original">Original</option>
                    <option value="lowercase">lowercase</option>
                    <option value="uppercase">UPPERCASE</option>
                    <option value="titlecase">Title Case</option>
                  </select>
                </div>

                {/* Letter Spacing */}
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                      Letter Spacing
                    </label>
                    <span className="text-xs font-mono text-[#EC4899] font-bold">
                      {lyricsSettings.highlighted.letterSpacing}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-4"
                    max="12"
                    value={lyricsSettings.highlighted.letterSpacing}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: { ...prev.highlighted, letterSpacing: Number(e.target.value) }
                      }))
                    }
                    className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899]"
                  />
                </div>

                {/* Line Spacing */}
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                      Line Spacing (Height)
                    </label>
                    <span className="text-xs font-mono text-[#EC4899] font-bold">
                      {lyricsSettings.highlighted.lineSpacing}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1.0"
                    max="2.2"
                    step="0.05"
                    value={lyricsSettings.highlighted.lineSpacing}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        highlighted: { ...prev.highlighted, lineSpacing: Number(e.target.value) }
                      }))
                    }
                    className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899]"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: OTHER / UNHIGHLIGHTED SETTINGS */}
          {activeTab === 'unhighlighted' && (
            <div className="space-y-6">
              {/* Unhighlighted Color Banner */}
              <div className="p-4 rounded-xl bg-[#08090E] border border-white/5">
                <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                  Inactive Lyric Color
                </label>
                <div className="flex items-center gap-2 flex-wrap">
                  {[
                    { name: 'Light Zinc', hex: '#d4d4d8' },
                    { name: 'Pure White', hex: '#FFFFFF' },
                    { name: 'Muted Slate', hex: '#94a3b8' },
                    { name: 'Warm Sand', hex: '#fde68a' },
                    { name: 'Muted Violet', hex: '#c4b5fd' }
                  ].map((col) => (
                    <button
                      key={col.hex}
                      type="button"
                      onClick={() =>
                        updateSetting((prev) => ({
                          ...prev,
                          unhighlighted: { ...prev.unhighlighted, color: col.hex }
                        }))
                      }
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        (lyricsSettings.unhighlighted.color || '#d4d4d8').toLowerCase() === col.hex.toLowerCase()
                          ? 'border-white scale-110 shadow-lg shadow-white/20'
                          : 'border-transparent hover:scale-105 opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: col.hex }}
                      title={col.name}
                    />
                  ))}
                  <input
                    type="color"
                    value={lyricsSettings.unhighlighted.color || '#d4d4d8'}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        unhighlighted: { ...prev.unhighlighted, color: e.target.value }
                      }))
                    }
                    className="w-7 h-7 rounded-lg cursor-pointer bg-transparent border-0"
                    title="Custom Color"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* No Font/Weight/Size/Spacing for Unhighlighted - they use highlighted metrics for stability */}
                <div className="col-span-full bg-white/5 border border-white/10 rounded-xl p-4 text-center">
                  <p className="text-xs text-zinc-400">
                    Typography metrics (Font, Size, Weight, Spacing) are shared with the highlighted style to ensure a stable, jump-free layout.
                  </p>
                </div>

                {/* Opacity */}
                <div>
                  <div className="flex justify-between items-center mb-2">
                    <label className="text-xs font-bold text-zinc-300 uppercase tracking-wider">
                      Opacity
                    </label>
                    <span className="text-xs font-mono text-[#EC4899] font-bold">
                      {Math.round((lyricsSettings.unhighlighted.opacity ?? 0.8) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.10"
                    max="1.0"
                    step="0.05"
                    value={lyricsSettings.unhighlighted.opacity ?? 0.45}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        unhighlighted: { ...prev.unhighlighted, opacity: Number(e.target.value) }
                      }))
                    }
                    className="w-full h-2 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899]"
                  />
                </div>

                {/* Text Case */}
                <div>
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-2">
                    Text Case
                  </label>
                  <select
                    value={lyricsSettings.unhighlighted.textCase}
                    onChange={(e) =>
                      updateSetting((prev) => ({
                        ...prev,
                        unhighlighted: {
                          ...prev.unhighlighted,
                          textCase: e.target.value as any
                        }
                      }))
                    }
                    className="w-full bg-[#08090E] border border-white/10 rounded-xl px-3.5 py-2.5 text-sm text-white focus:outline-none focus:border-[#EC4899]"
                  >
                    <option value="original">Original</option>
                    <option value="lowercase">lowercase</option>
                    <option value="uppercase">UPPERCASE</option>
                    <option value="titlecase">Title Case</option>
                  </select>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: LAYOUT & TEXT ALIGNMENT SETTINGS */}
          {activeTab === 'layout' && (
            <div className="space-y-8">
              {/* Text Alignment */}
              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-3">
                  Text Alignment
                </label>
                <div className="grid grid-cols-3 gap-3 max-w-md">
                  <button
                    type="button"
                    onClick={() =>
                      updateSetting((prev) => ({ ...prev, alignment: 'left' }))
                    }
                    className={`py-3.5 px-4 rounded-2xl border font-bold text-xs flex flex-col items-center gap-2 transition-all ${
                      lyricsSettings.alignment === 'left'
                        ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                        : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <AlignLeft className="w-5 h-5" />
                    <span>Left</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateSetting((prev) => ({ ...prev, alignment: 'center' }))
                    }
                    className={`py-3.5 px-4 rounded-2xl border font-bold text-xs flex flex-col items-center gap-2 transition-all ${
                      lyricsSettings.alignment === 'center'
                        ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                        : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <AlignCenter className="w-5 h-5" />
                    <span>Centre</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateSetting((prev) => ({ ...prev, alignment: 'right' }))
                    }
                    className={`py-3.5 px-4 rounded-2xl border font-bold text-xs flex flex-col items-center gap-2 transition-all ${
                      lyricsSettings.alignment === 'right'
                        ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                        : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <AlignRight className="w-5 h-5" />
                    <span>Right</span>
                  </button>
                </div>
                <p className="text-xs text-zinc-500 mt-2">
                  Controls horizontal alignment of lyric text.
                </p>
              </div>

              {/* Vertical Alignment */}
              <div>
                <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-3">
                  Vertical Position (In Section)
                </label>
                <div className="grid grid-cols-3 gap-3 max-w-md">
                  <button
                    type="button"
                    onClick={() =>
                      updateSetting((prev) => ({ ...prev, verticalAlignment: 'top' }))
                    }
                    className={`py-3.5 px-4 rounded-2xl border font-bold text-xs flex flex-col items-center gap-2 transition-all ${
                      lyricsSettings.verticalAlignment === 'top'
                        ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                        : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <ChevronUp className="w-5 h-5" />
                    <span>Top</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateSetting((prev) => ({ ...prev, verticalAlignment: 'center' }))
                    }
                    className={`py-3.5 px-4 rounded-2xl border font-bold text-xs flex flex-col items-center gap-2 transition-all ${
                      lyricsSettings.verticalAlignment === 'center'
                        ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                        : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <div className="w-5 h-5 flex flex-col items-center justify-center gap-0.5">
                      <div className="w-4 h-0.5 bg-current rounded-full" />
                      <div className="w-2 h-0.5 bg-current rounded-full" />
                      <div className="w-4 h-0.5 bg-current rounded-full" />
                    </div>
                    <span>Centre</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      updateSetting((prev) => ({ ...prev, verticalAlignment: 'bottom' }))
                    }
                    className={`py-3.5 px-4 rounded-2xl border font-bold text-xs flex flex-col items-center gap-2 transition-all ${
                      lyricsSettings.verticalAlignment === 'bottom'
                        ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                        : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                    }`}
                  >
                    <ChevronDown className="w-5 h-5" />
                    <span>Bottom</span>
                  </button>
                </div>
                <p className="text-xs text-zinc-500 mt-2">
                  Controls where each lyric line sits vertically within its fixed-position section.
                </p>
              </div>

              {/* Independent LRC / eLRC section counts */}
              {([
                { key: 'lrcVisibleLines' as const, label: 'LRC Number of Sections' },
                { key: 'elrcVisibleLines' as const, label: 'eLRC Number of Sections' },
              ]).map((sectionSetting) => (
                <div key={sectionSetting.key} className="pt-4 border-t border-white/5">
                  <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider mb-3">
                    {sectionSetting.label}
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 max-w-4xl">
                    {[
                      { count: 1, label: '1 Section', desc: '1 → 2 → 3' },
                      { count: 2, label: '2 Sections', desc: '1 → 3 → 5 / 2 → 4 → 6' },
                      { count: 3, label: '3 Sections', desc: '1 → 4 → 7 / 2 → 5 → 8 / 3 → 6 → 9' },
                      { count: 4, label: '4 Sections', desc: '1 → 5 → 9 / 2 → 6 → 10…' },
                      { count: 5, label: '5 Sections', desc: '1 → 6 → 11 / 2 → 7 → 12…' }
                    ].map((item) => (
                      <button
                        key={item.count}
                        type="button"
                        onClick={() =>
                          updateSetting((prev) => sectionSetting.key === 'lrcVisibleLines'
                            ? { ...prev, lrcVisibleLines: item.count }
                            : { ...prev, elrcVisibleLines: item.count })
                        }
                        className={`py-3 px-3 rounded-2xl border font-bold text-xs flex flex-col items-center gap-1 transition-all ${
                          (lyricsSettings[sectionSetting.key] ?? lyricsSettings.visibleLines ?? 2) === item.count
                            ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                            : 'bg-[#08090E] text-zinc-400 border-white/10 hover:text-white hover:border-white/20'
                        }`}
                      >
                        <span className="text-sm font-black">{item.label}</span>
                        <span className="text-[10px] font-normal opacity-80">{item.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
              <p className="text-xs text-zinc-500 mt-2">
                LRC and eLRC have independent section counts. Each section shows one line at a time and keeps it until its next turn.
              </p>



            </div>
          )}
        </div>
      </section>)}

      {/* ========================================================= */}
      {/* SECTION: DOWNLOAD MUSIC CONFIGURATION                     */}
      {/* ========================================================= */}
      {activeSection === 'sources' && (<section className="space-y-6 pt-6 border-t border-white/10">
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#EC4899]/15 border border-[#EC4899]/30 text-[#EC4899] rounded-xl">
              <Download className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">Download & Processing</h2>
              <p className="text-xs text-zinc-400">Configure automatic instrumental separation, lyrics retrieval and audio processing quality</p>
            </div>
          </div>
        </div>

        <form onSubmit={saveDlSettings} className="bg-[#141622] border border-white/10 rounded-2xl p-6 space-y-5">
          <label className="flex items-center justify-between gap-4 p-4 bg-[#08090E] border border-white/5 rounded-xl cursor-pointer">
            <div>
              <span className="text-sm font-bold text-white block">Automatically create instrumental versions</span>
              <span className="text-xs text-zinc-400">Queue vocal separation after a track is downloaded and indexed.</span>
            </div>
            <input
              type="checkbox"
              checked={dlSettings.autoSeparateInstrumental}
              onChange={(e) => setDlSettings({ ...dlSettings, autoSeparateInstrumental: e.target.checked })}
              className="w-4 h-4 rounded text-[#EC4899] focus:ring-[#EC4899] accent-[#EC4899]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 p-4 bg-[#08090E] border border-white/5 rounded-xl cursor-pointer">
            <div>
              <span className="text-sm font-bold text-white block">Automatically fetch synchronized lyrics</span>
              <span className="text-xs text-zinc-400">Look up LRC lyrics during the download and processing workflow.</span>
            </div>
            <input
              type="checkbox"
              checked={dlSettings.autoFetchLyrics}
              onChange={(e) => setDlSettings({ ...dlSettings, autoFetchLyrics: e.target.checked })}
              className="w-4 h-4 rounded text-[#EC4899] focus:ring-[#EC4899] accent-[#EC4899]"
            />
          </label>

          <div className="space-y-2">
            <label className="block text-xs font-bold text-zinc-300 uppercase tracking-wider">Audio processing bitrate</label>
            <select
              value={dlSettings.audioBitrateKbps}
              onChange={(e) => setDlSettings({ ...dlSettings, audioBitrateKbps: Number(e.target.value) })}
              className="w-full md:max-w-sm bg-[#08090E] border border-white/10 rounded-xl px-4 py-3 text-xs text-white focus:outline-none focus:border-[#EC4899] font-mono"
            >
              <option value={320}>320 kbps</option>
              <option value={256}>256 kbps</option>
              <option value={192}>192 kbps</option>
              <option value={128}>128 kbps</option>
            </select>
            <p className="text-[11px] text-zinc-500">GPU separation concurrency is controlled by the worker, not by this setting.</p>
          </div>

          <div className="flex items-center justify-between pt-2">
            {dlSavedMessage && (
              <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>{dlSavedMessage}</span>
              </span>
            )}
            <button
              type="submit"
              disabled={savingDlSettings}
              className="ml-auto px-6 py-2.5 bg-[#EC4899] hover:bg-[#DB2777] text-white font-bold text-xs rounded-xl shadow-lg shadow-[#EC4899]/20 flex items-center gap-2 transition-all"
            >
              <Save className="w-4 h-4" />
              <span>{savingDlSettings ? 'Saving...' : 'Save Processing Settings'}</span>
            </button>
          </div>
        </form>
        <DownloadSourcesSettingsCard />
      </section>)}

      {/* ========================================================= */}
      {/* SECTION: BACKGROUND MUSIC                                 */}
      {/* ========================================================= */}
      {activeSection === 'apps' && (<section className="space-y-6 pt-6 border-t border-white/10" id="section-background-music">
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#EC4899]/15 border border-[#EC4899]/30 text-[#EC4899] rounded-xl">
              <Music className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">Background Music</h2>
              <p className="text-xs text-zinc-400">Configure ambient music playback from your local library when the karaoke room queue is empty</p>
            </div>
          </div>
        </div>

        <div className="bg-[#141622] border border-white/10 rounded-2xl p-6 space-y-6">
          <div className="space-y-4">
            {/* Enable Toggle */}
            <div className="flex items-center justify-between p-4 bg-[#08090E] border border-white/5 rounded-xl">
              <div>
                <span className="text-sm font-bold text-white block">Enable Background Music</span>
                <span className="text-xs text-zinc-400">
                  Automatically play ambient songs from your local music library when no karaoke tracks are queued or playing.
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-4">
                <input
                  type="checkbox"
                  checked={bgmSettings.enabled}
                  onChange={(e) => saveBgm({ ...bgmSettings, enabled: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#EC4899]"></div>
              </label>
            </div>

            {/* Music Source (Playlist Selection Dropdown) */}
            <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <ListMusic className="w-4 h-4 text-[#EC4899]" />
                  <div>
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider block">Music Source</span>
                    <span className="text-xs text-zinc-400">
                      Choose which playlist supplies background music, or play all local tracks.
                    </span>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-zinc-400 bg-white/5 px-2.5 py-1 rounded-lg">
                  {bgmSettings.playlistId ? 'Playlist' : 'All Local Music'}
                </span>
              </div>
              <select
                aria-label="Background Music Source Playlist"
                value={bgmSettings.playlistId || ''}
                onChange={(e) => {
                  const val = e.target.value === '' ? null : e.target.value;
                  const updated = { ...bgmSettings, playlistId: val };
                  setBgmSettings(updated);
                  saveBgm(updated);
                }}
                className="w-full bg-[#141622] text-white text-xs font-medium border border-white/10 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#EC4899] cursor-pointer"
              >
                <option value="">All Local Music</option>
                {playlists.map((pl) => (
                  <option key={pl.id} value={String(pl.id)}>
                    {pl.name} ({pl.songCount || 0} {pl.songCount === 1 ? 'song' : 'songs'})
                  </option>
                ))}
              </select>
            </div>

            {/* Background Music Audio Mode */}
            <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-3" id="bgm-audio-mode-setting">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Music className="w-4 h-4 text-[#EC4899]" />
                  <div>
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider block">Background Music Audio Mode</span>
                    <span className="text-xs text-zinc-400">
                      Choose whether ambient music plays original vocal tracks or instrumental backing tracks.
                    </span>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-zinc-400 bg-white/5 px-2.5 py-1 rounded-lg">
                  {bgmSettings.audioMode === 'instrumental'
                    ? 'Instrumental Only'
                    : 'Original Only'}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  data-testid="bgm-audio-mode-instrumental-btn"
                  onClick={() => {
                    const updated = { ...bgmSettings, audioMode: 'instrumental' as BackgroundMusicAudioMode };
                    setBgmSettings(updated);
                    saveBgm(updated);
                  }}
                  className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                    bgmSettings.audioMode === 'instrumental'
                      ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                      : 'bg-[#141622] text-zinc-400 border-white/10 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Music className="w-3.5 h-3.5" />
                  <span>Instrumental Only</span>
                </button>
                <button
                  type="button"
                  data-testid="bgm-audio-mode-original-btn"
                  onClick={() => {
                    const updated = { ...bgmSettings, audioMode: 'original' as BackgroundMusicAudioMode };
                    setBgmSettings(updated);
                    saveBgm(updated);
                  }}
                  className={`px-3 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                    bgmSettings.audioMode === 'original'
                      ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                      : 'bg-[#141622] text-zinc-400 border-white/10 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Music className="w-3.5 h-3.5" />
                  <span>Original Only</span>
                </button>
              </div>

              <select
                id="bgm-audio-mode-select"
                aria-label="Background Music Audio Mode"
                value={bgmSettings.audioMode}
                onChange={(e) => {
                  const val = e.target.value as BackgroundMusicAudioMode;
                  const updated = { ...bgmSettings, audioMode: val };
                  setBgmSettings(updated);
                  saveBgm(updated);
                }}
                className="w-full bg-[#141622] text-white text-xs font-medium border border-white/10 rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-[#EC4899] cursor-pointer"
              >
                <option value="instrumental">Instrumental Only</option>
                <option value="original">Original Only</option>
              </select>
            </div>

            {/* Playback Mode (Shuffled) */}
            <div className="space-y-4">
              {/* Shuffle Mode */}
              <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Shuffle className="w-4 h-4 text-[#EC4899]" />
                  <div>
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider block">Playback Mode</span>
                    <span className="text-xs text-zinc-400">Continuous shuffle without repeats until all eligible library tracks have played</span>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-zinc-500 bg-white/5 px-2.5 py-1 rounded-lg">Continuous Shuffle</span>
              </div>

              {/* Background Volume Slider */}
              <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-[#EC4899]" />
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Background Music Volume</span>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#EC4899]">{bgmSettings.volume}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  step="1"
                  value={bgmSettings.volume}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    setBgmSettings(prev => ({ ...prev, volume: val }));
                  }}
                  onMouseUp={(e) => {
                    const val = parseInt((e.target as HTMLInputElement).value, 10);
                    saveBgm({ ...bgmSettings, volume: val });
                  }}
                  onTouchEnd={(e) => {
                    const val = parseInt((e.target as HTMLInputElement).value, 10);
                    saveBgm({ ...bgmSettings, volume: val });
                  }}
                  className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899] focus:outline-none focus:ring-2 focus:ring-[#EC4899]"
                />
                <p className="text-[11px] text-zinc-500">
                  Independent volume control for ambient background music. Does not affect host karaoke volume. Default is 25%.
                </p>
              </div>

              {/* Crossfade Settings */}
              <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <Shuffle className="w-4 h-4 text-[#EC4899]" />
                    <div>
                      <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider block">Enable Crossfade</span>
                      <span className="text-xs text-zinc-400">Smoothly transition between ambient tracks.</span>
                    </div>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer shrink-0 ml-4">
                    <input
                      type="checkbox"
                      checked={bgmSettings.crossfadeEnabled}
                      onChange={(e) => {
                        const updated = { ...bgmSettings, crossfadeEnabled: e.target.checked };
                        setBgmSettings(updated);
                        saveBgm(updated);
                      }}
                      className="sr-only peer"
                    />
                    <div className="w-11 h-6 bg-zinc-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#EC4899]"></div>
                  </label>
                </div>
                {bgmSettings.crossfadeEnabled && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Duration: {bgmSettings.crossfadeDuration}s</span>
                    </div>
                    <input
                      type="range"
                      min="2"
                      max="12"
                      step="1"
                      value={bgmSettings.crossfadeDuration}
                      onChange={(e) => {
                        const val = parseInt(e.target.value, 10);
                        setBgmSettings(prev => ({ ...prev, crossfadeDuration: val }));
                      }}
                      onMouseUp={(e) => {
                        const val = parseInt((e.target as HTMLInputElement).value, 10);
                        saveBgm({ ...bgmSettings, crossfadeDuration: val });
                      }}
                      onTouchEnd={(e) => {
                        const val = parseInt((e.target as HTMLInputElement).value, 10);
                        saveBgm({ ...bgmSettings, crossfadeDuration: val });
                      }}
                      className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-[#EC4899] focus:outline-none focus:ring-2 focus:ring-[#EC4899]"
                    />
                  </div>
                )}
              </div>

              {/* Background Music Audio Mode */}
              <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Music className="w-4 h-4 text-[#EC4899]" />
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider">Audio Mode</span>
                  </div>
                </div>
                <select
                  value={bgmSettings.audioMode}
                  onChange={(e) => {
                    setBgmSettings({ ...bgmSettings, audioMode: e.target.value as BackgroundMusicAudioMode });
                  }}
                  className="w-full bg-[#1A1C24] text-white text-xs p-2 rounded-lg border border-white/10 focus:outline-none focus:ring-2 focus:ring-[#EC4899]"
                >
                  <option value="instrumental">Instrumental Only</option>
                  <option value="original">Original Only</option>
                </select>
                <p className="text-[11px] text-zinc-500">
                  Choose which audio variants to play for background music.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between pt-2">
              {bgmSavedMessage && (
                <span className={`text-xs font-bold flex items-center gap-1.5 ${bgmSavedMessage.startsWith('Saved on this device only') ? 'text-amber-300' : 'text-emerald-400'}`}>
                  {!bgmSavedMessage.startsWith('Saved on this device only') && <Check className="w-4 h-4" />}
                  <span>{bgmSavedMessage}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => saveBgm(bgmSettings)}
                disabled={savingBgmSettings}
                className="ml-auto px-6 py-2.5 bg-[#EC4899] hover:bg-[#DB2777] text-white font-bold text-xs rounded-xl shadow-lg shadow-[#EC4899]/20 flex items-center gap-2 transition-all disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{savingBgmSettings ? 'Saving...' : 'Save Background Music Settings'}</span>
              </button>
            </div>
          </div>
        </div>
      </section>)}

      {/* ========================================================= */}
      {/* SECTION: KARAOKE STARTUP DEFAULTS                         */}
      {/* ========================================================= */}
      {activeSection === 'apps' && (<section className="space-y-6 pt-6 border-t border-white/10" id="section-karaoke-defaults">
        <div className="flex items-center justify-between border-b border-white/5 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-[#EC4899]/15 border border-[#EC4899]/30 text-[#EC4899] rounded-xl">
              <Zap className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-lg font-black text-white">Karaoke Defaults</h2>
              <p className="text-xs text-zinc-400">Configure startup audio and lyrics preferences when a new karaoke room starts</p>
            </div>
          </div>
        </div>

        <div className="bg-[#141622] border border-white/10 rounded-2xl p-6 space-y-6">
          <div className="space-y-4">
            {/* Default Audio Mode */}
            <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Music className="w-4 h-4 text-[#EC4899]" />
                  <div>
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider block">Default Audio Mode</span>
                    <span className="text-xs text-zinc-400">
                      Choose whether new karaoke rooms begin with Instrumental backing track or Original vocal track.
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-zinc-400 bg-white/5 px-2.5 py-1 rounded-lg capitalize">
                    {karaokeDefaults.audioMode === 'instrumental' ? 'Instrumental (Default)' : 'Original'}
                  </span>
                </div>
              </div>
              
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  data-testid="audio-mode-instrumental-btn"
                  onClick={() => {
                    const updated = { ...karaokeDefaults, audioMode: 'instrumental' as AudioMode };
                    setKaraokeDefaults(updated);
                    saveKaraokeDefaults(updated);
                  }}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                    karaokeDefaults.audioMode === 'instrumental'
                      ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                      : 'bg-[#141622] text-zinc-400 border-white/10 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Music className="w-3.5 h-3.5" />
                  <span>Instrumental (Default)</span>
                </button>
                <button
                  type="button"
                  data-testid="audio-mode-original-btn"
                  onClick={() => {
                    const updated = { ...karaokeDefaults, audioMode: 'original' as AudioMode };
                    setKaraokeDefaults(updated);
                    saveKaraokeDefaults(updated);
                  }}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                    karaokeDefaults.audioMode === 'original'
                      ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                      : 'bg-[#141622] text-zinc-400 border-white/10 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Music className="w-3.5 h-3.5" />
                  <span>Original</span>
                </button>
              </div>

            </div>

            {/* Default Lyrics Mode */}
            <div className="p-4 bg-[#08090E] border border-white/5 rounded-xl space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <Sliders className="w-4 h-4 text-[#EC4899]" />
                  <div>
                    <span className="text-xs font-bold text-zinc-300 uppercase tracking-wider block">Default Lyrics Mode</span>
                    <span className="text-xs text-zinc-400">
                      Choose whether synchronized word-by-word enhanced LRC (eLRC) or line-by-line LRC is active by default.
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-zinc-400 bg-white/5 px-2.5 py-1 rounded-lg uppercase">
                    {karaokeDefaults.lyricsMode === 'elrc' ? 'eLRC (Default)' : 'LRC'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  data-testid="lyrics-mode-elrc-btn"
                  onClick={() => {
                    const updated = { ...karaokeDefaults, lyricsMode: 'elrc' as LyricsMode };
                    setKaraokeDefaults(updated);
                    saveKaraokeDefaults(updated);
                  }}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                    karaokeDefaults.lyricsMode === 'elrc'
                      ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                      : 'bg-[#141622] text-zinc-400 border-white/10 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5 text-[#EC4899]" />
                  <span>eLRC (Default)</span>
                </button>
                <button
                  type="button"
                  data-testid="lyrics-mode-lrc-btn"
                  onClick={() => {
                    const updated = { ...karaokeDefaults, lyricsMode: 'lrc' as LyricsMode };
                    setKaraokeDefaults(updated);
                    saveKaraokeDefaults(updated);
                  }}
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all border flex items-center justify-center gap-2 cursor-pointer ${
                    karaokeDefaults.lyricsMode === 'lrc'
                      ? 'bg-[#EC4899] text-white border-[#EC4899] shadow-lg shadow-[#EC4899]/25'
                      : 'bg-[#141622] text-zinc-400 border-white/10 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5 text-[#EC4899]" />
                  <span>LRC</span>
                </button>
              </div>

            </div>
          </div>

          <div className="flex items-center justify-between pt-2">
            {defaultsSavedMessage && (
              <span className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                <Check className="w-4 h-4" />
                <span>{defaultsSavedMessage}</span>
              </span>
            )}
            <button
              type="button"
              onClick={() => saveKaraokeDefaults(karaokeDefaults)}
              disabled={savingDefaults}
              className="ml-auto px-6 py-2.5 bg-[#EC4899] hover:bg-[#DB2777] text-white font-bold text-xs rounded-xl shadow-lg shadow-[#EC4899]/20 flex items-center gap-2 transition-all disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              <span>{savingDefaults ? 'Saving...' : 'Save Karaoke Defaults'}</span>
            </button>
          </div>
        </div>
      </section>)}

      {/* ========================================================= */}
      {/* SECTION: SYSTEM ADMINISTRATION (ADMINISTRATORS ONLY)      */}
      {/* ========================================================= */}
      {user?.role === 'admin' && activeSection === 'files' && (
        <section className="space-y-4 pt-6 border-t border-white/10">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#EC4899]" />
            <h2 className="text-sm font-bold text-[#EC4899] uppercase tracking-wider">
              System Administration
            </h2>
          </div>

          <div className="flex items-center gap-2 border-b border-white/5 pb-3">
            <HardDrive className="w-5 h-5 text-[#EC4899]" />
            <h3 className="text-lg font-bold text-white">Media Library Directories</h3>
          </div>
          
          {librariesError && <p role="alert" className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-300">{librariesError}</p>}
          {libraryMessage && <p role="status" className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300">{libraryMessage}</p>}
          {librariesLoading && <p role="status" className="text-xs text-zinc-500">Refreshing media libraries…</p>}
          <div className="bg-[#141622] border border-white/5 rounded-2xl overflow-hidden shadow-xl">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#0E0F17] text-zinc-400 border-b border-white/5 text-xs font-semibold uppercase tracking-wider">
                <tr>
                  <th className="px-5 py-3.5">Name</th>
                  <th className="px-5 py-3.5">Server Directory Path</th>
                  <th className="px-5 py-3.5">Last Scanned</th>
                  <th className="px-5 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {libraries.map(lib => (
                  <tr key={lib.id} className="hover:bg-[#1A1C2C]/60 transition-colors">
                    <td className="px-5 py-3.5 font-medium text-white flex items-center gap-2.5">
                      <Folder className="w-4 h-4 text-[#EC4899]" />
                      <span>{lib.name}</span>
                    </td>
                    <td className="px-5 py-3.5 text-zinc-400 font-mono text-xs">{lib.path}</td>
                    <td className="px-5 py-3.5 text-zinc-400 text-xs">
                      {lib.lastScan ? new Date(lib.lastScan).toLocaleString() : 'Never'}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex justify-end gap-2">
                        <button 
                          onClick={() => scanLibrary(lib.id)}
                          disabled={scanningId === lib.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1C1E2D] hover:bg-[#25283C] text-white rounded-lg text-xs font-medium border border-white/5 transition-colors disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${scanningId === lib.id ? 'animate-spin text-[#EC4899]' : ''}`} />
                          <span>{scanningId === lib.id ? 'Scanning' : 'Scan'}</span>
                        </button>
                        <button 
                          onClick={() => setLibToRemove(lib)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-red-950/30 hover:bg-red-900/50 text-red-400 rounded-lg text-xs font-medium border border-red-500/20 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remove</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!librariesLoading && libraries.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-zinc-500 text-sm">
                      {librariesError ? 'Media libraries could not be loaded.' : 'No media libraries configured. Add a directory path below.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Add Library Card */}
          <form onSubmit={addLibrary} className="bg-[#141622] p-5 rounded-2xl border border-white/5 flex flex-col md:flex-row items-end gap-4 shadow-xl">
            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">Library Display Name</label>
              <input 
                value={newLibName} onChange={e => setNewLibName(e.target.value)}
                placeholder="e.g. Main Karaoke Collection"
                className="w-full px-3.5 py-2.5 bg-[#0A0B10] border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:outline-none focus:border-[#EC4899] focus:ring-1 focus:ring-[#EC4899] text-sm"
                required
              />
            </div>
            <div className="flex-1 w-full">
              <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">Folder Path on Host</label>
              <input 
                value={newLibPath} onChange={e => setNewLibPath(e.target.value)}
                placeholder="e.g. /media"
                className="w-full px-3.5 py-2.5 bg-[#0A0B10] border border-white/10 rounded-xl text-white placeholder-zinc-600 font-mono text-sm focus:outline-none focus:border-[#EC4899] focus:ring-1 focus:ring-[#EC4899]"
                required
              />
            </div>
            <button 
              type="submit" 
              className="w-full md:w-auto px-5 py-2.5 bg-[#EC4899] hover:bg-[#DB2777] text-white text-sm font-semibold rounded-xl transition-all shadow-lg shadow-[#EC4899]/25 flex items-center justify-center gap-2 h-[42px] shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>Add Library</span>
            </button>
          </form>
        </section>
      )}

      {activeSection === 'doctor' && <SystemDoctorPanel />}
      {activeSection === 'activity' && <ListeningActivityPanel />}
      {activeSection === 'users' && <UsersSettingsPanel />}
      {activeSection === 'navidrome' && (
        <section className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3"><div className="rounded-xl border border-pink-400/25 bg-pink-400/10 p-2.5 text-pink-300"><Music className="h-5 w-5" /></div><div><h3 className="font-bold text-white">Navidrome integration</h3><p className="text-xs text-zinc-400">Connect an external Navidrome music server.</p></div></div>
              <span className="rounded-full border border-amber-400/20 bg-amber-400/10 px-3 py-1 text-xs font-semibold text-amber-300">Not connected</span>
            </div>
            <div className="mb-5 rounded-xl border border-dashed border-pink-400/25 bg-pink-400/5 px-4 py-3 text-sm text-zinc-300"><strong className="text-pink-300">UI preview only.</strong> Navidrome integration is not implemented in Yimzo. These controls are intentionally disabled and do not store credentials or contact another server.</div>
            <div className="grid gap-4 md:grid-cols-2">
              <label className="space-y-1.5 text-xs font-semibold text-zinc-300">Server URL<input disabled placeholder="https://music.example.com" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3.5 py-3 text-sm text-zinc-500 disabled:opacity-70" /></label>
              <label className="space-y-1.5 text-xs font-semibold text-zinc-300">Username<input disabled placeholder="Navidrome username" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3.5 py-3 text-sm text-zinc-500 disabled:opacity-70" /></label>
              <label className="space-y-1.5 text-xs font-semibold text-zinc-300">Password<input disabled type="password" placeholder="Administrator password" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3.5 py-3 text-sm text-zinc-500 disabled:opacity-70" /></label>
              <label className="space-y-1.5 text-xs font-semibold text-zinc-300">Connection status<input disabled value="Not configured" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3.5 py-3 text-sm text-zinc-500 disabled:opacity-70" /></label>
            </div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><h3 className="mb-1 font-bold text-white">Synchronisation</h3><p className="mb-4 text-xs text-zinc-400">Reference layout for library and playlist synchronisation options.</p><div className="grid gap-3 sm:grid-cols-2">{['Sync Navidrome library','Import public playlists','Import M3U playlists','Scan when idle','Discover Navidrome plays'].map(label => <label key={label} className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/[0.02] p-3 text-sm text-zinc-400"><input type="checkbox" disabled className="accent-pink-500" />{label}</label>)}</div><div className="mt-5 border-t border-white/5 pt-4"><h4 className="mb-3 text-sm font-semibold text-white">Ratings and playback rules</h4><div className="grid gap-3 sm:grid-cols-2">{['Repeat behaviour','Skip rated or starred tracks','Rating scale','Show ratings in library'].map(label => <label key={label} className="space-y-1.5 text-xs text-zinc-400">{label}<select disabled className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3 py-2.5 text-sm"><option>Not configured</option></select></label>)}</div></div></div>
        </section>
      )}
      {activeSection === 'library' && (
        <section className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><div className="mb-4 flex items-center gap-3"><div className="rounded-xl border border-pink-400/25 bg-pink-400/10 p-2.5 text-pink-300"><Layers className="h-5 w-5" /></div><div><h3 className="font-bold text-white">Library preferences</h3><p className="text-xs text-zinc-400">Catalogue indexing, artwork and library visibility.</p></div></div><div className="mb-4 rounded-xl border border-dashed border-pink-400/25 bg-pink-400/5 px-4 py-3 text-sm text-zinc-300"><strong className="text-pink-300">UI preview only.</strong> These Downtify-style library preferences are not connected to Yimzo settings. Your existing media-library controls remain under Files.</div>
            <div className="divide-y divide-white/5">{[{title:'Cache artist and album artwork',desc:'Keep fetched cover artwork available for faster catalogue browsing.'},{title:'Share playlists',desc:'Allow playlists to be shared with other users.'},{title:'Separate libraries per user',desc:'Keep each account’s library view independent.'},{title:'Show user folders',desc:'Organise imported media by user folder.'},{title:'Use external library sources',desc:'Include configured external folders in library indexing.'}].map(item => <div key={item.title} className="flex items-start justify-between gap-4 py-4"><div><p className="text-sm font-semibold text-zinc-200">{item.title}</p><p className="mt-1 text-xs text-zinc-500">{item.desc}</p></div><input type="checkbox" disabled className="mt-1 accent-pink-500" /></div>)}</div>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><h3 className="font-bold text-white">Library maintenance</h3><p className="mt-1 text-xs text-zinc-400">Actions shown for layout parity; no indexing or reconciliation is triggered.</p><div className="mt-4 grid gap-3 sm:grid-cols-2"><div className="rounded-xl border border-white/5 bg-white/[0.02] p-4"><p className="text-sm font-semibold text-zinc-200">Reconcile library</p><p className="mt-1 text-xs text-zinc-500">Compare indexed catalogue records with media on disk.</p><button disabled className="mt-3 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-zinc-500 opacity-60">Reconcile unavailable</button></div><div className="rounded-xl border border-white/5 bg-white/[0.02] p-4"><p className="text-sm font-semibold text-zinc-200">Primary library</p><select disabled className="mt-3 w-full rounded-lg border border-white/10 bg-[#08090E] px-3 py-2 text-sm text-zinc-500"><option>Managed in Files</option></select></div></div></div>
        </section>
      )}
      {activeSection === 'notifications' && (
        <section className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><div className="mb-4 flex items-center gap-3"><div className="rounded-xl border border-pink-400/25 bg-pink-400/10 p-2.5 text-pink-300"><Volume2 className="h-5 w-5" /></div><div><h3 className="font-bold text-white">Notification preferences</h3><p className="text-xs text-zinc-400">Choose how server events and background tasks are announced.</p></div></div><div className="mb-4 rounded-xl border border-dashed border-pink-400/25 bg-pink-400/5 px-4 py-3 text-sm text-zinc-300"><strong className="text-pink-300">UI preview only.</strong> Yimzo does not currently provide these notification delivery integrations. No test message or save action is available.</div><div className="grid gap-3 sm:grid-cols-2">{[{name:'Discord',desc:'Send task and server updates to a Discord channel.'},{name:'ntfy',desc:'Push notifications through an ntfy topic.'},{name:'Gotify',desc:'Deliver notifications to a self-hosted Gotify server.'},{name:'Custom webhook',desc:'Send event payloads to an external webhook endpoint.'}].map(channel => <div key={channel.name} className="rounded-xl border border-white/10 bg-white/[0.02] p-4"><div className="flex items-center justify-between gap-2"><h4 className="font-semibold text-white">{channel.name}</h4><span className="rounded-full bg-white/5 px-2.5 py-1 text-[10px] font-semibold text-zinc-500">Unavailable</span></div><p className="mt-1 text-xs text-zinc-500">{channel.desc}</p><label className="mt-4 flex items-center gap-2 text-xs text-zinc-400"><input type="checkbox" disabled className="accent-pink-500" />Enable channel</label><input disabled placeholder="Connection details" className="mt-3 w-full rounded-lg border border-white/10 bg-[#08090E] px-3 py-2 text-xs text-zinc-500" /></div>)}</div></div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><h3 className="font-bold text-white">Event subscriptions</h3><p className="mt-1 text-xs text-zinc-400">Example event groups from the reference settings layout.</p><div className="mt-4 grid gap-3 sm:grid-cols-3">{['Tasks','Processing phases','Server events'].map(group => <div key={group} className="rounded-xl border border-white/5 p-3"><p className="mb-3 text-sm font-semibold text-zinc-300">{group}</p>{['Started','Progress','Completed','Failed'].map(event => <label key={event} className="mb-2 flex items-center gap-2 text-xs text-zinc-500"><input type="checkbox" disabled className="accent-pink-500" />{event}</label>)}</div>)}</div></div>
        </section>
      )}
      {activeSection === 'server' && (
        <section className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><div className="mb-4 flex items-center gap-3"><div className="rounded-xl border border-pink-400/25 bg-pink-400/10 p-2.5 text-pink-300"><HardDrive className="h-5 w-5" /></div><div><h3 className="font-bold text-white">Server configuration</h3><p className="text-xs text-zinc-400">Network, runtime and backup management.</p></div></div><div className="mb-4 rounded-xl border border-dashed border-pink-400/25 bg-pink-400/5 px-4 py-3 text-sm text-zinc-300"><strong className="text-pink-300">UI preview only.</strong> Server port changes, restarts, backup creation and restore are not exposed from this panel.</div><div className="grid gap-4 sm:grid-cols-2"><label className="space-y-1.5 text-xs font-semibold text-zinc-300">Listening port<input disabled value="Managed by deployment configuration" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3 py-3 text-xs text-zinc-500" /></label><label className="space-y-1.5 text-xs font-semibold text-zinc-300">Network mode<input disabled value="Container / reverse proxy" className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3 py-3 text-xs text-zinc-500" /></label></div></div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><h3 className="font-bold text-white">Backups</h3><p className="mt-1 text-xs text-zinc-400">Backup scheduling and restore interface preview.</p><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="space-y-1.5 text-xs text-zinc-400">Automatic backup schedule<select disabled className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3 py-3 text-sm"><option>Not configured</option></select></label><label className="space-y-1.5 text-xs text-zinc-400">Retention<select disabled className="w-full rounded-xl border border-white/10 bg-[#08090E] px-3 py-3 text-sm"><option>Not configured</option></select></label></div><div className="mt-4 rounded-xl border border-white/5 p-4"><p className="text-sm font-semibold text-zinc-300">Saved backups</p><p className="mt-1 text-xs text-zinc-500">No backup history is available in this Yimzo settings panel.</p><div className="mt-3 flex flex-wrap gap-2"><button disabled className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-500 opacity-60">Create backup</button><button disabled className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-500 opacity-60">Restore backup</button></div></div></div>
        </section>
      )}
      {activeSection === 'about' && (
        <section className="space-y-5">
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-6 md:p-8"><div className="flex flex-col items-center text-center"><div className="mb-4 flex h-20 w-20 items-center justify-center rounded-3xl border border-pink-400/25 bg-pink-400/10 text-pink-300"><Sparkles className="h-10 w-10" /></div><h3 className="text-2xl font-black tracking-tight text-white">Yimzo</h3><p className="mt-1 text-sm text-zinc-400">Your music library and discovery server</p><span className="mt-4 rounded-full border border-pink-400/25 bg-pink-400/10 px-3 py-1 text-xs font-semibold text-pink-300">Version 0.1.0</span><p className="mt-3 text-xs text-zinc-500">Installed client package version · update status is not currently available here.</p></div><div className="mt-6 grid gap-3 sm:grid-cols-2"><a href="https://github.com/azn106/Yimzo" target="_blank" rel="noreferrer" className="rounded-xl border border-white/10 bg-white/[0.02] p-4 transition hover:border-pink-400/30"><p className="text-sm font-semibold text-white">Source repository</p><p className="mt-1 break-all text-xs text-zinc-500">github.com/azn106/Yimzo</p></a><div className="rounded-xl border border-white/10 bg-white/[0.02] p-4"><p className="text-sm font-semibold text-white">Release information</p><p className="mt-1 text-xs text-zinc-500">Release notes and update checks are not connected yet.</p></div></div></div>
          <div className="rounded-2xl border border-white/10 bg-[#12131D] p-5 md:p-6"><h3 className="font-bold text-white">Diagnostics and support</h3><p className="mt-1 text-xs text-zinc-400">System health checks and diagnostic details are available in the Doctor section.</p><div className="mt-4 flex flex-wrap gap-2"><span className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-400">System diagnostics · Doctor</span><span className="rounded-lg border border-white/10 px-3 py-2 text-xs text-zinc-400">Runtime configuration · Server</span></div></div>
        </section>
      )}

      {/* Confirmation Modal */}
      {libToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-[#141622] border border-white/10 rounded-3xl p-6 md:p-8 max-w-md w-full shadow-2xl">
            <div className="flex items-center gap-3 mb-4 text-red-400">
              <div className="w-10 h-10 rounded-xl bg-red-950/60 border border-red-500/30 flex items-center justify-center">
                <AlertCircle className="w-5 h-5" />
              </div>
              <h3 className="text-xl font-bold text-white">Remove Media Library?</h3>
            </div>
            
            <p className="text-zinc-300 text-sm mb-4 leading-relaxed">
              Yimzo will stop scanning this location and remove it from the library configuration. 
            </p>
            <div className="bg-[#0A0B10] border border-white/10 rounded-xl p-3.5 mb-4">
              <div className="text-[11px] text-zinc-500 mb-1">Path:</div>
              <code className="text-[#EC4899] font-mono text-xs">{libToRemove.path}</code>
            </div>
            <p className="text-zinc-400 text-xs mb-6">
              Your audio and video files will <strong className="text-white">NOT</strong> be deleted.
            </p>
            
            <div className="flex justify-end gap-3">
              <button 
                onClick={() => setLibToRemove(null)}
                className="px-4 py-2.5 bg-white/5 hover:bg-white/10 text-white rounded-xl transition-colors font-semibold text-xs"
              >
                Cancel
              </button>
              <button 
                onClick={removeLibrary}
                className="px-4 py-2.5 bg-red-600 hover:bg-red-500 text-white rounded-xl transition-colors font-semibold text-xs shadow-lg shadow-red-900/20"
              >
                Remove Library
              </button>
            </div>
          </div>
        </div>
      )}
        </main>
      </div>
    </div>
  );
}
