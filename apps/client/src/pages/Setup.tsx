import { useState, FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Lock, User, AlertCircle } from 'lucide-react';
import type { AppExperience } from '../types/app-experience.ts';
import { APP_IDENTITIES, resolveInitialBrowserAppExperience } from '../lib/app-identity.ts';

export default function Setup({
  onComplete,
  experience,
}: {
  onComplete: () => void;
  experience?: AppExperience;
}) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const resolvedExperience = experience ?? resolveInitialBrowserAppExperience();
  const identity = APP_IDENTITIES[resolvedExperience];

  const handleSetup = async (e: FormEvent) => {
    e.preventDefault();
    setError('');

    if (!password) {
      setError('Password is required');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/setup', {
        credentials: 'include',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          password,
          libraryName: 'Main Music Library',
          libraryPath: '/media',
        }),
      });

      if (!res.ok) {
        let data: any = {};
        if (res.headers.get('content-type')?.includes('application/json')) {
          try {
            data = await res.json();
          } catch (err) {
            console.error('Failed to parse setup response', err);
          }
        }
        throw new Error(data.error || 'Failed to complete setup');
      }

      onComplete();
      navigate('/', { replace: true });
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
            Welcome to {identity.name}
          </h1>
          <p className="text-xs text-zinc-400 mt-1">
            Create the primary administrator account for your shared Yimzo server
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-6 p-3.5 bg-red-950/50 border border-red-500/30 rounded-xl text-red-300 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSetup} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-1.5">Admin Username</label>
            <div className="relative">
              <User className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="e.g. admin"
                className="w-full pl-10 pr-4 py-2.5 bg-[#0A0B10] border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:outline-none text-sm"
                required
                minLength={3}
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
                placeholder="Enter password"
                className="w-full pl-10 pr-4 py-2.5 bg-[#0A0B10] border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:outline-none text-sm"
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
            <span>{loading ? 'Creating Account...' : 'Create Administrator'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
