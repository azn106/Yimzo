import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Library, Users, Download, ArrowRight, CheckCircle2, AlertCircle } from 'lucide-react';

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

  const cards = [
    { label: 'Songs in catalogue', value: data.songs, icon: Library, href: '/library' },
    { label: 'Media libraries', value: data.libraries, icon: Activity, href: '/library' },
    { label: 'Managed users', value: data.users, icon: Users, href: '/users' },
    { label: 'Active download jobs', value: data.activeJobs, icon: Download, href: '/pipelines' },
  ];

  return (
    <div className="min-h-full bg-[#0A0B10] px-5 py-8 sm:px-8">
      <div className="mx-auto max-w-7xl space-y-8">
        <header>
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-[#F472B6]">Yimzo Management</p>
          <h1 className="mt-2 text-3xl font-black text-white">Dashboard</h1>
          <p className="mt-2 text-sm text-zinc-400">Manage the shared music library, processing and platform users.</p>
        </header>

        <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#141622] px-5 py-4">
          {data.apiHealthy === null ? <Activity className="h-5 w-5 text-zinc-400" /> : data.apiHealthy ? <CheckCircle2 className="h-5 w-5 text-emerald-400" /> : <AlertCircle className="h-5 w-5 text-red-400" />}
          <div>
            <p className="text-sm font-bold text-white">Yimzo Core API</p>
            <p className="text-xs text-zinc-400">{data.apiHealthy === null ? 'Checking service health…' : data.apiHealthy ? 'Healthy' : 'Health check failed'}</p>
          </div>
        </div>

        {error && <p className="rounded-xl border border-red-500/20 bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}

        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {cards.map(({ label, value, icon: Icon, href }) => (
            <Link key={label} to={href} className="group rounded-2xl border border-white/10 bg-[#141622] p-5 transition hover:border-[#F472B6]/40 hover:bg-[#191B29]">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">{label}</span>
                <Icon className="h-5 w-5 text-[#F472B6]" />
              </div>
              <p className="mt-5 text-3xl font-black tabular-nums text-white">{value}</p>
              <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-zinc-400 group-hover:text-white">Open <ArrowRight className="h-3.5 w-3.5" /></span>
            </Link>
          ))}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Link to="/library" className="rounded-2xl border border-white/10 bg-[#141622] p-6 hover:border-[#F472B6]/40">
            <h2 className="text-lg font-bold text-white">Library management</h2>
            <p className="mt-2 text-sm text-zinc-400">Browse songs, artists, albums and playlists. Edit lyrics and manage audio processing.</p>
          </Link>
          <Link to="/pipelines" className="rounded-2xl border border-white/10 bg-[#141622] p-6 hover:border-[#F472B6]/40">
            <h2 className="text-lg font-bold text-white">Pipelines</h2>
            <p className="mt-2 text-sm text-zinc-400">View download and processing workflow tools.</p>
          </Link>
        </div>
      </div>
    </div>
  );
}
