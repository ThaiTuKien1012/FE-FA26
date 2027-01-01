import { useAuthFields } from './AuthFormFeedback';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { loginErrorFeedback, type LoginFeedback } from '../loginFeedback';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey } from '../../../i18n/translate';
import { AuthModalHeader } from './AuthModalHeader';
import './LoginCard.css';
import { AuthToast } from './AuthToast';
import { useSessionToastHost } from './SessionBoundary';
import {
  CheckCircle2,
  Mail,
  Lock,
  Eye,
  EyeOff,
  LoaderCircle
} from 'lucide-react';
import { SessionError } from '../../../services/authSession';
import { authService, AuthUser } from '../../../services/authService';
import { ActiveNavScreen } from '../../../types/mining';

interface LoginViewProps {
  registeredEmail?: string;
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
  registeredEmail,
  onLoginSuccess,
  onNavigateHome,
  onNavigateRegister,
  onNavigateForgotPassword,
  onNavigateActivate
}) => {
  const t = useTranslate();
  const dialog = useRef<HTMLDialogElement>(null);
  useSessionToastHost(dialog);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.showModal();
    return () => { dialog.current?.close(); document.body.style.overflow = previous; };
  }, []);
  const fields = useAuthFields({ identifier: { required: 'login.emailRequired' }, passcode: { required: 'login.passwordRequired' } });
  const [identifier, setIdentifier] = useState(registeredEmail ?? '');
  const [passcode, setPasscode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const busyRef = useRef<typeof busy>(null);
  const mounted = useRef(true);
  const googlePhase = useRef<'prompt' | 'request' | null>(null);
  const [googleStage, setGoogleStage] = useState<'prompt' | 'request' | null>(null);
  const googleCallback = useRef<((response: { credential?: string }) => void) | null>(null);
  const googleStartTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [emailFeedback, setEmailFeedback] = useState<LoginFeedback | null>(null);
  const [googleFeedback, setGoogleFeedback] = useState<LoginFeedback | null>(null);
  const [successNotice, setSuccessNotice] = useState<PlainKey | null>(registeredEmail ? 'login.created' : null);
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
    authService.dismissWarningNotice();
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
        setGoogleFeedback(loginErrorFeedback('auth.googleUnavailable', 'google'));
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
          setSuccessNotice('login.success');
          onLoginSuccess(user, user.defaultScreen);
        } catch (error) {
          if (mounted.current) setGoogleFeedback(loginErrorFeedback(error instanceof SessionError ? error.code : undefined, 'google'));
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
            setGoogleFeedback(loginErrorFeedback('auth.googleUnavailable', 'google'));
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

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    if (!identifier.trim() || !passcode) {
      if (!identifier.trim()) fields.setError('identifier', 'login.emailRequired');
      if (!passcode) fields.setError('passcode', 'login.passwordRequired');
      document.getElementById(!identifier.trim() ? 'identifier' : 'passcode')?.focus();
      return;
    }
    if (!begin('email')) return;
    setEmailFeedback(null);
    setGoogleFeedback(null);
    try {
      const response = await authService.login({ email: identifier.trim(), password: passcode });
      if (response.success && response.user) {
        setSuccessNotice('login.success');
        onLoginSuccess(response.user, response.user.defaultScreen);
      } else {
        setEmailFeedback(loginErrorFeedback(response.code));
      }
    } catch {
      setEmailFeedback(loginErrorFeedback('auth.network'));
    } finally { finish(); }
  };

  const toastFeedback = googleFeedback ?? emailFeedback;
  const dismissLoginToast = useCallback(() => {
    setEmailFeedback(null);
    setGoogleFeedback(null);
  }, []);

  return (
    <dialog ref={dialog} className="login-modal login-page" aria-labelledby="login-modal-title" onCancel={event => { event.preventDefault(); if (!busyRef.current) onNavigateHome?.(); }}>
      {toastFeedback && <AuthToast key={toastFeedback.kind + toastFeedback.title + toastFeedback.message}
        kind={toastFeedback.kind} title={t(toastFeedback.title)} message={t(toastFeedback.message)} id={googleFeedback ? 'login-google-feedback' : 'login-email-feedback'} onDismiss={dismissLoginToast} />}
            <div className="login-card" data-purpose="login-card">
              <AuthModalHeader closeLabel={t('login.close')} disabled={Boolean(busy)} onClose={onNavigateHome} />
              <h1 id="login-modal-title">{t('login.title')}</h1>
              <p className="login-subtitle">{t('login.subtitle')}</p>
              <form {...fields.form} onSubmit={handleSubmit} aria-busy={busy === 'email'} data-login-email-form>
                <div className="login-field">
                  <label className="login-label" htmlFor="identifier">{t('auth.emailAddress')}</label>
                  <div className="login-input-wrap">
                    <Mail aria-hidden="true" className="login-input-icon" />
                    <input {...fields.input('identifier')} id="identifier" name="email" type="email" required autoComplete="username" autoCapitalize="none" spellCheck={false}
                      placeholder={t('login.emailPlaceholder')} className="login-input" disabled={Boolean(busy)} value={identifier}
                      onChange={event => setIdentifier(event.target.value)} />
                  </div>
                  {fields.message('identifier')}
                </div>
                <div className="login-field">
                  <label className="login-label" htmlFor="passcode">{t('login.password')}</label>
                  <div className="login-input-wrap">
                    <Lock aria-hidden="true" className="login-input-icon" />
                    <input {...fields.input('passcode')} id="passcode" name="password" type={showPassword ? 'text' : 'password'} required autoComplete="current-password"
                      placeholder={t('login.passwordPlaceholder')} className="login-input login-password" disabled={Boolean(busy)} value={passcode}
                      onChange={event => setPasscode(event.target.value)} />
                    <button type="button" id="toggle-password-btn" className="login-password-toggle" disabled={Boolean(busy)}
                      aria-label={t(showPassword ? 'login.hidePassword' : 'login.showPassword')} aria-pressed={showPassword} aria-controls="passcode" onClick={() => setShowPassword(value => !value)}>
                      {showPassword ? <EyeOff aria-hidden="true" className="h-4 w-4" /> : <Eye aria-hidden="true" className="h-4 w-4" />}
                    </button>
                  </div>
                  {fields.message('passcode')}
                </div>
                <div className="login-forgot"><button type="button" disabled={Boolean(busy)} className="login-text-action" onClick={() => onNavigateForgotPassword?.()}>{t('login.forgot')}</button></div>
                {successNotice && <div className="login-feedback login-feedback-success" role="status"><CheckCircle2 aria-hidden="true" /><p>{t(successNotice)}</p></div>}
                <button type="submit" className="login-button login-primary" disabled={Boolean(busy)}>
                  {busy === 'email' && <LoaderCircle aria-hidden="true" className="login-spinner animate-spin" />}
                  {t(busy === 'email' ? 'login.busy' : 'common.signIn')}
                </button>
              </form>
              <div className="login-divider">{t('login.or')}</div>
              <button type="button" className="login-button login-google" disabled={Boolean(busy)} onClick={handleGoogleLogin} aria-busy={busy === 'google'}>
                {busy === 'google' ? <LoaderCircle aria-hidden="true" className="login-spinner animate-spin" /> :
                  <svg aria-hidden="true" className="h-4 w-4 shrink-0" viewBox="0 0 24 24">
                    <path d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" fill="#4285F4" />
                    <path d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" fill="#34A853" />
                    <path d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.02 0 12s.45 3.82 1.25 5.42l4.03-3.15z" fill="#FBBC05" />
                    <path d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.33 0 3.26 2.64 1.25 6.58l4.03 3.15c.95-2.83 3.6-4.98 6.72-4.98z" fill="#EA4335" />
                  </svg>}
                {t(busy !== 'google' ? 'login.google' : googleStage === 'request' ? 'login.busy' : 'login.googleBusy')}
              </button>
              {busy === 'google' && googleStage === 'prompt' && <div className="login-google-feedback">
                {busy === 'google' && googleStage === 'prompt' && <button type="button" className="login-text-action" onClick={cancelGoogle}>{t('login.googleCancel')}</button>}
              </div>}
              <p className="login-register">{t('login.noAccount')}{' '}<button type="button" className="login-text-action" disabled={Boolean(busy)} onClick={onNavigateRegister}>{t('login.create')}</button></p>
              <div className="login-invitation"><p>{t('login.invited')}</p><button type="button" className="login-text-action" disabled={Boolean(busy)} onClick={onNavigateActivate}>{t('login.activate')}</button></div>
            </div>
    </dialog>
  );
};
