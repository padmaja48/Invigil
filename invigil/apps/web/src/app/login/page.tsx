'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';
import { useAuth, dashboardPath } from '@/lib/auth';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { ThemeToggle } from '@/components/layout/theme-toggle';
import { Logo } from '@/components/brand/logo';
import { CheckCircle2, ChevronRight, KeyRound } from 'lucide-react';

const BENEFITS = [
  'AI-powered integrity monitoring',
  'Live invigilation dashboard',
  'Coding & SQL assessments',
  'Enterprise RBAC & audit logs',
];

const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@invigil.dev', password: 'admin1234' },
  { label: 'Trainer', email: 'trainer@invigil.dev', password: 'admin1234' },
  { label: 'Invigilator', email: 'invigilator@invigil.dev', password: 'admin1234' },
  { label: 'Evaluator', email: 'evaluator@invigil.dev', password: 'admin1234' },
  { label: 'Student', email: 'priya@example.com', password: 'Candidate@123' },
];

export default function LoginPage() {
  const { login, loginOtp, loginGoogle } = useAuth();
  const router = useRouter();
  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [recoveryMode, setRecoveryMode] = useState<'signin' | 'forgot' | 'reset'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get('resetToken');
    if (token) {
      setResetToken(token);
      setRecoveryMode('reset');
    }
  }, []);

  async function finishLogin() {
    const raw = localStorage.getItem('invigil_auth');
    const role = raw ? JSON.parse(raw).user.role : 'CANDIDATE';
    router.push(dashboardPath(role));
  }

  async function handlePassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(email, password);
      await finishLogin();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid email or password';
      setError(
        msg === 'Failed to fetch'
          ? 'Cannot reach the API. Start the stack with: npm run dev (from the project root).'
          : msg,
      );
    } finally {
      setLoading(false);
    }
  }

  async function handleForgotPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');
    try {
      await api.forgotPassword(email);
      setNotice('If an account exists, a reset link has been sent.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not request password reset';
      setError(msg === 'Failed to fetch' ? 'Cannot reach the API. Run npm run dev from the project root.' : msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    setNotice('');
    try {
      await api.resetPassword(resetToken, newPassword);
      setNotice('Password updated. You can sign in now.');
      setPassword('');
      setNewPassword('');
      setRecoveryMode('signin');
      window.history.replaceState(null, '', '/login');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reset password';
      setError(msg === 'Failed to fetch' ? 'Cannot reach the API. Run npm run dev from the project root.' : msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpRequest() {
    setLoading(true);
    setError('');
    try {
      await api.requestOtp(email);
      setOtpSent(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not send OTP';
      setError(msg === 'Failed to fetch' ? 'Cannot reach the API. Run npm run dev from the project root.' : msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleOtpVerify(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      await loginOtp(email, otp);
      await finishLogin();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid verification code';
      setError(msg === 'Failed to fetch' ? 'Cannot reach the API. Run npm run dev from the project root.' : msg);
    } finally {
      setLoading(false);
    }
  }

  async function handleGoogleDemo() {
    setLoading(true);
    setError('');
    try {
      await loginGoogle({ email: 'admin@invigil.dev', name: 'Super Admin', googleId: 'demo-google-admin' });
      await finishLogin();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  }

  function fillDemoAccount(account: (typeof DEMO_ACCOUNTS)[number]) {
    setRecoveryMode('signin');
    setMode('password');
    setEmail(account.email);
    setPassword(account.password);
    setError('');
    setNotice(`${account.label} demo credentials filled.`);
  }

  return (
    <div className="min-h-screen flex bg-background">
      {/* Left panel */}
      <div className="hidden lg:flex flex-1 relative flex-col justify-between p-12 border-r border-border/80 bg-background-secondary/50 overflow-hidden">
        <div className="absolute inset-0 dot-bg opacity-30" />
        <div className="relative space-y-8">
          <Logo />
          <div className="max-w-[640px] overflow-hidden rounded-2xl border border-border/80 bg-background shadow-soft">
            <img
              src="/front.png"
              alt="Live assessment monitoring dashboard preview"
              className="h-auto max-h-[34vh] w-full object-cover object-center"
            />
          </div>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-[32px] font-semibold tracking-tight leading-tight">
            Secure assessments at enterprise scale
          </h2>
          <p className="mt-4 text-[15px] text-muted-foreground leading-relaxed">
            Trusted by hiring teams, universities, and certification bodies for high-stakes online examinations.
          </p>
          <ul className="mt-8 space-y-3">
            {BENEFITS.map((b) => (
              <li key={b} className="flex items-center gap-2.5 text-[13px] text-muted-foreground">
                <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                {b}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-[12px] text-muted-foreground">© 2026 Invigil Inc.</p>
      </div>

      {/* Right panel */}
      <div className="flex-1 flex flex-col min-h-screen">
        <div className="flex items-center justify-between p-6">
          <div className="lg:hidden"><Logo size="sm" /></div>
          <div className="ml-auto"><ThemeToggle /></div>
        </div>

        <div className="flex-1 flex items-center justify-center px-6 pb-12">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="w-full max-w-[380px]"
          >
            <div className="mb-8">
              <h1 className="text-[24px] font-semibold tracking-tight">Sign in to Invigil</h1>
              <p className="text-[13px] text-muted-foreground mt-1.5">Enter your credentials to access your workspace</p>
            </div>

            {recoveryMode === 'signin' && (
              <div className="flex rounded-lg border border-border/80 p-0.5 bg-background-secondary mb-6">
                {(['password', 'otp'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={`flex-1 h-8 rounded-md text-[12px] font-medium transition-colors ${
                      mode === m ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {m === 'password' ? 'Email & password' : 'One-time code'}
                  </button>
                ))}
              </div>
            )}

            {notice && <p className="mb-4 text-[13px] text-primary">{notice}</p>}

            {recoveryMode === 'forgot' ? (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="forgot-email" className="text-[13px]">Work email</Label>
                  <Input id="forgot-email" type="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required className="h-10 bg-background" />
                </div>
                {error && <p className="text-[13px] text-destructive">{error}</p>}
                <Button type="submit" className="w-full h-10 text-[13px] font-medium" disabled={loading}>
                  {loading ? 'Sending…' : 'Send reset link'}
                </Button>
                <Button type="button" variant="ghost" className="w-full h-9 text-[12px]" onClick={() => { setRecoveryMode('signin'); setError(''); }}>
                  Back to sign in
                </Button>
              </form>
            ) : recoveryMode === 'reset' ? (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="new-password" className="text-[13px]">New password</Label>
                  <Input id="new-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} className="h-10 bg-background" />
                </div>
                {error && <p className="text-[13px] text-destructive">{error}</p>}
                <Button type="submit" className="w-full h-10 text-[13px] font-medium" disabled={loading}>
                  {loading ? 'Updating…' : 'Update password'}
                </Button>
                <Button type="button" variant="ghost" className="w-full h-9 text-[12px]" onClick={() => { setRecoveryMode('signin'); setError(''); }}>
                  Back to sign in
                </Button>
              </form>
            ) : mode === 'password' ? (
              <form onSubmit={handlePassword} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="email" className="text-[13px]">Work email</Label>
                  <Input id="email" type="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required className="h-10 bg-background" />
                </div>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="password" className="text-[13px]">Password</Label>
                    <button type="button" className="text-[12px] text-primary hover:underline" onClick={() => { setRecoveryMode('forgot'); setError(''); setNotice(''); }}>
                      Forgot?
                    </button>
                  </div>
                  <Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required className="h-10 bg-background" />
                </div>
                {error && <p className="text-[13px] text-destructive">{error}</p>}
                <Button type="submit" className="w-full h-10 text-[13px] font-medium" disabled={loading}>
                  {loading ? 'Signing in…' : 'Continue'}
                </Button>
              </form>
            ) : (
              <form onSubmit={handleOtpVerify} className="space-y-4">
                <div className="space-y-1.5">
                  <Label htmlFor="otp-email" className="text-[13px]">Work email</Label>
                  <Input id="otp-email" type="email" placeholder="you@company.com" value={email} onChange={(e) => setEmail(e.target.value)} required className="h-10 bg-background" />
                </div>
                {!otpSent ? (
                  <Button type="button" className="w-full h-10 text-[13px]" onClick={handleOtpRequest} disabled={loading || !email}>
                    Send verification code
                  </Button>
                ) : (
                  <>
                    <div className="space-y-1.5">
                      <Label htmlFor="otp" className="text-[13px]">Verification code</Label>
                      <Input id="otp" value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="000000" className="h-10 bg-background tracking-widest" required />
                    </div>
                    <Button type="submit" className="w-full h-10 text-[13px]" disabled={loading}>Verify & sign in</Button>
                  </>
                )}
                {error && <p className="text-[13px] text-destructive">{error}</p>}
              </form>
            )}

            {recoveryMode === 'signin' && (
              <div className="mt-6 rounded-xl border bg-background-secondary/60 p-4 shadow-soft">
                <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wide text-foreground">
                  <KeyRound className="h-3.5 w-3.5 text-primary" />
                  Demo access - click to fill
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {DEMO_ACCOUNTS.map((account) => (
                    <button
                      key={account.email}
                      type="button"
                      onClick={() => fillDemoAccount(account)}
                      className="group flex min-w-0 items-center justify-between gap-3 rounded-lg border bg-background px-3 py-2.5 text-left transition-colors hover:border-primary/50 hover:bg-primary/5"
                    >
                      <span className="min-w-0">
                        <span className="block text-[13px] font-semibold leading-tight">{account.label}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">{account.email}</span>
                      </span>
                      <span className="flex shrink-0 items-center gap-1 text-[11px] font-semibold text-primary">
                        Use
                        <ChevronRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t" /></div>
              <div className="relative flex justify-center text-xs uppercase"><span className="bg-background px-2 text-muted-foreground">or</span></div>
            </div>

            <Button type="button" variant="outline" className="w-full h-10 text-[13px]" onClick={handleGoogleDemo} disabled={loading}>
              Continue with Google
            </Button>
            <p className="text-[11px] text-muted-foreground text-center mt-2">Demo mode — links existing admin account</p>
          </motion.div>
        </div>
      </div>
    </div>
  );
}
