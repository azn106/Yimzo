import { useState, FormEvent } from 'react';
import { useNavigate, useSearchParams, useLocation } from 'react-router-dom';
import { ArrowRight, Lock, User, AlertCircle } from 'lucide-react';
import type { AppExperience } from '../types/app-experience.ts';
import { APP_IDENTITIES, resolveInitialBrowserAppExperience, sanitizeRedirectPath } from '../lib/app-identity.ts';

export default function Login({ experience }: { experience?: AppExperience }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const location = useLocation();

  const resolvedExperience = experience ?? resolveInitialBrowserAppExperience();
  const identity = APP_IDENTITIES[resolvedExperience];

  const reason = searchParams.get('reason');
  const redirectParam = searchParams.get('redirect') ?? (location.state as { from?: string } | null)?.from;
  const redirectTarget = sanitizeRedirectPath(redirectParam, '/');

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        credentials: 'include',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });

      let data: any = {};
      if (res.headers.get('content-type')?.includes('application/json')) {
        try {
          data = await res.json();
        } catch (err) {
          console.error('Failed to parse login response', err);
        }
      }

      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }

      navigate(redirectTarget, { replace: true });
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <div
      data-app-identity={identity.id}
      className="min-h-screen flex items-center justify-center bg-[#0A0B10] text-zinc-100 p-6 relative overflow-hidden font-sans"
    >
      {/* Background ambient bloom */}
      <div
        className="absolute w-[600px] h-[600px] rounded-full blur-3xl pointer-events-none -top-40 -right-40 opacity-20"
        style={{ backgroundColor: identity.accent }}
      />
      <div
        className="absolute w-[400px] h-[400px] rounded-full blur-3xl pointer-events-none -bottom-20 -left-20 opacity-10"
        style={{ backgroundColor: identity.accent }}
      />

      <div className="w-full max-w-md p-8 md:p-10 bg-[#141622] rounded-3xl shadow-2xl border border-white/10 relative z-10">
        {/* App-Specific Brand Identity */}
        <div className="flex flex-col items-center text-center mb-8">
          <div
            className="w-16 h-16 rounded-2xl overflow-hidden flex items-center justify-center mb-4 border border-white/15"
            style={{ boxShadow: `0 16px 36px -8px ${identity.accentGlow}` }}
          >
            <img
              src={identity.icon192}
              alt={`${identity.name} icon`}
              className="w-full h-full object-cover"
            />
          </div>
          <h1 className="text-2xl font-extrabold text-white tracking-tight">
            Sign in to {identity.name}
          </h1>
          <p className="text-xs text-zinc-400 mt-1">{identity.subtitle}</p>
        </div>

        {reason === 'expired' && !error && (
          <div className="mb-5 p-3.5 bg-amber-950/40 border border-amber-500/30 rounded-xl text-amber-200 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>Your session expired. Sign in again to continue to {identity.name}.</span>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-6 p-3.5 bg-red-950/50 border border-red-500/30 rounded-xl text-red-300 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">Username</label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter your username"
                className="w-full pl-10 pr-4 py-2.5 bg-[#0A0B10] border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:outline-none text-sm transition-colors"
                style={{ outlineColor: identity.accent }}
                autoComplete="username"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">Password</label>
            <div className="relative">
              <Lock className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full pl-10 pr-4 py-2.5 bg-[#0A0B10] border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:outline-none text-sm transition-colors"
                style={{ outlineColor: identity.accent }}
                autoComplete="current-password"
                required
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full mt-2 py-3 px-4 text-white font-semibold rounded-xl transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            style={{
              backgroundColor: identity.accent,
              boxShadow: `0 12px 28px -8px ${identity.accentGlow}`,
            }}
          >
            <span>{loading ? 'Signing In...' : `Sign in to ${identity.name}`}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <p className="mt-6 text-center text-[11px] text-zinc-500">
          One shared Yimzo account across Yimly, Yimsta and Yimzo
        </p>
      </div>
    </div>
  );
}
