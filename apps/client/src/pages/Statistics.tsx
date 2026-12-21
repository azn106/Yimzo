import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity, CalendarDays, Clock3, Download, Headphones, Music2, RefreshCw,
  Sparkles, Users, Disc3, ChartNoAxesColumnIncreasing, Trash2, Info,
  ChevronRight, Disc,
} from 'lucide-react';

const periods = [
  { label: '7 days', value: '7' },
  { label: '30 days', value: '30' },
  { label: '90 days', value: '90' },
  { label: '1 year', value: '365' },
  { label: 'All time', value: 'all' },
];

const summary = [
  { label: 'Total plays', value: '—', hint: 'Across your library', Icon: Headphones },
  { label: 'Listening time', value: '—', hint: 'Time spent listening', Icon: Clock3 },
  { label: 'Unique songs', value: '—', hint: 'Tracks played', Icon: Music2 },
  { label: 'Artists', value: '—', hint: 'Artists discovered', Icon: Users },
  { label: 'Downloads', value: '—', hint: 'Songs saved locally', Icon: Download },
  { label: 'Storage used', value: '—', hint: 'Downloaded audio', Icon: Disc3 },
];

const chartBars = [18, 27, 22, 39, 31, 48, 36, 25, 44, 56, 42, 34, 61, 49, 38, 70, 53, 45, 63, 39, 76, 57, 48, 67, 51, 81, 59, 43, 72, 55, 88, 64, 50, 74, 58, 92, 69, 48, 79, 61, 85, 66];
const rankings = [
  { title: 'Top artists', Icon: Users, empty: 'Your most-played artists will appear here.' },
  { title: 'Top songs', Icon: Headphones, empty: 'Your most-played songs will appear here.' },
  { title: 'Top albums', Icon: Disc, empty: 'Your most-played albums will appear here.' },
];

function Panel({ title, description, icon: Icon, children }: {
  title: string; description?: string; icon?: typeof Activity; children: ReactNode;
}) {
  return <section className="min-w-0 rounded-2xl border border-white/[0.08] bg-[#141619] p-4 sm:p-5">
    <div className="mb-5 flex items-start justify-between gap-3">
      <div><h2 className="text-sm font-semibold text-white">{title}</h2>{description && <p className="mt-1 text-xs text-zinc-500">{description}</p>}</div>
      {Icon && <Icon size={18} className="shrink-0 text-[var(--yimzo-accent)]" />}
    </div>
    {children}
  </section>;
}

export default function StatisticsPage() {
  const [period, setPeriod] = useState('30');
  return <main className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-4 pb-28 pt-6 sm:px-6 md:pt-8 lg:px-10" data-page="statistics">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-bold tracking-tight text-white">Statistics</h1><p className="mt-1 text-sm text-zinc-400">Your listening habits, music discovery and downloads.</p></div>
      <div className="flex items-center gap-2">
        <button type="button" disabled className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs font-semibold text-zinc-500" title="Clear statistics will be connected later"><Trash2 size={14}/> <span className="hidden sm:inline">Clear</span></button>
        <button type="button" disabled className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.08] px-3 text-xs font-semibold text-zinc-500"><RefreshCw size={14}/> <span className="hidden sm:inline">Refresh</span></button>
      </div>
    </header>

    <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-white/[0.035] p-1" aria-label="Statistics period">
      {periods.map(item => <button key={item.value} type="button" onClick={() => setPeriod(item.value)} aria-pressed={period === item.value} className={'shrink-0 rounded-lg px-3 py-2 text-xs font-semibold transition ' + (period === item.value ? 'bg-[var(--yimzo-accent)] text-[#190d14] shadow-sm' : 'text-zinc-500 hover:text-zinc-200')}>{item.label}</button>)}
    </div>

    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {summary.map(({ label, value, hint, Icon }) => <article key={label} className="min-w-0 rounded-xl border border-white/[0.08] bg-[#141619] px-4 py-3">
        <p className="flex items-center gap-2 truncate text-[10px] font-bold uppercase tracking-wider text-zinc-500"><Icon size={13} className="shrink-0 text-[var(--yimzo-accent)]"/>{label}</p>
        <p className="mt-2 text-2xl font-bold tabular-nums text-white">{value}</p><p className="mt-1 truncate text-[11px] text-zinc-600">{hint}</p>
      </article>)}
    </div>

    <section className="flex items-start gap-3 rounded-xl border border-white/[0.08] bg-white/[0.025] px-4 py-3.5">
      <Info size={17} className="mt-0.5 shrink-0 text-[var(--yimzo-accent)]"/>
      <div><p className="text-sm font-semibold text-white">Your statistics start here</p><p className="mt-1 text-xs leading-relaxed text-zinc-500">Listening and download history will populate these reports once statistics are connected. Your existing music library and downloads are not affected.</p></div>
    </section>

    <Panel title="Listening activity" description="Plays and downloads across the selected period" icon={Activity}>
      <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500"><Headphones size={12}/> Plays</div>
      <div className="flex h-36 items-end gap-1 border-b border-white/[0.07] px-1" role="img" aria-label="Listening activity chart placeholder">
        {chartBars.map((height, index) => <span key={index} className="min-w-0 flex-1 rounded-t-sm bg-[var(--yimzo-accent)] opacity-25" style={{ height: height + '%' }}/>)}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-zinc-600"><span>Start of period</span><span>Today</span></div>
      <div className="mb-2 mt-6 flex items-center gap-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500"><Download size={12}/> Downloads</div>
      <div className="flex h-12 items-end gap-1 border-b border-white/[0.07] px-1">
        {chartBars.slice().reverse().map((height, index) => <span key={index} className="min-w-0 flex-1 rounded-t-sm bg-white opacity-15" style={{ height: Math.max(8, height * .55) + '%' }}/>)}
      </div>
      <p className="mt-4 text-center text-xs text-zinc-600">Charts are visual placeholders until listening history is linked.</p>
    </Panel>

    <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
      {rankings.map(({ title, Icon, empty }) => <Panel key={title} title={title} icon={Icon}>
        <div className="flex min-h-32 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] px-4 text-center">
          <Sparkles size={19} className="mb-2 text-[var(--yimzo-accent)] opacity-60"/><p className="text-xs text-zinc-500">{empty}</p>
        </div>
      </Panel>)}
    </div>

    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Genres" description="Your listening split by genre" icon={ChartNoAxesColumnIncreasing}>
        <div className="flex min-h-28 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] px-4 text-center"><Music2 size={18} className="mb-2 text-zinc-600"/><p className="text-xs text-zinc-500">Genre breakdown will appear when listening data is available.</p></div>
      </Panel>
      <Panel title="Downloads by artist" description="Artists taking up the most library space" icon={Download}>
        <div className="flex min-h-28 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.08] px-4 text-center"><Download size={18} className="mb-2 text-zinc-600"/><p className="text-xs text-zinc-500">Download totals and storage usage will appear here.</p></div>
      </Panel>
    </div>

    <Link to={`/stats/year/${new Date().getFullYear()}`} className="group flex items-center gap-4 rounded-2xl border border-white/[0.08] bg-[#141619] p-4 text-left transition hover:border-[var(--yimzo-accent)]/40 hover:bg-white/[0.035] sm:p-5">
      <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-[var(--yimzo-accent)]/15 text-[var(--yimzo-accent)]"><CalendarDays size={20}/></span>
      <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">Your year in music</span><span className="mt-1 block text-xs text-zinc-500">Open your personal listening recap and yearly highlights.</span></span>
      <ChevronRight size={18} className="shrink-0 text-zinc-600 transition group-hover:text-[var(--yimzo-accent)]"/>
    </Link>
    <p className="text-center text-[11px] text-zinc-600">Statistics UI only · Data and actions will be linked after the UI rebuild.</p>
  </main>;
}
