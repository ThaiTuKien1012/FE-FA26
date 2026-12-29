import { views } from '../features/customer/viewHistory';
import { BANK_TRANSFER_ENABLED } from '../config/features';
import { authCopy, authResponseMessage } from '../features/auth/authMessages';
import { AuthSession, SessionError } from './authSession';
import { SystemRole } from '../types/users';
import { ActiveNavScreen } from '../types/mining';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: SystemRole;
  avatarText: string;
  storeId?: number | null;
  avatarUrl?: string | null;
  department: string;
  defaultScreen: ActiveNavScreen;
  allowedScreens: ActiveNavScreen[];
}

export interface LoginCredentials {
  email: string;
  password?: string;
}

export interface RegisterPayload {
  name: string;
  email: string;
  password?: string;
  roleKey: 'store-admin' | 'system-admin' | 'merchandiser' | 'customer';
  phone?: string;
}

export interface AuthResponse {
  success: boolean;
  token?: string;
  user?: AuthUser;
  error?: string;
  redirectScreen?: ActiveNavScreen;
}

export const ROLE_PERMISSIONS: Record<SystemRole, { department: string; defaultScreen: ActiveNavScreen; allowedScreens: ActiveNavScreen[] }> = {
  'Store Admin': {
    department: 'Store Operations & Inventory',
    defaultScreen: 'my-store',
    allowedScreens: [
      'my-store',
      'store-inventory',
      'store-edit-product',
      'store-categories',
      'store-batches',
      'f04-import-transactions',
      'f04-import-history',
      'f04-transactions',
      'f03-utility',
      'f03-configuration', 'f03-seasons', 'f03-product-scores', 'f03-snapshots',
      'f05-mining',
      'f06-recommendations',
      'f07-f08-workspace',
      'f11-dashboard',
      'store-orders',
      ...(BANK_TRANSFER_ENABLED ? ['payment-operations' as const] : []),
      'profile'
    ]
  },
  'System Admin': {
    department: 'Platform Administration & System Engineering',
    defaultScreen: 'overview',
    allowedScreens: [
      'overview',
      'setup',
      'results',
      'failure',
      'benchmark',
      'f05-mining',
      'users',
      'admin-stores',
      'admin-run-mining',
      'admin-mining-history',
      'lambda-policy',
      'layout-capacity-policy',
      ...(BANK_TRANSFER_ENABLED ? ['payment-operations' as const] : []),
      'profile'
    ]
  },
  'Merchandiser': {
    department: 'Retail Merchandising Planner',
    defaultScreen: 'my-store',
    allowedScreens: [
      'my-store',
      'f04-import-history',
      'f04-transactions',
      'f03-configuration',
      'f03-product-scores',
      'f03-preview',
      'f03-utility',
      'f03-configuration', 'f03-seasons', 'f03-product-scores', 'f03-preview', 'f03-snapshots', 'f03-snapshot-detail', 'f03-snapshot-matrix',
      'f05-mining',
      'f06-recommendations',
      'f07-f08-workspace',
      'f11-dashboard',
      'store-orders',
      'profile'
    ]
  },
  'End-Customer': {
    department: 'Customer',
    defaultScreen: 'customer-home',
    allowedScreens: [
      'customer-home',
      'customer-product',
      'customer-storefront',
      'customer-cart',
      'customer-orders',
      'profile'
    ]
  }
};

export interface ScreenOwnerInfo {
  primaryRole: SystemRole;
  roleKey: 'store-admin' | 'system-admin' | 'merchandiser' | 'customer';
  title: string;
  allowedRoles: SystemRole[];
}

export const SCREEN_OWNER_MAP: Partial<Record<ActiveNavScreen, ScreenOwnerInfo>> = {
  'admin-stores': { primaryRole: 'System Admin', roleKey: 'system-admin', title: 'Stores', allowedRoles: ['System Admin'] },
  'my-store': { primaryRole: 'Store Admin', roleKey: 'store-admin', title: 'My Store', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'customer-home': { primaryRole: 'End-Customer', roleKey: 'customer', title: 'Customer Home', allowedRoles: ['End-Customer'] },
  'customer-product': { primaryRole: 'End-Customer', roleKey: 'customer', title: 'Product Details', allowedRoles: ['End-Customer'] },
  'customer-orders': { primaryRole: 'End-Customer', roleKey: 'customer', title: 'My Orders', allowedRoles: ['End-Customer'] },
  'customer-cart': { primaryRole: 'End-Customer', roleKey: 'customer', title: 'Shopping Cart', allowedRoles: ['End-Customer'] },
  'f06-recommendations': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Recommendations',
    allowedRoles: ['Merchandiser', 'Store Admin']
  },
  'f11-dashboard': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Store Dashboard', allowedRoles: ['Merchandiser', 'Store Admin'] },
  'store-orders': { primaryRole: 'Store Admin', roleKey: 'store-admin', title: 'Store Orders', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'payment-operations': { primaryRole: 'Store Admin', roleKey: 'store-admin', title: 'Payment Operations', allowedRoles: ['Store Admin', 'System Admin'] },
  'f07-f08-workspace': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Layouts & Campaigns', allowedRoles: ['Merchandiser', 'Store Admin'] },
  // Store Admin Core Modules
  'store-inventory': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Product Management',
    allowedRoles: ['Store Admin']
  },
  'store-edit-product': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Edit Product Details',
    allowedRoles: ['Store Admin']
  },
  'store-categories': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Category Management',
    allowedRoles: ['Store Admin']
  },
  'store-batches': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Inventory Batches',
    allowedRoles: ['Store Admin']
  },
  'f04-import-transactions': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Import Transactions',
    allowedRoles: ['Store Admin']
  },
  'f04-import-history': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Import History',
    allowedRoles: ['Store Admin', 'Merchandiser']
  },
  'f04-transactions': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Sales Transactions',
    allowedRoles: ['Store Admin', 'Merchandiser']
  },

  // Merchandiser Modules (Recommendations & Approval Review)
  'merchandiser-recommendations': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Recommendations Dashboard',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-approve': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Review & Approve Product Group',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-campaign-draft': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Campaign Draft & Publish',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-campaign-status': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Published / Waiting Campaign Status',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-utility-profile': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Utility Profile & Priority Weights',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-refine-criteria': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Rework / Refine Criteria',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-ab-simulation': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'A/B Simulation Setup',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-compare-simulation': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Compare A/B Simulation',
    allowedRoles: ['Merchandiser']
  },
  'merchandiser-keep-layout-a': {
    primaryRole: 'Merchandiser',
    roleKey: 'merchandiser',
    title: 'Keep Layout A Review',
    allowedRoles: ['Merchandiser']
  },

  // F03 Utility Profiling screens
  'f03-utility': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Utility Planner', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'f03-expiry-window': { primaryRole: 'Store Admin', roleKey: 'store-admin', title: 'Expiry Window', allowedRoles: ['Store Admin'] },
  'f03-configuration': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Utility Configuration', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'f03-product-scores': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Product Weight Details', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'f03-seasons': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Season Management', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'f03-preview': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Utility Preview', allowedRoles: ['Merchandiser'] },
  'f03-snapshots': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Utility Snapshots', allowedRoles: ['Store Admin', 'Merchandiser'] },
  'f03-snapshot-detail': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Snapshot Detail', allowedRoles: ['Merchandiser'] },
  'f03-snapshot-matrix': { primaryRole: 'Merchandiser', roleKey: 'merchandiser', title: 'Snapshot Matrix', allowedRoles: ['Merchandiser'] },

  // F05 uses administrative writes and Store-scoped read-only access.
  'f05-mining': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'High Utility Mining',
    allowedRoles: ['System Admin', 'Merchandiser', 'Store Admin']
  },

  // System Admin Core Modules
  'admin-run-mining': { primaryRole: 'System Admin', roleKey: 'system-admin', title: 'Run Mining', allowedRoles: ['System Admin'] },
  'admin-mining-history': { primaryRole: 'System Admin', roleKey: 'system-admin', title: 'Mining History', allowedRoles: ['System Admin'] },
  'lambda-policy': { primaryRole: 'System Admin', roleKey: 'system-admin', title: 'Lambda Policy', allowedRoles: ['System Admin'] },
  'layout-capacity-policy': { primaryRole: 'System Admin', roleKey: 'system-admin', title: 'Layout Capacity Policy', allowedRoles: ['System Admin'] },
  'overview': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'Dashboard',
    allowedRoles: ['System Admin']
  },
  'setup': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'Algorithm Configuration',
    allowedRoles: ['System Admin']
  },
  'results': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'Mining Run Results',
    allowedRoles: ['System Admin']
  },
  'failure': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'Mining Run Failure & Diagnostics',
    allowedRoles: ['System Admin']
  },
  'benchmark': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'HUI-Miner vs EFIM Benchmark',
    allowedRoles: ['System Admin']
  },
  'users': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'Accounts & Roles (RBAC)',
    allowedRoles: ['System Admin']
  },

  // Customer Module
  'customer-storefront': {
    primaryRole: 'End-Customer',
    roleKey: 'customer',
    title: 'Storefront Self-Service Kiosk',
    allowedRoles: ['End-Customer']
  },

  // Public / Authentication
  'login': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'User Authentication',
    allowedRoles: ['Store Admin', 'System Admin', 'Merchandiser', 'End-Customer']
  },
  'forgot-password': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Password Recovery',
    allowedRoles: ['Store Admin', 'System Admin', 'Merchandiser', 'End-Customer']
  },
  'register': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'User Registration',
    allowedRoles: ['Store Admin', 'System Admin', 'Merchandiser', 'End-Customer']
  },
  'activate': {
    primaryRole: 'Store Admin',
    roleKey: 'store-admin',
    title: 'Account Activation',
    allowedRoles: ['Store Admin', 'System Admin', 'Merchandiser', 'End-Customer']
  },
  'profile': {
    primaryRole: 'System Admin',
    roleKey: 'system-admin',
    title: 'Account Profile & Security',
    allowedRoles: ['Store Admin', 'System Admin', 'Merchandiser', 'End-Customer']
  }
};

export function mapAuthUser(me: any): AuthUser {
  const roles: Record<string, SystemRole> = { SYSTEM_ADMIN: 'System Admin', STORE_ADMIN: 'Store Admin', MERCHANDISER: 'Merchandiser', END_CUSTOMER: 'End-Customer' };
  const role = roles[me?.roleCode];
  if (!role || me.status !== 'ACTIVE' || !me.emailVerified || !Number.isInteger(me.userId) || typeof me.email !== 'string') {
    throw new SessionError(401, 'Your account is unavailable or its role is unsupported. Please sign in again.');
  }
  const permissions = ROLE_PERMISSIONS[role];
  return { id: `usr-${me.userId}`, name: me.name || me.email, email: me.email, role,
    avatarText: (me.name || me.email).trim().split(/\s+/).map((part: string) => part[0]).join('').slice(0, 2).toUpperCase(),
    avatarUrl: me.avatarUrl, storeId: me.storeId, ...permissions };
}

class AuthService extends AuthSession<AuthUser> {
  constructor() { super(mapAuthUser); }
  private signingInHere = false;
  override async authenticate(path: '/api/auth/login' | '/api/auth/google', body: unknown) {
    this.signingInHere = true;
    try { return await super.authenticate(path, body); }
    finally { this.signingInHere = false; }
  }
  syncViews() {
    const { status, user } = this.getSnapshot();
    if (status === 'authenticated' || status === 'anonymous')
      views.account(user?.role === 'End-Customer' ? user.id : null, this.signingInHere);
  }
  public isAuthenticated(): boolean { return this.getSnapshot().status === 'authenticated' && this.getCurrentUser() !== null; }
  public isScreenAllowed(user: AuthUser | null, screen: ActiveNavScreen): boolean {
    return !!user && !!ROLE_PERMISSIONS[user.role]?.allowedScreens.includes(screen);
  }
  public async login(credentials: LoginCredentials): Promise<AuthResponse> {
    try {
      const user = await this.authenticate('/api/auth/login', { email: credentials.email.trim(), password: credentials.password || '' });
      return { success: true, user, redirectScreen: user.defaultScreen };
    } catch (error) { return { success: false, error: error instanceof Error ? error.message : 'Unable to sign in.' }; }
  }
  public async loginGoogle(idToken: string): Promise<AuthUser> {
    return this.authenticate('/api/auth/google', { idToken });
  }

  /**
   * Request OTP for registration (Backend: POST /api/auth/register).
   * An unfinished registration continues the same way as a new one. A 429 still allows the code step (`continueToCode`).
   */
  public async requestRegistration(email: string): Promise<{ success: boolean; continueToCode: boolean; message: string }> {
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase() })
      });
      return { success: res.ok, continueToCode: res.ok || res.status === 429, message: res.ok ? 'Check your email for a verification code.' : await authResponseMessage('register', res) };
    } catch {
      return { success: false, continueToCode: false, message: authCopy.network };
    }
  }

  /**
   * Verify OTP (Backend: POST /api/auth/otp/verify)
   * `verificationToken` is single-use and short-lived. Keep it in memory only and pass it to `completeRegistration`.
   */
  public async verifyOtp(email: string, otp: string): Promise<{ success: boolean; message: string; verificationToken?: string }> {
    try {
      const res = await fetch('/api/auth/otp/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), otp: otp.trim() })
      });
      if (!res.ok) return { success: false, message: await authResponseMessage('verify', res) };
      const body = await res.json().catch(() => null);
      return { success: true, message: 'Email verified.', verificationToken: typeof body?.verificationToken === 'string' ? body.verificationToken : undefined };
    } catch {
      return { success: false, message: authCopy.network };
    }
  }

  /**
   * Resend OTP (Backend: POST /api/auth/otp/resend)
   */
  public async resendOtp(email: string, purpose: 'SELF_REGISTER' | 'ADMIN_INVITE' = 'SELF_REGISTER'): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch('/api/auth/otp/resend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim().toLowerCase(), purpose })
      });
      return { success: res.ok, message: res.ok ? 'Check your email for a new verification code.' : await authResponseMessage('resend', res) };
    } catch {
      return { success: false, message: authCopy.network };
    }
  }

  /**
   * Complete registration (Backend: POST /api/auth/register/complete)
   */
  public async completeRegistration(payload: { email: string; name: string; password: string; verificationToken: string }): Promise<{ success: boolean; verificationRequired: boolean; message: string }> {
    try {
      const res = await fetch('/api/auth/register/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: payload.email.trim().toLowerCase(),
          name: payload.name.trim(),
          password: payload.password,
          verificationToken: payload.verificationToken
        })
      });
      if (res.ok) return { success: true, verificationRequired: false, message: 'Account registration completed successfully.' };
      const verificationRequired = (await res.clone().json().catch(() => null))?.code === 'VERIFICATION_REQUIRED';
      return { success: false, verificationRequired, message: await authResponseMessage('complete', res) };
    } catch {
      return { success: false, verificationRequired: false, message: authCopy.network };
    }
  }

  /**
   * Activate invited account (Backend: POST /api/auth/activate)
   */
  public async activateAccount(payload: { email: string; otp: string; password: string }): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch('/api/auth/activate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: payload.email.trim().toLowerCase(),
          otp: payload.otp.trim(),
          password: payload.password
        })
      });
      return { success: res.ok, message: res.ok ? 'Account activated successfully. You can sign in now.' : await authResponseMessage('activate', res) };
    } catch {
      return { success: false, message: authCopy.network };
    }
  }

  /**
   * Get current authenticated user details from Backend
   */
  public async getMe(): Promise<any> {
    const token = this.getToken();
    if (!token) return null;
    try {
      const res = await this.request('/api/auth/me', {
        headers: { 'Authorization': `Bearer ${token}` }
      });
      if (res.ok) {
        return await res.json();
      }
      return null;
    } catch {
      return null;
    }
  }

  public async changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    const res = await this.request('/api/auth/password/change', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.getToken()}` }, body: JSON.stringify({ currentPassword, newPassword }) });
    const data = await res.json().catch(() => ({}));
    return { success: res.ok, message: data.message || data.error || (res.ok ? 'Password changed.' : 'Unable to change password.') };
  }

  public async requestPasswordReset(email: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch('/api/auth/password-reset/request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      return { success: res.ok, message: res.ok ? authCopy.resetRequested : await authResponseMessage('reset-request', res) };
    } catch {
      return { success: false, message: authCopy.network };
    }
  }

  public async confirmPasswordReset(email: string, otp: string, password: string): Promise<{ success: boolean; message: string }> {
    try {
      const res = await fetch('/api/auth/password-reset/confirm', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, otp, password }) });
      return { success: res.ok, message: res.ok ? 'Password reset successfully.' : await authResponseMessage('verify', res) };
    } catch {
      return { success: false, message: authCopy.network };
    }
  }

  public async uploadAvatar(file: File): Promise<any> {
    const form = new FormData(); form.append('file', file);
    const res = await this.request('/api/users/me/avatar', { method: 'PUT', headers: { Authorization: `Bearer ${this.getToken()}` }, body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to upload avatar.');
    return data;
  }

  public async deleteAvatar(): Promise<any> {
    const res = await this.request('/api/users/me/avatar', { method: 'DELETE', headers: { Authorization: `Bearer ${this.getToken()}` } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Unable to remove avatar.');
    return data;
  }

}

export const authService = new AuthService();

authService.subscribe(() => authService.syncViews());
