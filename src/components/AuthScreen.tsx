import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { api, ApiError } from '../lib/api';
import type { UserProfile, UserRole } from '../shared/glucose';

interface AuthScreenProps {
  onAuthenticated: (user: UserProfile) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('patient');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const switchMode = (next: 'login' | 'register') => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === 'register' && name.trim().length < 2) {
      setError('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!email.trim() || !email.includes('@')) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mode === 'register' && password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (mode === 'login' && !password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const result =
        mode === 'register'
          ? await api.register({
              name: name.trim(),
              email: email.trim(),
              password,
              role,
            })
          : await api.login({ email: email.trim(), password });
      onAuthenticated(result.user);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError('Unable to connect right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] grid grid-cols-1 lg:grid-cols-12">
      {/* Left calm clinical editorial panel */}
      <div className="hidden lg:flex lg:col-span-5 xl:col-span-6 bg-[#0F2A2E] text-white flex-col justify-between p-12 relative overflow-hidden">
        <div>
          <span className="font-display text-2xl font-bold tracking-tight text-white">
            Sweety
          </span>
        </div>

        <div className="max-w-lg space-y-8 relative z-10">
          <div className="space-y-4">
            <h1 className="text-4xl font-bold tracking-tight leading-tight text-balance">
              Clear daily records for steady blood glucose care.
            </h1>
            <p className="text-base text-slate-300 leading-relaxed">
              Log up to four readings a day across fasting and post-meal slots. Review
              daily, month-to-date, and previous monthly averages with clean visual trends.
            </p>
          </div>

          {/* Crisp minimal inline SVG glucose curve graphic */}
          <div className="pt-4 border-t border-white/10">
            <div className="flex items-center justify-between text-xs text-slate-300 mb-3">
              <span>Example daily rhythm</span>
              <span className="font-mono tabular-nums">Target 70–140 mg/dl</span>
            </div>
            <svg
              viewBox="0 0 420 120"
              className="w-full h-28"
              role="img"
              aria-label="Illustrative glucose trend line across four daily readings"
            >
              <rect x="0" y="34" width="420" height="52" fill="#14B8A6" fillOpacity="0.12" rx="4" />
              <line x1="0" y1="34" x2="420" y2="34" stroke="#2DD4BF" strokeOpacity="0.35" strokeDasharray="4 4" />
              <line x1="0" y1="86" x2="420" y2="86" stroke="#2DD4BF" strokeOpacity="0.35" strokeDasharray="4 4" />
              <path
                d="M 28 72 C 95 66, 120 42, 160 44 C 210 47, 235 58, 285 52 C 330 46, 360 68, 392 64"
                fill="none"
                stroke="#5EEAD4"
                strokeWidth="2.5"
                strokeLinecap="round"
              />
              {[
                { cx: 28, cy: 72, label: 'Fasting', val: '94' },
                { cx: 160, cy: 44, label: 'Breakfast', val: '128' },
                { cx: 285, cy: 52, label: 'Lunch', val: '119' },
                { cx: 392, cy: 64, label: 'Dinner', val: '106' },
              ].map((pt) => (
                <g key={pt.label}>
                  <circle cx={pt.cx} cy={pt.cy} r="4.5" fill="#0F2A2E" stroke="#5EEAD4" strokeWidth="2.5" />
                  <text
                    x={pt.cx}
                    y={pt.cy - 12}
                    textAnchor="middle"
                    fill="#E2E8F0"
                    fontSize="11"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pt.val}
                  </text>
                  <text
                    x={pt.cx}
                    y={108}
                    textAnchor="middle"
                    fill="#94A3B8"
                    fontSize="11"
                    fontFamily="DM Sans, sans-serif"
                  >
                    {pt.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-slate-400">
          <span>4 daily time slots</span>
          <span aria-hidden="true">·</span>
          <span>Encrypted passwords</span>
          <span aria-hidden="true">·</span>
          <span>Private reading logs</span>
        </div>
      </div>

      {/* Right form column */}
      <div className="lg:col-span-7 xl:col-span-6 flex items-center justify-center p-6 sm:p-12">
        <div className="w-full max-w-md space-y-8">
          <div className="space-y-2">
            <div className="lg:hidden mb-6">
              <span className="font-display text-2xl font-bold tracking-tight text-slate-900">
                Sweety
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              {mode === 'login' ? 'Sign in to Sweety' : 'Create your account'}
            </h2>
            <p className="text-sm text-slate-600">
              {mode === 'login'
                ? 'Access your personal blood glucose readings and monthly reports.'
                : 'Start tracking daily fasting and post-meal glucose readings securely.'}
            </p>
          </div>

          {/* Mode segmented control */}
          <div
            className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg"
            role="tablist"
            aria-label="Authentication mode"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => switchMode('register')}
              className={`py-2 text-sm font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Sign up
            </button>
          </div>

          <form onSubmit={handleSubmit} noValidate className="space-y-5">
            {mode === 'register' && (
              <>
                <div className="space-y-1.5">
                  <label
                    htmlFor="auth-name"
                    className="block text-sm font-medium text-slate-700"
                  >
                    Full name
                  </label>
                  <input
                    id="auth-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Bitu Kumar"
                    autoComplete="name"
                    className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <span className="block text-sm font-medium text-slate-700">
                    Account type
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRole('patient')}
                      className={`h-10 px-3 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        role === 'patient'
                          ? 'bg-teal-50 border-teal-700 text-teal-900'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Patient
                    </button>
                    <button
                      type="button"
                      onClick={() => setRole('doctor')}
                      className={`h-10 px-3 text-sm font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        role === 'doctor'
                          ? 'bg-teal-50 border-teal-700 text-teal-900'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Doctor
                    </button>
                  </div>
                </div>
              </>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor="auth-email"
                className="block text-sm font-medium text-slate-700"
              >
                Email address
              </label>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                autoComplete="email"
                className="w-full h-11 px-3.5 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="auth-password"
                className="block text-sm font-medium text-slate-700"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={mode === 'register' ? 'At least 8 characters' : 'Enter your password'}
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  className="w-full h-11 pl-3.5 pr-11 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-0 top-0 h-11 w-11 flex items-center justify-center text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3.5 py-2.5"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 bg-teal-700 hover:bg-teal-800 disabled:opacity-60 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Log in'
                  : 'Create account'}
            </button>
          </form>

          <p className="text-xs text-slate-500 text-center">
            {mode === 'login' ? (
              <>
                New to Sweety?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  Create an account
                </button>
              </>
            ) : (
              <>
                Already registered?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  Log in instead
                </button>
              </>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
