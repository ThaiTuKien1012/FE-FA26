import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { AlertCircle, Camera, Check, Circle, Eye, EyeOff, KeyRound, LogOut, Mail, Monitor, RefreshCw, ShieldCheck, Store, UserRound, type LucideIcon } from 'lucide-react';
import { SessionDialog, sessionPrimary, sessionSecondary } from '../../../components/common/SessionDialog';
import { AccountAvatar, useAvatarUpdate } from '../../../components/common/AccountAvatar';
import { storesApi } from '../../storeManagement/storeManagement.api';
import { authService, type AuthUser } from '../../../services/authService';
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

const roleLabels: Record<string, string> = {
  SYSTEM_ADMIN: 'System Administrator',
  STORE_ADMIN: 'Store Administrator',
  MERCHANDISER: 'Merchandiser',
  END_CUSTOMER: 'Customer',
};

const accountStatuses: Record<string, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  PENDING_ACTIVATION: 'Pending activation',
  PENDING_VERIFICATION: 'Pending verification',
};

function AccountDetail({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return <div className="profile-account-row">
    <dt><span className="profile-security-icon" aria-hidden="true"><Icon size={18} /></span>{label}</dt>
    <dd>{children}</dd>
  </div>;
}

const passwordEncoder = new TextEncoder();
const fitsPasswordLimit = (password: string) => passwordEncoder.encode(password).length <= 72;

function ProfileError({ message }: { message: string }) {
  return <p className="profile-error" role="alert"><AlertCircle size={16} aria-hidden="true" /> {message}</p>;
}

const passwordLimitMessage = 'This password is too long. Try a shorter password. Accented letters and emoji can reach the limit sooner.';

function PasswordField({ id, label, placeholder, value, onChange, disabled, autoComplete = 'new-password', error, requirements }: {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  autoComplete?: 'current-password' | 'new-password';
  error?: string;
  requirements?: string;
}) {
  const [visible, setVisible] = useState(false);
  return <div className="profile-field">
    <label htmlFor={id}>{label}</label>
    <div className="profile-password-input">
      <input id={id} required minLength={autoComplete === 'new-password' ? 12 : undefined}
        type={visible ? 'text' : 'password'} autoComplete={autoComplete} placeholder={placeholder}
        value={value} disabled={disabled} aria-invalid={Boolean(error)}
        aria-describedby={[error && id + '-error', requirements].filter(Boolean).join(' ') || undefined}
        onChange={event => onChange(event.target.value)} />
      <button type="button" aria-label={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`} aria-controls={id}
        onClick={() => setVisible(previous => !previous)}>
        {visible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
      </button>
    </div>
    {error && <p id={id + '-error'} className="profile-field-error" role="status">{error}</p>}
  </div>;
}

export function ProfileView({ currentUser, onLogout, onLogoutAll }: ProfileViewProps) {
  const [me, setMe] = useState<MeData | null>(null);
  const [storeName, setStoreName] = useState<string | null>(null);
  const avatarUpdated = useAvatarUpdate();
  const [isLoading, setIsLoading] = useState(true);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [googleLinked, setGoogleLinked] = useState(false);
  const [isLinkingGoogle, setIsLinkingGoogle] = useState(false);
  const [googleError, setGoogleError] = useState<string | null>(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef<AbortController | null>(null);
  const mounted = useRef(false);
  const googleTimer = useRef<number | undefined>(undefined);
  const passwordRules = [
    { label: 'At least 12 characters', met: newPassword.length >= 12 },
    { label: 'Uppercase letter', met: /[A-Z]/.test(newPassword) },
    { label: 'Lowercase letter', met: /[a-z]/.test(newPassword) },
    { label: 'Number', met: /[0-9]/.test(newPassword) },
  ];
  const newPasswordTooLong = !fitsPasswordLimit(newPassword);
  const currentPasswordTooLong = !fitsPasswordLimit(currentPassword);
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const canChangePassword = !!currentPassword && !currentPasswordTooLong && !newPasswordTooLong &&
    passwordsMatch && passwordRules.every(rule => rule.met);
  const currentPasswordError = currentPasswordTooLong ? passwordLimitMessage :
    passwordError === 'Current password is incorrect' || passwordError === 'Current password is incorrect.' ? 'Current password is incorrect.' : undefined;
  const newPasswordError = newPasswordTooLong ? passwordLimitMessage :
    passwordError === 'New password must differ from current password' ? 'Choose a password different from your current password.' : undefined;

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
      setAccountError('We couldn’t load your personal information.');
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
      if (mounted.current) setAvatarError(error instanceof Error ? error.message : 'Unable to upload photo.');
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
        setGoogleError('Google sign-in could not be loaded. Please try again.');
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
          const response = await authService.request('/api/auth/google/link', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ idToken: credential }),
          });
          if (!response.ok) {
            const data = await response.json().catch(() => null);
            throw new Error(data?.error || 'Could not link Google account.');
          }
          if (isCurrent()) setGoogleLinked(true);
        } catch (error) {
          if (isCurrent()) setGoogleError(error instanceof Error ? error.message : 'Could not link Google account.');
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
        setGoogleError('Google sign-in could not be started. Please try again.');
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
      if (result.success) authService.endLocal('Password changed. Please sign in again.');
      else if (mounted.current) setPasswordError(result.message);
    } catch {
      if (mounted.current) setPasswordError('Unable to change password. Please try again.');
    } finally {
      if (mounted.current) setIsChangingPassword(false);
    }
  };

  const hasAssignedStore = me?.storeId != null && ['STORE_ADMIN', 'MERCHANDISER'].includes(me.roleCode);

  return (
    <div className="profile-page">
      {confirmLogoutAll && (
        <SessionDialog title="Sign out all devices?" onCancel={signingOutAll ? undefined : () => setConfirmLogoutAll(false)}>
          <p>You’ll be signed out on all devices, including this one.</p>
          <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
            <button disabled={signingOutAll} className={sessionPrimary} onClick={() => {
              setSigningOutAll(true);
              onLogoutAll();
            }}>{signingOutAll ? 'Signing out…' : 'Sign out all devices'}</button>
            <button autoFocus disabled={signingOutAll} className={sessionSecondary} onClick={() => setConfirmLogoutAll(false)}>Cancel</button>
          </div>
        </SessionDialog>
      )}

      <header className="profile-header">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Profile &amp; Security</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#6D7974]">Manage your personal information and sign-in settings.</p>
        </div>
        <div className="profile-header-actions">
          <button type="button" className="profile-button" onClick={() => void fetchProfile()} disabled={isLoading || isUploading}>
            <RefreshCw size={16} aria-hidden="true" className={isLoading ? 'motion-safe:animate-spin' : undefined} /> Refresh
          </button>
          <button type="button" className="profile-button profile-danger" onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      </header>

      <section className="profile-card profile-account" aria-label="Account information" aria-busy={isLoading}>
        {(isLoading || accountError) && <div className="profile-account-feedback">
          {isLoading && <p className="profile-muted" role="status">Loading your information…</p>}
          {accountError && <>
            <ProfileError message={accountError} />
            <button type="button" className="profile-button mt-3" onClick={() => void fetchProfile()}>Retry</button>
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
              <p className="profile-name">{me.name || 'Name not provided'}</p>
              <div className="profile-photo-action">
                <input ref={fileInput} type="file" accept="image/jpeg,image/png" onChange={uploadAvatar} hidden />
                <button type="button" className="profile-photo-button" aria-describedby="profile-photo-format" disabled={isUploading} onClick={() => fileInput.current?.click()}>
                  <Camera size={16} aria-hidden="true" /> {isUploading ? 'Uploading…' : 'Change photo'}
                </button>
                <span id="profile-photo-format" className="profile-muted text-xs">JPG or PNG, up to 5 MB</span>
              </div>
            </div>
            {avatarError && <ProfileError message={avatarError} />}
          </div>
          <div className="profile-account-details">
            <dl className="profile-personal-details">
              <AccountDetail icon={Mail} label="Email address">
                <div className="profile-email">
                  <span>{me.email}</span>
                  {me.emailVerified ? (
                    <span className="profile-verified">
                      <Check size={14} aria-hidden="true" /> Verified email
                    </span>
                  ) : <span className="profile-field-error">Email not verified</span>}
                </div>
              </AccountDetail>
              <AccountDetail icon={UserRound} label="Account type">{roleLabels[me.roleCode] || 'Account type unavailable'}</AccountDetail>
              <AccountDetail icon={ShieldCheck} label="Account status">
                {me.status === 'ACTIVE' ? <span className="profile-active-status">Active</span> :
                  <span className="profile-danger" role="status">{accountStatuses[me.status] || 'Status unavailable'}</span>}
              </AccountDetail>
              {hasAssignedStore && <AccountDetail icon={Store} label="Your store">
                <span className="profile-facts">{storeName || <>Store name unavailable <button type="button" className="profile-button ml-2" onClick={() => void fetchProfile()}>Retry</button></>}</span>
              </AccountDetail>}
            </dl>
          </div>
        </div>}
      </section>

      <div className="profile-settings">
        <section className="profile-card" aria-labelledby="profile-password">
          <h2 id="profile-password"><KeyRound size={19} aria-hidden="true" /> Change password</h2>
          <form className="profile-password-form" onSubmit={changePassword} aria-busy={isChangingPassword}>
            <PasswordField id="profile-current-password" label="Current password" placeholder="Enter your current password"
              autoComplete="current-password" value={currentPassword} disabled={isChangingPassword} error={currentPasswordError}
              onChange={value => { setCurrentPassword(value); setPasswordError(null); }} />
            <div className="profile-new-passwords">
              <PasswordField id="profile-new-password" label="New password" placeholder="Enter a new password"
                value={newPassword} disabled={isChangingPassword} error={newPasswordError} requirements="profile-password-requirements"
                onChange={value => { setNewPassword(value); setPasswordError(null); }} />
              <PasswordField id="profile-confirm-password" label="Confirm password" placeholder="Re-enter your new password"
                value={confirmPassword} disabled={isChangingPassword} error={confirmPassword && !passwordsMatch ? 'Passwords do not match.' : undefined}
                onChange={setConfirmPassword} />
            </div>
            <div id="profile-password-requirements" className="profile-password-rules">
              <p>Include these in your new password</p>
              <ul>
                {passwordRules.map(({ label, met }) => <li key={label} data-met={met}>
                  {met ? <Check size={15} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                  <span className="sr-only">{met ? 'Met: ' : 'Not met: '}</span>{label}
                </li>)}
              </ul>
            </div>
            {passwordError && !currentPasswordError && !newPasswordError && <ProfileError message={passwordError} />}
            <div className="profile-password-footer">
              <p className="profile-muted">You’ll sign in again after changing your password.</p>
              <button type="submit" className="profile-button profile-primary"
                disabled={isChangingPassword || !canChangePassword}>
                {isChangingPassword ? 'Changing…' : 'Change password'}
              </button>
            </div>
          </form>
        </section>

        <section className="profile-card profile-security" aria-labelledby="profile-security">
          <h2 id="profile-security"><ShieldCheck size={19} aria-hidden="true" /> Sign-in &amp; Security</h2>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Mail size={18} aria-hidden="true" /></span>
            <div>
              <h3>Email and password</h3>
              <p className="profile-muted">Sign in with your email address and password.</p>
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
              <h3>Google account</h3>
              {googleLinked ? <p className="profile-positive" role="status"><Check size={15} aria-hidden="true" /> Linked</p> :
                <p className="profile-muted">Link your Google account for easier sign-in.</p>}
              {googleError && <ProfileError message={googleError} />}
            </div>
            {!googleLinked && <button type="button" className="profile-button profile-security-action" disabled={isLinkingGoogle} onClick={linkGoogle}>
              {isLinkingGoogle ? 'Connecting…' : 'Link account'}
            </button>}
          </div>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Monitor size={18} aria-hidden="true" /></span>
            <div>
              <h3>Device sessions</h3>
              <p className="profile-muted">Sign out of your account on all devices.</p>
            </div>
            <button type="button" className="profile-button profile-danger profile-security-action" onClick={() => setConfirmLogoutAll(true)}>Sign out all devices</button>
          </div>
        </section>
      </div>
    </div>
  );
}
