import { useState } from 'react';
import { RefreshCw, Check } from 'lucide-react';

type LocalPlaylist = {
  libraryId: number;
  relativePath: string;
  name: string;
  totalEntries: number;
  matchedEntries: number;
  missingEntries: number;
  repeatedEntries: number;
  sourceHash: string;
};

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    credentials: 'include',
    headers: { Accept: 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload?.message || payload?.error || `Request failed (HTTP ${response.status})`);
  return payload as T;
}

export default function LocalPlaylistImport({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<LocalPlaylist[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [scanning, setScanning] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const scan = async () => {
    setScanning(true);
    setError('');
    setSuccess('');
    try {
      const result = await requestJson<{ playlists?: LocalPlaylist[] }>('/api/playlists/local-files');
      setItems(result.playlists || []);
      setSelected([]);
      setOpen(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Folder playlists could not be scanned.');
    } finally {
      setScanning(false);
    }
  };

  const importSelected = async () => {
    if (!selected.length || importing) return;
    setImporting(true);
    setError('');
    setSuccess('');
    try {
      const payload = selected.map(key => {
        const separator = key.indexOf(':');
        const libraryId = Number(key.slice(0, separator));
        const relativePath = key.slice(separator + 1);
        const preview = items.find(item => item.libraryId === libraryId && item.relativePath === relativePath);
        if (!preview) throw new Error('A selected playlist is missing from the preview. Scan folders again.');
        return { libraryId, relativePath, sourceHash: preview.sourceHash };
      });
      await requestJson('/api/playlists/import-local-files', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payload }),
      });
      setSelected([]);
      setOpen(false);
      setSuccess('Selected folder playlists were imported.');
      onImported();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Selected playlists could not be imported.');
    } finally {
      setImporting(false);
    }
  };

  return <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#141619]">
    <div className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 flex-1">
        <h2 className="text-sm font-bold text-white">Import folder playlists</h2>
        <p className="mt-1 text-xs text-zinc-500">Find M3U and M3U8 files in registered music libraries. Only tracks already in Yimzo are added.</p>
      </div>
      <button type="button" onClick={() => open ? setOpen(false) : void scan()} disabled={scanning || importing} className="inline-flex h-9 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs font-semibold text-zinc-200 hover:bg-white/[0.05] disabled:opacity-50">
        <RefreshCw size={13} className={scanning ? 'animate-spin' : ''}/>{scanning ? 'Scanning…' : open ? 'Hide results' : 'Scan folders'}
      </button>
    </div>
    {open && <div className="border-t border-white/[0.07] p-3">
      {items.length === 0 ? <p className="px-2 py-5 text-center text-xs text-zinc-500">No importable playlist files found in registered libraries.</p> : <div className="max-h-80 space-y-1 overflow-y-auto">
        {items.map(item => {
          const key = item.libraryId + ':' + item.relativePath;
          const checked = selected.includes(key);
          return <label key={key} className="flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 hover:bg-white/[0.04]">
            <input type="checkbox" checked={checked} onChange={event => setSelected(current => event.target.checked ? [...current, key] : current.filter(value => value !== key))} className="size-4 accent-[var(--yimzo-accent)]"/>
            <span className="min-w-0 flex-1"><b className="block truncate text-xs text-zinc-200">{item.name}</b><small className="block truncate text-[10px] text-zinc-500">{item.relativePath}</small></span>
            <span className="shrink-0 text-right text-[10px] tabular-nums text-zinc-400">{item.matchedEntries}/{item.totalEntries} matched{item.missingEntries > 0 ? ' · ' + item.missingEntries + ' missing' : ''}{item.repeatedEntries > 0 ? ' · ' + item.repeatedEntries + ' repeated' : ''}</span>
          </label>;
        })}
      </div>}
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
        <span className="mr-auto text-[11px] text-zinc-500">{selected.length} selected · missing tracks are skipped</span>
        <button type="button" onClick={() => setSelected(items.map(item => item.libraryId + ':' + item.relativePath))} disabled={!items.length || importing} className="rounded-lg px-3 py-2 text-xs text-zinc-300 hover:bg-white/[0.05] disabled:opacity-40">Select all</button>
        <button type="button" onClick={() => void importSelected()} disabled={!selected.length || importing} className="inline-flex h-9 items-center gap-2 rounded-lg bg-[var(--yimzo-accent)] px-3 text-xs font-bold text-[#180d14] disabled:opacity-40">
          {importing ? <RefreshCw size={13} className="animate-spin"/> : <Check size={13}/>}
          {importing ? 'Importing…' : 'Import selected'}
        </button>
      </div>
    </div>}
    {success && <p role="status" className="border-t border-emerald-500/20 px-4 py-3 text-xs text-emerald-300">{success}</p>}
    {error && <p role="alert" className="border-t border-rose-500/20 px-4 py-3 text-xs text-rose-300">{error}</p>}
  </section>;
}
