import { authCopy, authRequestMessage, authResponseMessage } from '../authMessages';
import { useAuthFields } from './AuthFormFeedback';
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { loginCopy, loginErrorFeedback, type LoginFeedback } from '../loginFeedback';
import './LoginCard.css';
import { AuthToast } from './AuthToast';
import {
  CheckCircle2,
  AlertCircle,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LoaderCircle,
  ArrowLeft
} from 'lucide-react';
import { authService, AuthUser } from '../../../services/authService';
import { ActiveNavScreen } from '../../../types/mining';

interface LoginViewProps {
  onLoginSuccess: (user: AuthUser, destinationScreen: ActiveNavScreen) => void;
  onNavigateHome?: () => void;
  onNavigateRegister?: () => void;
  onNavigateForgotPassword?: () => void;
  onNavigateActivate?: () => void;
}

declare global {
  interface Window { google?: any; }
}

export const LoginView: React.FC<LoginViewProps> = ({
  onLoginSuccess,
  onNavigateHome,
  onNavigateRegister,
  onNavigateForgotPassword,
  onNavigateActivate
}) => {
  const fields = useAuthFields({ identifier: { required: loginCopy.emailRequired }, passcode: { required: loginCopy.passwordRequired } });
  const sessionState = useSyncExternalStore(authService.subscribe, authService.getSnapshot);
  const ownsSessionNotice = sessionState.status === 'anonymous' && sessionState.noticeKind !== 'success' && Boolean(sessionState.notice);
  const ownsStoreNotice = ownsSessionNotice && sessionState.notice === authCopy.storeInactive;
  const [inheritedNoticeDismissed, setInheritedNoticeDismissed] = useState(false);
  const [identifier, setIdentifier] = useState('');
  const [passcode, setPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'email' | 'google' | 'otp' | null>(null);
  const busyRef = useRef<typeof busy>(null);
  const mounted = useRef(true);
  const googlePhase = useRef<'prompt' | 'request' | null>(null);
  const [googleStage, setGoogleStage] = useState<'prompt' | 'request' | null>(null);
  const googleCallback = useRef<((response: { credential?: string }) => void) | null>(null);
  const googleStartTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [emailFeedback, setEmailFeedback] = useState<LoginFeedback | null>(null);
  const [googleFeedback, setGoogleFeedback] = useState<LoginFeedback | null>(null);
  const [otpFeedback, setOtpFeedback] = useState<LoginFeedback | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const [googlePending] = useState<{ token: string; email: string } | null>(null);
  const [googleOtp, setGoogleOtp] = useState('');
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<'email' | 'confirm'>('email');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotPassword, setForgotPassword] = useState('');
  const [forgotConfirm, setForgotConfirm] = useState('');
  const [forgotMessage, setForgotMessage] = useState<string | null>(null);
  const [forgotError, setForgotError] = useState<string | null>(null);
  const [forgotLoading, setForgotLoading] = useState(false);
  const googleInitialized = useRef(false);


  useEffect(() => {
    if (document.getElementById('google-identity-services')) return;
    const script = document.createElement('script');
    script.id = 'google-identity-services';
    script.src = 'https://accounts.google.com/gsi/client?hl=en';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
    return () => { script.remove(); };
  }, []);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      clearTimeout(googleStartTimer.current);
      googleCallback.current = null;
      if (googlePhase.current === 'prompt') { try { window.google?.accounts?.id?.cancel?.(); } catch { /* Ignore provider cleanup failures. */ } }
    };
  }, []);

  const begin = (action: NonNullable<typeof busy>) => {
    if (busyRef.current) return false;
    busyRef.current = action;
    setBusy(action);
    setSuccessNotice(null);
    setInheritedNoticeDismissed(true);
    // Keep only the feedback channel across the session boundary's remount.
    window.history.replaceState({ ...window.history.state, loginFeedbackProvider: action === 'email' ? 'email' : 'google' }, '');
    return true;
  };
  const finish = () => {
    busyRef.current = null;
    googlePhase.current = null;
    if (mounted.current) { setBusy(null); setGoogleStage(null); }
  };
  const cancelGoogle = () => {
    if (googlePhase.current !== 'prompt') return;
    googleCallback.current = null;
    clearTimeout(googleStartTimer.current);
    try { window.google?.accounts?.id?.cancel?.(); } catch { /* Cancellation still restores local controls. */ }
    finally { finish(); setGoogleFeedback(null); }
  };

  const handleGoogleLogin = () => {
    if (!begin('google')) return;
    setEmailFeedback(null);
    setGoogleFeedback(null);
    googlePhase.current = 'prompt';
    setGoogleStage('prompt');
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '190316473848-mv2i3hg2d7qv9v332t61o4ugfj9kfpt7.apps.googleusercontent.com';
    const start = () => {
      if (!mounted.current || busyRef.current !== 'google') return;
      if (!window.google?.accounts?.id) {
        setGoogleFeedback(loginErrorFeedback(authCopy.googleUnavailable, 'google'));
        finish();
        return;
      }
      googleCallback.current = async (response: { credential?: string }) => {
        if (!mounted.current || busyRef.current !== 'google' || googlePhase.current !== 'prompt') return;
        if (!response.credential) {
          setGoogleFeedback(loginErrorFeedback(undefined, 'google'));
          finish();
          return;
        }
        googlePhase.current = 'request';
        setGoogleStage('request');
        try {
          const user = await authService.loginGoogle(response.credential);
          setSuccessNotice('Signed in successfully.');
          onLoginSuccess(user, user.defaultScreen);
        } catch (error) {
          if (mounted.current) setGoogleFeedback(loginErrorFeedback(error instanceof Error ? error.message : undefined, 'google'));
        } finally { finish(); }
      };
      try {
        if (!googleInitialized.current) {
          window.google.accounts.id.initialize({ client_id: clientId, callback: (response: { credential?: string }) => googleCallback.current?.(response) });
          googleInitialized.current = true;
        }
        window.google.accounts.id.prompt((notification: any) => {
          if (!mounted.current || googlePhase.current !== 'prompt') return;
          if (notification.isNotDisplayed?.()) {
            setGoogleFeedback(loginErrorFeedback(authCopy.googleUnavailable, 'google'));
            finish();
          } else if (notification.isSkippedMoment?.() || notification.isDismissedMoment?.()) {
            finish();
          }
        });
      } catch {
        setGoogleFeedback(loginErrorFeedback(undefined, 'google'));
        finish();
      }
    };
    if (window.google?.accounts?.id) start(); else googleStartTimer.current = setTimeout(start, 500);
  };

  const verifyGoogleRegistration = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!googlePending || busyRef.current) return;
    if (!/^\d{6}$/.test(googleOtp)) {
      fields.setError('google-otp', authCopy.otpFormat);
      document.getElementById('google-otp')?.focus();
      return;
    }
    if (!begin('otp')) return;
    setOtpFeedback(null);
    try {
      const verify = await fetch('/api/auth/otp/verify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: googlePending.email, otp: googleOtp }) });
      if (!verify.ok) {
        setOtpFeedback({ kind: 'error', title: 'Unable to verify code', message: await authResponseMessage('verify', verify) });
        return;
      }
      const user = await authService.loginGoogle(googlePending.token);
      onLoginSuccess(user, user.defaultScreen);
    } catch (error) {
      setOtpFeedback(loginErrorFeedback(error instanceof TypeError ? authCopy.network : error instanceof Error ? error.message : undefined, 'google'));
    } finally { finish(); }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    if (!identifier.trim() || !passcode) {
      if (!identifier.trim()) fields.setError('identifier', loginCopy.emailRequired);
      if (!passcode) fields.setError('passcode', loginCopy.passwordRequired);
      document.getElementById(!identifier.trim() ? 'identifier' : 'passcode')?.focus();
      return;
    }
    if (!begin('email')) return;
    setEmailFeedback(null);
    setGoogleFeedback(null);
    try {
      const response = await authService.login({ email: identifier.trim(), password: passcode });
      if (response.success && response.user) {
        setSuccessNotice('Signed in successfully.');
        onLoginSuccess(response.user, response.user.defaultScreen);
      } else {
        setEmailFeedback(loginErrorFeedback(response.error));
      }
    } catch {
      setEmailFeedback(loginErrorFeedback(authCopy.network));
    } finally { finish(); }
  };

  const inheritedFeedback: LoginFeedback | null = ownsSessionNotice && !inheritedNoticeDismissed
    ? ownsStoreNotice ? loginErrorFeedback(authCopy.storeInactive) : sessionState.notice === 'Your account session is no longer available. Please sign in again.'
      ? { kind: 'warning', title: 'Session expired', message: 'Please sign in again.' }
      : { kind: 'warning', title: 'Session notice', message: sessionState.notice }
    : null;
  const inheritedFromGoogle = window.history.state?.loginFeedbackProvider === 'google';
  const shownEmailFeedback = emailFeedback ?? (!inheritedFromGoogle ? inheritedFeedback : null);
  const shownGoogleFeedback = googleFeedback ?? (inheritedFromGoogle ? inheritedFeedback : null);
  const toastFeedback = shownGoogleFeedback ?? shownEmailFeedback;
  const dismissLoginToast = useCallback(() => {
    setEmailFeedback(null);
    setGoogleFeedback(null);
    setInheritedNoticeDismissed(true);
  }, []);

  const requestPasswordReset = async (event: React.FormEvent) => {
    event.preventDefault(); setForgotLoading(true); setForgotError(null); setForgotMessage(null);
    const result = await authService.requestPasswordReset(forgotEmail.trim());
    setForgotLoading(false);
    if (!result.success) { setForgotError(result.message); return; }
    setForgotStep('confirm'); setForgotMessage(authCopy.resetRequested);
  };

  const confirmPasswordReset = async (event: React.FormEvent) => {
    event.preventDefault(); setForgotLoading(true); setForgotError(null); setForgotMessage(null);
    if (forgotPassword !== forgotConfirm) { setForgotLoading(false); setForgotError('Passwords do not match.'); return; }
    const result = await authService.confirmPasswordReset(forgotEmail.trim(), forgotOtp.trim(), forgotPassword);
    setForgotLoading(false);
    if (!result.success) { setForgotError(result.message); return; }
    setForgotMessage('Password reset successfully. You can sign in now.'); setForgotStep('email'); setForgotOtp(''); setForgotPassword(''); setForgotConfirm('');
  };

  return (
    <div className="login-page relative bg-[#102019] text-[#191C1B] selection:bg-[#1E3A2F] selection:text-white antialiased font-sans">
      {toastFeedback && <AuthToast key={toastFeedback.kind + toastFeedback.title + toastFeedback.message}
        {...toastFeedback} duration={inheritedFeedback && !ownsStoreNotice && !emailFeedback && !googleFeedback ? null : 6000}
        id={shownGoogleFeedback ? 'login-google-feedback' : 'login-email-feedback'} onDismiss={dismissLoginToast} />}
      {forgotOpen && <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E3A2F]/35 p-4"><div className="w-full max-w-lg rounded-3xl border border-[#E7E2D8] bg-[#FFFDFB] p-7 shadow-2xl"><div className="mb-6 flex items-start justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.16em] text-[#707973]">Account recovery</p><h2 className="mt-1 text-2xl font-bold text-[#191C1B]">Reset your password</h2><p className="mt-1 text-sm text-[#707973]">Recover access securely in three simple steps.</p></div><button type="button" onClick={() => setForgotOpen(false)} className="text-xl text-[#707973]">✕</button></div><div className="mb-7 grid grid-cols-3 gap-2">{['Email', 'Verification code', 'New password'].map((label, index) => { const active = (forgotStep === 'email' && index === 0) || (forgotStep === 'confirm' && index > 0); return <div key={label} className="text-center"><div className={`mx-auto flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold ${active ? 'bg-[#1E3A2F] text-white' : 'bg-[#E6EDF6] text-[#68809F]'}`}>{index + 1}</div><p className={`mt-2 text-[11px] font-semibold ${active ? 'text-[#1E3A2F]' : 'text-[#89938F]'}`}>{label}</p></div>; })}</div>{forgotError && <div role="alert" className="mb-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{forgotError}</div>}{forgotMessage && <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{forgotMessage}</div>}{forgotStep === 'email' ? <form onSubmit={requestPasswordReset} className="space-y-5"><p className="text-sm leading-6 text-[#707973]">Enter the email address linked to your account. If eligible, we will send a 6-digit verification code.</p><label className="block text-sm font-semibold">Email address<input required type="email" value={forgotEmail} onChange={e => setForgotEmail(e.target.value)} placeholder="yourname@example.com" className="mt-2 w-full rounded-xl border border-[#E1D8D6] bg-white p-3 outline-none focus:border-[#1E3A2F]" /></label><button disabled={forgotLoading} className="w-full rounded-xl bg-[#1E3A2F] px-4 py-3.5 font-semibold text-white disabled:opacity-60">{forgotLoading ? 'Sending…' : 'Send verification code →'}</button></form> : <form onSubmit={confirmPasswordReset} className="space-y-4"><p className="text-sm leading-6 text-[#707973]">Enter the code sent to <strong>{forgotEmail}</strong>, then create a new secure password.</p><label className="block text-sm font-semibold">Verification code<input required inputMode="numeric" pattern="[0-9]{6}" maxLength={6} value={forgotOtp} onChange={e => setForgotOtp(e.target.value)} placeholder="000000" className="mt-2 w-full rounded-xl border border-[#E1D8D6] bg-white p-3 tracking-[0.3em] outline-none focus:border-[#1E3A2F]" /></label><label className="block text-sm font-semibold">New password<input required minLength={12} type="password" value={forgotPassword} onChange={e => setForgotPassword(e.target.value)} placeholder="At least 12 characters" className="mt-2 w-full rounded-xl border border-[#E1D8D6] bg-white p-3 outline-none focus:border-[#1E3A2F]" /></label><label className="block text-sm font-semibold">Confirm new password<input required minLength={12} type="password" value={forgotConfirm} onChange={e => setForgotConfirm(e.target.value)} placeholder="Re-enter your password" className="mt-2 w-full rounded-xl border border-[#E1D8D6] bg-white p-3 outline-none focus:border-[#1E3A2F]" /></label><button disabled={forgotLoading} className="w-full rounded-xl bg-[#1E3A2F] px-4 py-3.5 font-semibold text-white disabled:opacity-60">{forgotLoading ? 'Resetting…' : 'Reset password →'}</button><button type="button" onClick={() => setForgotStep('email')} className="w-full text-center text-sm font-semibold text-[#1E3A2F] hover:underline">Use a different email</button></form>}</div></div>}
      {/* BEGIN: FullScreenVideoBackground */}
      <video
        className="fixed inset-0 w-full h-full object-cover z-0"
        src="/videos/login-hero.mp4"
        autoPlay
        muted
        loop
        playsInline
        preload="auto"
      />
      {/* Light cinematic overlays */}
      <div className="fixed inset-0 z-0 pointer-events-none bg-gradient-to-r from-[#0B1812]/80 via-[#0B1812]/25 to-transparent" />
      <div className="fixed inset-x-0 bottom-0 h-1/3 z-0 pointer-events-none bg-gradient-to-t from-[#0B1812]/75 to-transparent" />
      <div className="fixed inset-0 z-0 pointer-events-none bg-[#1E3A2F]/10" />
      {/* END: FullScreenVideoBackground */}

      <div className="login-screen relative z-10">
        {/* BEGIN: MainHeader */}
        <header className="login-header flex items-center justify-between" data-purpose="brand-header">
          <a href="/customer-home" className="login-brand flex items-center gap-3 text-white"
            onClick={event => { if (onNavigateHome && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onNavigateHome(); } }}>
            <div className="w-11 h-11 rounded-xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center shadow-lg">
              <svg className="w-5 h-5 text-emerald-100" fill="currentColor" viewBox="0 0 24 24">
                <path d="M4 4h7v7H4V4zm9 0h7v7h-7V4zm-9 9h7v7H4v-7zm9 0h7v7h-7v-7z"></path>
              </svg>
            </div>
            <div>
              <span className="block text-sm font-bold tracking-[0.2em] uppercase leading-tight">RetailSpace</span>
              <span className="block text-[10px] font-medium tracking-wide uppercase text-white/65">Operations Platform</span>
            </div>
          </a>
          <span className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/10 backdrop-blur-md border border-white/20 text-[10px] font-semibold tracking-wider uppercase text-white">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-300" />
            Online system
          </span>
        </header>
        {/* END: MainHeader */}

        <div className="login-content grid grid-cols-1">
          {/* BEGIN: HeroText */}
          <section className="hidden lg:block text-white" data-purpose="hero-text">
            <h2 className="text-5xl xl:text-6xl font-bold tracking-tight leading-[1.05] drop-shadow-[0_4px_24px_rgba(0,0,0,0.35)]">
              Retail operations{' '}
              <span className="bg-gradient-to-r from-emerald-200 via-[#CAEADA] to-white bg-clip-text text-transparent">
                precise &amp; optimized.
              </span>
            </h2>
            <p className="mt-6 text-base text-white/75 max-w-xl leading-relaxed">
              Access catalog administration, optimize retail floor layouts, and monitor inventory performance in real time.
            </p>

            <div className="mt-10 grid grid-cols-3 gap-4 max-w-xl">
              {[
                { v: '100%', l: 'Role-based access' },
                { v: 'Instant', l: 'Data synchronization' },
                { v: 'Secure', l: 'Multi-layer protection' }
              ].map((it) => (
                <div key={it.l} className="rounded-2xl bg-white/10 backdrop-blur-xl border border-white/20 px-4 py-4 shadow-[0_8px_30px_rgba(0,0,0,0.25)] hover:bg-white/15 hover:-translate-y-0.5 transition-all duration-300">
                  <div className="text-2xl font-bold leading-none">{it.v}</div>
                  <div className="mt-2 text-[10px] uppercase tracking-wider text-white/65">{it.l}</div>
                </div>
              ))}
            </div>
          </section>
          {/* END: HeroText */}

          {/* BEGIN: MainContentSection / LoginCard */}
          <main className="login-auth-container w-full mx-auto lg:mr-0 flex flex-col items-center" data-purpose="auth-container">
            <div className="login-card" data-purpose="login-card" data-session-notice-inline={ownsSessionNotice || undefined}>
              <a href="/customer-home" className="login-back" aria-disabled={Boolean(busy)} tabIndex={busy ? -1 : undefined}
                onClick={event => { if (busy) { event.preventDefault(); return; } if (onNavigateHome && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) { event.preventDefault(); onNavigateHome(); } }}>
                <span className="login-back-icon"><ArrowLeft aria-hidden="true" /></span>Back to home
              </a>
              <h1>Sign in to your account</h1>
              <p className="login-subtitle">Enter your email and password to continue.</p>
              <form {...fields.form} onSubmit={handleSubmit} aria-busy={busy === 'email'} data-login-email-form>
                <div className="login-field">
                  <label className="login-label" htmlFor="identifier">Email address</label>
                  <div className="login-input-wrap">
                    <Mail aria-hidden="true" className="login-input-icon" />
                    <input {...fields.input('identifier')} id="identifier" name="email" type="email" required autoComplete="username" autoCapitalize="none" spellCheck={false}
                      placeholder="Enter your email address" className="login-input" disabled={Boolean(busy)} value={identifier}
                      onChange={event => setIdentifier(event.target.value)} />
                  </div>
                  {fields.message('identifier')}
                </div>
                <div className="login-field">
                  <label className="login-label" htmlFor="passcode">Password</label>
                  <div className="login-input-wrap">
                    <Lock aria-hidden="true" className="login-input-icon" />
                    <input {...fields.input('passcode')} id="passcode" name="password" type={showPassword ? 'text' : 'password'} required autoComplete="current-password"
                      placeholder="Enter your password" className="login-input login-password" disabled={Boolean(busy)} value={passcode}
                      onChange={event => setPasscode(event.target.value)} />
                    <button type="button" id="toggle-password-btn" className="login-password-toggle" disabled={Boolean(busy)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} aria-controls="passcode" onClick={() => setShowPassword(value => !value)}>
                      {showPassword ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
                    </button>
                  </div>
                  {fields.message('passcode')}
                </div>
                <div className="login-forgot"><button type="button" disabled={Boolean(busy)} className="login-text-action" onClick={() => onNavigateForgotPassword ? onNavigateForgotPassword() : setForgotOpen(true)}>Forgot password?</button></div>
                {successNotice && <div className="login-feedback login-feedback-success" role="status"><CheckCircle2 aria-hidden="true" /><p>{successNotice}</p></div>}
                <button type="submit" className="login-button login-primary" disabled={Boolean(busy)}>
                  {busy === 'email' && <LoaderCircle aria-hidden="true" className="login-spinner animate-spin" />}
                  {busy === 'email' ? 'Signing in...' : 'Sign in'}
                </button>
              </form>
              <div className="login-divider">or continue with</div>
              <button type="button" className="login-button login-google" disabled={Boolean(busy)} onClick={handleGoogleLogin} aria-busy={busy === 'google'}>
                {busy === 'google' ? <LoaderCircle aria-hidden="true" className="login-spinner animate-spin" /> :
                  <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                    <path d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" fill="#4285F4" />
                    <path d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" fill="#34A853" />
                    <path d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.02 0 12s.45 3.82 1.25 5.42l4.03-3.15z" fill="#FBBC05" />
                    <path d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" fill="#EA4335" />
                  </svg>}
                {busy === 'google' ? (googleStage === 'request' ? 'Signing in...' : 'Connecting to Google...') : 'Continue with Google'}
              </button>
              {busy === 'google' && googleStage === 'prompt' && <div className="login-google-feedback">
                {busy === 'google' && googleStage === 'prompt' && <button type="button" className="login-text-action" onClick={cancelGoogle}>Cancel Google sign-in</button>}
              </div>}
              {googlePending && <form {...fields.form} className="login-otp" onSubmit={verifyGoogleRegistration} aria-busy={busy === 'otp'}>
                <p>Enter the verification code sent to your email.</p>
                <label className="login-label" htmlFor="google-otp">Verification code</label>
                <input {...fields.input('google-otp')} id="google-otp" className="login-input" value={googleOtp} onChange={event => { setGoogleOtp(event.target.value.replace(/\D/g, '').slice(0, 6)); setOtpFeedback(null); }} required pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="6-digit code" disabled={Boolean(busy)} />
                {fields.message('google-otp')}
                {otpFeedback && <LoginFeedbackView feedback={otpFeedback} id="login-google-otp-feedback" />}
                <button type="submit" className="login-button login-primary" disabled={Boolean(busy)}>{busy === 'otp' && <LoaderCircle aria-hidden="true" className="login-spinner animate-spin" />}{busy === 'otp' ? 'Verifying...' : 'Verify and continue'}</button>
              </form>}
              <p className="login-register">Don't have an account?{' '}<button type="button" className="login-text-action" disabled={Boolean(busy)} onClick={onNavigateRegister}>Create an account</button></p>
              <div className="login-invitation"><p>Invited by an administrator?</p><button type="button" className="login-text-action" disabled={Boolean(busy)} onClick={onNavigateActivate}>Activate your account</button></div>
            </div>
            {/* END: LoginCard */}
          </main>
          {/* END: MainContentSection */}
        </div>

        {/* BEGIN: MainFooter */}
        <footer className="login-footer w-full text-xs text-white/60 z-20 border-t border-white/10">
          <p>
            RetailSpace Operations Platform © 2026 | Smart retail operations platform
          </p>
        </footer>
        {/* END: MainFooter */}
      </div>

    </div>
  );
};

function LoginFeedbackView({ feedback, id }: { feedback: LoginFeedback; id: string }) {
  return <div id={id} className={'login-feedback login-feedback-' + feedback.kind} role="alert" aria-atomic="true">
    <AlertCircle aria-hidden="true" />
    <div><strong>{feedback.title}</strong><p>{feedback.message}</p></div>
  </div>;
}
