import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import {
  ArrowRight,
  CloudCheck,
  PieChart,
  Play,
  ScanLine,
  Wallet,
} from 'lucide-react';
import { motion } from 'motion/react';
import { auth, googleProvider } from '../lib/firebase';
import {
  activateDemoMode,
  clearStoreCache,
  deactivateDemoMode,
  ensureFirebaseUserWorkspace,
} from '../lib/firestoreStore';
import type { UserProfile } from '../types';

interface AuthScreenProps {
  onSuccess: (user: UserProfile) => void;
  embedded?: boolean;
}

export function AuthScreen({ onSuccess, embedded = false }: AuthScreenProps) {
  const [loading, setLoading] = useState<'google' | 'demo' | null>(null);
  const [error, setError] = useState('');

  const handleGoogleSignIn = async () => {
    setError('');
    setLoading('google');
    try {
      clearStoreCache();
      deactivateDemoMode();
      const credential = await signInWithPopup(auth, googleProvider);
      const workspace = await ensureFirebaseUserWorkspace(credential.user, true);
      onSuccess(workspace.user);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup closed.');
      } else if (code === 'auth/popup-blocked') {
        setError('Please allow popups to sign in.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setLoading(null);
    }
  };

  const handleDemo = () => {
    setError('');
    setLoading('demo');
    try {
      clearStoreCache();
      const demoUser = activateDemoMode();
      onSuccess(demoUser);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to open demo account.');
    } finally {
      setLoading(null);
    }
  };

  return (
    <div
      className={
        embedded
          ? 'mx-auto w-full max-w-sm text-slate-900 dark:text-slate-100'
          : 'relative z-10 flex min-h-screen items-center justify-center px-4 py-8 text-slate-900 dark:text-slate-100'
      }
    >
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[390px] rounded-2xl border border-slate-200/80 bg-white/92 p-7 shadow-xl backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-900/92"
      >
        {/* Minimal Brand Mark */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-13 w-13 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-sm">
            <Wallet className="h-6 w-6" />
          </div>
          <h1 className="font-display mt-3.5 text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            PennyWise
          </h1>
        </div>

        {/* Compact Icon Highlights */}
        <div className="mt-5 grid grid-cols-3 gap-2 text-center">
          <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-100 bg-slate-50/80 py-2.5 px-2 dark:border-slate-800 dark:bg-slate-800/60">
            <CloudCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Cloud Saved
            </span>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-100 bg-slate-50/80 py-2.5 px-2 dark:border-slate-800 dark:bg-slate-800/60">
            <PieChart className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Budgets
            </span>
          </div>
          <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-100 bg-slate-50/80 py-2.5 px-2 dark:border-slate-800 dark:bg-slate-800/60">
            <ScanLine className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
              Receipt OCR
            </span>
          </div>
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Sign-in / Sign-up Actions */}
        <div className="mt-6 space-y-3">
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading !== null}
            className="flex w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white shadow-xs transition-all hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
          >
            <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1H12v2.98h5.37c-.23 1.24-.93 2.29-1.97 3v2.49h3.19c1.86-1.72 2.76-4.25 2.76-7.27 0-.4-.04-.8-.1-1.2z"
              />
              <path
                fill="currentColor"
                opacity=".85"
                d="M12 22c2.65 0 4.88-.88 6.51-2.38l-3.19-2.49c-.88.59-2 .94-3.32.94-2.55 0-4.72-1.72-5.49-4.04H3.22v2.57C4.84 19.81 8.15 22 12 22z"
              />
              <path
                fill="currentColor"
                opacity=".7"
                d="M6.51 14.03A5.86 5.86 0 0 1 6.2 12c0-.7.11-1.38.31-2.03V7.4H3.22A9.97 9.97 0 0 0 2 12c0 1.61.39 3.13 1.22 4.6l3.29-2.57z"
              />
              <path
                fill="currentColor"
                opacity=".9"
                d="M12 5.93c1.44 0 2.73.5 3.75 1.47l2.81-2.81C16.87 3.01 14.64 2 12 2 8.15 2 4.84 4.19 3.22 7.4l3.29 2.57C7.28 7.65 9.45 5.93 12 5.93z"
              />
            </svg>
            <span>{loading === 'google' ? 'Connecting...' : 'Continue with Google'}</span>
            <ArrowRight className="h-4 w-4 shrink-0" />
          </button>

          <button
            type="button"
            onClick={handleDemo}
            disabled={loading !== null}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50/90 px-4 py-2.5 text-xs font-semibold text-slate-700 transition-all hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300 disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{loading === 'demo' ? 'Loading...' : 'Demo Account'}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
