import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Mic } from 'lucide-react';

export default function Home() {
  const navigate = useNavigate();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createRoom = async () => {
    if (starting) return;
    setStarting(true);
    setError(null);

    try {
      const response = await fetch('/api/karaoke/sessions', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Karaoke Room' }),
      });
      const payload = await response.json().catch(() => ({}));
      const session = payload?.session || payload?.state?.session;

      if (!response.ok || !session?.id) {
        throw new Error(payload?.error || 'Unable to start a karaoke session. Please try again.');
      }

      navigate(`/rooms/${session.id}?role=host`);
    } catch (startError) {
      setError(startError instanceof Error ? startError.message : 'Unable to start a karaoke session. Please try again.');
    } finally {
      setStarting(false);
    }
  };

  return (
    <main className="flex min-h-[85vh] w-full flex-col items-center justify-center p-6 text-center">
      <section className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-[#171827] via-[#1b172a] to-[#141522] p-8 shadow-2xl md:p-14">
        <div aria-hidden="true" className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[#F472B6]/15 blur-3xl" />

        <div className="relative z-10 flex flex-col items-center">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br from-[#F472B6] to-[#DB2777] shadow-xl shadow-[#F472B6]/25">
            <Mic className="h-8 w-8 text-white" />
          </div>

          <h1 className="mb-3 text-3xl font-extrabold tracking-tight text-white md:text-4xl">
            Yimsta
          </h1>
          <p className="mb-8 max-w-sm text-sm leading-relaxed text-zinc-400 md:text-base">
            Start a karaoke session and sing along with friends.
          </p>

          <button
            type="button"
            onClick={() => void createRoom()}
            disabled={starting}
            className="flex w-full items-center justify-center gap-3 rounded-2xl bg-[#F472B6] px-8 py-4 text-base font-bold text-white shadow-xl shadow-[#F472B6]/30 transition-all hover:scale-[1.02] hover:bg-[#DB2777] active:scale-[0.98] disabled:cursor-wait disabled:opacity-70 focus:outline-none focus:ring-4 focus:ring-[#F472B6] focus:ring-offset-2 focus:ring-offset-[#171827] sm:w-auto"
          >
            {starting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Mic className="h-5 w-5" />}
            <span>{starting ? 'Starting…' : 'Start Session'}</span>
          </button>

          {error && (
            <p role="alert" className="mt-5 max-w-sm rounded-xl border border-red-400/25 bg-red-500/10 px-4 py-3 text-sm text-red-200">
              {error}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
