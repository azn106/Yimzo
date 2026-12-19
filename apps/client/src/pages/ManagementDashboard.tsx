import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, AlertCircle, ArrowUpRight, AudioLines, CheckCircle2,
  Download, HardDrive, Library, Music2, Server, Users,
} from 'lucide-react';

type DashboardData = {
  apiHealthy: boolean | null;
  songs: number;
  libraries: number;
  users: number;
  activeJobs: number;
};

export default function ManagementDashboard() {
  const [data, setData] = useState<DashboardData>({
    apiHealthy: null,
    songs: 0,
    libraries: 0,
    users: 0,
    activeJobs: 0,
  });
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const [healthRes, songsRes, librariesRes, usersRes, jobsRes] = await Promise.all([
          fetch('/api/health', { credentials: 'include' }),
          fetch('/api/songs?limit=1', { credentials: 'include' }),
          fetch('/api/libraries', { credentials: 'include' }),
          fetch('/api/users', { credentials: 'include' }),
          fetch('/api/downloader/jobs', { credentials: 'include' }),
        ]);
        const [health, songs, libraries, users, jobs] = await Promise.all([
          healthRes.ok ? healthRes.json() : null,
          songsRes.ok ? songsRes.json() : null,
          librariesRes.ok ? librariesRes.json() : null,
          usersRes.ok ? usersRes.json() : null,
          jobsRes.ok ? jobsRes.json() : null,
        ]);
        if (!active) return;
        setData({
          apiHealthy: Boolean(health?.ok),
          songs: Number(songs?.total ?? songs?.items?.length ?? 0),
          libraries: Array.isArray(libraries?.libraries) ? libraries.libraries.length : 0,
          users: Array.isArray(users?.users) ? users.users.length : 0,
          activeJobs: Array.isArray(jobs?.jobs)
            ? jobs.jobs.filter((job: any) => !['ready', 'completed', 'failed', 'cancelled'].includes(job.status)).length
            : 0,
        });
        setError('');
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load management overview');
      }
    };
    void load();
    return () => { active = false; };
  }, []);

  const stats = [
    { label: 'Songs in catalogue', value: data.songs, icon: Music2, note: 'Available in the shared catalogue', to: '/library' },
    { label: 'Media libraries', value: data.libraries, icon: HardDrive, note: 'Configured storage locations', to: '/library' },
    { label: 'Active jobs', value: data.activeJobs, icon: Activity, note: 'Downloads and processing in progress', to: '/pipelines' },
    { label: 'Managed users', value: data.users, icon: Users, note: 'Accounts on this platform', to: '/users' },
  ];

  const actions = [
    { title: 'Import music', description: 'Search for a track or paste a Spotify or YouTube link to start a download.', icon: Download, to: '/download', label: 'Open downloads' },
    { title: 'Manage catalogue', description: 'Browse songs, artists, albums and playlists. Edit lyrics and replace audio.', icon: Library, to: '/library', label: 'Open catalogue' },
    { title: 'Audio Studio', description: 'Monitor stem separation and manage Demucs processing jobs.', icon: AudioLines, to: '/pipelines', label: 'Open studio' },
  ];

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-10 px-4 pb-12 pt-6 sm:px-6 md:pt-8 lg:px-10">
      <section className="relative isolate overflow-hidden rounded-3xl border border-white/[0.08] bg-[#121518] px-6 py-7 sm:px-8 sm:py-9">
        <div className="pointer-events-none absolute -right-16 -top-24 -z-10 h-72 w-72 rounded-full bg-emerald-400/[0.09] blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 right-1/3 -z-10 h-56 w-56 rounded-full bg-emerald-300/[0.05] blur-3xl" />
        <div className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.2em] text-[#1AD05C]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#1AD05C]" />
              Yimzo control centre
            </p>
            <h2 className="mt-3 text-3xl font-semibold tracking-tight text-white sm:text-4xl">Your audio workspace.</h2>
            <p className="mt-3 max-w-xl text-sm leading-6 text-zinc-400">
              Manage your shared music catalogue, bring new music in, and keep audio processing moving.
            </p>
          </div>
          <Link to="/download" className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#1AD05C] px-5 py-3 text-sm font-bold text-[#07140d] transition hover:bg-[#16A34A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1AD05C]">
            <Download className="h-4 w-4" />
            Import music
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section aria-label="Platform overview" className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Platform overview</h3>
            <p className="mt-1 text-xs text-zinc-500">Current catalogue and workload</p>
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-600">Live snapshot</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {stats.map(({ label, value, icon: Icon, note, to }) => (
            <Link key={label} to={to} className="group rounded-2xl border border-white/[0.07] bg-[#111417] p-5 transition duration-200 hover:-translate-y-0.5 hover:border-emerald-400/30 hover:bg-[#121a15]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-zinc-400">{label}</span>
                <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/[0.07] bg-white/[0.035] text-[#1AD05C]">
                  <Icon className="h-4 w-4" />
                </span>
              </div>
              <p className="mt-5 text-3xl font-semibold tabular-nums tracking-tight text-white">{value.toLocaleString()}</p>
              <div className="mt-2 flex items-center justify-between gap-2">
                <span className="text-[11px] text-zinc-600">{note}</span>
                <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-600 transition group-hover:text-[#1AD05C]" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Workspace</h3>
            <p className="mt-1 text-xs text-zinc-500">Jump back into the tools you use most.</p>
          </div>
          <div className="grid gap-3 lg:grid-cols-3">
            {actions.map(({ title, description, icon: Icon, to, label }) => (
              <Link key={title} to={to} className="group flex min-h-48 flex-col rounded-2xl border border-white/[0.07] bg-[#111417] p-5 transition hover:border-emerald-400/25 hover:bg-[#121a15]">
                <span className="grid h-10 w-10 place-items-center rounded-xl border border-emerald-300/15 bg-emerald-300/[0.07] text-[#1AD05C]">
                  <Icon className="h-[18px] w-[18px]" />
                </span>
                <h4 className="mt-5 text-sm font-semibold text-zinc-100">{title}</h4>
                <p className="mt-2 flex-1 text-xs leading-5 text-zinc-500">{description}</p>
                <span className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#1AD05C]">
                  {label}<ArrowUpRight className="h-3.5 w-3.5 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                </span>
              </Link>
            ))}
          </div>
        </div>

        <aside className="space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-100">System status</h3>
            <p className="mt-1 text-xs text-zinc-500">Core service connectivity</p>
          </div>
          <div className="rounded-2xl border border-white/[0.07] bg-[#111417] p-5">
            <div className="flex items-center gap-3">
              <span className={`grid h-10 w-10 place-items-center rounded-xl border ${
                data.apiHealthy === null ? 'border-white/10 bg-white/[0.04] text-zinc-400'
                  : data.apiHealthy ? 'border-emerald-300/20 bg-emerald-300/[0.08] text-emerald-300'
                    : 'border-rose-300/20 bg-rose-300/[0.08] text-rose-300'
              }`}>
                {data.apiHealthy === null ? <Server className="h-4 w-4" /> : data.apiHealthy ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}
              </span>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-zinc-100">Yimzo Core API</p>
                <p className={`mt-0.5 text-xs ${
                  data.apiHealthy === null ? 'text-zinc-500' : data.apiHealthy ? 'text-emerald-300' : 'text-rose-300'
                }`}>
                  {data.apiHealthy === null ? 'Checking service health…' : data.apiHealthy ? 'Connected and responding' : 'Health check failed'}
                </p>
              </div>
            </div>
            <div className="my-5 h-px bg-white/[0.07]" />
            <div className="flex items-start gap-2.5 text-xs leading-5 text-zinc-500">
              <Activity className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-600" />
              <span>Service health is checked when this dashboard loads.</span>
            </div>
            {error && (
              <p role="alert" className="mt-4 rounded-xl border border-rose-400/15 bg-rose-400/[0.06] p-3 text-xs text-rose-300">
                {error}
              </p>
            )}
          </div>
          <Link to="/settings" className="flex items-center justify-between rounded-2xl border border-white/[0.07] bg-[#111417] px-4 py-3 text-xs font-semibold text-zinc-400 transition hover:border-white/15 hover:text-zinc-100">
            Platform settings <ArrowUpRight className="h-4 w-4" />
          </Link>
        </aside>
      </section>
    </div>
  );
}
