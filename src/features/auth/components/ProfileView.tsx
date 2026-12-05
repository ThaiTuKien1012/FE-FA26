import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { AlertCircle, Camera, Check, Circle, Eye, EyeOff, KeyRound, Link2, LogOut, Mail, Monitor, RefreshCw, ShieldCheck } from 'lucide-react';
import { SessionDialog, sessionPrimary, sessionSecondary } from '../../../components/common/SessionDialog';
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
  avatarUrl?: string | null;
}

const roleLabels: Record<string, string> = {
  SYSTEM_ADMIN: 'System Administrator',
  STORE_ADMIN: 'Store Administrator',
  MERCHANDISER: 'Merchandiser',
  END_CUSTOMER: 'End Customer',
};

const accountStatuses: Record<string, string> = {
  ACTIVE: 'Active',
  INACTIVE: 'Inactive',
  PENDING_ACTIVATION: 'Pending activation',
  PENDING_VERIFICATION: 'Pending verification',
};

const passwordEncoder = new TextEncoder();
const fitsPasswordLimit = (password: string) => passwordEncoder.encode(password).length <= 72;

function ProfileError({ message }: { message: string }) {
  return <p className="profile-error" role="alert"><AlertCircle size={16} aria-hidden="true" /> {message}</p>;
}

export function ProfileView({ currentUser, onLogout, onLogoutAll }: ProfileViewProps) {
  const [me, setMe] = useState<MeData | null>(null);
  const [storeName, setStoreName] = useState<string | null>(null);
  const [avatarSrc, setAvatarSrc] = useState<string | null>(null);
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
  const [showPasswords, setShowPasswords] = useState(false);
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
  const passwordScore = passwordRules.filter(rule => rule.met).length;
  const newPasswordTooLong = !fitsPasswordLimit(newPassword);
  const currentPasswordTooLong = !fitsPasswordLimit(currentPassword);
  const passwordsMatch = confirmPassword.length > 0 && newPassword === confirmPassword;
  const canChangePassword = !!currentPassword && !currentPasswordTooLong && !newPasswordTooLong &&
    passwordsMatch && passwordScore === passwordRules.length;
  const passwordType = showPasswords ? 'text' : 'password';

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
      const resolveAvatar = async () => {
        if (!data.avatarUrl) return null;
        const response = await authService.request(data.avatarUrl, { signal });
        return response.ok ? response.blob() : null;
      };
      const [assignedStore, avatar] = await Promise.all([resolveStore(), resolveAvatar().catch(() => null)]);
      if (signal.aborted || authService.getSessionId() !== sessionId) return;

      const previousAvatar = authService.getCurrentUser()?.avatarUrl;
      if (avatar) {
        const url = URL.createObjectURL(avatar);
        setAvatarSrc(url);
        window.dispatchEvent(new CustomEvent('paspm-avatar-updated', { detail: url }));
        if (previousAvatar?.startsWith('blob:')) URL.revokeObjectURL(previousAvatar);
      } else {
        setAvatarSrc(data.avatarUrl && previousAvatar?.startsWith('blob:') ? previousAvatar : null);
      }
      setStoreName(assignedStore);
      setMe(data);
    } catch {
      if (signal.aborted) return;
      setMe(null);
      setAccountError('Unable to load account information. Select Refresh to try again.');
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
    try {
      await authService.uploadAvatar(file);
      if (mounted.current) await fetchProfile();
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

  const assignedStore = me?.storeId == null
    ? (me?.roleCode === 'SYSTEM_ADMIN' ? 'System-wide access' : 'No assigned store')
    : (storeName || `Store ID ${me.storeId} · Name unavailable`);

  return (
    <div className="profile-page">
      {confirmLogoutAll && (
        <SessionDialog title="Sign out all devices?" onCancel={signingOutAll ? undefined : () => setConfirmLogoutAll(false)}>
          <p>This will end your sessions on every device, including this one.</p>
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
          <p className="mt-1 text-sm leading-6 text-[#6D7974] sm:text-base">Manage your account and security preferences.</p>
        </div>
        <div className="profile-actions">
          <button type="button" className="profile-button" onClick={() => void fetchProfile()} disabled={isLoading || isUploading}>
            <RefreshCw size={16} className={isLoading ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" /> Refresh
          </button>
          <button type="button" className="profile-button profile-danger" onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" /> Sign out
          </button>
        </div>
      </header>

      <section className="profile-card" aria-labelledby="profile-account" aria-busy={isLoading}>
        <h2 id="profile-account">Account overview</h2>
        {isLoading && <p className="profile-muted mt-4" role="status">Loading account information…</p>}
        {accountError && <ProfileError message={accountError} />}
        {!isLoading && me && <>
          <div className="profile-identity">
            <div className="profile-avatar">
              {avatarSrc ? <img src={avatarSrc} alt="Profile photo" onError={() => setAvatarSrc(null)} /> :
                <span aria-hidden="true">{currentUser.avatarText}</span>}
            </div>
            <div className="profile-identity-text">
              <p className="profile-name">{me.name || 'Name not provided'}</p>
              <p className="profile-muted">{me.email}</p>
              <span className="profile-badge mt-2"><ShieldCheck size={14} aria-hidden="true" />{roleLabels[me.roleCode] || 'Role unavailable'}</span>
            </div>
            <div className="profile-photo-action">
              <input ref={fileInput} type="file" accept="image/jpeg,image/png" onChange={uploadAvatar} hidden />
              <button type="button" className="profile-button" disabled={isUploading} onClick={() => fileInput.current?.click()}>
                <Camera size={16} aria-hidden="true" /> {isUploading ? 'Uploading…' : 'Change photo'}
              </button>
              <span className="profile-muted text-xs">JPG or PNG</span>
            </div>
          </div>
          {avatarError && <ProfileError message={avatarError} />}
          <dl className="profile-facts">
            <div>
              <dt>Account status</dt>
              <dd><span className="profile-status" data-positive={me.status === 'ACTIVE'}>{accountStatuses[me.status] || 'Unavailable'}</span></dd>
            </div>
            <div>
              <dt>Assigned store</dt>
              <dd>{assignedStore}</dd>
            </div>
            <div>
              <dt>Email verification</dt>
              <dd>{me.emailVerified ? 'Verified' : 'Not verified'}</dd>
            </div>
          </dl>
        </>}
      </section>

      <div className="profile-settings">
        <section className="profile-card" aria-labelledby="profile-password">
          <h2 id="profile-password"><KeyRound size={19} aria-hidden="true" /> Change password</h2>
          <form className="profile-password-form" onSubmit={changePassword} aria-busy={isChangingPassword}>
            <div className="profile-current-password">
              <label className="profile-field">Current password
                <input required type={passwordType} autoComplete="current-password" value={currentPassword} disabled={isChangingPassword}
                  aria-invalid={currentPasswordTooLong} aria-describedby={currentPasswordTooLong ? 'profile-current-password-limit' : undefined}
                  onChange={event => setCurrentPassword(event.target.value)} />
                {currentPasswordTooLong && <span id="profile-current-password-limit" className="profile-danger">The password exceeds the 72-byte limit.</span>}
              </label>
              <button type="button" className="profile-button" onClick={() => setShowPasswords(value => !value)}>
                {showPasswords ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
                {showPasswords ? 'Hide passwords' : 'Show passwords'}
              </button>
            </div>
            <div className="profile-new-passwords">
              <label className="profile-field">New password
                <input required minLength={12} type={passwordType} autoComplete="new-password" value={newPassword} disabled={isChangingPassword}
                  aria-invalid={newPasswordTooLong} aria-describedby="profile-password-requirements" onChange={event => setNewPassword(event.target.value)} />
              </label>
              <label className="profile-field">Confirm new password
                <input required minLength={12} type={passwordType} autoComplete="new-password" value={confirmPassword} disabled={isChangingPassword}
                  aria-invalid={confirmPassword.length > 0 && !passwordsMatch} aria-describedby={confirmPassword ? 'profile-password-match' : undefined}
                  onChange={event => setConfirmPassword(event.target.value)} />
                {confirmPassword && <span id="profile-password-match" className={passwordsMatch ? 'profile-positive' : 'profile-danger'} role="status">
                  {passwordsMatch ? 'Passwords match.' : 'The new passwords do not match.'}
                </span>}
              </label>
            </div>
            <div id="profile-password-requirements" className="profile-password-rules">
              <p>Password strength <strong className={newPasswordTooLong ? 'profile-danger' : passwordScore === 4 ? 'profile-positive' : ''}>
                {!newPassword ? 'Not entered' : newPasswordTooLong ? 'Too long' : passwordScore === 4 ? 'Meets requirements' : passwordScore >= 3 ? 'Almost there' : 'Weak'}
              </strong></p>
              <div className="profile-strength" aria-hidden="true" data-complete={passwordScore === 4 && !newPasswordTooLong}>
                {passwordRules.map((rule, index) => <span key={rule.label} data-met={index < passwordScore} />)}
              </div>
              <ul>
                {passwordRules.map(({ label, met }) => <li key={label} data-met={met}>
                  {met ? <Check size={15} aria-hidden="true" /> : <Circle size={12} aria-hidden="true" />}
                  <span className="sr-only">{met ? 'Met: ' : 'Not met: '}</span>{label}
                </li>)}
              </ul>
              <p className={`mt-2 text-xs ${newPasswordTooLong ? 'profile-danger' : 'profile-muted'}`}>Maximum 72 UTF-8 bytes.</p>
            </div>
            {passwordError && <ProfileError message={passwordError} />}
            <div className="profile-password-footer">
              <p className="profile-muted">You’ll sign in again after changing your password.</p>
              <button type="submit" className="profile-button profile-primary"
                disabled={isChangingPassword || !canChangePassword}>
                {isChangingPassword ? 'Changing…' : 'Change password'}
              </button>
            </div>
          </form>
        </section>

        <section className="profile-card" aria-labelledby="profile-security">
          <h2 id="profile-security"><ShieldCheck size={19} aria-hidden="true" /> Sign-in &amp; Security</h2>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Mail size={18} aria-hidden="true" /></span>
            <div>
              <h3>Email and password</h3>
              <p className="profile-muted">Sign in with your account email and password.</p>
            </div>
          </div>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Link2 size={18} aria-hidden="true" /></span>
            <div>
              <h3>Google</h3>
              {googleLinked ? <p className="profile-positive" role="status"><Check size={15} aria-hidden="true" /> Google account linked.</p> :
                <>
                  <p className="profile-muted">Connect Google to use it when signing in.</p>
                  <button type="button" className="profile-button" disabled={isLinkingGoogle} onClick={linkGoogle}>
                    {isLinkingGoogle ? 'Connecting…' : 'Link Google account'}
                  </button>
                </>}
              {googleError && <ProfileError message={googleError} />}
            </div>
          </div>
          <div className="profile-security-row">
            <span className="profile-security-icon"><Monitor size={18} aria-hidden="true" /></span>
            <div>
              <h3>Device sessions</h3>
              <p className="profile-muted">End your sessions on every device.</p>
              <button type="button" className="profile-button profile-danger" onClick={() => setConfirmLogoutAll(true)}>Sign out all devices</button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
