import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, Camera, Check, Circle, Eye, EyeOff, KeyRound, LogOut, Mail, Monitor, RefreshCw, ShieldCheck, Store, UserRound, type LucideIcon } from 'lucide-react';
import { SessionDialog, sessionPrimary, sessionSecondary } from '../../../components/common/SessionDialog';
import { AccountAvatar, useAvatarUpdate } from '../../../components/common/AccountAvatar';
import { storesApi } from '../../storeManagement/storeManagement.api';
import { authService, type AuthUser } from '../../../services/authService';
import { useTranslate } from '../../../i18n/LanguageProvider';
import type { PlainKey, Text } from '../../../i18n/translate';
import { SessionError } from '../../../services/authSession';
import './ProfileView.css';

interface ProfileViewProps {
  currentUser: AuthUser;
  onLogout: () => void;
  onLogoutAll: () => void;
}

interface MeData {
  userId: number;
  email: string;
  name: string | null;
  roleCode: string;
  storeId: number | null;
  status: string;
  emailVerified: boolean;
}

const roleLabels: Record<string, PlainKey | undefined> = {
  SYSTEM_ADMIN: 'role.SYSTEM_ADMIN',
  STORE_ADMIN: 'role.STORE_ADMIN',
  MERCHANDISER: 'role.MERCHANDISER',
  END_CUSTOMER: 'role.END_CUSTOMER',
};

const accountStatuses: Record<string, PlainKey | undefined> = {
  ACTIVE: 'accountStatus.ACTIVE',
  INACTIVE: 'accountStatus.INACTIVE',
  PENDING_ACTIVATION: 'accountStatus.PENDING_ACTIVATION',
  PENDING_VERIFICATION: 'accountStatus.PENDING_VERIFICATION',
};

function AccountDetail({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return <div className="profile-account-row">
    <dt><span className="profile-security-icon" aria-hidden="true"><Icon size={18} /></span>{label}</dt>
    <dd>{children}</dd>
  </div>;
}

const passwordEncoder = new TextEncoder();
const fitsPasswordLimit = (password: string) => passwordEncoder.encode(password).length <= 72;

function ProfileError({ message }: { message: Text }) {
  const t = useTranslate();
  return <p className="profile-error" role="alert"><AlertCircle size={16} aria-hidden="true" /> {t.of(message)}</p>;
}

function PasswordField({ id, label, show, hide, placeholder, value, onChange, disabled, autoComplete = 'new-password', error, requirements }: {
  id: string;
  label: PlainKey;
  show: PlainKey;
  hide: PlainKey;
  placeholder: PlainKey;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  autoComplete?: 'current-password' | 'new-password';
  error?: PlainKey;
  requirements?: string;
}) {
  const t = useTranslate();
  const [visible, setVisible] = useState(false);
  return <div className="profile-field">
    <label htmlFor={id}>{t(label)}</label>
    <div className="profile-password-input">
      <input id={id} required minLength={autoComplete === 'new-password' ? 12 : undefined}
        type={visible ? 'text' : 'password'} autoComplete={autoComplete} placeholder={t(placeholder)}
        value={value} disabled={disabled} aria-invalid={Boolean(error)}
        aria-describedby={[error && id + '-error', requirements].filter(Boolean).join(' ') || undefined}
        onChange={event => onChange(event.target.value)} />
      <button type="button" aria-label={t(visible ? hide : show)} aria-controls={id}
        onClick={() => setVisible(previous => !previous)}>
        {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      </button>
    </div>
    {error && <p id={id + '-error'} className="profile-field-error" role="status">{t(error)}</p>}
  </div>;
}

export function ProfileView({ currentUser, onLogout, onLogoutAll }: ProfileViewProps) {
  const t = useTranslate();
  const [me, setMe] = useState<MeData | null>(null);
  const [storeName, setStoreName] = useState<string | null>(null);
  const avatarUpdated = useAvatarUpdate();
  const [isLoading, setIsLoading] = useState(true);
  const [accountError, setAccountError] = useState<PlainKey | null>(null);
  const [avatarError, setAvatarError] = useState<Text | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [googleLinked, setGoogleLinked] = useState(false);
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);
  const [googleError, setGoogleError] = useState<Text | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<Text | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const googleTimer = useRef<number | undefined>(undefined);
  const passwordRules: { label: PlainKey; met: boolean }[] = [
    { label: 'auth.min12', met: newPassword.length >= 12 },
    { label: 'profile.ruleUpper', met: /[A-Z]/.test(newPassword) },
    { label: 'profile.ruleLower', met: /[a-z]/.test(newPassword) },
    { label: 'profile.ruleNumber', met: /[0-9]/.test(newPassword) },
  ];
  const newPasswordTooLong = !fitsPasswordLimit(newPassword);
  const currentPasswordTooLong = !fitsPasswordLimit(currentPassword);
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const canChangePassword = !!currentPassword && !currentPasswordTooLong && !newPasswordTooLong &&
    passwordsMatch && passwordRules.every(rule => rule.met);
  const passwordProblem = typeof passwordError === 'object' ? passwordError?.key : passwordError;
  const currentPasswordError = currentPasswordTooLong ? 'profile.passwordTooLong' : passwordProblem === 'profile.passwordWrong' ? passwordProblem : undefined;
  const newPasswordError = newPasswordTooLong ? 'profile.passwordTooLong' : passwordProblem === 'profile.passwordSame' ? passwordProblem : undefined;

  const fetchProfile = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const sessionId = authService.getSessionId();
    setIsLoading(true);
    setAccountError(null);
    try {
      const data: MeData | null = await authService.getMe();
      if (signal.aborted || authService.getSessionId() !== sessionId) return;
      if (!data || !Number.isInteger(data.userId)) throw new Error('Profile unavailable');

      const resolveStore = async () => {
        if (data.storeId == null || !['STORE_ADMIN', 'MERCHANDISER'].includes(data.roleCode)) return null;
        const store = await storesApi.profile(signal).catch(() => null);
        return store?.storeId === data.storeId ? store.name : null;
      };
      const assignedStore = await resolveStore();
      if (signal.aborted || authService.getSessionId() !== sessionId) return;
      setStoreName(assignedStore);
      setMe(data);
    } catch {
      if (signal.aborted) return;
      setMe(null);
      setAccountError('profile.failed');
    } finally {
      if (!signal.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void fetchProfile();
    if (!document.getElementById('google-identity-services')) {
      const script = document.createElement('script');
      script.id = 'google-identity-services';
      script.src = 'https://accounts.google.com/gsi/client?hl=en';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
    return () => {
      mounted.current = false;
      request.current?.abort();
      window.clearTimeout(googleTimer.current);
    };
  }, [fetchProfile]);

  const uploadAvatar = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || isUploading) return;
    setAvatarError(null);
    setIsUploading(true);
    const sessionId = authService.getSessionId();
    try {
      const data = await authService.uploadAvatar(file);
      if (authService.getSessionId() === sessionId && typeof data.avatarUrl === 'string') avatarUpdated(data.avatarUrl);
    } catch (error) {
      if (mounted.current) setAvatarError(error instanceof SessionError ? error.text : 'profile.photoFailed');
    } finally {
      if (mounted.current) setIsUploading(false);
    }
  };

  const linkGoogle = () => {
    setGoogleError(null);
    setIsLinkingGoogle(true);
    const sessionId = authService.getSessionId();
    const isCurrent = () => mounted.current && authService.getSessionId() === sessionId;
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID ||
      '190316473848-mv2i3hg2d7qv9v332t61o4ugfj9kfpt7.apps.googleusercontent.com';
    const start = () => {
      if (!isCurrent()) return;
      const identity = window.google?.accounts?.id;
      if (!identity) {
        setIsLinkingGoogle(false);
        setGoogleError('profile.googleNotLoaded');
        return;
      }
      const callback = async ({ credential }: { credential?: string }) => {
        if (!isCurrent()) return;
        if (!credential) {
          setIsLinkingGoogle(false);
          return;
        }
        setIsLinkingGoogle(true);
        try {
          const problem = await authService.linkGoogle(credential);
          if (!isCurrent()) return;
          if (problem) setGoogleError(problem); else setGoogleLinked(true);
        } catch {
          if (isCurrent()) setGoogleError('profile.googleFailed');
        } finally {
          if (isCurrent()) setIsLinkingGoogle(false);
        }
      };
      try {
        identity.initialize({ client_id: clientId, callback });
        identity.prompt((notification: { isNotDisplayed?: () => boolean; isSkippedMoment?: () => boolean; isDismissedMoment?: () => boolean }) => {
          if (isCurrent() && (notification.isNotDisplayed?.() || notification.isSkippedMoment?.() || notification.isDismissedMoment?.())) {
            setIsLinkingGoogle(false);
          }
        });
      } catch {
        setIsLinkingGoogle(false);
        setGoogleError('profile.googleNotStarted');
      }
    };
    if (window.google?.accounts?.id) start();
    else googleTimer.current = window.setTimeout(start, 500);
  };

  const changePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPasswordError(null);
    if (isChangingPassword || !canChangePassword) return;

    setIsChangingPassword(true);
    const sessionId = authService.getSessionId();
    try {
      const result = await authService.changePassword(currentPassword, newPassword);
      if (authService.getSessionId() !== sessionId) return;
      if (result.success === true) authService.endWith(result.code);
      else if (mounted.current) setPasswordError(result.text);
    } catch {
      if (mounted.current) setPasswordError('profile.passwordFailedRetry');
    } finally {
      if (mounted.current) setIsChangingPassword(false);
    }
  };

  const hasAssignedStore = me?.storeId != null && ['STORE_ADMIN', 'MERCHANDISER'].includes(me.roleCode);

  return (
    <div className="profile-page">
      {confirmLogoutAll && (
        <SessionDialog title={t('profile.signOutAllQuestion')} onCancel={signingOutAll ? undefined : () => setConfirmLogoutAll(false)}>
          <p>{t('profile.signOutAllHint')}</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
            <button disabled={signingOutAll} className={sessionPrimary} onClick={() => {
              setSigningOutAll(true);
              onLogoutAll();
            }}>{t(signingOutAll ? 'profile.signingOut' : 'profile.signOutAll')}</button>
            <button autoFocus disabled={signingOutAll} className={sessionSecondary} onClick={() => setConfirmLogoutAll(false)}>{t('common.cancel')}</button>
          </div>
        </SessionDialog>
      )}

      <header className="profile-header">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{t('profile.title')}</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6D7974]">{t('profile.subtitle')}</p>
        </div>
        <div className="profile-header-actions">
          <button type="button" className="profile-button" onClick={() => void fetchProfile()} disabled={isLoading || isUploading}>
            <RefreshCw size={16} aria-hidden="true" className={isLoading ? 'motion-safe:animate-spin' : undefined} /> {t('common.refresh')}
          </button>
          <button type="button" className="profile-button profile-danger" onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" /> {t('common.signOut')}
          </button>
        </div>
      </header>

      <section className="profile-card profile-account" aria-label={t('profile.account')} aria-busy={isLoading}>
        {(isLoading || accountError) && <div className="profile-account-feedback">
          {isLoading && <p className="profile-muted" role="status">{t('profile.loading')}</p>}
          {accountError && <>
            <ProfileError message={accountError} />
            <button type="button" className="profile-button mt-3" onClick={() => void fetchProfile()}>{t('common.retry')}</button>
          </>}
        </div>}
        {!isLoading && me && <div className="profile-account-layout">
          <div className="profile-identity">
            <div className="profile-avatar-frame">
              <div className="profile-avatar">
                <AccountAvatar initials={currentUser.avatarText} className="h-full w-full object-cover" />
              </div>
            </div>
            <div className="profile-identity-text">
              <p className="profile-name">{me.name || t('profile.noName')}</p>
              <div className="profile-photo-action">
                <input ref={fileInput} type="file" accept="image/jpeg,image/png" onChange={uploadAvatar} hidden />
                <button type="button" className="profile-photo-button" aria-describedby="profile-photo-format" disabled={isUploading} onClick={() => fileInput.current?.click()}>
                  <Camera size={16} aria-hidden="true" /> {t(isUploading ? 'profile.uploading' : 'profile.changePhoto')}
                </button>
                <span id="profile-photo-format" className="profile-muted text-xs">{t('profile.photoFormat')}</span>
              </div>
            </div>
            {avatarError && <ProfileError message={avatarError} />}
          </div>
          <div className="profile-account-details">
            <dl className="profile-personal-details">
              <AccountDetail icon={Mail} label={t('auth.emailAddress')}>
                <div className="profile-email">
                  <span>{me.email}</span>
                  {me.emailVerified ? (
                    <span className="profile-verified">
                      <Check size={14} aria-hidden="true" /> {t('profile.verified')}
                    </span>
                  ) : <span className="profile-field-error">{t('profile.notVerified')}</span>}
                </div>
              </AccountDetail>
              <AccountDetail icon={UserRound} label={t('profile.type')}>{t(roleLabels[me.roleCode] ?? 'profile.typeUnavailable')}</AccountDetail>
              <AccountDetail icon={ShieldCheck} label={t('profile.accountStatus')}>
                {me.status === 'ACTIVE' ? <span className="profile-active-status">{t('accountStatus.ACTIVE')}</span> :
                  <span className="profile-danger" role="status">{t(accountStatuses[me.status] ?? 'profile.statusUnavailable')}</span>}
              </AccountDetail>
              {hasAssignedStore && <AccountDetail icon={Store} label={t('profile.yourStore')}>
                <span className="profile-facts">{storeName || <>{t('profile.storeUnavailable')} <button type="button" className="profile-button ml-2" onClick={() => void fetchProfile()}>{t('common.retry')}</button></>}</span>
              </AccountDetail>}
            </dl>
          </div>
        </div>}
      </section>

      <div className="profile-settings">
        <section className="profile-card" aria-labelledby="profile-password">
          <h2 id="profile-password"><KeyRound size={19} aria-hidden="true" /> {t('profile.changePassword')}</h2>
          <form className="profile-password-form" onSubmit={changePassword} aria-busy={isChangingPassword}>
            <PasswordField id="profile-current-password" label="profile.current" show="profile.showCurrent" hide="profile.hideCurrent" placeholder="profile.currentPlaceholder"
              autoComplete="current-password" value={currentPassword} disabled={isChangingPassword} error={currentPasswordError}
              onChange={value => { setCurrentPassword(value); setPasswordError(null); }} />
            <div className="profile-new-passwords">
              <PasswordField id="profile-new-password" label="auth.newPassword" show="profile.showNew" hide="profile.hideNew" placeholder="profile.newPlaceholder"
                value={newPassword} disabled={isChangingPassword} error={newPasswordError} requirements="profile-password-requirements"
                onChange={value => { setNewPassword(value); setPasswordError(null); }} />
              <PasswordField id="profile-confirm-password" label="auth.confirmPassword" show="profile.showConfirm" hide="profile.hideConfirm" placeholder="profile.confirmPlaceholder"
                value={confirmPassword} disabled={isChangingPassword} error={confirmPassword && !passwordsMatch ? 'auth.passwordMismatch' : undefined}
                onChange={setConfirmPassword} />
            </div>
            <div id="profile-password-requirements" className="profile-password-rules">
              <p>{t('profile.rulesTitle')}</p>
              <ul>
                {passwordRules.map(({ label, met }) => <li key={label} data-met={met}>
                  {met ? <Check size={15} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                  <span className="sr-only">{t(met ? 'profile.met' : 'profile.notMet')}</span>{t(label)}
                </li>)}
              </ul>
            </div>
            {passwordError && !currentPasswordError && !newPasswordError && <ProfileError message={passwordError} />}
            <div className="profile-password-footer">
              <p className="profile-muted">{t('profile.signInAgain')}</p>
              <button type="submit" className="profile-button profile-primary"
                disabled={isChangingPassword || !canChangePassword}>
                {t(isChangingPassword ? 'profile.changing' : 'profile.changePassword')}
              </button>
            </div>
          </form>
        </section>

        <section className="profile-card profile-security" aria-labelledby="profile-security">
          <h2 id="profile-security"><ShieldCheck size={19} aria-hidden="true" /> {t('profile.security')}</h2>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Mail size={18} aria-hidden="true" /></span>
            <div>
              <h3>{t('profile.emailPassword')}</h3>
              <p className="profile-muted">{t('profile.emailPasswordHint')}</p>
            </div>
          </div>
          <div className="profile-security-row">
            <span className="profile-security-icon">
              <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24">
                <path d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.66-5.17 3.66-9.17z" fill="#4285F4" />
                <path d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.1-6.72-4.93H1.25v3.15C3.26 21.36 7.33 24 12 24z" fill="#34A853" />
                <path d="M5.28 14.27c-.25-.72-.38-1.49-.38-2.27s.13-1.55.38-2.27V6.58H1.25C.45 8.18 0 10.02 0 12s.45 3.82 1.25 5.42l4.03-3.15z" fill="#FBBC05" />
                <path d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.09 1.16 15.38 0 12 0 7.31 0 3.26 2.69 1.25 6.58l4.03 3.15C6.23 6.85 8.88 4.75 12 4.75z" fill="#EA4335" />
              </svg>
            </span>
            <div>
              <h3>{t('profile.google')}</h3>
              {googleLinked ? <p className="profile-positive" role="status"><Check size={15} aria-hidden="true" /> {t('profile.googleLinked')}</p> :
                <p className="profile-muted">{t('profile.googleHint')}</p>}
              {googleError && <ProfileError message={googleError} />}
            </div>
            {!googleLinked && <button type="button" className="profile-button profile-security-action" disabled={isLinkingGoogle} onClick={linkGoogle}>
              {t(isLinkingGoogle ? 'profile.googleBusy' : 'profile.googleLink')}
            </button>}
          </div>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Monitor size={18} aria-hidden="true" /></span>
            <div>
              <h3>{t('profile.devices')}</h3>
              <p className="profile-muted">{t('profile.devicesHint')}</p>
            </div>
            <button type="button" className="profile-button profile-danger profile-security-action" onClick={() => setConfirmLogoutAll(true)}>{t('profile.signOutAll')}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
