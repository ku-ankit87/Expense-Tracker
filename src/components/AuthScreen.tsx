import { useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  ArrowLeft,
  ArrowRight,
  AtSign,
  CheckCircle2,
  Eye,
  EyeOff,
  IndianRupee,
  KeyRound,
  Lock,
  LogIn,
  Mail,
  Play,
  ShieldCheck,
  Target,
  User,
  UserPlus,
  Wallet,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import {
  apiFetch,
  restoreWorkspaceViaVault,
  setAuthMode,
  setAuthToken,
  syncServerWorkspaceSnapshot,
} from '../lib/api';
import { auth, googleProvider } from '../lib/firebase';
import {
  activateDemoMode,
  clearStoreCache,
  deactivateDemoMode,
  ensureFirebaseUserWorkspace,
} from '../lib/firestoreStore';
import {
  findVaultAccount,
  setPersistedActiveEmail,
  updateVaultCredentials,
  verifySaltedVerifier,
} from '../lib/localVault';
import type { UserProfile } from '../types';

interface AuthScreenProps {
  onSuccess: (user: UserProfile) => void;
  embedded?: boolean;
}

type AuthTab = 'login' | 'register' | 'forgot';

export function AuthScreen({ onSuccess, embedded = false }: AuthScreenProps) {
  const [tab, setTab] = useState<AuthTab>('login');
  const [loading, setLoading] = useState<'form' | 'google' | 'demo' | null>(null);
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  // Login fields
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);

  // Register fields
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regRecoveryPin, setRegRecoveryPin] = useState('');
  const [regOpeningBalance, setRegOpeningBalance] = useState('');
  const [regMonthlyBudget, setRegMonthlyBudget] = useState('30000');
  const [showRegPwd, setShowRegPwd] = useState(false);

  // Forgot / Reset fields
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotPin, setForgotPin] = useState('');
  const [resetToken, setResetToken] = useState<string | null>(null);
  const [resetNewPwd, setResetNewPwd] = useState('');
  const [resetConfirmPwd, setResetConfirmPwd] = useState('');
  const [showResetPwd, setShowResetPwd] = useState(false);

  const switchTab = (next: AuthTab) => {
    setError('');
    setInfoMsg('');
    setTab(next);
    if (next !== 'forgot') {
      setResetToken(null);
      setForgotPin('');
      setResetNewPwd('');
      setResetConfirmPwd('');
    }
  };

  const clearOtherProvidersForServer = async () => {
    clearStoreCache();
    deactivateDemoMode();
    if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!loginIdentifier.trim() || !loginPassword) {
      setError('Enter your email or username and password.');
      return;
    }

    setLoading('form');
    try {
      await clearOtherProvidersForServer();
      const identifier = loginIdentifier.trim();
      try {
        const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            identifier,
            password: loginPassword,
          }),
        });
        setAuthToken(res.token || null);
        setAuthMode('server');
        setPersistedActiveEmail(res.user.email);
        await syncServerWorkspaceSnapshot({ password: loginPassword });
        onSuccess(res.user);
        return;
      } catch (primaryErr) {
        // Fallback: check local persistent vault if container DB restarted
        const vaultAcc = await findVaultAccount(identifier);
        const matchesVault = vaultAcc?.passwordVerifier
          ? await verifySaltedVerifier(loginPassword, vaultAcc.passwordVerifier)
          : false;

        if (!vaultAcc || !matchesVault || !vaultAcc.passwordVerifier) {
          throw primaryErr;
        }

        // Case 1: Account was auto-restored on boot with needs_password_rebind = 1
        try {
          const rebound = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({
              identifier,
              password: loginPassword,
              vaultVerifierSecret: vaultAcc.passwordVerifier.hash,
            }),
          });
          setAuthToken(rebound.token || null);
          setAuthMode('server');
          setPersistedActiveEmail(rebound.user.email);
          await syncServerWorkspaceSnapshot({ password: loginPassword });
          onSuccess(rebound.user);
          return;
        } catch {
          // Case 2: Account was wiped from server DB; restore snapshot & receipts & log in
          const restored = await restoreWorkspaceViaVault({
            vaultAcc,
            password: loginPassword,
            pinVerifierSecret: vaultAcc.recoveryPinVerifier?.hash,
          });
          onSuccess(restored.user);
          return;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoading(null);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');

    const username = regUsername.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,30}$/.test(username)) {
      setError('Username: 3–30 chars (letters, numbers, ., _, -).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(regEmail.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!/^\d{4,6}$/.test(regRecoveryPin.trim())) {
      setError('Set a 4–6 digit Recovery PIN for password reset.');
      return;
    }

    setLoading('form');
    try {
      await clearOtherProvidersForServer();
      const res = await apiFetch<{ token: string; user: UserProfile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          username,
          email: regEmail.trim(),
          password: regPassword,
          recoveryPin: regRecoveryPin.trim(),
          openingBalance: regOpeningBalance ? Number(regOpeningBalance) : 0,
          monthlyBudget: regMonthlyBudget ? Number(regMonthlyBudget) : 30000,
        }),
      });
      setAuthToken(res.token || null);
      setAuthMode('server');
      setPersistedActiveEmail(res.user.email);
      await syncServerWorkspaceSnapshot({
        password: regPassword,
        recoveryPin: regRecoveryPin.trim(),
      });
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setLoading(null);
    }
  };

  const handleVerifyForgotPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!forgotIdentifier.trim()) {
      setError('Enter your email or username.');
      return;
    }
    if (!/^\d{4,6}$/.test(forgotPin.trim())) {
      setError('Enter your 4–6 digit Recovery PIN.');
      return;
    }

    setLoading('form');
    try {
      const identifier = forgotIdentifier.trim();
      const pin = forgotPin.trim();
      try {
        const res = await apiFetch<{ verified: boolean; resetToken: string; message: string }>(
          '/api/auth/forgot-password',
          {
            method: 'POST',
            body: JSON.stringify({
              identifier,
              recoveryPin: pin,
            }),
          }
        );
        setResetToken(res.resetToken);
        setInfoMsg(res.message);
        return;
      } catch (primaryErr) {
        const vaultAcc = await findVaultAccount(identifier);
        const matchesPin = vaultAcc?.recoveryPinVerifier
          ? await verifySaltedVerifier(pin, vaultAcc.recoveryPinVerifier)
          : false;
        if (!vaultAcc || !matchesPin || !vaultAcc.recoveryPinVerifier) {
          throw primaryErr;
        }

        // Case 1: Account already exists with needs_pin_rebind = 1
        try {
          const rebound = await apiFetch<{ verified: boolean; resetToken: string; message: string }>(
            '/api/auth/forgot-password',
            {
              method: 'POST',
              body: JSON.stringify({
                identifier,
                recoveryPin: pin,
                pinVerifierSecret: vaultAcc.recoveryPinVerifier.hash,
              }),
            }
          );
          setResetToken(rebound.resetToken);
          setInfoMsg(rebound.message);
          return;
        } catch {
          // Case 2: Account wiped from server DB; restore snapshot & receipts first, then verify PIN
          await restoreWorkspaceViaVault({
            vaultAcc,
            recoveryPin: pin,
            vaultVerifierSecret: vaultAcc.passwordVerifier?.hash,
          });
          const res = await apiFetch<{ verified: boolean; resetToken: string; message: string }>(
            '/api/auth/forgot-password',
            {
              method: 'POST',
              body: JSON.stringify({
                identifier,
                recoveryPin: pin,
              }),
            }
          );
          setResetToken(res.resetToken);
          setInfoMsg(res.message);
          return;
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    if (!resetToken) {
      setError('Please verify your Recovery PIN first.');
      return;
    }
    if (resetNewPwd.length < 8) {
      setError('New password must be at least 8 characters.');
      return;
    }
    if (resetNewPwd !== resetConfirmPwd) {
      setError('Passwords do not match.');
      return;
    }

    setLoading('form');
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          token: resetToken,
          newPassword: resetNewPwd,
        }),
      });
      await updateVaultCredentials(forgotIdentifier.trim(), { password: resetNewPwd });
      setLoginIdentifier(forgotIdentifier.trim());
      setLoginPassword('');
      switchTab('login');
      setInfoMsg(res.message || 'Password updated! Sign in now.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(null);
    }
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfoMsg('');
    setLoading('google');
    try {
      clearStoreCache();
      deactivateDemoMode();
      setAuthToken(null);
      const credential = await signInWithPopup(auth, googleProvider);
      setAuthMode('firebase');
      const workspace = await ensureFirebaseUserWorkspace(credential.user, true);
      onSuccess(workspace.user);
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in closed.');
      } else if (code === 'auth/popup-blocked') {
        setError('Popup blocked — use Sign Up with email & password.');
      } else if (code === 'auth/unauthorized-domain' || code === 'auth/operation-not-allowed') {
        setError('Google sign-in unavailable here — use Sign Up with email & password.');
      } else {
        setError(err instanceof Error ? err.message : 'Google sign-in failed.');
      }
    } finally {
      setLoading(null);
    }
  };

  const handleDemo = async () => {
    setError('');
    setInfoMsg('');
    setLoading('demo');
    try {
      clearStoreCache();
      setAuthToken(null);
      if (auth.currentUser) {
        await signOut(auth).catch(() => {});
      }
      setAuthMode('demo');
      const demoUser = await activateDemoMode();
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
          ? 'mx-auto w-full max-w-[400px] text-slate-900 dark:text-slate-100'
          : 'relative z-10 flex min-h-screen items-center justify-center px-4 py-8 text-slate-900 dark:text-slate-100'
      }
    >
      <motion.div
        initial={{ opacity: 0, y: 10, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="w-full max-w-[400px] rounded-2xl border border-slate-200/80 bg-white/92 p-6 shadow-xl backdrop-blur-xl dark:border-slate-800/80 dark:bg-slate-900/92"
      >
        {/* Minimal Brand Header */}
        <div className="flex flex-col items-center text-center">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
            <Wallet className="h-5 w-5" />
          </div>
          <h1 className="font-display mt-2.5 text-lg font-bold tracking-tight text-slate-900 dark:text-white">
            PennyWise
          </h1>
        </div>

        {/* Mode Switcher */}
        {tab !== 'forgot' ? (
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-800/70">
            <button
              type="button"
              onClick={() => switchTab('login')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                tab === 'login'
                  ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => switchTab('register')}
              className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-all ${
                tab === 'register'
                  ? 'bg-white text-emerald-700 shadow-xs dark:bg-slate-900 dark:text-emerald-400'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
              }`}
            >
              <UserPlus className="h-3.5 w-3.5" />
              <span>Sign Up</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 flex items-center justify-between border-b border-slate-100 pb-2.5 dark:border-slate-800">
            <button
              type="button"
              onClick={() => switchTab('login')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
              <KeyRound className="h-3.5 w-3.5 text-emerald-600" />
              Reset Password
            </span>
          </div>
        )}

        {error && (
          <div className="mt-3.5 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">
            {error}
          </div>
        )}

        {infoMsg && (
          <div className="mt-3.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300">
            {infoMsg}
          </div>
        )}

        <AnimatePresence mode="wait">
          {tab === 'login' && (
            <motion.form
              key="login"
              initial={{ opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 6 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleLogin}
              className="mt-4 space-y-3"
            >
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="Email or username"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showLoginPwd ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPwd((s) => !s)}
                  aria-label={showLoginPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showLoginPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    setForgotIdentifier(loginIdentifier);
                    switchTab('forgot');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 hover:text-emerald-800 dark:text-emerald-400 dark:hover:text-emerald-300"
                >
                  <KeyRound className="h-3 w-3" />
                  <span>Forgot password?</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={loading !== null}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" />
                <span>{loading === 'form' ? 'Signing in...' : 'Sign In'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </motion.form>
          )}

          {tab === 'register' && (
            <motion.form
              key="register"
              initial={{ opacity: 0, x: 6 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleRegister}
              className="mt-4 space-y-2.5"
            >
              <div className="relative">
                <AtSign className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  placeholder="Username (e.g. ankit_94)"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  autoComplete="email"
                  placeholder="Email address"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showRegPwd ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Set password (8+ chars)"
                  value={regPassword}
                  onChange={(e) => setRegPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowRegPwd((s) => !s)}
                  aria-label={showRegPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showRegPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="relative">
                <CheckCircle2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showRegPwd ? 'text' : 'password'}
                  required
                  autoComplete="new-password"
                  placeholder="Confirm password"
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Recovery PIN (4-6 digits)"
                  value={regRecoveryPin}
                  onChange={(e) => setRegRecoveryPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-20 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
                <span className="pointer-events-none absolute right-2.5 top-2.5 inline-flex items-center gap-1 rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  Reset
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="relative">
                  <IndianRupee className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="Balance"
                    value={regOpeningBalance}
                    onChange={(e) => setRegOpeningBalance(e.target.value)}
                    className="font-mono-num w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-7 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                  />
                </div>
                <div className="relative">
                  <Target className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="number"
                    min="1"
                    step="1"
                    placeholder="Budget"
                    value={regMonthlyBudget}
                    onChange={(e) => setRegMonthlyBudget(e.target.value)}
                    className="font-mono-num w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2 pl-7 pr-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading !== null}
                className="mt-1 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
              >
                <UserPlus className="h-4 w-4" />
                <span>{loading === 'form' ? 'Creating...' : 'Create Account'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </motion.form>
          )}

          {tab === 'forgot' && !resetToken && (
            <motion.form
              key="forgot-verify"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleVerifyForgotPin}
              className="mt-4 space-y-3"
            >
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  required
                  placeholder="Email or username"
                  value={forgotIdentifier}
                  onChange={(e) => setForgotIdentifier(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <div className="relative">
                <KeyRound className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="Recovery PIN (4-6 digits)"
                  value={forgotPin}
                  onChange={(e) => setForgotPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={loading !== null}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{loading === 'form' ? 'Verifying...' : 'Verify PIN'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </motion.form>
          )}

          {tab === 'forgot' && resetToken && (
            <motion.form
              key="forgot-reset"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16 }}
              onSubmit={handleResetPassword}
              className="mt-4 space-y-3"
            >
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  required
                  placeholder="New password (8+ chars)"
                  value={resetNewPwd}
                  onChange={(e) => setResetNewPwd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowResetPwd((s) => !s)}
                  aria-label={showResetPwd ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-2.5 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showResetPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="relative">
                <CheckCircle2 className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
                <input
                  type={showResetPwd ? 'text' : 'password'}
                  required
                  placeholder="Confirm new password"
                  value={resetConfirmPwd}
                  onChange={(e) => setResetConfirmPwd(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-2.5 pl-9 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800/80 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={loading !== null}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition-all hover:bg-emerald-700 active:scale-[0.99] disabled:opacity-60"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{loading === 'form' ? 'Updating...' : 'Save New Password'}</span>
              </button>
            </motion.form>
          )}
        </AnimatePresence>

        {/* Quick Options */}
        <div className="mt-4 flex items-center gap-2.5">
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
          <span className="text-[11px] font-medium text-slate-400">or</span>
          <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={handleDemo}
            disabled={loading !== null}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs font-semibold text-slate-700 transition-all hover:border-emerald-300 hover:bg-emerald-50/60 hover:text-emerald-800 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30 dark:hover:text-emerald-300 disabled:opacity-60"
          >
            <Play className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>{loading === 'demo' ? 'Loading...' : 'Demo'}</span>
          </button>

          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={loading !== null}
            className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50/90 px-3 py-2 text-xs font-semibold text-slate-700 transition-all hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:bg-slate-800 disabled:opacity-60"
          >
            <svg className="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
            <span>{loading === 'google' ? 'Connecting...' : 'Google'}</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
}
